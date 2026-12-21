// Narrow read-only OOXML subset adapted from Zimam's parseMultiSheetXlsxZipNative.
// No workbook execution, remote parser, binary fallback or silent sheet substitution.
const MAX_FILE=3*1024*1024,MAX_TOTAL=16*1024*1024,MAX_XML=8*1024*1024;
const ROWS=10000,COLS=60,CELLS=150000,MAX_TEXT=1024;
const dec=new TextDecoder('utf-8',{fatal:true});
const check=(ok,msg='ملف غير سليم. اختر CSV بترميز UTF-8 أو XLSX بسيطًا.')=>{if(!ok)throw Error(msg)};
const sizeError='تجاوز الجدول الحد الآمن. جرّب ملفًا أصغر أو افصل الأوراق.';
const activeError='الملف يحتوي على صيغة أو محتوى نشط. احفظ نسخة بالقيم فقط دون ماكرو أو روابط.';
function value(raw){
  const text=String(raw??'').trim();
  check(text.length<=MAX_TEXT,sizeError);
  check(!/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(text),'نص غير صالح داخل خلية.');
  check(!/^[\s\u200b-\u200f\ufeff\u061c]*[=+@-]/.test(text)||/^-?[0-9٠-٩۰-۹.,٬٫]+$/.test(text)||text==='-',activeError);
  return text;
}
function grid(name,records) {
  // Skip a small number of single-cell workbook captions, never a data row.
  const at=records.findIndex(r=>r.cells.filter(Boolean).length>=2);
  check(at>=0&&at<=5,'نحتاج عناوين واضحة في بداية الجدول.');
  const [first,...rows]=records.slice(at);
  check(first && rows.length && first.cells.length>1,'نحتاج صف عناوين وعمودين على الأقل وصف بيانات واحدًا.');
  check(rows.every(r=>r.cells.length<=first.cells.length),'يوجد صف أطول من عناوين الجدول. راجع الفاصل والأعمدة.');
  const headers=Array.from(first.cells,v=>v??'');
  check(headers.some(Boolean),'لا توجد أسماء أعمدة واضحة.');
  return {name,headerLine:first.line,headers,rows};
}
// Stateful CSV, including Arabic delimiters, doubled quotes and quoted newlines.
export function csv(text,name='جدول نصي'){
  check(typeof text==='string'&&text.length<=MAX_FILE,sizeError);
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const first=text.split('\n',12).find(l=>l.trim()&&/[,;،\t]/.test(l))||'';
  const counts=new Map([',',';','\t','،'].map(s=>[s,0]));
  let quote=false;
  for(const ch of first) {
    if(ch==='"')quote=!quote;
    else if(!quote&&counts.has(ch)) counts.set(ch,counts.get(ch)+1);
  }
  const pairs=[...counts].sort((a,b)=>b[1]-a[1]);
  check(pairs[0][1]>pairs[1][1],'تعذّر فهم فاصل الأعمدة. استخدم فاصلة أو فاصلة منقوطة أو جدولة.');
  const sep=pairs[0][0],out=[];let row=[],cell='',inside=false,end=false,n=0,line=1,start=1;
  for(let i=0;i<=text.length;i++){
    const ch=i<text.length?text[i]:'\n';
    if(inside){
      if(ch==='"'){
        if(text[i+1]==='"'){cell+='"';i++}
        else {inside=false;end=true}
      }else {cell+=ch;if(ch==='\n')line++}
    }else if(ch===sep||ch==='\n'){
      row.push(value(cell));cell='';end=false;
      check(row.length<=COLS&&++n<=CELLS,sizeError);
      if(ch==='\n'){
        if(row.some(Boolean))out.push({cells:row,line:start});
        row=[];start=++line;check(out.length<=ROWS+1,sizeError);
      }
    }else if(ch==='"'&&!cell&&!end){inside=true}
    else {
      check(ch!=='"'&&(!end||ch===' '),'راجع علامات الاقتباس في الملف.');
      cell+=ch;
    }
    check(cell.length<=MAX_TEXT,sizeError);
  }
  check(!inside,'خلية نصية لم تُغلق في CSV.');
  return grid(name,out);
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let j=0;j<8;j++) i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;
});
function crc32(bytes){
  let c=0xffffffff;
  for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);
  return (c^0xffffffff)>>>0;
}
async function inflateZipEntryUniversal(data,size,crc,method){
  if(!method){check(data.length===size&&crc32(data)===crc);return data}
  check(typeof DecompressionStream==='function','متصفحك لا يدعم فك XLSX محليًا. استخدم CSV.');
  let codec;
  try{codec=new DecompressionStream('deflate-raw')}catch{throw Error('استخدم CSV أو إصدارًا أحدث من المتصفح لقراءة XLSX.')}
  const reader=new Blob([data]).stream().pipeThrough(codec).getReader(),result=new Uint8Array(size);
  let at=0;
  try {
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      if(at+value.length>size){await reader.cancel();throw Error(sizeError)}
      result.set(value,at);at+=value.length;
    }
  }catch{throw Error('تعذر فك بيانات Excel بأمان. احفظ نسخة بالقيم فقط.')}
  check(at===size&&crc32(result)===crc);return result;
}
async function entries(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  const n=bytes.length;check(n>=22&&u32(0)===0x04034b50);
  let tail=n-22;
  while(tail>0&&tail>n-65558&&u32(tail)!==0x06054b50)tail--;
  check(tail>0&&u32(tail)===0x06054b50&&tail+22+u16(tail+20)===n);
  check(u32(tail+4)===0&&u16(tail+8)===u16(tail+10));
  const count=u16(tail+10),directory=u32(tail+16);
  check(directory+u32(tail+12)===tail&&count<=160,sizeError);
  let pos=directory,total=0;
  const files=new Map(),names=new Set();
  for(let i=0;i<count;i++){
    check(pos+46<=tail&&u32(pos)===0x02014b50);
    const flags=u16(pos+8),method=u16(pos+10),crc=u32(pos+16);
    const packed=u32(pos+20),size=u32(pos+24),length=u16(pos+28),local=u32(pos+42);
    const path=dec.decode(bytes.subarray(pos+46,pos+46+length));
    pos+=46+length+u16(pos+30)+u16(pos+32);
    check(path.length<200&&path.length>0&&!path.startsWith('/')&&!path.includes('..')&&!/[\\\x00]/.test(path)&&!names.has(path.toLowerCase()));
    names.add(path.toLowerCase());
    check(!(flags&1)&&(method===0||method===8),'الملفات المشفرة أو المضغوطة بهذه الطريقة غير مدعومة.');
    check(size<=MAX_XML&&(total+=size)<=MAX_TOTAL,sizeError);
    check(local+30<directory&&u32(local)===0x04034b50&&u16(local+8)===method&&u16(local+6)===flags);
    const start=local+30+u16(local+26)+u16(local+28);
    check(start+packed<=directory&&dec.decode(bytes.subarray(local+30,local+30+u16(local+26)))===path);
    if(path.endsWith('/'))continue;
    check(!/\.bin$|vba|activeX|macroSheets|externalLinks|embeddings|connections\.xml|queryTables|dialogSheets/i.test(path),activeError);
    if(!/\.(xml|rels)$/i.test(path))continue;
    const xml=dec.decode(await inflateZipEntryUniversal(bytes.subarray(start,start+packed),size,crc,method));
    check(!/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|macroEnabled|vbaProject|TargetMode\s*=\s*['"]External|<(?:[\w.-]+:)?(?:f|formula|formula1|formula2)\b/i.test(xml),activeError);
    files.set(path,xml);
  }
  check(pos===tail&&files.has('[Content_Types].xml')&&files.has('xl/workbook.xml')&&files.has('xl/_rels/workbook.xml.rels'));
  return files;
}
const nodes=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name));
function xmlDoc(text){
  check(text && (text.match(/</g)||[]).length<=700000,sizeError);
  const doc=new DOMParser().parseFromString(text,'application/xml');
  check(!nodes(doc,'parsererror').length&&!doc.doctype);
  check(!nodes(doc,'f').length,activeError);return doc;
}
function colIndex(ref){
  let idx=0;
  for(const s of ref.toUpperCase())idx=idx*26+s.charCodeAt(0)-64;
  return idx-1;
}
const texts=el=>nodes(el,'t').map(t=>t.textContent).join('');
export async function xlsx(bytes){
  const parts=await entries(bytes);
  const get=name=>xmlDoc(parts.get(name));
  const rel=new Map(nodes(get('xl/_rels/workbook.xml.rels'),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
  const names=nodes(get('xl/workbook.xml'),'sheet');check(names.length<=20,sizeError);
  const shared=parts.has('xl/sharedStrings.xml')?nodes(get('xl/sharedStrings.xml'),'si').map(e=>value(texts(e))):[];
  const formats=[];
  if(parts.has('xl/styles.xml')){
    const styles=get('xl/styles.xml');
    const formatsById=new Map(nodes(styles,'numFmt').map(f=>[f.getAttribute('numFmtId'),f.getAttribute('formatCode')]));
    const xf=nodes(styles,'cellXfs')[0];
    if(xf)for(const item of nodes(xf,'xf'))formats.push(formatsById.get(item.getAttribute('numFmtId')));
  }
  let num=0;const tables=[];
  for(const item of names){
    const name=value(item.getAttribute('name'));
    if(['hidden','veryHidden'].includes(item.getAttribute('state'))||name==='_ZIMAM_VAULT_JSON')continue;
    const key=Array.from(item.attributes).find(a=>a.localName==='id')?.value;
    const target=rel.get(key)?.replace(/^\/?(xl\/)?/,'xl/');
    check(target && /^xl\/worksheets\/[\w.-]+\.xml$/.test(target)&&parts.has(target));
    const sheet=get(target),rows=[];
    const rowNodes=nodes(sheet,'row');
    check(rowNodes.length<=ROWS+1,sizeError);
    for(const row of rowNodes){
      const line=Number(row.getAttribute('r')||rows.length+1);
      check(Number.isInteger(line)&&line>0&&line<=1048576&&(!rows.length||line>rows.at(-1).line));
      const cells=[];
      for(const cell of nodes(row,'c')){
        const ref=/^([a-z]+)(\d+)$/i.exec(cell.getAttribute('r')||'');
        check(ref&&Number(ref[2])===line);
        const j=colIndex(ref[1]);
        check(j>=0&&j<COLS&&++num<=CELLS&&!(j in cells),sizeError);
        const type=cell.getAttribute('t')||'n';
        const v=nodes(cell,'v')[0]?.textContent??'';
        check(['s','inlineStr','str','n','b','d'].includes(type),'توجد خلية بخطأ أو نوع غير مدعوم. احفظ نسخة بالقيم فقط.');
        if(type==='s')check(/^\d+$/.test(v)&&Number(v)<shared.length);
        let raw=type==='s'?shared[Number(v)]:type==='inlineStr'?texts(cell):v;
        const fmt=formats[Number(cell.getAttribute('s')||0)];
        if(type==='n'&&/^0{2,30}$/.test(fmt||'')&&/^\d+$/.test(v))raw=v.padStart(fmt.length,'0');
        cells[j]=value(raw);
      }
      if(cells.some(Boolean))rows.push({line,cells});
    }
    if(rows.length>1&&rows.some(r=>r.cells.filter(Boolean).length>1))tables.push(grid(name,rows));
  }
  check(tables.length,'لم نجد ورقة ظاهرة بصف عناوين وصفوف بيانات.');
  return tables;
}
export async function loadFile(file) {
  check(file.size>0&&file.size<=MAX_FILE,'حجم الملف المقبول من بايت واحد إلى ٣ ميغابايت.');
  const ext=file.name.split('.').at(-1).toLowerCase();
  const types={csv:['text/csv','application/csv','text/plain','application/vnd.ms-excel'],
    xlsx:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/zip']};
  check(['csv','xlsx'].includes(ext)&&file.name.includes('.')&&(!file.type||file.type==='application/octet-stream'||types[ext].includes(file.type.toLowerCase().split(';')[0])),
    'اختر CSV أو XLSX فقط. لا ندعم XLS أو XLSM.');
  const data=new Uint8Array(await file.arrayBuffer());
  check(data.length===file.size);
  try{
    if(ext==='xlsx')return await xlsx(data);
    const text=dec.decode(data);
    check(!text.includes('\0')&&!/^\s*(?:<|%PDF-|PK\x03\x04)/i.test(text));
    return [csv(text,'CSV')];
  }catch(e){
    if(e instanceof TypeError||e instanceof RangeError)throw Error('تأكد من سلامة الملف ومن ترميز CSV بصيغة UTF-8.');
    throw e;
  }
}
