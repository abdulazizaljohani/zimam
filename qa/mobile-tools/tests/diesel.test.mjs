import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimate,example,baseline} from '../../../tools/diesel/model.mjs';
const run=overrides=>estimate({...example,...overrides});
test('training median vs excess beyond observed upper bound',()=>{
  const r=run();assert.equal(r.rates.actual,68000n);assert.equal(r.rates.expected,45000n);assert.equal(r.delta,23000n);
  assert.equal(r.high,47000n);assert.equal(r.excess,21000n);assert.equal(r.deltaCost,4117n);assert.equal(r.cost,3759n);
  assert.equal(r.baseline.l.mad,1000n);
});
test('observations determine prediction, independent of order and measurement',()=>{
  assert.equal(run({loadedRates:'42،41،43',litres:41}).expected,42000n);
  assert.equal(run({loadedRates:'55 53 54',litres:100}).expected,54000n);
  assert.equal(baseline('1.1 1.2 1.3 1.4','').mid,1250n);
  assert.equal(run({loadedRates:'٤٧ ٤٣ ٤٦ ٤٤ ٤٥'}).expected,45000n);
});
test('loaded, empty, load interpolation, road and idle treated separately',()=>{
  assert.equal(run({empty:'100',laden:'100',tons:'١٢٫٥',idle:30,idleRate:'٣'}).expected,67500n);
  assert.equal(run({empty:100,laden:0,tons:0,loadedRates:'',reference:''}).expected,29000n);
  assert.equal(run({road:'steep',baseRoad:'steep',loadedRates:'50 54 56'}).expected,54000n);
  assert.throws(()=>run({road:'steep'}),/الطريق/);assert.throws(()=>run({tons:26}),/الحمولة/);
  assert.throws(()=>run({idle:5,idleRate:''}),/معدل التوقف/);
});
test('purchase receipts require inventory or affirmative same-level check',()=>{
  assert.throws(()=>run({method:'stock'}),/التعبئة/);
  assert.throws(()=>run({method:'full'}),/وحدها/);
  assert.equal(run({method:'full',sameLevel:true}).actual,68000n);
  assert.equal(run({method:'stock',sameLevel:true,start:90,litres:20,end:42}).actual,68000n);
  assert.equal(run({method:'stock',sameLevel:true,start:90,litres:0,end:22}).actual,68000n);
  assert.throws(()=>run({method:'stock',sameLevel:true,start:30,litres:2,end:42}));
});
test('absence, invalid or zero distance cannot generate fuel facts',()=>{
  for(const change of [{empty:''},{laden:''},{laden:0},{vehicle:''},{litres:0},{litres:'0.1x'},{price:'1.799'},{emptyRates:'0 0 0'},{loadedRates:'44 42'},{loadedRates:'16 18 20'}])assert.throws(()=>run(change));
  assert.equal(run({price:''}).cost,null);assert.equal(run({price:''}).deltaCost,null);
});
test('uncertainty prevents a confident excess',()=>{
  assert.equal(run({litres:48,margin:1}).state,'inside');
  assert.equal(run({litres:48,margin:'0.75'}).excess,250n);
  assert.equal(run({litres:42}).state,'below');
  assert.equal(run({margin:''}).state,'uncertain');
  assert.equal(run({loadedRates:'45 45 45'}).state,'flatSample');
  assert.equal(run({loadedRates:'45 45 45'}).cost,null);
});
