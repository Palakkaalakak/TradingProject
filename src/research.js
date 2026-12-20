import {normalizedBars,optionScan,priceScan,scanStart} from '../public/research.js';
import {MAX_SYMBOLS,profiles,priceProfiles,scanSetups,scanContext,scanFundamentals} from '../public/setups.js';

export function installResearch(app,{query,json,ok,fail,uid,validSymbol,validDate,dayNY,market}){
 const timestamp=()=>new Date().toISOString();
 const unique=(error)=>/UNIQUE constraint failed/i.test(error.message);
 async function portfolio(c,id){
  if(id==null||id==='')return null;
  const row=typeof id==='string'&&await query(c,"SELECT id FROM collections WHERE id=? AND account=? AND kind='portfolio'",id,uid(c)).first();
  if(!row)throw fail('Portfolio not found.',404);
  return row.id;
 }
 app.get('/api/work/collections',async c=>{
  const {results}=await query(c,'SELECT id,kind,name,symbols,scan_profiles FROM collections WHERE account=? ORDER BY kind,name',uid(c)).all();
  return c.json({collections:results.map(({scan_profiles,...r})=>({...r,symbols:JSON.parse(r.symbols),profiles:JSON.parse(scan_profiles)}))});
 });
 async function writeCollection(c,id){
  const b=await json(c),name=typeof b.name==='string'?b.name.trim():'', account=uid(c);
  const current=id&&await query(c,'SELECT kind,scan_profiles FROM collections WHERE id=? AND account=?',id,account).first();
  if(id&&!current)throw fail('Collection not found.',404);
  const kind=current?.kind??b.kind;
  ok(name&&name.length<=64&&['portfolio','watchlist'].includes(kind),'Enter a name of up to 64 characters.');
  const symbols=kind==='portfolio'?[]:b.symbols;
  ok(Array.isArray(symbols)&&symbols.length<=MAX_SYMBOLS&&symbols.every(validSymbol),`Enter up to ${MAX_SYMBOLS} valid symbols.`);
  const tags=kind==='watchlist'?(b.profiles??JSON.parse(current?.scan_profiles??'[]')):[];
  ok(Array.isArray(tags)&&tags.length<=profiles.length&&tags.every(tag=>profiles.some(p=>p.id===tag)),'Choose supported strategy profiles.');
  const encoded=JSON.stringify([...new Set(symbols)]), selected=JSON.stringify([...new Set(tags)]), result=id??crypto.randomUUID();
  try{
   if(id)await query(c,'UPDATE collections SET name=?,symbols=?,scan_profiles=? WHERE id=? AND account=?',name,encoded,selected,id,account).run();
   else await query(c,'INSERT INTO collections(id,account,kind,name,symbols,scan_profiles) VALUES (?,?,?,?,?,?)',result,account,kind,name,encoded,selected).run();
  }catch(error){if(unique(error))throw fail('A collection already has this name.',409);throw error;}
  return c.json({id:result},id?200:201);
 }
 app.post('/api/work/collections',c=>writeCollection(c,null));
 app.put('/api/work/collections/:id',c=>writeCollection(c,c.req.param('id')));
 app.delete('/api/work/collections/:id',async c=>{
  const r=await query(c,"DELETE FROM collections WHERE id=? AND account=? AND kind='watchlist'",c.req.param('id'),uid(c)).run();
  if(!r.meta.changes)throw fail('Watchlist not found.',404);
  return c.json({ok:true});
 });
 app.put('/api/work/trades/:id/portfolio',async c=>{
  const b=await json(c), value=await portfolio(c,b.portfolio);
  const r=await query(c,'UPDATE trades SET portfolio=? WHERE id=? AND account=?',value,c.req.param('id'),uid(c)).run();
  if(!r.meta.changes)throw fail('Trade not found.',404);
  return c.json({ok:true});
 });
 async function archive(c,chain){
  if(chain.stale||!chain.asOf||!(chain.spot>0)||(!chain.priced&&chain.source!=='Simulated'))throw fail('There are no current priced contracts to capture.',409);
  const {rows,symbol,expiry,source,asOf,spot,spotTime,change}=chain;
  const captured=timestamp(), bucket=new Date(Math.floor(Date.parse(asOf)/300000)*300000).toISOString(), id=crypto.randomUUID(), account=uid(c);
  const identity=[account,symbol,expiry,source,bucket];
  const existing=()=>query(c,'SELECT id FROM chain_snapshots WHERE account=? AND symbol=? AND expiry=? AND source=? AND bucket=?',...identity).first();
  const prior=await existing();if(prior)return {id:prior.id,duplicate:true};
  const details=JSON.stringify({spotTime:spotTime??null,change:change??null,contracts:rows.length,strikeStart:chain.start??null,totalStrikes:chain.totalStrikes??null,schema:1});
  const batch=[query(c,'INSERT INTO chain_snapshots(id,account,symbol,expiry,source,bucket,as_of,captured,spot,details) VALUES (?,?,?,?,?,?,?,?,?,?)',id,...identity,asOf,captured,spot,details)];
  // Smaller rows avoid the per-value D1 limit without dropping quoted strikes.
  for(let i=0;i<rows.length;i+=125)batch.push(query(c,'INSERT INTO snapshot_chunks VALUES (?,?,?)',id,i/125,JSON.stringify(rows.slice(i,i+125))));
  try{await c.env.DB.batch(batch);}catch(error){if(unique(error)){const other=await existing();if(other)return {id:other.id,duplicate:true};}throw error;}
  return {id,duplicate:false};
 }
 app.get('/api/work/snapshots',async c=>{
  const symbol=c.req.query('symbol')||'',before=c.req.query('before')||'9999',cursor=c.req.query('cursor')||'~';
  ok(!symbol||validSymbol(symbol),'Invalid symbol.');
  ok(before.length<=32&&cursor.length<=36,'Invalid snapshot cursor.');
  const {results}=await query(c,`SELECT id,symbol,expiry,source,as_of,captured,spot,details FROM chain_snapshots
    WHERE account=? AND (?='' OR symbol=?) AND (captured<? OR (captured=? AND id<?)) ORDER BY captured DESC,id DESC LIMIT 51`,uid(c),symbol,symbol,before,before,cursor).all();
  const snapshots=results.slice(0,50).map(({details,...r})=>({...r,...JSON.parse(details)}));
  return c.json({snapshots,more:results.length>50});
 });
 app.get('/api/work/snapshots/:id',async c=>{
  const row=await query(c,'SELECT * FROM chain_snapshots WHERE id=? AND account=?',c.req.param('id'),uid(c)).first();
  if(!row)throw fail('Snapshot not found.',404);
  const {results}=await query(c,'SELECT rows FROM snapshot_chunks WHERE snapshot=? ORDER BY part',row.id).all();
  const {account,bucket,details,...metadata}=row;
  return c.json({snapshot:{...metadata,...JSON.parse(details),rows:results.flatMap(r=>JSON.parse(r.rows))}});
 });
 app.post('/api/work/snapshots',async c=>{
  const b=await json(c);ok(validSymbol(b.symbol)&&validDate(b.expiry)&&['auto','demo'].includes(b.mode)&&(b.start==null||Number.isInteger(b.start)&&b.start>=0&&b.start<=99999)&&(b.width==null||[9,21].includes(b.width)),'Choose a symbol, expiration and feed.');
  let chain;try{chain=await market.chain(c.env,b.symbol,b.expiry,{demo:b.mode==='demo',start:b.start,width:b.width});}catch(error){throw fail(error.message,503);}
  return c.json(await archive(c,chain),201);
 });
 // Share benchmark history across a paced batch without issuing one brokerage call per ticker.
 const benchmarkByEnv=new WeakMap();
 function benchmark(env,day){
  const previous=benchmarkByEnv.get(env);
  if(previous?.day===day&&Date.now()<previous.until)return previous.value;
  const next={day,until:Date.now()+300000};
  next.value=market.history(env,'SPY',scanStart(day),day).then(rows=>normalizedBars(rows,day)).catch(()=>{
   next.until=Date.now()+30000;return [];
  });
  benchmarkByEnv.set(env,next);return next.value;
 }
 app.post('/api/work/scan',async c=>{
  const b=await json(c);
  ok(validSymbol(b.symbol)&&['price','options','both'].includes(b.kind)&&(!b.expiry||validDate(b.expiry)),'Choose a valid symbol, screen and expiration.');
  ok(b.bars==null||Array.isArray(b.bars)&&b.bars.length<=500,'Supply up to 500 daily bars.');
  const ids=b.profiles??priceProfiles.map(p=>p.id), filter=b.filter??'focused', lookback=b.lookback??1;
  ok(Array.isArray(ids)&&ids.length<=priceProfiles.length&&ids.every(id=>priceProfiles.some(p=>p.id===id))&&['focused','broad'].includes(filter)&&[1,3,5,10].includes(lookback),'Invalid scanner filters.');
  ok([b.benchmark,b.fundamentals].every(v=>v==null||typeof v==='boolean'),'Invalid context selection.');
  const result={symbol:b.symbol};
  await Promise.all([
   b.kind!=='options'&&(async()=>{
    try{
     const day=dayNY(), records=b.bars??await (b.benchmark&&b.symbol==='SPY'?benchmark(c.env,day):market.history(c.env,b.symbol,scanStart(day),day)), bars=normalizedBars(records,day);
     if(bars.length<2)throw Error('At least two completed weekday bars are required.');
     const asOf=bars.at(-1).date;
     const index=b.benchmark&&!b.bars?(b.symbol==='SPY'?bars:await benchmark(c.env,day)):[];
     result.price={context:scanContext(bars,index),source:b.bars?'User-supplied bars':'IBKR daily bars',asOf,stale:!b.bars&&Date.parse(day)-Date.parse(asOf)>5*86400000,hits:priceScan(bars),...scanSetups(bars,{ids,mode:filter,lookback}),bars:bars.slice(-50)};
    }catch(error){result.price={error:error.message,retryable:error.providerStatus===429||error.providerStatus>=500,throttled:error.providerStatus===429};}
   })(),
   b.kind!=='options'&&b.fundamentals&&(async()=>{
    try{result.fundamentals=scanFundamentals(await market.fundamentals(c.env,b.symbol,true));}
    catch(error){result.fundamentals={error:error.message};}
   })(),
   b.kind!=='price'&&(async()=>{
    try{
     const chain=await market.scanChain(c.env,b.symbol,b.expiry,b.mode==='demo');
     result.options={expiry:chain.expiry,asOf:chain.asOf,source:chain.source,spot:chain.spot,stale:Boolean(chain.stale),...optionScan(chain)};
    }catch(error){result.options={error:error.message,retryable:error.providerStatus===429||error.providerStatus>=500,throttled:error.providerStatus===429};}
   })()
  ]);
  return c.json(result);
 });
 return {portfolio,archive};
}
