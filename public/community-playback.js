export function shuffledTracks(ids,lastFirst,random=Math.random){
  const order=[...ids];
  for(let i=order.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [order[i],order[j]]=[order[j],order[i]];
  }
  if(order.length>1&&order[0]===lastFirst){
    const next=1+Math.floor(random()*(order.length-1));
    [order[0],order[next]]=[order[next],order[0]];
  }
  return order;
}

export function communityPlayerUrl(order,autoplay=false){
  const series=order.length>1;
  const path=series?'videoseries':order[0];
  return 'https://www.youtube-nocookie.com/embed/'+path+'?playsinline=1'+
    (series?'&playlist='+order.join(','):'')+(autoplay?'&autoplay=1':'');
}

export function setupCommunityPlayback(card,{translate,request}){
  const list=card.querySelector('[data-community-tracks]');
  const status=card.querySelector('[data-community-track-status]');
  const player=card.querySelector('[data-community-player]');
  const pending=new Map();
  let tracks=null,queue=[],storageKey='',loading=false,playerFocused=false;
  player.addEventListener('focus',()=>{playerFocused=true;},{once:true});

  function showStatus(key){
    status.hidden=!key;
    if(key)status.dataset.t=key;
    else delete status.dataset.t;
    status.textContent=key?translate(key):'';
  }

  function updateList(){
    const links=new Set([...list.querySelectorAll('[data-community-track]')].map(link=>link.dataset.communityTrack));
    for(const {id,title,channel} of tracks){
      if(links.has(id))continue;
      const row=document.createElement('li'),link=document.createElement('a'),artist=document.createElement('small');
      link.href='https://www.youtube.com/watch?v='+id;
      link.dataset.communityTrack=id;
      link.append(document.createTextNode(title));
      artist.className='playlist-track-duration';
      artist.textContent=channel;
      link.append(artist);
      row.append(link);
      list.append(row);
    }
    list.hidden=!tracks.length;
    showStatus(tracks.length?'':'communityNoTracks');
    if(!tracks.length){
      player.hidden=true;
      return;
    }
    if(!queue.length){
      let previous;
      try{previous=sessionStorage.getItem(storageKey);}catch{}
      queue=shuffledTracks(tracks.map(track=>track.id),previous);
      try{sessionStorage.setItem(storageKey,queue[0]);}catch{}
      if(player.hidden||(queue.length>1&&!playerFocused&&document.activeElement!==player)){
        player.src=communityPlayerUrl(queue);
      }
      player.hidden=false;
    }
  }

  async function load(){
    if(loading||tracks)return;
    loading=true;
    showStatus('communityTracksLoading');
    try{
      const {playlist,tracks:items}=await request('/api/community-songs/tracks',{signal:AbortSignal.timeout(12_000)},1);
      storageKey='marco-community-first:'+playlist;
      const known=new Set(items.map(track=>track.id));
      tracks=[...items,...[...pending.values()].filter(track=>!known.has(track.id))];
      pending.clear();
      updateList();
    }catch{
      showStatus('communityTrackListUnavailable');
    }finally{loading=false;}
  }

  list.addEventListener('click',event=>{
    const link=event.target.closest('[data-community-track]');
    if(!link||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    const id=link.dataset.communityTrack;
    player.src=communityPlayerUrl([id,...queue.filter(video=>video!==id)],true);
    const track=tracks?.find(item=>item.id===id);
    if(track)player.title=track.title;
    player.scrollIntoView({block:'nearest'});
  });

  if('IntersectionObserver' in window){
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      observer.disconnect();
      void load();
    },{rootMargin:'400px'});
    observer.observe(card);
  }else void load();

  return song=>{
    if(!tracks){pending.set(song.id,song);void load();return;}
    if(tracks.some(track=>track.id===song.id))return;
    tracks.push(song);
    if(queue.length)queue.push(song.id);
    updateList();
  };
}
