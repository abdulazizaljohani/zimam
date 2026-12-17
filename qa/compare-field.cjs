'use strict';
// Node qa/compare-field.cjs /private/before/matrix.json /private/after/matrix.json
const fs=require('node:fs');
const assert=require('node:assert/strict');
const [before,after]=process.argv.slice(2,4).map(f=>JSON.parse(fs.readFileSync(f,'utf8')));
const counts=rows=>Object.fromEntries(['PASS','FAIL','BLOCKED'].map(v=>[v,rows.filter(r=>r.status===v).length]));
const schema=run=>run.rows.map(({id,suite,title,mode})=>({id,suite,title,mode}));
assert.equal(before.runnerHash,after.runnerHash,'Mismatched test code');
assert.equal(before.entry,after.entry,'Mismatched entry points');
assert.equal(before.browser,after.browser,'Mismatched Chromium');
assert.equal(before.node,after.node,'Mismatched Node');
const base=schema(before),target=schema(after);
assert.equal(base.length,target.length,'An incomplete or different run cannot be compared');
for(let i=0;i<base.length;i++)assert.deepEqual(base[i],target[i],'Different checks at index '+i);
const activity=r=>/^A\d{3}$/.test(r.id);
const claims=r=>r.mode==='report-claim';
for(const report of [before,after]){
  const rows=report.rows;
  assert(report.runnerHash&&report.browser&&report.finished);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert(!rows.some(r=>r.id.startsWith('SETUP-')),'Incomplete suite');
  assert.deepEqual(counts(rows),report.totals);
  assert(rows.every(r=>['PASS','FAIL','BLOCKED'].includes(r.status)));
  assert.equal(rows.filter(activity).length,100);
  assert(rows.every(r=>(r.mode==='field')===(r.status==='BLOCKED')));
}
const summary=(group=()=>true)=>({before:counts(before.rows.filter(group)),after:counts(after.rows.filter(group))});
const changes=(from,to)=>after.rows.flatMap((r,i)=>r.status===to&&before.rows[i].status===from?[r.id]:[]);
const result={
  runnerHash:after.runnerHash,entry:after.entry,browser:after.browser,
  revisions:[before.revision,after.revision],sha256:[before.sha256,after.sha256],
  count:after.rows.length,all:summary(),activityScope:summary(activity),
  suites:Object.fromEntries([...new Set(after.rows.map(r=>r.suite))].sort().map(k=>[k,summary(r=>r.suite===k)])),
  local:summary(r=>!claims(r)&&r.mode!=='field'),reportedClaims:summary(claims),
  improved:changes('FAIL','PASS'),regressed:changes('PASS','FAIL'),
  failing:after.rows.filter(r=>r.status==='FAIL').map(r=>r.id),
  field:after.rows.filter(r=>r.status==='BLOCKED').map(r=>r.id)
};
console.log(JSON.stringify(result,null,2));
if(result.failing.length)process.exitCode=1;
