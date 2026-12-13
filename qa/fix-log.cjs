'use strict';
// node qa/fix-log.cjs [index.html] — synthetic points only, no DOM or network.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(process.argv[2] || path.join(__dirname,'..','index.html'),'utf8');
const parts=src.split('// ZIMAM-FIX-LOG-BEGIN');
assert.equal(parts.length,2);
const stop=parts[1].split('// ZIMAM-FIX-LOG-END');
assert.equal(stop.length,2);
const createFixLog=Function('"use strict";\n'+stop[0]+'\nreturn createFixLog;')();
const t=Date.UTC(2026,0,1,0,0,0);
const fix=(ms=0,fields={})=>({key:'QA',observedAt:new Date(t+ms).toISOString(),lat:26,lng:44,status:'unknown',...fields});
const empty={state:'none',fixMs:null,ageSec:null,fixes:0,trail:[],samePlace:false};
const seeded=()=>{
  const log=createFixLog();
  log.accept([fix()],t);
  return log;
};

test('A recent first point is not evidence of a second observation',()=>{
  const log=seeded();
  assert.deepEqual(log.get('QA',t+2000),{state:'first',fixMs:t,ageSec:2,fixes:1,
    trail:[{lat:26,lng:44,ms:t}],samePlace:false});
  assert.deepEqual(log.get('missing',t),empty);
});
test('Repeated responses do not rejuvenate device time, and late and stale thresholds use exact milliseconds',()=>{
  const log=seeded();
  for(const [delay,expected] of [[20,'repeat'],[90000,'repeat'],[90001,'late'],[900000,'late'],[900001,'stale']]){
    log.accept([fix()],t+delay);
    const item=log.get('QA',t+delay);
    assert.equal(item.state,expected);
    assert.equal(item.fixes,1);
    assert.equal(item.fixMs,t);
    assert.equal(item.ageSec,Math.floor(delay/1000));
    assert.equal(item.samePlace,false);
  }
});
test('Age grows without receiving any new snapshot',()=>{
  const log=seeded();
  assert.equal(log.get('QA',t+90001).state,'late');
  assert.equal(log.get('QA',t+900001).state,'stale');
});
test('Two distinct times at identical coordinates are valid and do not imply movement',()=>{
  const log=seeded();
  log.accept([fix(20000)],t+20100);
  const still=log.get('QA',t+21000);
  assert.equal(still.state,'new');
  assert.equal(still.samePlace,true);
  assert.equal(still.fixes,2);
  log.accept([fix(20000)],t+22000);
  const repeated=log.get('QA',t+22500);
  assert.equal(repeated.state,'repeat');
  assert.equal(repeated.samePlace,false);
  assert.equal(repeated.fixes,2);
  log.accept([fix(40000,{lng:44.003})],t+41000);
  const moved=log.get('QA',t+42000);
  assert.equal(moved.state,'new');
  assert.equal(moved.samePlace,false);
  assert.equal(moved.fixes,3);
  assert.equal(moved.trail.at(-1).lng,44.003);
});
test('Future at receipt stays quarantined when the client clock catches up',()=>{
  const log=seeded();
  log.accept([fix(10001)],t+10000);
  const future=log.get('QA',t+10000);
  assert.equal(future.state,'future');
  assert.equal(future.ageSec,-1);
  assert.equal(future.fixes,0);
  assert.deepEqual(future.trail,[]);
  assert.equal(log.get('QA',t+25000).state,'future');
  log.accept([fix(10001)],t+25000);
  assert.equal(log.get('QA',t+25000).state,'future');
  log.accept([fix(30000)],t+30000);
  assert.equal(log.get('QA',t+30000).state,'first');
  assert.equal(log.get('QA',t+29000).state,'future');
  assert.deepEqual(log.get('QA',t+29000).trail,[]);
});
test('An impossible displacement, crossing the antimeridian or long device gap breaks the trail',()=>{
  for(const [a,b] of [[fix(),fix(300001)],[fix(),fix(10000,{lat:29})],
    [fix(0,{lng:179.9999}),fix(60000,{lng:-179.9999})]]){
    const log=createFixLog();
    log.accept([a],t);
    log.accept([b],t+300001);
    const result=log.get('QA',t+300001);
    assert.equal(result.fixes,1);
    assert.equal(result.fixMs,Date.parse(b.observedAt));
    assert.equal(result.samePlace,false);
  }
  const log=seeded();
  log.accept([fix(300000)],t+300000);
  assert.equal(log.get('QA',t+300000).fixes,2);
});
test('Missing, ambiguous, out-of-range, conflicting or invalid input evicts the affected point',()=>{
  for(const fields of [{lat:0,lng:0},{lat:91},{lng:-181},{lat:NaN},{lat:'26'},{lng:null},{lat:undefined},
    {lng:Infinity},{status:'conflict'},{observedAt:'2026-02-30T10:00:00.000Z'},{observedAt:'2026-01-01T00:00:00'},
    {observedAt:'invalid'},{key:''}]){
    const log=seeded();
    log.accept([fix(10000,fields)],t+10000);
    assert.deepEqual(log.get('QA',t+10000),empty);
    log.accept([fix(20000)],t+20000);
    assert.equal(log.get('QA',t+20000).state,'first');
  }
});
test('No point survives a contradictory timestamp, older update or duplicate key',()=>{
  for(const rows of [[fix(0,{lat:26.1})],[fix(-1)],[fix(20000),fix(20000)],[fix(),fix(1000),fix(2000)]]){
    const log=seeded();
    log.accept(rows,t+30000);
    assert.deepEqual(log.get('QA',t+30000),empty);
  }
});
test('Independence per key, absent plate, empty snapshot and explicit disconnect',()=>{
  const log=seeded();
  const other=fix(10000,{key:'QB',lat:24});
  log.accept([fix(),other],t+11000);
  assert.equal(log.get('QB',t+12000).state,'first');
  assert.equal(log.get('QA',t+12000).state,'repeat');
  log.accept([fix(20000,{key:'QB',lat:24})],t+21000);
  assert.deepEqual(log.get('QA',t+21000),empty);
  assert.equal(log.get('QB',t+21000).state,'new');
  log.clear();
  assert.deepEqual(log.get('QB',t+22000),empty);
  log.accept([fix()],t+23000);
  log.accept([],t+24000);
  assert.deepEqual(log.get('QA',t+24000),empty);
});
test('Bounded history retains measured samples only and never exposes a writable reference',()=>{
  const log=seeded();
  for(let n=1;n<50;n++){
    const observed=fix(1000*n,{lat:26+.00001*n,extra:'ignored'});
    log.accept([observed],t+1000*n);
    observed.lat=35;
  }
  const out=log.get('QA',t+50000);
  assert.equal(out.fixes,12);
  assert.equal(out.trail.length,12);
  assert.deepEqual(out.trail[0],{lat:26+.00001*38,lng:44,ms:t+38000});
  out.trail[0].lat=0;
  out.trail.pop();
  const fresh=log.get('QA',t+50000);
  assert.equal(fresh.fixes,12);
  assert.equal(fresh.trail[0].lat,26+.00001*38);
  assert.equal(fresh.trail.at(-1).ms,t+49000);
});
test('Invalid envelopes and clocks fail closed',()=>{
  for(const [rows,time] of [[null,t],[[fix()],NaN],[Array(1001).fill(fix()),t]]){
    const log=seeded();
    assert.deepEqual(log.get('QA',NaN),empty);
    log.accept(rows,time);
    assert.deepEqual(log.get('QA',t),empty);
  }
});
