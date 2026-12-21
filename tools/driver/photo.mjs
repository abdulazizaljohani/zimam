// Parse image dimensions before decoding. Never read metadata as evidence.
function valid(condition,key='badImage'){if(!condition)throw Error(key)}
function dimensions(bytes,kind){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const header=(start,n)=>String.fromCharCode(...bytes.subarray(start,start+n));
  if(kind==='png'){
    valid(bytes.length>=33&&v.getUint32(0)===0x89504e47&&v.getUint32(4)===0x0d0a1a0a&&header(12,4)==='IHDR');
    return [v.getUint32(16),v.getUint32(20)];
  }
  if(kind==='webp'){
    valid(bytes.length>=30&&header(0,4)==='RIFF'&&header(8,4)==='WEBP');
    const code=header(12,4);
    if(code==='VP8X'){
      valid(!(bytes[20]&2));return [1+(v.getUint32(24,true)&0xffffff),1+(v.getUint32(26,true)>>>8)];
    }
    if(code==='VP8L'){
      valid(bytes[20]===0x2f);const data=v.getUint32(21,true);return [1+(data&0x3fff),1+((data>>>14)&0x3fff)];
    }
    valid(code==='VP8 '&&v.getUint8(23)===0x9d&&v.getUint16(24)===0x012a);
    return [v.getUint16(26,true)&0x3fff,v.getUint16(28,true)&0x3fff];
  }
  valid(bytes.length>=12&&v.getUint16(0)===0xffd8);
  let i=2;
  while(i+8<bytes.length){
    valid(bytes[i++]===0xff);
    while(i<bytes.length&&bytes[i]===0xff)i++;
    const marker=bytes[i++];
    if(marker===0xd9||marker===0xda)break;
    const len=v.getUint16(i);
    valid(len>=2&&i+len<=bytes.length);
    if([0xc0,0xc1,0xc2].includes(marker))return [v.getUint16(i+5),v.getUint16(i+3)];
    i+=len;
  }
  throw Error('badImage');
}
export async function previewImage(file){
  valid(file.size>0&&file.size<=8*1024*1024,'largeImage');
  const ext=file.name.split('.').at(-1).toLowerCase().replace(/^jpg$/,'jpeg');
  valid(['jpeg','png','webp'].includes(ext)&&(!file.type||file.type==='image/'+ext));
  const bytes=new Uint8Array(await file.arrayBuffer());
  const [w,h]=dimensions(bytes,ext);
  valid(w&&h&&w<=10000&&h<=10000&&w*h<=24000000,'largeImage');
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/'+ext}));
  try{
    const image=new Image();image.src=url;await image.decode();
    valid(image.naturalWidth>0&&image.naturalWidth*image.naturalHeight<=24000000,'largeImage');
    return url;
  }catch{URL.revokeObjectURL(url);throw Error('badImage')}
}
