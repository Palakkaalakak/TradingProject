"""Local read-only TWS API bridge. Contract discovery is independent of streaming ticks."""
import asyncio
from collections import OrderedDict
from contextlib import closing
from datetime import date, datetime, time, timezone
import json
import logging
import math
import os
from pathlib import Path
import re
import sqlite3
import sys
import time as clock
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

from ib_async import IB, Option, RequestError, Stock, StartupFetchNONE

NY = ZoneInfo('America/New_York')
SYMBOL = re.compile(r'[A-Z][A-Z0-9.-]{0,9}')
DATA_TYPE = {1: 'Live', 2: 'Frozen', 3: 'Delayed', 4: 'Delayed frozen'}
FEED_ERRORS = {354, 10089, 10090, 10167, 10168, 10197}


def number(value, minimum=0, maximum=math.inf):
    if isinstance(value, (int, float)) and math.isfinite(value) and minimum <= value <= maximum:
        return value
    return None


def millis(value):
    return round(value.timestamp() * 1000) if value else None


def iso(value=None):
    return (value or datetime.now(timezone.utc)).isoformat(timespec='milliseconds')


class PacingError(ValueError):
    pass


class DiscoveryDelay(ValueError):
    pass


class Cache:
    """Bounded metadata/results cache with single-flight async loads, including short negative caching."""
    def __init__(self, limit=256):
        self.limit = limit
        self.entries = OrderedDict()
        self.jobs = {}
        self.started = {}

    async def get(self, key, ttl, load, *, wait=True, timeout=10, stage=None):
        hit = self.entries.get(key)
        if hit and clock.monotonic() < hit[0]:
            self.entries.move_to_end(key)
            if isinstance(hit[1], ValueError):
                raise hit[1]
            return hit[1]
        if key not in self.jobs:
            if len(self.jobs) >= 32:
                raise ValueError('IB is busy. Retry shortly.')

            async def run():
                try:
                    value = await asyncio.wait_for(load(), timeout)
                except asyncio.TimeoutError:
                    value = DiscoveryDelay(f'IB has not finished {stage}.') if stage else ValueError('IB did not finish this request. Try again shortly.')
                except RequestError as error:
                    action = f'during {stage}' if stage else 'for this request'
                    value = ValueError(f'IB returned code {error.code} {action}: {error.message}')
                except ValueError as error:
                    value = error
                except Exception:
                    value = ValueError('IB could not provide this data. Check Gateway and market data permissions.')
                self.entries[key] = (clock.monotonic() + (2 if isinstance(value, DiscoveryDelay) else 5 if isinstance(value, ValueError) else ttl), value)
                self.entries.move_to_end(key)
                if len(self.entries) > self.limit:
                    self.entries.popitem(last=False)
                return value

            self.started[key] = clock.monotonic()
            task = self.jobs[key] = asyncio.create_task(run())
            def completed(_):
                self.jobs.pop(key, None)
                self.started.pop(key, None)
            task.add_done_callback(completed)
        task = asyncio.shield(self.jobs[key])
        try:
            value = await task if wait else await asyncio.wait_for(task, .075)
        except asyncio.TimeoutError:
            return None
        if isinstance(value, ValueError):
            raise value
        return value


def expiry_day(value):
    return date.fromisoformat(value).isoformat()


def strike_window(strikes, spot, start, width=21):
    if start is None:
        anchor = min(range(len(strikes)), key=lambda i: abs(strikes[i] - spot)) if spot else len(strikes) // 2
        start = anchor - width // 2
    start = min(max(start, 0), max(0, len(strikes) - width))
    return start, strikes[start:start + width]


class Gateway:
    def __init__(self, ib, watch, max_lines=96, market_type=3):
        self.ib = ib
        self.watch = watch
        self.max_lines = max_lines
        self.market_type = market_type
        self.cache = Cache()
        self.history_cache = Cache(650)
        self.lines = OrderedDict()
        self.errors = {}
        self.stock_details = {}
        self.core = {}  # watch symbol → pinned subscription id
        self.focus = set()
        self.focus_until = 0
        self.connected = False
        self.status = 'Connecting'
        self.detail = 'Checking IB Gateway/TWS socket ports.'
        self.retry_event = asyncio.Event()
        self.client_conflict = False
        self.fund_retry = 0
        self.generation = 0
        self.ib.errorEvent += self.on_error
        self.ib.disconnectedEvent += self.drop

    def on_error(self, req_id, code, message, contract):
        if code == 326:
            self.client_conflict = True
        if code == 1100:
            self.drop()
            # Reconnect the client too, so subscriptions lost at the farm are always recreated.
            self.ib.disconnect()
        if code in FEED_ERRORS and contract:
            self.errors[contract.conId] = code

    def drop(self):
        self.connected = False
        self.status = 'Disconnected'
        self.detail = 'IB Gateway/TWS disconnected; retrying automatically.'
        self.lines.clear()
        self.core.clear()
        self.errors.clear()
        self.focus.clear()
        self.generation += 1

    def connection_status(self):
        return dict(connected=self.connected, status=self.status, detail=self.detail)

    def retry(self):
        if not self.connected:
            self.retry_event.set()
            if self.status != 'Connecting':
                self.status = 'Connecting'
                self.detail = 'Retrying the IB Gateway/TWS socket.'
        return self.connection_status()

    async def wait_for_retry(self, delay):
        try:
            await asyncio.wait_for(self.retry_event.wait(), delay)
        except (TimeoutError, asyncio.TimeoutError):
            pass
        self.retry_event.clear()

    async def run(self, host, ports, client_id, timeout=4):
        backoff = 1
        while True:
            if not self.ib.isConnected():
                self.status = 'Connecting'
                self.detail = 'Checking IB Gateway/TWS socket ports.'
                timed_out = False
                self.client_conflict = False
                for port in ports:
                    try:
                        await self.ib.connectAsync(host, port, clientId=client_id, timeout=timeout, readonly=True, fetchFields=StartupFetchNONE)
                        self.ib.reqMarketDataType(self.market_type)
                        self.connected, self.status = True, 'Connected'
                        self.detail = f'Connected to IB Gateway/TWS on port {port}. Live or delayed quotes depend on your IB subscriptions.'
                        backoff = 1
                        asyncio.create_task(self.warm())
                        break
                    except Exception as error:
                        logging.debug('IB handshake failed on %s: %s', port, error)
                        timed_out |= isinstance(error, (TimeoutError, asyncio.TimeoutError))
                        self.ib.disconnect()
                else:
                    self.status = 'Disconnected'
                    checked = ', '.join(map(str, ports))
                    if self.client_conflict:
                        self.detail = f'IB client ID {client_id} is already in use. Set a different positive IB_CLIENT_ID and restart Trading.'
                    elif timed_out:
                        self.detail = f'IB socket handshake timed out (ports {checked}). Check for an API permission prompt and allow this PC in Gateway/TWS.'
                    else:
                        self.detail = f'No IB socket accepted the connection (ports {checked}). Enable the socket API and check its port; set IB_PORT for a custom port.'
                    await self.wait_for_retry(backoff)
                    backoff = min(15, backoff * 2)
                    continue
            await self.wait_for_retry(1)

    async def warm(self):
        async def warm_chain():
            try:
                await self.chain('SPY', None, None, False, width=9)
            except ValueError:
                pass
        await asyncio.gather(self.quotes(self.watch), warm_chain())

    async def stock(self, symbol, wait=True):
        async def load():
            contract = Stock(symbol.replace('.', ' ').replace('-', ' '), 'SMART', 'USD')
            details = await self.ib.reqContractDetailsAsync(contract)
            if len(details) != 1:
                raise ValueError(f'IB could not uniquely identify {symbol} as a US stock or ETF.')
            return details[0]
        details = await self.cache.get(('stock', symbol), 86400, load, wait=wait, timeout=12, stage='identifying the stock')
        if details and symbol in self.watch:
            self.stock_details[symbol] = details
        return details

    def subscribe(self, contract, generic='', core=False, background=False):
        key = contract.conId
        if core:
            self.core[core] = key
        if key in self.lines:
            self.lines.move_to_end(key)
            return self.lines[key]
        if len(self.lines) >= self.max_lines:
            protected = self.focus if background and clock.monotonic() < self.focus_until else set()
            evict = next((cid for cid in self.lines if cid not in self.core.values() and cid not in protected), None)
            if evict is None:
                self.core.pop(core, None)
                return None
            self.cancel(self.lines.pop(evict))
            self.errors.pop(evict, None)
        ticker = self.ib.reqMktData(contract, generic, False, False)
        self.lines[key] = ticker
        return ticker

    def cancel(self, ticker):
        wrapper = self.ib.wrapper
        request_id = wrapper.ticker2ReqId['mktData'].get(ticker)
        self.ib.cancelMktData(ticker.contract)
        # ib_async 2.1 deliberately retains completed tickers to reuse them. This pool
        # owns the streams, so discard that state to bound memory and avoid stale reopens.
        wrapper.reqId2Ticker.pop(request_id, None)
        wrapper.tickers.pop(hash(ticker.contract), None)

    def data_type(self, ticker):
        if not ticker or not ticker.time:
            return 'Awaiting IB ticks'
        kind = ticker.marketDataType
        # Some Gateway builds deliver delayed ticks without a separate type callback.
        if kind == 1 and (ticker.delayedLastTimestamp or self.errors.get(ticker.contract.conId) == 10167):
            kind = 3
        return DATA_TYPE.get(kind, 'Awaiting IB ticks')

    def quote(self, symbol, details, t):
        fields = {'last': 'last', 'previousClose': 'close', 'open': 'open', 'high': 'high', 'low': 'low',
                  'bid': 'bid', 'ask': 'ask', 'volume': 'volume', 'averageVolume': 'avVolume',
                  'week52High': 'high52week', 'week52Low': 'low52week'}
        values = {name: number(getattr(t, attr, None)) for name, attr in fields.items()}
        last, close = values['last'], values['previousClose']
        spot = number(t.marketPrice(), .000001) if t else None
        last_time = (t.lastTimestamp or t.delayedLastTimestamp) if t else None
        return dict(symbol=symbol, name=details.longName or symbol, exchange=details.contract.primaryExchange,
                    **values, spot=spot or close, tradeTime=millis(last_time), observedAt=millis(t.time if t else None),
                    changePct=(last / close - 1) * 100 if last and close else None, dataType=self.data_type(t),
                    permission=self.errors.get(details.contract.conId))

    async def quotes(self, symbols, cached=False):
        async def one(symbol):
            try:
                details = self.stock_details.get(symbol) if cached else await self.stock(symbol)
                if details and self.connected:
                    return self.quote(symbol, details, self.subscribe(details.contract, '165', core=symbol if symbol in self.watch else False))
            except ValueError:
                pass
            return None
        if not self.connected:
            return {}
        return {symbol: quote for symbol, quote in zip(symbols, await asyncio.gather(*(one(s) for s in symbols))) if quote}

    async def expirations(self, stock, wait=True):
        async def load():
            params = await self.ib.reqSecDefOptParamsAsync(stock.symbol, '', stock.secType, stock.conId)
            classes = sorted((p for p in params if p.multiplier == '100'), key=lambda p: (
                p.exchange != 'SMART', p.tradingClass != stock.symbol, -len(p.expirations), p.tradingClass))
            dates = {}
            for params in classes:
                for expiry in params.expirations:
                    if len(expiry) == 8 and expiry.isdigit():
                        day = date(int(expiry[:4]), int(expiry[4:6]), int(expiry[6:]))
                        dates.setdefault(day.isoformat(), (params.tradingClass, tuple(k for k in getattr(params, 'strikes', ()) if number(k, .000001))))
            return dates
        return await self.cache.get(('expirations', stock.conId), 900, load, wait=wait, timeout=12, stage='listing expirations')

    async def contracts(self, stock, expiry, trading_class, wait=True, seed=None):
        key = ('contracts', stock.conId, expiry, trading_class)
        def query(strike=0, right=''):
            return Option(stock.symbol, expiry.replace('-', ''), strike, right, 'SMART',
                          tradingClass=trading_class, multiplier='100', currency='USD')

        async def lookup(contract):
            contracts = {}
            for detail in await self.ib.reqContractDetailsAsync(contract):
                c = detail.contract
                if c.conId and c.multiplier == '100' and c.right in ('C', 'P') and number(c.strike, .000001):
                    c.exchange = 'SMART'
                    contracts.setdefault(c.strike, {})[c.right] = c
            return contracts

        async def load():
            contracts = await lookup(query())
            if not contracts:
                raise ValueError('IB returned no standard options for this expiration.')
            return contracts

        try:
            contracts = await self.cache.get(key, 1800, load, wait=wait, timeout=18, stage='listing option contracts')
        except DiscoveryDelay:
            if wait:
                raise
            contracts = None
        except ValueError:
            if wait or not seed:
                raise
            contracts = None
        if contracts is not None:
            return contracts, None
        started = self.cache.started.get(key)
        age = clock.monotonic()-started if started is not None else 18
        partial = {}
        if seed:
            # Two exact lookups at most per expiry per minute. IB's union of
            # candidate strikes is only a hint; display only verified conIds.
            async def prime(right):
                async def load_side():
                    try:
                        found = await asyncio.wait_for(lookup(query(seed, right)), 4)
                        return found.get(seed, {}).get(right)
                    except (RequestError, asyncio.TimeoutError, ConnectionError):
                        return None
                return await self.cache.get(('prime', *key[1:], right), 60, load_side, wait=False)

            for c in await asyncio.gather(*(prime(right) for right in ('C', 'P'))):
                if c:
                    partial.setdefault(c.strike, {})[c.right] = c
            # Prefer the complete catalog if it finished during the exact lookups.
            if key not in self.cache.jobs:
                try:
                    return await self.cache.get(key, 1800, load, wait=False), None
                except ValueError:
                    if not partial:
                        raise
        stage = 'IB is still checking listed strikes' if age >= 6 else 'Loading listed IB strikes'
        return partial, stage

    def option(self, c, t, expiry):
        greeks = (t.modelGreeks or t.lastGreeks or t.bidGreeks or t.askGreeks) if t else None
        get = lambda field: number(getattr(t, field, None))
        stamp = millis(t.time) if t else None
        data_type = self.data_type(t)
        return dict(id=str(c.conId), expiry=expiry, strike=c.strike, right=c.right, multiplier=100,
                    bid=get('bid'), ask=get('ask'), last=get('last'), bidSize=get('bidSize'), askSize=get('askSize'),
                    volume=get('volume'), oi=get('callOpenInterest' if c.right == 'C' else 'putOpenInterest'),
                    iv=number(getattr(greeks, 'impliedVol', None)) if greeks else get('impliedVolatility'),
                    delta=number(getattr(greeks, 'delta', None), -1, 1), gamma=number(getattr(greeks, 'gamma', None)),
                    theta=number(getattr(greeks, 'theta', None), -math.inf), vega=number(getattr(greeks, 'vega', None)),
                    observedAt=stamp, quoteTime=millis(t.lastTimestamp or t.delayedLastTimestamp) if t else None,
                    dataType=data_type, source=f'IBKR · {data_type}')

    async def chain(self, symbol, expiry, start, focus, anchor=None, scan=False, progressive=False, width=21):
        if not self.connected:
            raise ValueError('IB is disconnected. Start IB Gateway or TWS with its socket API enabled.')
        generation = self.generation
        dates, quote = [], {}

        def pending(stage):
            return dict(symbol=symbol, dates=dates, expiry=expiry, spot=quote.get('spot'),
                        change=quote.get('changePct'), rows=[], source='IBKR', stage=stage,
                        partial=True, asOf=None)

        try:
            details = await self.stock(symbol, wait=not progressive)
        except DiscoveryDelay:
            if not progressive:
                raise
            details = None
        if details is None:
            return pending('Identifying the stock in IB')
        contract = details.contract
        if not self.connected or generation != self.generation:
            raise ValueError('IB disconnected while loading the underlying.')
        underlying = self.subscribe(contract, '165', core=symbol if symbol in self.watch else False, background=not focus)
        quote = self.quote(symbol, details, underlying)
        try:
            expiry_classes = await self.expirations(contract, wait=not progressive)
        except DiscoveryDelay:
            if not progressive:
                raise
            expiry_classes = None
        if expiry_classes is None:
            return pending('Loading IB expirations')
        now = datetime.now(NY)
        dates = sorted(d for d in expiry_classes if datetime.combine(date.fromisoformat(d), time(16), NY) > now)
        if not dates:
            raise ValueError('IB returned no listed expirations for this symbol.')
        expiry = expiry or next((d for d in dates if (date.fromisoformat(d) - now.date()).days >= 25), dates[0])
        if expiry not in dates:
            raise ValueError('Expiration unavailable from IB.')
        trading_class, strikes_hint = expiry_classes[expiry]
        quote = self.quote(symbol, details, underlying)
        center = anchor or quote['spot']
        seed = min(strikes_hint, key=lambda k: abs(k-center)) if progressive and focus and start is None and center and strikes_hint else None
        contracts, stage = await self.contracts(contract, expiry, trading_class, wait=not progressive, seed=seed)
        if not contracts:
            return pending(stage)
        if generation != self.generation or not self.connected:
            raise ValueError('IB disconnected while loading contracts. Retrying is safe.')
        underlying = self.subscribe(contract, '165', core=symbol if symbol in self.watch else False, background=not focus)
        quote = self.quote(symbol, details, underlying)
        strikes = sorted(contracts)
        width = min(7 if scan else width, max(1, (self.max_lines - len(self.watch) - 1) // 2))
        center = anchor or quote['spot']
        start, window = strike_window(strikes, center, start, width)
        # Subscribe ATM first; render in strike/right order independently of IB send order.
        if scan and center:
            # Spread the scanner's small line budget across useful OTM levels, not
            # just the next six listed strikes on densely spaced chains (SPY, SPX ETFs).
            targets = (.88, .92, .96, 1, 1.04, 1.08, 1.12)
            window = {min(strikes, key=lambda strike: abs(strike - center * ratio))
                      for ratio in sorted(targets, key=lambda ratio: abs(ratio - 1))[:width]}
        nearest = sorted(window, key=lambda strike: abs(strike - (center or strikes[len(strikes) // 2])))
        picked = [c for k in nearest for c in contracts[k].values()]
        if focus:
            self.focus = {contract.conId, *(c.conId for c in picked)}
            self.focus_until = clock.monotonic() + 6
        rows = sorted((self.option(c, self.subscribe(c, '101,106', background=not focus), expiry) for c in picked),
                      key=lambda row: (row['strike'], row['right']))
        observed = max((r['observedAt'] or 0 for r in rows), default=0)
        types = sorted({r['dataType'] for r in rows if r['observedAt']})
        data_type = ' / '.join(types) or 'Awaiting IB ticks'
        return dict(symbol=symbol, dates=dates, expiry=expiry, spot=quote['spot'], spotTime=quote['observedAt'],
                    change=quote['changePct'], rows=rows, source='IBKR · ' + data_type, dataType=data_type,
                    asOf=iso(datetime.fromtimestamp(observed / 1000, timezone.utc)) if observed else None,
                    stale=bool(observed and data_type in ('Live', 'Delayed') and clock.time()*1000-observed > 30*60000),
                    permission=quote['permission'] or next((self.errors[c.conId] for c in picked if c.conId in self.errors), None),
                    start=start, totalStrikes=len(strikes) if not stage else None, windowSize=width,
                    partial=stage is not None, stage=stage)

    async def history(self, symbol, start, end):
        async def load():
            if not self.connected:
                raise ValueError('IB is disconnected. Connect Gateway or upload completed daily bars.')
            lo, hi = date.fromisoformat(start), date.fromisoformat(end)
            days = (hi - lo).days + 1
            if not 0 < days <= 365 * 20:
                raise ValueError('Select a history range of up to 20 years.')
            duration = f'{days} D' if days <= 365 else f'{math.ceil(days / 365)} Y'
            c = (await self.stock(symbol)).contract
            try:
                bars = await self.ib.reqHistoricalDataAsync(c, datetime.combine(hi, time(23, 59), NY), duration,
                                                            '1 day', 'TRADES', True, timeout=8)
            except Exception as error:
                if 'pacing' in str(error).lower():
                    raise PacingError('IB historical data pacing limit reached. Wait before retrying.') from error
                raise
            if not bars:
                raise ValueError('IB returned no daily bars. Check historical data permissions.')
            return [dict(date=str(b.date), open=number(b.open), high=number(b.high), low=number(b.low),
                         close=number(b.close), volume=number(b.volume)) for b in bars if lo <= b.date <= hi]
        return await self.history_cache.get((symbol, start, end), 900, load)

    async def fundamentals(self, symbol, cache_path, cached_only=False):
        # The Explorer cache is refreshed by VMI and may change while Trading is running.
        cached = await asyncio.to_thread(portal_fundamentals, cache_path, symbol) if cache_path else None
        if cached or cached_only:
            return cached or dict(source=None, data={}, message='No synced VMI fundamentals for this ticker.')
        async def load():
            # Older entitled socket sessions can still provide statements without VMI.
            if self.connected and clock.monotonic() >= self.fund_retry:
                try:
                    c = (await self.stock(symbol)).contract
                    xml = await asyncio.wait_for(self.ib.reqFundamentalDataAsync(c, 'ReportsFinStatements'), 2.5)
                    statements = parse_statements(xml) if xml else {}
                    if statements:
                        ratios = {}
                        try:
                            xml = await asyncio.wait_for(self.ib.reqFundamentalDataAsync(c, 'ReportSnapshot'), 2)
                            ratios = parse_ratios(xml) if xml else {}
                        except Exception:
                            pass  # Optional ratios never discard valid statements.
                        return dict(source='IBKR Gateway · LSEG', data=ratios, statements=statements)
                except (TimeoutError, asyncio.TimeoutError):
                    self.fund_retry = clock.monotonic() + 21600
                except Exception as error:
                    if '10358' in str(error) or 'not allowed' in str(error).lower():
                        self.fund_retry = clock.monotonic() + 21600
            return dict(source=None, data={}, message='No IB fundamentals available. New Gateway versions require a synced VMI Fundamentals Explorer cache.')
        result = await self.cache.get(('fundamentals', symbol), 60, load)
        return result


def parse_ratios(xml):
    return {r.get('FieldName'): val.strip() for r in ET.fromstring(xml).iter('Ratio')
            if r.get('FieldName') and (val := r.findtext('Value') or r.text) and val.strip()}



def parse_statements(xml):
    # VMI's ReportsFinStatements convention: scale statement amounts, not per-share figures.
    root = ET.fromstring(xml)
    labels = {m.get('coaItem'): (m.text or '').strip() for m in root.iter('mapItem')}
    unit = (root.findtext('.//UnitsConvertedTo') or root.findtext('.//Units') or 'M').strip()[:1].upper()
    scale = {'M': 1e6, 'K': 1e3, 'B': 1e9, 'U': 1}.get(unit, 1e6)
    out = {}
    for tag, period in (('AnnualPeriods', 'annual'), ('InterimPeriods', 'quarterly')):
        metrics = {}
        for fiscal in root.findall(f'.//{tag}/FiscalPeriod'):
            end = (fiscal.get('EndDate') or '')[:10]
            for item in fiscal.findall('Statement/lineItem'):
                code = item.get('coaCode')
                try:
                    value = float(item.text)
                except (TypeError, ValueError):
                    continue
                if code and end and math.isfinite(value):
                    label = labels.get(code) or code
                    per_share = code in {'SDBF', 'DDPS1'} or 'eps' in label.lower() or 'per share' in label.lower()
                    metrics.setdefault(label, {}).setdefault(end, value if per_share else value*scale)
        if metrics:
            out[period] = {key: [dict(end=end, value=value) for end, value in sorted(points.items())]
                           for key, points in metrics.items()}
    return out

def portal_fundamentals(path, symbol):
    try:
        uri = Path(path).resolve().as_uri() + '?mode=ro'
        with closing(sqlite3.connect(uri, uri=True, timeout=.25)) as db:
            rows = dict((k, (json.loads(v), ts)) for k, v, ts in db.execute(
                'SELECT k, v, ts FROM kv WHERE k IN (?, ?)', (f'ibportal:fund:v1:{symbol}', f'ibportal:est:v1:{symbol}')))
        if not rows:
            return None
        fund, fund_ts = rows.get(f'ibportal:fund:v1:{symbol}', ({}, None))
        est, est_ts = rows.get(f'ibportal:est:v1:{symbol}', ({}, None))
        return dict(source='IBKR Fundamentals Explorer · VMI cache', data={**fund.get('latest', {}), **fund.get('ttm', {})},
                    statements={k: fund[k] for k in ('annual', 'quarterly') if k in fund}, estimates=est,
                    statementsAsOf=iso(datetime.fromtimestamp(fund_ts, timezone.utc)) if fund_ts is not None else None,
                    asOf=iso(datetime.fromtimestamp(min(t for t in (fund_ts, est_ts) if t is not None), timezone.utc)))
    except (OSError, sqlite3.Error, ValueError, TypeError, AttributeError):
        return None


async def serve():
    ib = IB()
    ib.RaiseRequestErrors = True
    watch = os.environ['VERDANT_IB_WATCH'].split(',')
    gateway = Gateway(ib, watch, max(24, min(500, int(os.getenv('IB_MAX_LINES', '96')))),
                      int(os.getenv('IB_MARKET_DATA_TYPE', '3')))
    cache_path = os.getenv('IB_VMI_CACHE')
    port = int(os.getenv('IB_PORT') or '0')
    ports = (port,) if port else (7496, 7497, 4001, 4002)
    host = os.getenv('IB_HOST', '127.0.0.1')
    client_id = int(os.getenv('IB_CLIENT_ID', '71'))
    timeout = float(os.getenv('IB_CONNECT_TIMEOUT', '4'))
    if client_id < 1 or gateway.market_type not in DATA_TYPE or not 0 <= port <= 65535 or not 0 < timeout <= 30:
        raise ValueError('Check IB_PORT, IB_CLIENT_ID, IB_CONNECT_TIMEOUT and IB_MARKET_DATA_TYPE.')

    def send(payload):
        print(json.dumps(payload, allow_nan=False, separators=(',', ':')), flush=True)

    async def handle(message):
        request_id, route, q = message['id'], message['route'], message['params']
        symbol = q.get('symbol', 'SPY')
        status = 200
        try:
            if route == 'status':
                data = gateway.connection_status()
            elif route == 'retry':
                data = gateway.retry()
            elif not SYMBOL.fullmatch(symbol):
                raise ValueError('Invalid ticker symbol.')
            elif route == 'quotes':
                symbols = list(dict.fromkeys(q.get('symbols', '').split(',')))
                if len(symbols) > 24 or not all(SYMBOL.fullmatch(s) for s in symbols):
                    raise ValueError('Invalid quote symbols.')
                data = await gateway.quotes(symbols, q.get('cached') == '1')
            elif route == 'chain':
                data = await gateway.chain(symbol, expiry_day(q['expiry']) if 'expiry' in q else None,
                                           int(q['start']) if 'start' in q else None, q.get('focus') == '1',
                                           float(q['anchor']) if 'anchor' in q else None, q.get('scan') == '1', q.get('progressive') == '1',
                                           9 if q.get('width') == '9' else 21)
            elif route == 'history':
                data = await gateway.history(symbol, expiry_day(q['start']), expiry_day(q['end']))
            elif route == 'fundamentals':
                data = await gateway.fundamentals(symbol, cache_path, q.get('cached') == '1')
            else:
                status, data = 404, {'error': 'Not found.'}
        except PacingError as error:
            status, data = 429, {'error': str(error)}
        except (KeyError, ValueError) as error:
            status, data = 503, {'error': str(error)}
        except Exception:
            logging.exception('IB request failed')
            status, data = 503, {'error': 'IB could not complete this request. See the Trading window.'}
        try:
            send(dict(id=request_id, status=status, data=data))
        except (ValueError, TypeError):
            send(dict(id=request_id, status=503, data={'error': 'IB returned invalid quote data.'}))

    # Like VMI, IB runs on its own event loop independently of app login.
    # App traffic comes through process pipes, not a second HTTP server.
    watchdog = asyncio.create_task(gateway.run(host, ports, client_id, timeout))
    pending = set()
    send(dict(ready=True))
    try:
        while line := await asyncio.to_thread(sys.stdin.buffer.readline):
            task = asyncio.create_task(handle(json.loads(line)))
            pending.add(task)
            task.add_done_callback(pending.discard)
    finally:
        for task in (*pending, watchdog):
            task.cancel()
        await asyncio.gather(*pending, watchdog, return_exceptions=True)
        ib.disconnect()


if __name__ == '__main__':
    debug = os.getenv('VERDANT_IB_DEBUG') == '1'
    logging.basicConfig(level=logging.DEBUG if debug else logging.WARNING)
    logging.getLogger('ib_async').setLevel(logging.WARNING if debug else logging.CRITICAL)
    asyncio.run(serve())
