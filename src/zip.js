// Uncompressed, streaming ZIP with data descriptors and ZIP64 for large offsets.
// Each original is streamed directly from private storage; no archive buffer in memory.
const encoder=new TextEncoder();
const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const block=n=>new Uint8Array(n);
const u16=(a,p,v)=>new DataView(a.buffer).setUint16(p,v,true);
const u32=(a,p,v)=>new DataView(a.buffer).setUint32(p,v,true);
const u64=(a,p,v)=>new DataView(a.buffer).setBigUint64(p,BigInt(v),true);
const LIMIT=0xffffffff;
function dos(time){const d=new Date(time||Date.now()),year=Math.max(1980,Math.min(2107,d.getUTCFullYear()));return {date:(year-1980)*512+(d.getUTCMonth()+1)*32+d.getUTCDate(),time:d.getUTCHours()*2048+d.getUTCMinutes()*32+Math.floor(d.getUTCSeconds()/2)};}
export function safeSegment(value){return String(value||'memory').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g,'_').replace(/^\.+/,'_').replace(/[. ]+$/,'_').slice(0,180)||'memory';}
export function zipStream(entries){
  async function* chunks(){
    let offset=0;const central=[];
    for await(const entry of entries){
      const name=encoder.encode(entry.name),size=entry.size,start=offset,big=size>=LIMIT,at=dos(entry.time);
      if(!Number.isSafeInteger(size)||size<0||name.length>65535)throw Error('Invalid ZIP entry');
      const h=block(30);u32(h,0,0x04034b50);u16(h,4,big?45:20);u16(h,6,0x808);u16(h,10,at.time);u16(h,12,at.date);u32(h,18,big?LIMIT:0);u32(h,22,big?LIMIT:0);u16(h,26,name.length);u16(h,28,big?20:0);
      yield h;yield name;offset+=h.length+name.length;
      if(big){const e=block(20);u16(e,0,1);u16(e,2,16);u64(e,4,size);u64(e,12,size);yield e;offset+=e.length;}
      const stream=await entry.open();const reader=stream.getReader();let crc=0xffffffff,seen=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;for(const v of value)crc=table[(crc^v)&255]^(crc>>>8);seen+=value.byteLength;offset+=value.byteLength;yield value;}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
      if(seen!==size)throw Error('Archive original size mismatch');
      crc=(crc^0xffffffff)>>>0;
      const dd=block(big?24:16);u32(dd,0,0x08074b50);u32(dd,4,crc);if(big){u64(dd,8,size);u64(dd,16,size);}else{u32(dd,8,size);u32(dd,12,size);}yield dd;offset+=dd.length;
      central.push({name,size,start,crc,big,at});
    }
    const cdStart=offset;
    for(const {name,size,start,crc,big,at} of central){
      const bigOffset=start>=LIMIT,extraSize=(big?16:0)+(bigOffset?8:0),extra=extraSize?block(4+extraSize):block(0);
      if(extraSize){u16(extra,0,1);u16(extra,2,extraSize);let p=4;if(big){u64(extra,p,size);u64(extra,p+8,size);p+=16;}if(bigOffset)u64(extra,p,start);}
      const h=block(46);u32(h,0,0x02014b50);u16(h,4,45);u16(h,6,big||bigOffset?45:20);u16(h,8,0x808);u16(h,12,at.time);u16(h,14,at.date);u32(h,16,crc);u32(h,20,big?LIMIT:size);u32(h,24,big?LIMIT:size);u16(h,28,name.length);u16(h,30,extra.length);u32(h,42,bigOffset?LIMIT:start);yield h;yield name;if(extra.length)yield extra;offset+=h.length+name.length+extra.length;
    }
    const cdSize=offset-cdStart,n=central.length,zip64=n>=65535||cdSize>=LIMIT||cdStart>=LIMIT;
    if(zip64){const z=block(56);u32(z,0,0x06064b50);u64(z,4,44);u16(z,12,45);u16(z,14,45);u64(z,24,n);u64(z,32,n);u64(z,40,cdSize);u64(z,48,cdStart);yield z;const loc=block(20);u32(loc,0,0x07064b50);u64(loc,8,offset);u32(loc,16,1);yield loc;}
    const end=block(22);u32(end,0,0x06054b50);u16(end,8,zip64?65535:n);u16(end,10,zip64?65535:n);u32(end,12,zip64?LIMIT:cdSize);u32(end,16,zip64?LIMIT:cdStart);yield end;
  }
  const iterator=chunks();
  return new ReadableStream({async pull(controller){try{const next=await iterator.next();if(next.done)controller.close();else controller.enqueue(next.value);}catch(e){controller.error(e);}},async cancel(){await iterator.return();}});
}
export function textEntry(name,text,time){const bytes=encoder.encode(text);return {name,size:bytes.length,time,open:async()=>new Response(bytes).body};}
