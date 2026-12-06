// Read only the original-camera EXIF DateTimeOriginal tag (0x9003).
// Do not use filesystem times, upload timestamps, DateTimeDigitized or modification dates.
export function cameraDate(bytes){
 try{
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(v.byteLength<4||v.getUint16(0)!==0xffd8)return '';
  let p=2;
  while(p+4<=v.byteLength){
   if(v.getUint8(p++)!==255)return '';
   while(p<v.byteLength&&v.getUint8(p)===255)p++;
   if(p>=v.byteLength)return '';
   const marker=v.getUint8(p++);
   if(marker===0xda||marker===0xd9)return '';
   if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;
   const length=v.getUint16(p),end=p+length;
   if(length<2||end>v.byteLength)return '';
   const a=p+2;
   if(marker===0xe1&&length>=16&&v.getUint32(a)===0x45786966&&v.getUint16(a+4)===0){
    const base=a+6,order=v.getUint16(base),le=order===0x4949;
    if(!le&&order!==0x4d4d)return '';
    const bound=(i,n)=>{if(i<base||i+n>end)throw Error('EXIF bounds');};
    const u16=i=>{bound(i,2);return v.getUint16(i,le);},u32=i=>{bound(i,4);return v.getUint32(i,le);};
    if(u16(base+2)!==42)return '';
    const entry=(offset,tag)=>{
     const start=base+offset,n=u16(start);bound(start+2,n*12);
     for(let i=0;i<n;i++){const e=start+2+i*12;if(u16(e)===tag)return e;}return null;
    };
    const ptr=entry(u32(base+4),0x8769);
    if(ptr!==null&&u16(ptr+2)===4&&u32(ptr+4)===1){
     const date=entry(u32(ptr+8),0x9003);
     if(date!==null&&u16(date+2)===2&&u32(date+4)===20){
      const at=base+u32(date+8);bound(at,20);
      const s=String.fromCharCode(...bytes.subarray(at,at+20));
      const m=s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})\x00$/);
      if(!m)return '';
      const [y,mo,day,h,mi,se]=m.slice(1).map(Number);
      const dt=new Date(Date.UTC(y,mo-1,day));
      if(y<1900||y>new Date().getUTCFullYear()||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==day||h>23||mi>59||se>59)return '';
      const result=m[1]+'-'+m[2]+'-'+m[3];
      if(result>new Date().toISOString().slice(0,10))return '';
      return result;
     }
    }
   }
   p=end;
  }
 }catch{}
 return '';
}
// Explicit empty family overrides are meaningful: do not resurrect cleared dates.
export function resolveCaptureDate(family,contributor,camera){
 if(family!==null&&family!==undefined)return {value:family,source:family?'family':'cleared'};
 if(contributor)return {value:contributor,source:'contributor'};
 if(camera)return {value:camera,source:'camera_exif'};
 return {value:'',source:'unknown'};
}
