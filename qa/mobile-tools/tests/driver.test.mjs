import {test} from 'node:test';
import assert from 'node:assert/strict';
import {suggest,compareSerial,draft} from '../../../tools/driver/interpret.mjs';
import {previewImage} from '../../../tools/driver/photo.mjs';
test('Arabic, Urdu and Bengali training phrases produce suggestions, not records',()=>{
  for(const v of ['كفر انفجر بطريق القصيم ٣٠٠ ريال','قصیم روڈ پر ٹائر پنکچر ۳۰۰ ریال','কাসিম রোডে টায়ার পাংচার ৩০০ রিয়াল']){
    const r=suggest(v);assert.equal(r.type,'tyre');assert.equal(r.area,'القصيم');assert.equal(r.amount,30000n);
  }
  assert.equal(suggest('ديزل ١٣٫٥٠ ريال').amount,1350n);
});
test('ticket numbers and ambiguous prices are never treated as amounts',()=>{
  for(const v of ['رحلة ٠٠٠٧٣','٣٠٠ لتر ديزل','لا بنشر 100 ريال','بنشر 100 ريال و 200 ريال','بنشر ديزل 20 ريال','بنشر ١٫٠٠١ ريال','بنشر -10 ريال','يوم ٣ الأحد'])assert.equal(suggest(v).amount,null);
  assert.equal(suggest('من القصيم إلى حائل').area,'');
  assert.equal(suggest('رحلة ٠٠٠٧٣').type,'trip');
});
test('a correction needs a human amount, even when only one number has a currency',()=>{
  for(const text of [
    'انفجر كفر على طريق القصيم. دفعت ٣٠٠ ريال، مو ٣٠',
    'انفجر كفر على طريق القصيم. دفعت ٣٠٠ ريال،مو ٣٠',
    'بنشر ٣٠ أو ٣٠٠ ريال','بنشر ٣٠ ريال، بل ٣٠٠','ٹائر ۳۰ نہیں ۳۰۰ ریال','টায়ার ৩০ না ৩০০ রিয়াল'
  ]){
    const hints=suggest(text);
    assert.equal(hints.amount,null);assert.equal(hints.ambiguousAmount,true);
    assert.equal(draft({type:'tyre',text}).error,'checkAmount');
    const entry=draft({type:'tyre',text,value:'٢٩٩٫٩٩'});
    assert.equal(entry.amount,29999n);assert.equal(entry.note,text);
  }
  assert.equal(suggest('دفعت ١٬٢٣٤٫٥٠ ريال').amount,123450n);
  assert.equal(suggest('دفعت ٣٠٠ ريال،مو صحيح').amount,null);
  assert.equal(draft({type:'trip',text:'رحلة ٧٣ و ٧٤'}).amount,null);
});
test('manual serial comparison rejects DOT, missing values and date-only evidence',()=>{
  assert.equal(compareSerial('DOT 1426','DOT 1426'),'insufficient');
  assert.equal(compareSerial('1426','1426'),'insufficient');
  assert.equal(compareSerial('ABC12345',''),'partial');
  assert.equal(compareSerial('AB ٠١٢٣','ab0123'),'same');
  assert.equal(compareSerial('AB00123','AB0123'),'different');
});
test('draft guards preserve absence, source note and manual value',()=>{
  assert.equal(draft({type:'',text:'x'}).error,'needType');
  assert.equal(draft({type:'tyre'}).error,'needNote');
  assert.equal(draft({type:'expense',text:'x',value:'-90'}).error,'badAmount');
  assert.equal(draft({type:'expense',text:'x',value:'1.231'}).error,'badAmount');
  assert.equal(draft({type:'trip',text:'00073'}).amount,null);
  const r=draft({type:'tyre',text:'بنشر',value:'٣٠٠٫٠٥',hasImage:true});
  assert.equal(r.amount,30005n);assert.equal(r.note,'بنشر');assert.equal(r.photo,true);
});
test('mistyped, broken, too large or wrong-size photos rejected before preview',async()=>{
  for(const f of [new File(['x'],'fake.jpg',{type:'image/jpeg'}),new File(['x'],'image.svg'),new File([new Uint8Array(8388609)],'large.png')])await assert.rejects(()=>previewImage(f));
  const a=new Uint8Array(33),v=new DataView(a.buffer);
  v.setUint32(0,0x89504e47);v.setUint32(4,0x0d0a1a0a);v.setUint32(12,0x49484452);v.setUint32(16,9000);v.setUint32(20,9000);
  await assert.rejects(()=>previewImage(new File([a],'large.png')),/largeImage/);
});
