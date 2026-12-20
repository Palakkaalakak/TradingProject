"""Deterministic bridge tests; no IB credentials or network required."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import runpy
import sqlite3
import struct
from tempfile import TemporaryDirectory
from types import SimpleNamespace as NS
import unittest

from ib_async import IB, Option, Stock

bridge = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools' / 'ib-gateway.py'))
Gateway = bridge['Gateway']


class MockIB(IB):
    def __init__(self):
        super().__init__()
        self.requests = []
        self.streamed = []
        self.cancelled = []
        self.expiry = (date.today() + timedelta(days=30)).strftime('%Y%m%d')

    async def reqContractDetailsAsync(self, contract):
        self.requests.append(contract.secType)
        await asyncio.sleep(0)
        if contract.secType == 'STK':
            return [NS(contract=Stock(contract.symbol, 'SMART', 'USD', conId=1), longName='Test equity')]
        return [NS(contract=Option(contract.symbol, self.expiry, strike, right, 'SMART', multiplier='100',
                                   conId=1000 + strike*2 + offset)) for strike in range(70, 131)
                for offset, right in enumerate(('C', 'P'))]

    async def reqSecDefOptParamsAsync(self, symbol, exchange, security_type, con_id):
        self.requests.append('expirations')
        return [NS(exchange='SMART', tradingClass=symbol, multiplier='100', expirations=[self.expiry])]

    def reqMktData(self, contract, *args):
        self.streamed.append(contract.conId)
        t = self.wrapper.startTicker(len(self.streamed), contract, 'mktData')
        if contract.secType == 'STK':
            t.last = 101
        return t

    def cancelMktData(self, contract):
        self.cancelled.append(contract.conId)
        self.wrapper.endTicker(self.ticker(contract), 'mktData')


class StreamingTest(unittest.IsolatedAsyncioTestCase):
    async def test_warm_chain_reads_new_ticks_without_contract_queries_or_resubscription(self):
        ib = MockIB()
        gateway = Gateway(ib, ['SPY'])
        gateway.connected = True
        a, b = await asyncio.gather(*(gateway.chain('SPY', None, None, True) for _ in range(2)))
        self.assertEqual(a, b)
        self.assertEqual(ib.requests, ['STK', 'expirations', 'OPT'])
        self.assertEqual(len(ib.streamed), 43)
        self.assertEqual(a['totalStrikes'], 61)
        self.assertEqual(a['spot'], 101)
        self.assertTrue(all(row['bid'] is None for row in a['rows']))
        ticker = gateway.lines[1203]
        ticker.bid, ticker.ask, ticker.marketDataType = 1, 1.1, 3
        ticker.modelGreeks = NS(impliedVol=.2, delta=-.4, gamma=.05, theta=-.07, vega=.2)
        ticker.time = datetime.now(timezone.utc)
        c = await gateway.chain('SPY', a['expiry'], None, True)
        row = next(r for r in c['rows'] if r['id'] == '1203')
        self.assertEqual((row['bid'], row['delta'], row['theta']), (1, -.4, -.07))
        self.assertEqual(c['dataType'], 'Delayed')
        self.assertEqual((len(ib.requests), len(ib.streamed)), (3, 43))
        gateway.drop()
        with self.assertRaisesRegex(ValueError, 'disconnected'):
            await gateway.chain('SPY', a['expiry'], None, True)

    async def test_narrow_chain_subscribes_only_visible_rows_and_reuses_them_when_widened(self):
        ib = MockIB()
        gateway = Gateway(ib, ['SPY'])
        gateway.connected = True
        narrow = await gateway.chain('SPY', None, None, True, width=9)
        self.assertEqual((narrow['windowSize'], len(narrow['rows']), len(ib.streamed)), (9, 18, 19))
        wide = await gateway.chain('SPY', narrow['expiry'], None, True, width=21)
        self.assertEqual((len(wide['rows']), len(ib.streamed), ib.requests.count('OPT')), (42, 43, 1))

    async def test_strike_paging_stays_within_line_budget_and_releases_old_tickers(self):
        ib = MockIB()
        gateway = Gateway(ib, ['SPY'], max_lines=45)
        gateway.connected = True
        a = await gateway.chain('SPY', None, 0, True)
        b = await gateway.chain('SPY', a['expiry'], 200, True)
        self.assertEqual(b['start'], b['totalStrikes'] - b['windowSize'])
        self.assertLessEqual(len(gateway.lines), 45)
        self.assertLessEqual(len(ib.wrapper.tickers), 45)
        self.assertLessEqual(len(ib.wrapper.reqId2Ticker), 45)
        self.assertNotIn(1, ib.cancelled)
        self.assertEqual(ib.requests.count('OPT'), 1)

    async def test_real_ib_async_handshake_uses_typed_startup_flags(self):
        def frame(*fields):
            data = ('\0'.join(map(str, fields)) + '\0').encode()
            return struct.pack('!I', len(data)) + data

        active = set()
        market_type = asyncio.Event()

        async def accept(reader, writer):
            active.add(writer)
            try:
                if await reader.readexactly(4) != b'API\0':
                    return
                size, = struct.unpack('!I', await reader.readexactly(4))
                await reader.readexactly(size)
                writer.write(frame(178, '20261215 12:00:00 EST'))
                while True:
                    size, = struct.unpack('!I', await reader.readexactly(4))
                    msg = (await reader.readexactly(size)).split(b'\0')
                    if msg[0] == b'71':
                        writer.write(frame(9, 1, 1000) + frame(15, 1, 'DU999999'))
                    elif msg[0] == b'61':
                        writer.write(frame(62, 1))
                    elif msg[0] == b'59':
                        market_type.set()
                    elif msg[0] == b'9':
                        writer.write(frame(52, 1, msg[2].decode()))
                    await writer.drain()
            except (asyncio.IncompleteReadError, ConnectionError):
                pass
            finally:
                active.discard(writer)
                writer.close()

        server = await asyncio.start_server(accept, '127.0.0.1', 0)
        port = server.sockets[0].getsockname()[1]
        ib = IB()
        gateway = Gateway(ib, [])
        task = asyncio.create_task(gateway.run('127.0.0.1', (port,), 71, timeout=1))
        try:
            await asyncio.wait_for(market_type.wait(), 2)
            self.assertTrue(gateway.connection_status()['connected'])
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            ib.disconnect()
            for writer in list(active):
                writer.close()
            server.close()
            await server.wait_closed()

    async def test_slow_catalog_returns_verified_liquid_pair_before_completion(self):
        class SlowIB(MockIB):
            def __init__(self):
                super().__init__()
                self.release = asyncio.Event()
                self.release_put = asyncio.Event()
                self.bulk = 0
                self.exact = []

            async def reqSecDefOptParamsAsync(self, *args):
                result = await super().reqSecDefOptParamsAsync(*args)
                result[0].strikes = list(range(70, 131))
                return result

            async def reqContractDetailsAsync(self, contract):
                results = await super().reqContractDetailsAsync(contract)
                if contract.secType != 'OPT':
                    return results
                if contract.strike:
                    self.exact.append((contract.strike, contract.right))
                    if contract.right == 'P':
                        await self.release_put.wait()
                    return [item for item in results if (item.contract.strike, item.contract.right) ==
                            (contract.strike, contract.right)]
                self.bulk += 1
                await self.release.wait()
                return results

            def reqMktData(self, contract, *args):
                ticker = super().reqMktData(contract, *args)
                if contract.secType == 'OPT':
                    ticker.bid, ticker.ask = 1, 1.2
                    ticker.time = datetime.now(timezone.utc)
                return ticker

        ib = SlowIB()
        gateway = Gateway(ib, ['SPY'])
        gateway.connected = True
        loop = asyncio.get_running_loop()
        start = loop.time()
        try:
            initial = await asyncio.wait_for(gateway.chain('SPY', None, None, True, progressive=True), 1)
            self.assertEqual(initial['spot'], 101)
            self.assertTrue(initial['partial'])
            self.assertEqual([(r['right'], r['bid']) for r in initial['rows']], [('C', 1)])
            self.assertLess(loop.time()-start, .6)
            ib.release_put.set()
            partial = await asyncio.wait_for(gateway.chain('SPY', initial['expiry'], None, True, progressive=True), 1)
            self.assertTrue(partial['partial'])
            self.assertIsNone(partial['totalStrikes'])
            self.assertEqual([(r['strike'], r['right'], r['bid']) for r in partial['rows']], [(101, 'C', 1), (101, 'P', 1)])
            print(f'  Delayed-catalog fixture: first priced pair in {loop.time()-start:.3f}s while full catalog is blocked')
            await gateway.chain('SPY', initial['expiry'], None, True, progressive=True)
            self.assertEqual(ib.bulk, 1)
            self.assertEqual(ib.exact, [(101, 'C'), (101, 'P')])
        finally:
            ib.release_put.set()
            ib.release.set()
        complete = await gateway.chain('SPY', initial['expiry'], None, True)
        self.assertFalse(complete['partial'])
        self.assertEqual(complete['totalStrikes'], 61)
        self.assertEqual(len(gateway.lines), 43)

    async def test_retry_wakes_socket_probe_without_restarting_bridge(self):
        class LateGateway(MockIB):
            ready = False
            attempts = 0

            def isConnected(self):
                return self.ready and self.attempts >= 2

            async def connectAsync(self, host, port, **kwargs):
                self.attempts += 1
                if not self.ready:
                    raise ConnectionRefusedError()

            def reqMarketDataType(self, mode):
                pass

        ib = LateGateway()
        gateway = Gateway(ib, [])
        task = asyncio.create_task(gateway.run('127.0.0.1', [4002], 71))
        try:
            await asyncio.sleep(.02)
            self.assertIn('4002', gateway.connection_status()['detail'])
            self.assertEqual(ib.attempts, 1)
            ib.ready = True
            self.assertEqual(gateway.retry()['status'], 'Connecting')
            await asyncio.sleep(.05)
            self.assertTrue(gateway.connection_status()['connected'])
            self.assertEqual(ib.attempts, 2)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task

    async def test_vmi_fallback_and_gateway_statements(self):
        with TemporaryDirectory(dir='.wrangler') as tmp:
            path = Path(tmp) / 'cache.sqlite'
            with sqlite3.connect(path) as db:
                db.execute('CREATE TABLE kv(k,v,ts)')
                db.execute('INSERT INTO kv VALUES(?,?,?)', ('ibportal:fund:v1:ABC', '{"ttm":{"revenue":40}}', 100))
                db.execute('INSERT INTO kv VALUES(?,?,?)', ('ibportal:est:v1:ABC', '{"eps_ltg":0.1}', 200))
            gateway = Gateway(MockIB(), [])
            result = await gateway.fundamentals('ABC', path)
            self.assertEqual(result['data']['revenue'], 40)
            self.assertEqual(result['estimates']['eps_ltg'], .1)
            self.assertEqual(result['asOf'], '1970-01-01T00:01:40.000+00:00')
            self.assertEqual(result['statementsAsOf'], result['asOf'])
            with sqlite3.connect(path) as db:
                db.execute('UPDATE kv SET ts=? WHERE k=?', (300, 'ibportal:fund:v1:ABC'))
            updated = await gateway.fundamentals('ABC', path, cached_only=True)
            self.assertEqual(updated['statementsAsOf'], '1970-01-01T00:05:00.000+00:00')
            self.assertIsNone((await gateway.fundamentals('UNKNOWN', path, cached_only=True))['source'])
        xml = '''<root><Units>M</Units><AnnualPeriods><FiscalPeriod EndDate="2025-12-31">
          <Statement><lineItem coaCode="RTLR">50</lineItem><lineItem coaCode="SDBF">4.2</lineItem></Statement>
          </FiscalPeriod></AnnualPeriods></root>'''
        statements = bridge['parse_statements'](xml)['annual']
        self.assertEqual(statements['RTLR'][0]['value'], 50_000_000)
        self.assertEqual(statements['SDBF'][0]['value'], 4.2)


if __name__ == '__main__':
    unittest.main()
