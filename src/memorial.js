export const emptyMemorial=()=>({mode:'gathering',title:'Marco Arango',subtitle:'Forever in our hearts.',biography:'',music:[],youtube:'',portrait:'',cover:'',gallery:[],portraitPosition:'center',coverPosition:'center',shareImage:'',shareTitle:'',shareDescription:'',frames:{portrait:null,cover:null,gallery:[]}});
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
  const gallery=raw.gallery??[];if(!Array.isArray(gallery)||new Set(gallery).size!==gallery.length)throw Error('invalid gallery');
  const position=v=>{v=v??'center';if(!['center','top','bottom','left','right'].includes(v))throw Error('invalid crop');return v;};
  const portrait=str(raw.portrait,100),cover=str(raw.cover,100);
  const normalizeFrame=(frame,id)=>{
    if(!frame||typeof frame!=='object'||frame.id!==id||!id)return null;
    const {x,y,zoom}=frame;
    if(![x,y,zoom].every(Number.isFinite)||x<0||x>100||y<0||y>100||zoom<100||zoom>250)throw Error('invalid frame');
    return {id,x,y,zoom};
  };
  const inputFrames=raw.frames||{},galleryFrames=Array.isArray(inputFrames.gallery)?inputFrames.gallery:[];
  const selected=new Set(gallery);
  const frames={
    portrait:normalizeFrame(inputFrames.portrait,portrait),
    cover:normalizeFrame(inputFrames.cover,cover),
    gallery:galleryFrames.filter(frame=>frame&&selected.has(frame.id)).map(frame=>normalizeFrame(frame,frame.id))
  };
  return {frames,shareImage:str(raw.shareImage??'',100),shareTitle:str(raw.shareTitle??'',200),shareDescription:str(raw.shareDescription??'',500),gallery:gallery.map(id=>str(id,100)),portraitPosition:position(raw.portraitPosition),coverPosition:position(raw.coverPosition),mode:raw.mode,title:str(raw.title,200)||'Marco Arango',subtitle:str(raw.subtitle,500),biography:str(raw.biography,60000),music,youtube,portrait,cover};
}

export const memorialIds=d=>[...new Set([d.portrait,d.cover,d.shareImage,...d.gallery].filter(Boolean))];
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function renderMemorial(d,allowed){
 const photo=(id,cls,alt,frame)=>{
  if(!allowed.has(id))return '';
  const src='/memorial-photo/'+encodeURIComponent(id);
  if(!frame)return '<img class="'+esc(cls)+'" src="'+src+'" alt="'+esc(alt)+'">';
  return '<div class="memorial-frame-wrap '+esc(cls)+'"><img src="'+src+'" alt="'+esc(alt)+'" data-frame-x="'+frame.x+'" data-frame-y="'+frame.y+'" data-frame-zoom="'+frame.zoom+'"></div>';
 };
 const video=youtubeId(d.youtube);
 const shareImage=d.shareImage&&allowed.has(d.shareImage)?'https://marcoforever.com/memorial-photo/'+encodeURIComponent(d.shareImage):'https://marcoforever.com/marco-preview.jpg';
 const shareTitle=d.shareTitle||d.title,shareDescription=d.shareDescription||d.subtitle;
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(d.title)+'</title><meta property="og:title" content="'+esc(shareTitle)+'"><meta property="og:description" content="'+esc(shareDescription)+'"><meta property="og:image" content="'+esc(shareImage)+'"><meta property="og:url" content="https://marcoforever.com/"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="'+esc(shareTitle)+'"><meta name="twitter:description" content="'+esc(shareDescription)+'"><meta name="twitter:image" content="'+esc(shareImage)+'"><link rel="stylesheet" href="/style.css"><script type="module" src="/memorial-framing.js"></script></head><body><main class="archive published-memorial">'+photo(d.cover,'memorial-cover crop-'+d.coverPosition,'Family cover',d.frames?.cover)+photo(d.portrait,'memorial-portrait crop-'+d.portraitPosition,'Portrait',d.frames?.portrait)+'<h1>'+esc(d.title)+'</h1><p>'+esc(d.subtitle)+'</p><p class="memorial-bio">'+esc(d.biography)+'</p>'+(d.gallery.some(id=>allowed.has(id))?'<h2>Memories</h2><div class="memorial-gallery-preview">'+d.gallery.map(id=>photo(id,'memorial-gallery-frame','Remembering Marco',d.frames?.gallery?.find(frame=>frame.id===id))).join('')+'</div>':'')+(d.music.length?'<h2>Music</h2>'+d.music.map(x=>'<p><a rel="noopener noreferrer" href="'+esc(x.url)+'">'+esc(x.label)+'</a></p>').join(''):'')+(video?'<h2>Memorial montage</h2><iframe class="memorial-video" title="Memorial montage" src="https://www.youtube-nocookie.com/embed/'+video+'" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe><p><a href="https://www.youtube.com/watch?v='+video+'">Watch on YouTube</a></p>':'')+(d.mode==='memorial'?'<p><a href="/contribute">Share a memory / Compartir un recuerdo</a></p>':'')+'</main></body></html>';
}
