// Strip JPEG application and comment segments, including EXIF, XMP, ICC and
// embedded thumbnails. Only structural segments and encoded image data remain.
export function stripJpegMetadata(bytes){
  if(bytes.length<16||bytes[0]!==255||bytes[1]!==216)return null;
  const sections=[bytes.subarray(0,2)];
  let at=2,frame=false,scan=false;
  while(at<bytes.length){
    const markerStart=at;
    if(bytes[at++]!==255)return null;
    while(bytes[at]===255)at++;
    const marker=bytes[at++];
    if(marker===217){
      if(!frame||!scan)return null;
      sections.push(bytes.subarray(markerStart,at));
      const result=new Uint8Array(sections.reduce((size,section)=>size+section.length,0));
      let offset=0;
      for(const section of sections){result.set(section,offset);offset+=section.length;}
      return result;
    }
    if(at+2>bytes.length)return null;
    const length=bytes[at]*256+bytes[at+1],end=at+length;
    if(length<2||end>bytes.length)return null;
    if([192,193,194].includes(marker)){if(length<11)return null;frame=true;}
    const application=marker>=224&&marker<=239;
    if(!application&&marker!==254){
      if(![192,193,194,196,219,221,218].includes(marker))return null;
      sections.push(bytes.subarray(markerStart,end));
    }
    at=end;
    if(marker===218){
      if(!frame||length<6)return null;
      scan=true;
      // Entropy-coded FF bytes are stuffed or restart markers. The next real
      // segment can contain metadata too, including between progressive scans.
      for(let search=at;;){
        const next=bytes.indexOf(255,search);
        if(next<0||next+1>=bytes.length)return null;
        const code=bytes[next+1];
        if(code===0||code>=208&&code<=215){search=next+2;continue;}
        if(code===255){search=next+1;continue;}
        sections.push(bytes.subarray(at,next));
        at=next;
        break;
      }
    }
  }
  return null;
}
