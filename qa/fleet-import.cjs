'use strict';
// Run: node qa/fleet-import.cjs [index.html]. Only local synthetic File instances.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { File } = require('node:buffer');
const src = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const start = src.indexOf('// ZIMAM-FLEET-IMPORT-BEGIN'), end = src.indexOf('// ZIMAM-FLEET-IMPORT-END');
assert(start > -1 && end > start);
const context = vm.createContext({ TextDecoder });
const read = vm.runInContext(src.slice(start, end) + '\nzimamReadFleetFile', context);
const file = (body, ext='csv') => new File([body], 'example.'+ext);
const row = {plate:'تجريبي ٠٠١', observedAt:'2025-01-03T11:30:00+03:00'};
const json = data => file(JSON.stringify(data), 'JSON');
const run = async (value, companyId) => JSON.parse(JSON.stringify(await read(value, companyId)));
const reject = (badFile, companyId, code) => assert.rejects(
  read(badFile, companyId),
  e => /[\u0600-\u06ff]/.test(e.message) && !e.message.includes('PRIVATE_NOTE') && (!code || code.test(e.message))
);
async function main() {
  const template = fs.readFileSync(path.join(__dirname, 'fleet-template.csv'));
  const sample = await run(file(template));
  assert.equal(sample.length, 3);
  assert.deepEqual(sample[0], {plate:'تجريبي 001',observedAt:'2025-01-03T07:30:00.000Z',speedKph:75,distanceKm:129.4,odometerKm:12000,
    engineOn:true,engineHrs:3,idleHrs:0.3,compressorHrs:0,isLoaded:true,fuelLiters:215,tankCapacityLiters:400,
    consumedLiters:49.2,stationaryDropLiters:0});
  assert.equal(sample[1].isLoaded,false);
  assert.equal(sample[2].engineOn,false);
  assert.equal(sample[2].distanceKm,0);
  assert(!('consumedLiters' in sample[2]) && !('fuelLiters' in sample[2]) && !('isLoaded' in sample[2]));
  const ar = 'اللوحة،التاريخ،الوقت،المسافة كم،ساعات الخمول،استهلاك الوقود لتر\r\nأ ب ج ۰۰۷،٢٠٢٤/٠٢/٢٩،٠٠:٠١،١٬٣٠٠٫٢٥،٠،٥٤';
  assert.deepEqual(await run(file(ar)),[{plate:'أ ب ج 007',observedAt:'2024-02-28T21:01:00.000Z',distanceKm:1300.25,idleHrs:0,consumedLiters:54}]);
  const quoted = 'sep=;\r\nPlate No;timestamp;odometer_km;notes\r\n"A-١";2025-01-01T00:00:00Z;"1,999.5";"n;\n""a"""\n';
  assert.deepEqual(await run(file(quoted)),[{plate:'A-1',observedAt:'2025-01-01T00:00:00.000Z',odometerKm:1999.5}]);
  const tab = 'plate_number\tdate\ttime\tlat\tlon\tengine_on\tisLoaded\n007\t2025-01-01\t00:01:13\t0\t-40.5\t0\t1\n';
  assert.deepEqual(await run(file(tab,'tsv')),[{plate:'007',observedAt:'2024-12-31T21:01:13.000Z',lat:0,lng:-40.5,engineOn:false,isLoaded:true}]);
  const normalized = {plate:'تجريبي 001',observedAt:'2025-01-03T08:30:00.000Z'};
  for (const body of [row,[row],{vehicles:[row]},{data:{items:[row]}},{objects:{a:row}},{a:row}]) {
    assert.deepEqual(await run(json(body)),[normalized]);
  }
  const strict = {companyId:'org',vehicles:[{...row,engineOn:false,consumedLiters:0,driver:'PRIVATE_NOTE',fuel:99,unknown:'ignored',tenant_id:'org'}]};
  assert.deepEqual(await run(json(strict),'org'),[{...normalized,engineOn:false,consumedLiters:0}]);
  await reject(json(strict),'elsewhere',/شركة/);
  await reject(json(strict),undefined,/شركة/);
  await reject(json({companyId:'org',vehicles:[{...row,tenant_id:'elsewhere'}]}),'org',/شركة/);
  await reject(file('companyId,plate,observedAt\nA,test,2025-01-01 00:01'),'B',/شركة/);
  for (const change of [
    {plate:'<PRIVATE_NOTE>'}, {plate:'غير محدد'}, {plate:'A\u202eBC'}, {plate:'=PRIVATE_NOTE'}, {plate:'-999'},
    {plate:'all'}, {plate:null}, {plate:{id:'PRIVATE_NOTE'}}, {plate:'0123456789'.repeat(5)},
    {observedAt:'2025-02-29T10:00:00Z'}, {observedAt:'2025-01-01T10:00:00+14:01'},
    {observedAt:'2025-01-01'}, {observedAt:'01/03/2025 10:22'}, {observedAt:'2150-01-01T10:00Z'},
    {observedAt:1735689600}, {observedAt:''}, {observedAt:'2025-01-01T24:00Z'},
    {speedKph:'-1'}, {speedKph:301}, {distanceKm:'12km'}, {distanceKm:5001}, {odometerKm:'1e3'},
    {idleHrs:25}, {engineHrs:2,compressorHrs:3}, {engineHrs:0,idleHrs:1}, {consumedLiters:-20},
    {tankCapacityLiters:0}, {fuelLiters:80,tankCapacityLiters:50}, {stationaryDropLiters:'PRIVATE_NOTE'},
    {lat:0}, {lng:0}, {lat:91,lng:30}, {lat:20,lng:181}, {engineOn:'maybe'}, {isLoaded:2}, {speedKph:true}, {plate_number:'x'}
  ]) await reject(json([row,{...row,...change}]),undefined,/رقم 2/);
  for (const x of [
    file(''),file('a','xlsx'),file('a\0b'),file(Buffer.from([0xff])),file('{PRIVATE_NOTE','json'),
    json({ok:false,vehicles:[row]}),json({vehicles:[],data:[row]}),json([]),json([{}]),
    file('plate,date\na,2025-01-01 02:03,extra'),file('plate,date\na,"2025-01-01 02:03'),
    file('plate,date\na,"2025-01-01 02:03"PRIVATE_NOTE'),file('plate,plateNo,observedAt\na,b,2025-01-02 00:00'),
    file('plate,observedAt\nZ,2025-01-02 00:00\nY,PRIVATE_NOTE'),file('name,observedAt\nno,2025-01-01 01:01'),
    file('a'.repeat(2100000)),json(Array(5001).fill(row)),json(Array.from({length:1001},(_,i)=>({...row,plate:'Demo '+i}))),
    {name:'PRIVATE_NOTE.csv',size:50,arrayBuffer:async()=>{throw new Error('PRIVATE_NOTE');}}
  ]) await reject(x);
  const repeated = await run(json([row,{...row, observedAt:'2025-01-03T12:30:00+03:00'}]));
  assert.equal(repeated.length,2);
  console.log('PASS local fleet import: labels, units, Arabic CSV, quoted text, Saudi time, JSON, isolation, bounds, error redaction and atomic failure.');
}
main().catch(e => { console.error(e); process.exitCode=1; });
