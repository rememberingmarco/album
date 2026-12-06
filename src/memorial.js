export const emptyMemorial=()=>({mode:'gathering',title:'Marco Arango',subtitle:'Forever in our hearts.',biography:'',music:[],youtube:'',portrait:'',cover:''});
export function youtubeId(value){
  if(!value)return '';
  try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return null;let id='';
    if(u.hostname==='youtu.be')id=u.pathname.slice(1);
    else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname))id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|embed)\/([^/]+)$/)?.[1];
    return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null;
  }catch{return null;}
}
export function normalizeMemorial(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid');
  const str=(v,max)=>{if(typeof v!=='string'||v.length>max)throw Error('invalid');return v.trim();};
  if(!['gathering','memorial','archive'].includes(raw.mode))throw Error('invalid mode');
  const youtube=str(raw.youtube,2048);if(youtubeId(youtube)===null)throw Error('invalid YouTube URL');
  if(!Array.isArray(raw.music))throw Error('invalid music');
  const music=raw.music.map(item=>{const label=str(item.label,200),url=str(item.url,2048),u=new URL(url);if(!label||u.protocol!=='https:'||u.username||u.password)throw Error('invalid link');return {label,url};});
  return {mode:raw.mode,title:str(raw.title,200)||'Marco Arango',subtitle:str(raw.subtitle,500),biography:str(raw.biography,60000),music,youtube,portrait:str(raw.portrait,100),cover:str(raw.cover,100)};
}
