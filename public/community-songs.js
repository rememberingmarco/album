import {setupCommunityPlayback} from './community-playback.js';

export function setupCommunitySongs({translate,request}){
  const opener=document.querySelector('[data-community-songs]');
  if(!opener)return;
  const addToTrackList=setupCommunityPlayback(opener.closest('.community-playlist'),{translate,request});
  const dialog=document.createElement('dialog');
  dialog.className='memory-viewer community-songs-dialog';
  dialog.setAttribute('aria-labelledby','community-songs-title');

  function label(tag,key){
    const element=document.createElement(tag);
    element.dataset.t=key;
    element.textContent=translate(key);
    return element;
  }
  const title=label('h2','communityAdd');
  title.id='community-songs-title';
  const header=document.createElement('header');
  header.className='gallery-header';
  const close=label('button','close');
  close.className='small-button';
  close.addEventListener('click',()=>dialog.close());
  header.append(title,close);

  const form=document.createElement('form');
  const name=label('label','communityQuery');
  name.htmlFor='community-song-query';
  const input=document.createElement('input');
  input.id=name.htmlFor;
  input.type='search';
  input.required=true;
  input.minLength=2;
  input.maxLength=120;
  input.autocomplete='off';
  const submit=label('button','communitySearch');
  submit.type='submit';
  submit.className='small-button';
  form.append(name,input,submit);

  const privacy=document.createElement('details');
  privacy.append(label('summary','communityPrivacy'),label('p','communityPrivacySummary'));
  const policies=document.createElement('ul');
  for(const [key,href] of [
    ['communityPrivacy','/playlist-privacy.html'],
    ['communityYouTubeTerms','https://www.youtube.com/t/terms'],
    ['communityGooglePrivacy','https://www.google.com/policies/privacy'],
    ['communityGoogleAccess','https://security.google.com/settings/security/permissions'],
    ['communityPrivacyContact','mailto:Marcoarango1986@gmail.com']
  ]){
    const row=document.createElement('li'),link=label('a',key);
    link.href=href;
    if(href.startsWith('https:')){link.target='_blank';link.rel='noopener noreferrer';}
    row.append(link);policies.append(row);
  }
  privacy.append(policies);
  const consent=document.createElement('label');
  consent.className='community-song-consent';
  const agree=document.createElement('input');
  agree.type='checkbox';agree.required=true;
  try{agree.checked=sessionStorage.getItem('community-youtube-privacy')==='accepted';}catch{}
  privacy.open=!agree.checked;
  agree.addEventListener('change',()=>{
    try{
      if(agree.checked)sessionStorage.setItem('community-youtube-privacy','accepted');
      else sessionStorage.removeItem('community-youtube-privacy');
    }catch{}
    submit.disabled=!agree.checked;
  });
  consent.append(agree,label('span','communityPrivacyAction'));
  form.append(consent);
  submit.disabled=!agree.checked;

  const status=document.createElement('p');
  status.setAttribute('role','status');
  const results=document.createElement('ul');
  results.dataset.title='communityResults';
  results.className='community-song-results';
  dialog.append(header,privacy,form,status,results);
  document.body.append(dialog);

  function setStatus(key){
    if(key)status.dataset.t=key;
    else delete status.dataset.t;
    status.textContent=key?translate(key):'';
  }
  function showError(error){
    const keys=['youtube_quota','expired_song_search','song_in_progress','rate_limited'];
    setStatus(keys.includes(error.message)?error.message:'youtube_unavailable');
  }
  async function call(action,payload){
    const headers={'Content-Type':'application/json'};
    const {ticket}=await request('/api/ticket',{method:'POST',headers,body:'{}'});
    return request('/api/community-songs/'+action,{method:'POST',headers,body:JSON.stringify({...payload,challenge:ticket,privacyAccepted:agree.checked})});
  }
  function resultRow(song){
    const row=document.createElement('li');
    const description=document.createElement('div');
    const link=document.createElement('a');
    link.href='https://www.youtube.com/watch?v='+encodeURIComponent(song.id);
    link.textContent=song.title;
    link.target='_blank';
    link.rel='noopener noreferrer';
    const channel=document.createElement('small');
    channel.textContent=song.channel;
    description.append(link,channel);
    const add=label('button','communityAddToYouTube');
    add.className='small-button';
    add.addEventListener('click',async()=>{
      if(!agree.checked){agree.focus();return;}
      add.disabled=true;
      add.dataset.t='communityAdding';
      add.textContent=translate('communityAdding');
      setStatus('');
      try{
        const result=await call('add',{video:song.id,proof:song.proof,expires:song.expires});
        if(!result.duplicate)addToTrackList(song);
        const message=result.duplicate?'communityDuplicate':'communityAdded';
        add.dataset.t=message;
        add.textContent=translate(message);
        setStatus(message);
      }catch(error){
        showError(error);
        add.disabled=false;
        add.dataset.t='communityAddToYouTube';
        add.textContent=translate('communityAddToYouTube');
      }
    });
    row.append(description,add);
    return row;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    results.replaceChildren();
    setStatus('communitySearching');
    try{
      const {items}=await call('search',{query:input.value});
      results.replaceChildren(...items.map(resultRow));
      setStatus(items.length?'':'communityEmpty');
    }catch(error){showError(error);}
    finally{submit.disabled=!agree.checked;}
  });
  opener.addEventListener('click',()=>{dialog.showModal();input.focus();});
  dialog.addEventListener('close',()=>opener.focus());
}
