import {homepagePhotoRows} from '../public/homepage-photos.js';
import {marcosPlaylistId,marcosPlaylistTracks} from './marco-playlist-tracks.js';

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
  const music=raw.music.map(item=>{
    const label=str(item.label,200),url=str(item.url,2048),credit=str(item.credit??'',200);
    const link=new URL(url);
    if(!label||link.protocol!=='https:'||link.username||link.password)throw Error('invalid link');
    return {label,url,...(credit?{credit}:{})};
  });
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

function photo(allowed,id,cls,alt,frame){
  if(!allowed.has(id))return '';
  const src='/memorial-photo/'+encodeURIComponent(id);
  const image='<img src="'+src+'" alt="'+esc(alt)+'"';
  if(!frame)return image+' class="'+esc(cls)+'">';
  return '<div class="memorial-frame-wrap '+esc(cls)+'">'+image+' data-frame-x="'+frame.x+'" data-frame-y="'+frame.y+'" data-frame-zoom="'+frame.zoom+'"></div>';
}

export function playlistEmbed(value){
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.username||url.password||url.port)return '';
    if(url.hostname==='open.spotify.com'){
      const id=url.pathname.match(/^\/(?:embed\/)?playlist\/([A-Za-z0-9]{22})\/?$/)?.[1];
      return id?'https://open.spotify.com/embed/playlist/'+id:'';
    }
    if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com'].includes(url.hostname)&&
       ['/playlist','/watch','/embed/videoseries'].includes(url.pathname)){
      const id=url.searchParams.get('list');
      return /^[A-Za-z0-9_-]{10,80}$/.test(id||'')?'https://www.youtube-nocookie.com/embed/videoseries?list='+id:'';
    }
  }catch{}
  return '';
}

function galleryTile(item,deferred=false){
  const id=encodeURIComponent(item.id),video=item.mime.startsWith('video/');
  const media='/memorial-media/'+item.album+'/'+id;
  const url=item.legacy?'/memorial-photo/'+id:media;
  const thumb=media+'?view=thumb';
  let image=item.legacy&&item.frame?
    photo(new Set([item.id]),item.id,'memorial-gallery-frame','',item.frame).replace(url,thumb)
      .replace('<img src=','<img loading="lazy" decoding="async" src='):
    '<img loading="lazy" decoding="async" src="'+thumb+'" alt="">';
  if(deferred)image=image.replace(' loading="lazy"','').replace(' src="',' data-gallery-src="');
  const details=item.contribution?Object.entries({
    'memory-date':item.approximate_date,'memory-people':item.people,
    'memory-location':item.location,'memory-occasion':item.occasion
  }).filter(([,value])=>value?.trim()).map(([key,value])=>' data-'+key+'="'+esc(value)+'"').join(''):'';
  return '<a class="public-tile" href="'+url+'" data-view="'+(video?'video':'image')+
    '"'+(video?'':' data-photo-thumb="'+thumb+'" data-photo-detail="'+media+'?view=detail"')+
    details+' data-description="'+esc(item.description||'')+'" data-photo-name="'+esc(item.display_name||'')+'" data-title="'+(video?'openVideo':'openPhoto')+'" aria-label="'+(video?'Open video':'Open photo')+'">'+
    (video?'<img '+(deferred?'data-gallery-src':'loading="lazy" src')+'="'+url+'?poster=1" decoding="async" alt=""><span aria-hidden="true">▶</span>':image)+'</a>';
}

function photoPreview(photos){
  const {mobile,desktop}=homepagePhotoRows(photos);
  const grid=(items,variant='')=>'<div class="public-gallery gallery-preview'+variant+'">'+
    items.map(item=>galleryTile(item)).join('')+'</div>';
  return mobile.length===desktop.length&&mobile.every((photo,index)=>photo.id===desktop[index].id)
    ?grid(mobile):grid(mobile,' memory-preview-mobile')+grid(desktop,' memory-preview-desktop');
}

function gallery(id,key,label,items){
  if(!items.length&&key!=='artwork')return '';
  const photos=items.filter(item=>item.mime.startsWith('image/'));
  const heading=key==='memories'?'<h3 data-t="memoryPhotos">Photos</h3>':'<h2 data-t="'+key+'">'+label+'</h2>';
  return '<section class="memorial-section" id="'+id+'">'+heading+
    (key==='memories'&&photos.length?photoPreview(photos):key==='artwork'&&items.length?
      '<div class="public-gallery gallery-preview artwork-preview">'+items.slice(0,8).map(item=>galleryTile(item)).join('')+'</div>':'')+
    (items.length?'<button class="small-button gallery-more" type="button" data-open-gallery="'+key+'" data-t="viewAll">See all</button>':'')+
    (key==='artwork'?' <a class="small-button" href="/add-artwork" data-t="addArtwork">Add artwork</a>':'')+
    '<template data-gallery-items>'+items.map(item=>galleryTile(item,true)).join('')+'</template></section>';
}

const recordingDateFormat=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'America/Los_Angeles'});
function recordingDate(recorded,created,className){
  const original=/^\d{4}-\d{2}-\d{2}$/.test(recorded||'')?new Date(recorded+'T12:00:00Z'):null;
  const date=original&&Number.isFinite(original.getTime())?original:created==null?null:new Date(created);
  return date&&Number.isFinite(date.getTime())?
    '<time class="'+className+'" datetime="'+date.toISOString()+'">'+recordingDateFormat.format(date)+'</time>':'';
}

function voiceNotesSection(voiceNotes){
  const cards=voiceNotes.map(({id,name,title,description,recorded,created})=>{
    const caption=title?.trim()||description?.trim();
    const timestamp=recordingDate(recorded,created,'voice-note-date');
    return '<details class="voice-note"><summary>'+
      '<span class="voice-note-icon" aria-hidden="true"></span>'+
      '<span class="voice-note-play-label visually-hidden" data-t="playVoiceNote">Play voice note</span>'+
      '<span class="voice-note-close-label visually-hidden" data-t="closeVoiceNote">Close voice note</span>'+
      '<span class="voice-note-heading">'+
      '<span class="voice-note-title"'+(caption?'>'+esc(caption):' data-t="untitledVoiceNote">Voice note')+'</span>'+
      '<span class="voice-note-meta">'+timestamp+
      '<span class="voice-note-name"'+(name?'>'+esc(name):' data-t="anonymousStory">Anonymous')+'</span></span></span>'+
      '</summary><div class="voice-note-content">'+
      '<audio class="story-audio" controls preload="none" data-title="playVoiceNote" aria-label="Play voice note" src="/memorial-voice-note/'+
      encodeURIComponent(id)+'"></audio>'+
      (description?'<p class="story voice-note-description">'+esc(description)+'</p>':'')+'</div></details>';
  });
  return '<section class="memorial-section" id="voice-notes"><h3 data-t="voiceNotes">Voice Notes</h3>'+
    (cards.length?cards.slice(0,4).join('')+
      '<button class="small-button gallery-more" type="button" data-open-gallery="voiceNotes" data-t="viewAll">See all</button>'+
      '<template data-gallery-items>'+cards.join('')+'</template>':
      '<p class="story" data-t="emptyVoiceNotes">No voice notes yet.</p>')+'</section>';
}

function playlistTrackList(){
  return '<ol class="playlist-tracks" tabindex="0" data-title="playlistTracks" aria-label="Playlist tracks">'+
    marcosPlaylistTracks.map(([id,title,duration])=>{
      const watch='https://www.youtube.com/watch?v='+id+'&list='+marcosPlaylistId;
      const source='https://www.youtube-nocookie.com/embed/'+id+'?list='+marcosPlaylistId+'&playsinline=1&autoplay=1';
      return '<li><a href="'+esc(watch)+'" data-playlist-track="'+esc(source)+'"><span>'+esc(title)+'</span>'+
        (duration?'<span class="playlist-track-duration">'+esc(duration)+'</span>':'')+'</a></li>';
    }).join('')+'</ol>';
}

function storyCard({story,name,audio,title,recorded,created},index){
  const id='memorial-story-'+index;
  const text=story?'<p id="'+id+'" class="story story-preview" data-story-body>'+esc(story)+'</p>':'';
  const player=audio?'<audio class="story-audio" controls preload="none" data-title="playStoryRecording" aria-label="Play voice recording" src="/memorial-story-audio/'+encodeURIComponent(audio)+'"></audio>':'';
  const toggle=story?'<button class="small-button story-toggle" type="button" data-story-toggle data-t="readStory" '+
    'aria-expanded="false" aria-controls="'+id+'" hidden>Read more</button>':'';
  const heading=audio&&title?'<h3 class="story-recording-title">'+esc(title)+'</h3>':'';
  const date=audio?recordingDate(recorded,created,'story-recording-date'):'';
  return '<article class="memorial-story">'+heading+text+
    '<cite'+(name?'>'+esc(name):' data-t="anonymousStory">Anonymous')+'</cite>'+date+player+toggle+'</article>';
}

function storiesSection(stories){
  if(!stories.length)return '';
  const previewSlots=4;
  const remainingByType={written:2,audio:2};
  const preview=new Set();
  const overflow=[];
  stories.forEach(({audio},index)=>{
    const type=audio?'audio':'written';
    if(remainingByType[type]>0){
      preview.add(index);
      remainingByType[type]--;
    }else{
      overflow.push(index);
    }
  });
  for(const index of overflow.slice(0,previewSlots-preview.size))preview.add(index);

  const shown=[],archived=[];
  stories.forEach((story,index)=>{
    const cards=preview.has(index)?shown:archived;
    cards.push(storyCard(story,index));
  });
  return '<section class="memorial-section" id="stories"><h2 data-t="stories">Stories</h2>'+shown.join('')+
    (archived.length?'<details class="story-archive"><summary class="small-button">'+
      '<span data-t="viewAll">See all</span><span data-t="showFewerStories">Show fewer stories</span></summary>'+
      archived.join('')+'</details>':'')+'</section>';
}

function communityPlaylistCard(id){
  const playlist=encodeURIComponent(id);
  return '<article class="memorial-playlist community-playlist">'+
    '<h3 data-t="communityPlaylistName">Songs We Remember Marco By</h3>'+
    '<button class="small-button" type="button" data-community-songs data-t="communityAdd">Add a song</button>'+
    '<iframe class="memorial-player" title="Songs We Remember Marco By" referrerpolicy="strict-origin" '+
    'src="https://www.youtube-nocookie.com/embed/videoseries?list='+playlist+'&amp;playsinline=1" data-community-player '+
    'allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>'+
    '<p data-community-track-status hidden></p>'+
    '<ol class="playlist-tracks" data-community-tracks tabindex="0" data-title="playlistTracks" aria-label="Playlist tracks" hidden></ol>'+
    '<p><a href="https://www.youtube.com/playlist?list='+playlist+'" data-t="communityOpenYouTube">Open playlist on YouTube</a></p></article>';
}

export function renderMemorial(template,d,allowed,{memories=[],voiceNotes=[],stories=[],artwork=[],databaseUnavailable=false,communityPlaylist=''}={}){
  const video=youtubeId(d.youtube);
  const image=d.shareImage&&allowed.has(d.shareImage)?'https://marcoforever.com/memorial-photo/'+encodeURIComponent(d.shareImage):'';
  const fragments={
    cover:photo(allowed,d.cover,'memorial-cover crop-'+d.coverPosition,'',d.frames?.cover),
    biography:d.biography?'<p class="memorial-bio">'+esc(d.biography)+'</p>':'',
    montage:video?'<section class="memorial-section" id="montage"><iframe class="memorial-video" title="Marco’s tribute video" data-title="memorialVideoTitle" referrerpolicy="strict-origin" src="https://www.youtube-nocookie.com/embed/'+video+'?playsinline=1" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe><a data-t="watchMontage" href="https://www.youtube.com/watch?v='+video+'">Watch on YouTube</a></section>':'',
    memories:databaseUnavailable?'<p role="status" data-t="memorialUnavailable">Shared memories and uploads are temporarily unavailable.</p>':
      gallery('memories','memories','Memories',memories),
    'voice-notes':databaseUnavailable?'':voiceNotesSection(voiceNotes),
    stories:storiesSection(stories),
    artwork:gallery('artwork','artwork','Marco’s art',artwork),
    playlist:d.music.length||communityPlaylist?'<section class="memorial-section" id="playlist"><h2 data-t="playlist">Playlists</h2>'+
      (communityPlaylist?communityPlaylistCard(communityPlaylist):'')+
      d.music.filter(item=>!communityPlaylist||playlistEmbed(item.url)!=='https://www.youtube-nocookie.com/embed/videoseries?list='+communityPlaylist).map((item,index)=>{
        const embed=playlistEmbed(item.url);
        const youtubeMusic=new URL(item.url).hostname==='music.youtube.com';
        const spotify=embed.startsWith('https://open.spotify.com/');
        const linkLabel=youtubeMusic?['openYouTubeMusic','Open in YouTube Music']:spotify?['openSpotify','Open in Spotify']:null;
        const link='<a href="'+esc(item.url)+'" rel="noopener noreferrer"'+
          (linkLabel?' data-t="'+linkLabel[0]+'">'+linkLabel[1]:'>'+esc(item.label))+'</a>';
        const credit=item.credit?'<span class="playlist-credit">'+esc(item.credit)+'</span>':'';
        const open=!communityPlaylist&&index===0?' open':'';
        const panel='<details class="memorial-playlist playlist-disclosure"'+open+'><summary>'+
          '<span class="playlist-name">'+esc(item.label)+'</span>'+credit+'</summary>';
        if(!embed)return panel+'<p>'+link+'</p></details>';
        const referrer=embed.startsWith('https://www.youtube-nocookie.com/')?' referrerpolicy="strict-origin"':'';
        const hasTrackList=new URL(embed).searchParams.get('list')===marcosPlaylistId&&Boolean(referrer);
        return panel+
          '<iframe class="memorial-player" title="'+esc(item.label)+'" src="'+esc(embed)+'"'+referrer+
          ' allow="'+(hasTrackList?'autoplay; ':'')+'encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>'+
          (hasTrackList?playlistTrackList():'')+'<p>'+link+'</p></details>';
      }).join('')+'</section>':''
  };
  const blocks={title:esc(d.title),portrait:photo(allowed,d.portrait,'memorial-portrait crop-'+d.portraitPosition,'Marco Arango',d.frames?.portrait),
    subtitle:d.mode!=='gathering'?'<p class="tagline">'+esc(d.subtitle)+'</p>':''};
  const meta={'og:title':d.shareTitle||(d.mode!=='gathering'?d.title:''),'twitter:title':d.shareTitle||(d.mode!=='gathering'?d.title:''),
    'og:description':d.shareDescription,'twitter:description':d.shareDescription,'og:image':image,'og:image:secure_url':image,'twitter:image':image};
  const prepared=template.replace('</footer>', '<p><a href="/playlist-privacy.html">Playlist privacy / Privacidad de la lista</a></p></footer>').replace(/<meta property="((?:og|twitter):[^"]+)" content="([^"]*)">|<meta name="(twitter:[^"]+)" content="([^"]*)">/g,
    (tag,property,propertyValue,name)=>meta[property||name]?tag.replace(/content="[^"]*"/,()=>'content="'+esc(meta[property||name])+'"'):tag);
  return prepared.replace(/<title>[^<]*<\/title>|<!-- (title|portrait|subtitle) -->.*?<!-- \/\1 -->|<!-- (cover|biography|montage|memories|voice-notes|stories|artwork|playlist) -->/gs,
    (original,block,fragment)=>block?(blocks[block]||original.replace(/<!-- \/?\w+ -->/g,'')):fragment?fragments[fragment]:d.mode!=='gathering'?'<title>'+esc(d.title)+'</title>':original);
}

export function renderUploadPage(template,{artwork=false}={}){
  const section=name=>template.split('<!-- '+name+' -->')[1].split('<!-- /'+name+' -->')[0];
  const form=section('memory-upload').replace('<details class="contribution" id="contribute">','<details class="contribution" id="contribute" open>');
  return '<!doctype html><html lang="en" translate="no"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">'+
    '<title>'+(artwork?'Add artwork':'Add a memory')+' | MarcoForever</title><link rel="stylesheet" href="/style.css">'+
    '<script type="module" src="/app.js"></script></head>'+
    (artwork?'<body data-artwork-upload>':'<body data-family-upload>')+'<main class="page">'+section('upload-language')+
    (artwork?'<a class="small-button" href="/#artwork" data-t="backToArtwork">Back to Marco’s art</a>':
      '<a class="small-button" href="/family" data-t="backToFamily">Back to family memories</a>')+form+
    (artwork?'<p id="artworkUploadDone" hidden><a class="small-button" href="/#artwork" data-t="seeArtwork">See Marco’s art</a></p>':
      '<p id="familyUploadDone" hidden><a class="small-button" href="/family" data-t="seeFamilyMemories">See family memories</a></p>')+
    '</main></body></html>';
}
