import {attachLocationSuggestions} from './family-location-suggestions.js';
import {t, localizeFamilyPage} from './family-language.js';
import {scanArchiveTranscripts} from '/family-transcription.js';
import {scanArchivePhotoText} from '/family-ocr.js';
import {foregroundPhotoRequestsPending, prepareArchivePreviews, previewImage} from '/family-photo-previews.js';
import {photoUrl} from '/photo-preview-policy.js';
import {localPhotoHash,similarPairs} from '/family-similarity.js';
import {editPhoto} from '/family-photo-editor.js';
import {compareMemoryDates, memoryYear} from '/family-dates.js';
localizeFamilyPage();
const $=id=>document.getElementById(id);
let offset=0,loading=false,records=[],view='recent',activeAlbum=null,albumData={albums:[],memberships:[]};
let semanticMode=false;
let selecting=false,selected=new Set(),visibleMedia=[],category='',searchTimer,loadGeneration=0;
const photoReturnKey='marco-photo-return';
const notice=document.createElement('div');
notice.className='archive-actions';
notice.hidden=true;
document.querySelector('.family-results-toolbar').after(notice);
function announce(message, undo){
  const status=node('span',message);
  status.setAttribute('role','status');
  const dismiss=node('button',t("Dismiss"),'small-button');
  dismiss.onclick=()=>{notice.hidden=true;$('archiveStatus').focus();};
  notice.replaceChildren(status);
  if(undo){
    const button=node('button',t("Undo"),'small-button');
    button.onclick=async()=>{
      button.disabled=true;
      try{await undo();renderArchive();announce(t("Memory restored from Trash."));}
      catch{status.textContent=t("Unable to undo. Please try again.");button.disabled=false;}
    };
    notice.append(button);
  }
  notice.append(dismiss);
  notice.hidden=false;
}
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
async function getPage(start,filtered=false){
  const params=new URLSearchParams({offset:String(start)});
  if(filtered){
    const query=$('search').value.trim();
    if(query)params.set('q',query);
    if(view==='discover'&&category)params.set('category',category);
  }
  const semantic=filtered&&semanticMode&&params.has('q');
  const path=semantic?'/api/family/semantic-search':'/api/family?'+params;
  const options={cache:'no-store',credentials:'same-origin'};
  if(semantic)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({query:params.get('q'),offset:start,category:params.get('category')||''})});
  async function read(){
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(path,{...options,signal:controller.signal});
      if(!response.ok){
        const quota=response.status===503&&response.headers.get('Retry-After')&&
          (await response.json().catch(()=>null))?.error==='database_daily_limit';
        throw Object.assign(Error('Archive unavailable'),{status:response.status,quota});
      }
      return await response.json();
    }finally{clearTimeout(timeout);}
  }
  try{return await read();}
  catch(error){
    if(semantic||error.quota||(error.status&&error.status!==429&&error.status<500))throw error;
    return read();
  }
}
async function saveMemory(f,action,value,dateSource){
  const payload={file_id:f.id,action,...(action==='details'?{context:value,date_source:dateSource}:{value})};
  const res=await fetch('/api/family/details',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(!res.ok)throw Error('Unable to save');
  if(action==='details'){
    const {display_name,...context}=value;
    f.context={...f.context,...context};
    if(display_name!==undefined)f.display_name=display_name;
    if(Object.hasOwn(value,'approximate_date'))f.date_source=value.approximate_date?(dateSource||'family'):'';
  }else f[action==='favorite'?'favorite':'trashed']=value?1:0;
}
async function deleteForever(f){
  if(!confirm(t("Permanently delete ")+f.name+t("? This removes the original file and cannot be undone. Download a backup first if you want to keep a copy.")))return false;
  const result=await fetch('/api/family/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:f.id,confirmation:'DELETE'})});
  if(!result.ok)throw Error('Unable to delete. Try again in Storage & cleanup.');
  return true;
}
function memoryMenu(f){
  const menu=node('details',undefined,'memory-menu'),summary=node('summary',t("More"));menu.append(summary);
  const trash=node('button',f.trashed?t("Restore memory"):t("Move to Trash"),'small-button');trash.type='button';trash.onclick=async()=>{
    trash.disabled=true;
    const movingToTrash=!f.trashed;
    try{
      await saveMemory(f,'trash',movingToTrash);
      document.querySelector('.memory-viewer[open]')?.close();
      renderArchive();
      announce(movingToTrash?t("Moved to Trash."):t("Memory restored from Trash."),movingToTrash?()=>saveMemory(f,'trash',false):undefined);
      notice.querySelector('button').focus();
    }catch{
      trash.disabled=false;
      const status=menu.querySelector('[role=status]')||node('p','','meta');
      status.setAttribute('role','status');
      status.textContent=t("We couldn’t save that. Please try again.");
      menu.append(status);
    }
  };
  menu.append(trash);
  if(f.mime.startsWith('image/')){
    const versions=node('button',t("See photo versions"),'small-button');
    versions.type='button';versions.onclick=()=>showPhotoVersions(f);menu.append(versions);
  }
  if(f.family_import&&!f.trashed){
    const permission=node('button',f.tribute_permission?t("Revoke montage permission"):t("Record montage permission"),'small-button');
    permission.type='button';permission.onclick=()=>editMontagePermission(f);menu.append(permission);
  }
  if(f.trashed){const remove=node('button',t("Delete permanently"),'small-button');remove.onclick=async()=>{try{if(await deleteForever(f)){document.querySelector('.memory-viewer[open]')?.close();reloadSearch();}}catch{$('archiveStatus').textContent='Unable to delete. Try again in Storage & cleanup.';}};menu.append(remove);}return menu;
}
async function showPhotoVersions(file){
  const dialog=node('dialog',undefined,'album-dialog'),body=node('div'),close=node('button',t("Done"),'small-button');
  close.type='button';close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  dialog.append(node('h2',t("See photo versions")),body,close);document.body.append(dialog);dialog.showModal();
  body.textContent=t("Loading photo versions…");
  try{
    const response=await fetch('/api/family/photo-versions?file='+encodeURIComponent(file.id));
    if(!response.ok)throw Error();
    const {versions}=await response.json();
    body.replaceChildren();
    for(const version of versions){
      const row=node('div',undefined,'storage-row'),details=node('div');
      const kind=version.original_id?t("Edited copy"):t("Original");
      const date=version.created?' · '+new Date(version.created).toLocaleDateString():'';
      details.append(node('strong',kind+(version.id===file.id?' · Current selection':'')+date),node('p',version.name,'meta'));
      row.append(details);
      if(version.state==='complete'){
        const open=node('a',t("View ")+kind.toLowerCase(),'small-button');
        open.href=photoUrl(version.id);open.target='_blank';open.rel='noopener';
        const download=node('a',t("Download file"),'small-button');download.href='/api/family/media/'+encodeURIComponent(version.id)+'?download=1';
        row.append(open,download);
        if(file.original_id&&!version.original_id&&!version.trashed){
          const edit=node('a',t("Edit original"),'small-button');
          edit.href='/family-photo-editor.html?file='+encodeURIComponent(version.id);
          row.append(edit);
        }
      }else row.append(node('span','Permanently deleted','meta'));
      body.append(row);
    }
  }catch{body.textContent=t("Unable to load photo versions. Try again.");}
}
function editMontagePermission(file){
  const granting=!file.tribute_permission;
  const dialog=node('dialog',undefined,'album-dialog');
  const error=node('p','','meta'),evidence=node('textarea'),confirmed=node('input');
  error.setAttribute('role','status');
  dialog.append(node('h2',granting?t("Record montage permission"):t("Revoke montage permission")),node('p',file.name));
  if(granting){
    evidence.maxLength=2000;confirmed.type='checkbox';
    const reference=node('label',t("Who owns this file or gave permission to use it?"),'memory-edit-label');
    reference.append(evidence);
    const affirmation=node('label',' The rights holder allows this file in the tribute montage.');
    affirmation.prepend(confirmed);
    dialog.append(reference,affirmation,node('p','Public gallery permission is managed separately in the memorial editor.','meta'));
  }else dialog.append(node('p','This memory will be excluded from future montage exports.'));
  const save=node('button',granting?t("Record permission"):t("Revoke permission"),'small-button'),cancel=node('button',t("Cancel"),'small-button');
  save.disabled=granting;
  const update=()=>{save.disabled=!confirmed.checked||!evidence.value.trim();};
  evidence.oninput=update;confirmed.onchange=update;
  save.onclick=async()=>{
    save.disabled=true;
    try{
      const response=await fetch('/api/family/montage-permission',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:file.id,granted:granting,confirmed:confirmed.checked,evidence:evidence.value})});
      if(!response.ok)throw Error();
      dialog.close();document.querySelector('.memory-viewer[open]')?.close();reloadSearch();
      if(view==='montage')await refreshAlbums();
    }catch{error.textContent='Unable to save permission. Please try again.';save.disabled=false;}
  };
  cancel.onclick=()=>dialog.close();
  dialog.append(error,save,cancel);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
async function attachPeopleSuggestions(input,wrap){
  const suggestions=node('div',undefined,'archive-actions');wrap.append(suggestions);
  try{
    const res=await fetch('/api/family/people',{cache:'no-store'});if(!res.ok)return;
    const {names}=await res.json();
    function draw(){
      suggestions.replaceChildren();const parts=input.value.split(/[,;\n]+/),tail=parts.pop().trim().toLocaleLowerCase();
      if(!tail)return;
      const chosen=new Set(parts.map(x=>x.trim().toLocaleLowerCase()));
      for(const name of names.filter(n=>n.toLocaleLowerCase().includes(tail)&&!chosen.has(n.toLocaleLowerCase())&&n.toLocaleLowerCase()!==tail).slice(0,6)){
        const button=node('button',name,'small-button');button.type='button';button.onclick=()=>{input.value=[...parts.map(p=>p.trim()).filter(Boolean),name].join(', ')+', ';input.focus();draw();};suggestions.append(button);
      }
    }
    input.addEventListener('input',draw);draw();
  }catch{/* Optional suggestions must not interrupt editing. */}
}
function attachDateAssistant(f,fields,dialog,acceptEstimate){
 const input=fields.approximate_date,button=node('button',t("Ask AI"),'small-button'),panel=node('section'),extra=node('textarea'),result=node('div');
 button.type='button';extra.placeholder='Optional extra context, such as a known event or approximate period';extra.maxLength=1000;extra.setAttribute('aria-label',t("Additional dating context"));extra.hidden=true;panel.append(button,extra,result);input.parentElement.after(panel);
 async function ask(){
  button.disabled=true;result.replaceChildren(node('p',t("Considering possible date clues…"),'meta'));
  try{
   const context=[['Existing date',input.value],['Location',fields.location.value],[t("Occasion"),fields.occasion.value],['Description',fields.description.value],['Additional context',extra.value]].filter(x=>x[1]).map(x=>x.join(': ')).join('\n').slice(0,3000);
   const res=await fetch('/api/family/photo-date',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:f.id,context})});
   if(!res.ok)throw Error(res.status===429?'AI is busy or the daily free allocation is exhausted. Try again later.':res.status===400?'This image format or size is not yet supported for AI dating.':'AI dating is temporarily unavailable.');
   const data=await res.json();if(!dialog.open)return;
   result.replaceChildren(node('strong',data.estimate?t("Suggested period: ")+data.estimate:t("No reliable estimate")),node('p',data.evidence,'meta'));
   if(data.estimate){const accept=node('button',t("Accept estimate"),'small-button');accept.type='button';accept.onclick=()=>{if(input.value&&input.value!==data.estimate&&!confirm(t("Replace the current date with this approximate AI estimate?")))return;input.value=data.estimate;acceptEstimate(data.estimate);result.replaceChildren(node('p',t("Estimate placed in date field. Save details to apply it."),'meta'));extra.hidden=true;};result.append(accept);}
   const reconsider=node('button',t("Add context and reconsider"),'small-button');reconsider.type='button';reconsider.onclick=()=>{extra.hidden=false;extra.focus();button.textContent=t("Reconsider with context");};
   const decline=node('button',t("Decline"),'small-button');decline.type='button';decline.onclick=()=>{result.replaceChildren();extra.hidden=true;extra.value='';button.textContent=t("Ask AI");};result.append(reconsider,decline);
  }catch(e){result.replaceChildren(node('p',e.message,'meta'));}finally{button.disabled=false;}
 }
 button.onclick=ask;
}
const memoryFields=[
  ['approximate_date','When was this taken?','Date',120],
  ['location','Where was this taken?','Location',200],
  ['people','Who is in this photo?','People',500],
  ['occasion','What was the occasion?','Occasion',200],
  ['description','Anything else you’d like to share?','Notes',1500]
];
const photoName=file=>file.display_name||file.name;

function editMemory(f,refreshViewer){
  const dialog=node('dialog',undefined,'album-dialog memory-details-editor');
  const heading=node('h2',t("About this memory"));
  const body=node('div',undefined,'memory-details-fields');
  dialog.append(heading,body);
  const fields={};
  const valueFor=key=>(key==='display_name'?f.display_name:f.context?.[key])||'';
  if(f.mime.startsWith('image/')){
    const wrap=node('label',t("Photo name"),'memory-edit-label');
    const input=node('input');
    input.maxLength=120;
    input.value=valueFor('display_name');
    input.placeholder=t("e.g. Marco’s school portrait");
    fields.display_name=input;
    wrap.append(input);
    body.append(wrap,node('p',t("Original filename")+ ' · '+f.name,'meta original-filename'));
  }
  for(const [key,label,,length] of memoryFields){
    const wrap=node('label',t(label),'memory-edit-label'),input=node(key==='description'?'textarea':'input');input.value=valueFor(key);input.maxLength=length;fields[key]=input;wrap.append(input);body.append(wrap);if(key==='people'){input.placeholder=t("Names separated by commas");attachPeopleSuggestions(input,wrap);}
    if(key==='location')attachLocationSuggestions(input);
  }
  const sourceLabels={family:t("Date supplied by family"),contributor:t("Date supplied by contributor"),ai_estimate:t("AI estimate accepted by family"),camera_exif:t("Verified original capture date")};
  const source=sourceLabels[f.date_source];
  const dateLabel=fields.approximate_date.parentElement;
  if(source)dateLabel.after(node('p',source,'meta'));
  if(f.camera_date&&f.date_source!=='camera_exif')dateLabel.after(node('p',t("Unverified capture date tag: ")+f.camera_date,'meta'));
  let estimate;
  fields.approximate_date.oninput=()=>{estimate=undefined;};
  if(f.mime.startsWith('image/')&&!f.trashed)attachDateAssistant(f,fields,dialog,value=>{estimate=value;});
  const error=node('p','','meta'),save=node('button',t("Save details"),'small-button'),cancel=node('button',t("Cancel"),'small-button');
  const hasChanges=()=>Object.entries(fields).some(([key,input])=>input.value.trim()!==valueFor(key))||estimate!==undefined;
  let saving=false;
  function discard(){
    if(!saving&&(!hasChanges()||confirm(t("Discard your unsaved changes?"))))dialog.close();
  }
  cancel.onclick=discard;
  dialog.oncancel=event=>{event.preventDefault();discard();};
  save.onclick=async()=>{
    save.disabled=true;
    saving=true;
    cancel.disabled=true;
    for(const input of Object.values(fields))input.disabled=true;
    const changes=Object.fromEntries(Object.entries(fields).filter(([key,input])=>input.value.trim()!==valueFor(key)).map(([key,input])=>[key,input.value.trim()]));
    if(estimate!==undefined)changes.approximate_date=estimate;
    try{
      if(Object.keys(changes).length)await saveMemory(f,'details',changes,estimate!==undefined?'ai_estimate':undefined);
      dialog.close();
      refreshViewer();
      renderArchive();
    }catch{error.textContent=t("We couldn’t save that. Please try again.");}
    finally{
      saving=false;
      save.disabled=false;
      cancel.disabled=false;
      for(const input of Object.values(fields))input.disabled=false;
    }
  };
  const footer=node('div',undefined,'memory-details-footer');
  error.setAttribute('role','status');
  footer.append(error,cancel,save);
  dialog.append(footer);
  dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
function fileCard(f){
  const card=node('div',undefined,'media-item compact-memory');
  const item=visibleMedia.find(x=>x.f.id===f.id);
  const thumb=node('button',undefined,'memory-tile');thumb.type='button';thumb.dataset.memoryId=f.id;thumb.setAttribute('aria-label',t("Open ")+photoName(f));
  if(f.mime.startsWith('image/')){
    const img=node('img',undefined,'memory-thumb'),placeholder=node('span',t("Loading photo…"),'tile-placeholder');
    img.hidden=true;img.loading='lazy';img.alt=photoName(f);
    img.addEventListener('preview-unavailable',()=>{img.hidden=true;placeholder.hidden=false;placeholder.textContent=t("Photo unavailable");});
    img.addEventListener('preview-loaded',()=>{img.hidden=false;placeholder.hidden=true;});
    thumb.append(img,placeholder);previewImage(img,f.id,{thumbnail:true});
  }else if(f.mime.startsWith('video/')){
    const image=node('img',undefined,'memory-thumb');
    const placeholder=node('span',t('▶ Video'),'tile-placeholder');
    const play=node('span','▶','video-thumb-play');
    image.alt='';image.loading='lazy';image.hidden=true;
    play.hidden=true;play.setAttribute('aria-hidden','true');
    image.addEventListener('preview-unavailable',()=>{image.hidden=true;placeholder.hidden=false;play.hidden=true;});
    image.addEventListener('preview-loaded',()=>{image.hidden=false;placeholder.hidden=true;play.hidden=false;});
    thumb.append(image,placeholder,play);previewImage(image,f.id,{onlyPrepared:true});
  }else thumb.append(node('span',t("♫ Recording"),'tile-placeholder'));
  thumb.onclick=()=>{if(selecting){toggleSelected(f.id);return;}openMemory(f.id);};
  if(selecting){const mark=node('span',selected.has(f.id)?'✓':'○','selection-mark');thumb.setAttribute('aria-pressed',String(selected.has(f.id)));thumb.append(mark);}
  else if(f.favorite&&!f.trashed)thumb.append(node('span','♥','favorite-mark'));
  const caption=f.display_name||f.context?.description;
  card.append(thumb,node('p',caption||f.name,caption?'tile-name':'tile-name original-filename'));
  if(item)card.append(node('p',t("Shared by ")+(item.s.name||t("Anonymous")),'meta'));
  return card;
}
function toggleSelected(id){if(selected.has(id))selected.delete(id);else selected.add(id);renderArchive();}
function resetSelection(){selecting=false;selected.clear();}
function renderSelection(){
  $('selectionTools').hidden=view==='stories'||view==='trash'||view==='montage'||$('kind').value==='story';
  $('selectionActions').hidden=!selecting;
  $('selectMode').textContent=selecting?t("Done"):t("Select");
  $('selectionCount').textContent=t(t("{count} selected"),{count:selected.size});
  $('bulkAlbum').disabled=!selected.size;$('bulkMontage').disabled=!selected.size;
}
function transcriptDetails(file){
  const panel=node('details'),content=node('div'),status=node('p','','meta'),more=node('button',t("Load more transcript"),'small-button');
  let after=-1,started=false;
  more.type='button';more.hidden=true;
  async function loadPart(){
    more.disabled=true;status.textContent=t("Loading transcript…");
    try{
      const endpoint='/api/family/transcript?file='+encodeURIComponent(file.id)+'&after='+after;
      const res=await fetch(endpoint);
      if(!res.ok)throw Error();
      const result=await res.json();
      for(const chunk of result.chunks){
        if(chunk.text)content.append(node('p',chunk.text,'story'));
        after=chunk.number;
      }
      more.hidden=!result.more;
      status.textContent=result.state==='complete'?t("Automatically transcribed text can contain errors."):'Partial transcript. Recognition may continue when the archive is open.';
    }catch{status.textContent=t("Unable to load the transcript.");more.hidden=false;}
    finally{more.disabled=false;}
  }
  more.onclick=loadPart;
  panel.ontoggle=()=>{if(panel.open&&!started){started=true;void loadPart();}};
  panel.append(node('summary',t("Transcript")),content,status,more);
  return panel;
}
function focusMemory(id){
  (document.querySelector('[data-memory-id="'+CSS.escape(id)+'"]')||$('archiveStatus')).focus({preventScroll:true});
}
function setUpVideo(video,url,file,message){
  // Native streaming stays first. Some embedded browsers omit the page's
  // sign-in on media element requests, even though same-origin fetch works.
  const maxBufferedVideo=64*1024*1024;
  const controller=new AbortController();
  let localUrl;
  let triedLocal=false;
  video.controls=true;
  video.playsInline=true;
  video.preload='metadata';

  function showFallback(){
    video.hidden=true;
    message.hidden=false;
    message.textContent=t('This video couldn’t play here. Try opening it on its own or download the original.');
    const open=node('a',t('Open video'),'small-button');
    open.href=url;
    open.target='_blank';
    open.rel='noopener';
    message.append(document.createTextNode(' '),open);
  }

  video.onloadedmetadata=()=>{
    video.hidden=false;
    message.hidden=true;
  };
  video.onerror=async()=>{
    if(controller.signal.aborted)return;
    if(triedLocal||!Number.isSafeInteger(file.size)||file.size<=0||file.size>maxBufferedVideo){
      showFallback();
      return;
    }
    triedLocal=true;
    message.hidden=false;
    message.textContent=t('Getting the video ready…');
    try{
      const res=await fetch(url,{credentials:'same-origin',signal:controller.signal});
      const declared=res.headers.get('Content-Length');
      if(!res.ok||(declared!==null&&Number(declared)!==file.size)){
        await res.body?.cancel();
        throw Error();
      }
      const blob=await res.blob();
      if(controller.signal.aborted)return;
      if(blob.size!==file.size)throw Error();
      localUrl=URL.createObjectURL(blob);
      video.src=localUrl;
    }catch{
      if(!controller.signal.aborted)showFallback();
    }
  };
  video.src=url;
  return ()=>{
    controller.abort();
    video.onerror=null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    if(localUrl)URL.revokeObjectURL(localUrl);
  };
}
function viewerIcon(symbol,label,className){
  const button=node('button',undefined,'viewer-icon '+className);
  button.type='button';
  button.setAttribute('aria-label',t(label));
  button.title=t(label);
  const icon=node('span',symbol);
  icon.setAttribute('aria-hidden','true');
  button.append(icon);
  return button;
}

function openMemory(id){
  let index=visibleMedia.findIndex(x=>x.f.id===id);
  if(index<0)return;
  const items=visibleMedia.slice(),dialog=node('dialog',undefined,'memory-viewer');
  let cleanVideo;
  function draw(){
    cleanVideo?.();
    cleanVideo=undefined;
    const {s,f}=items[index];dialog.replaceChildren();dialog.scrollTop=0;
    const top=node('div',undefined,'viewer-top');
    const close=viewerIcon('×','Close','viewer-close');
    const prev=viewerIcon('‹','Previous memory','viewer-prev');
    const next=viewerIcon('›','Next memory','viewer-next');
    const navigation=node('div',undefined,'viewer-pagination');
    close.autofocus=true;
    close.onclick=()=>dialog.close();
    prev.disabled=index===0;
    next.disabled=index===items.length-1;
    const step=delta=>{
      index+=delta;
      draw();
      const target=dialog.querySelector(delta<0?'.viewer-prev':'.viewer-next');
      (target.disabled?dialog.querySelector('.viewer-close'):target).focus();
    };
    prev.onclick=()=>step(-1);
    next.onclick=()=>step(1);
    const position=node('span',(index+1)+' / '+items.length,'viewer-count');
    position.setAttribute('aria-live','polite');
    navigation.append(prev,position,next);
    top.append(close,navigation);
    const url='/api/family/media/'+encodeURIComponent(f.id),tag=f.mime.startsWith('image/')?'img':f.mime.startsWith('video/')?'video':'audio',media=node(tag);
    media.className='viewer-media';
    const unavailable=node('p',t("Preview unavailable. You can download the original."),'meta');
    unavailable.hidden=true;
    media.onerror=()=>{media.hidden=true;unavailable.hidden=false;};
    if(tag==='img'){
      media.onerror=null;
      media.alt=photoName(f);
      const retry=node('button',t("Try again"),'small-button');
      retry.type='button';
      const load=()=>{
        media.hidden=true;unavailable.hidden=false;unavailable.textContent=t("Loading photo…");
        previewImage(media,f.id);
      };
      retry.onclick=load;
      media.addEventListener('preview-loaded',()=>{
        media.hidden=false;
        unavailable.hidden=media.dataset.photoResolution!=='thumbnail';
        if(!unavailable.hidden)unavailable.textContent=t("Preview · loading full size…");
      });
      media.addEventListener('original-unavailable',()=>{
        unavailable.hidden=false;
        unavailable.replaceChildren(t("Preview · full size couldn’t load.")+' ',retry);
      });
      media.addEventListener('preview-unavailable',()=>{
        media.hidden=true;unavailable.hidden=false;
        unavailable.replaceChildren(t("Preview unavailable. You can download the original.")+' ',retry);
      });
      unavailable.setAttribute('role','status');
      load();
    }else if(tag==='video'){cleanVideo=setUpVideo(media,url,f,unavailable);}else{media.src=url;media.controls=true;media.preload='metadata';}
    let openFullSize;
    if(tag==='img'){
      openFullSize=node('a',t("Open full size"),'small-button viewer-full-size');
      openFullSize.href=url;
      media.addEventListener('preview-loaded',()=>{
        openFullSize.href=media.dataset.originalReady==='1'?media.src:url;
      });
      openFullSize.target='_blank';
      openFullSize.rel='noopener';
    }
    const actions=node('div',undefined,'viewer-actions'),download=node('a',t("Download"),'small-button');download.href=url+'?download=1';download.download=f.name;
    if(!f.trashed){const favorite=node('button',f.favorite?t("♥ Favorited"):t("♡ Favorite"),'small-button');favorite.setAttribute('aria-pressed',String(Boolean(f.favorite)));favorite.onclick=async()=>{favorite.disabled=true;try{await saveMemory(f,'favorite',!f.favorite);draw();}catch{favorite.disabled=false;error.textContent=t("Unable to save favorite.");}};const add=node('button',t("Add to album"),'small-button');add.onclick=()=>chooseAlbum(f);actions.append(favorite,add);if(f.tribute_permission){const montage=node('button',t("Add to montage"),'small-button');montage.onclick=async()=>{try{await refreshAlbums();const picker=node('dialog',undefined,'album-dialog'),select=node('select');for(const a of albumData.albums.filter(a=>isMontageAlbum(a.id))){const opt=node('option',albumPath(a));opt.value=a.id;select.append(opt);}const save=node('button',t("Add memory"),'small-button'),cancel=node('button',t("Cancel"),'small-button');save.onclick=async()=>{save.disabled=true;try{await montageAction({action:'add',album_id:select.value,file_id:f.id});picker.close();error.textContent=t("Added to montage.");}catch{save.disabled=false;error.textContent=t("Unable to add to montage.");}};cancel.onclick=()=>picker.close();picker.append(node('h2',t("Add to montage")),select,save,cancel);picker.onclose=()=>picker.remove();document.body.append(picker);picker.showModal();}catch{error.textContent=t("Unable to open montage.");}};actions.append(montage);}}
    const error=node('p','','meta');error.setAttribute('role','status');actions.append(download);if(tag==='img'&&!f.trashed){const editPhotoButton=node('button',t("Edit photo"),'small-button');editPhotoButton.onclick=()=>{
      try{
        sessionStorage.setItem(photoReturnKey,JSON.stringify({id:f.id,view,activeAlbum,category,semanticMode,search:$('search').value,kind:$('kind').value,permission:$('permission').value,offset,scroll:window.scrollY}));
      }catch{/* The editor still works when browser storage is unavailable. */}
      editPhoto(f);
    };actions.append(editPhotoButton);if(f.original_id){const original=node('a',t("View original"),'small-button');original.href='/api/family/media/'+encodeURIComponent(f.photo_root_id||f.original_id);original.target='_blank';original.rel='noopener';actions.append(original);}}
    if(['albums','montage'].includes(view)&&activeAlbum&&!f.trashed&&f.mime.startsWith('image/')){const cover=node('button',t("Use as album cover"),'small-button');cover.onclick=async()=>{try{await albumAction({action:'cover',album_id:activeAlbum,file_id:f.id});dialog.close();}catch{error.textContent=t("Unable to set cover.");}};actions.append(cover);}
    if(activeAlbum==='marco-memories'&&view==='albums'){
      const curate=node('a',t('Manage Homepage Memories'),'small-button');curate.href='/family-memorial.html#homepage-memories';actions.append(curate);
    }
    if(['albums','montage'].includes(view)&&activeAlbum&&activeAlbum!=='marco-memories'){
      const inMontage=view==='montage';
      const remove=node('button',inMontage?t("Remove from montage"):t("Remove from album"),'small-button');
      remove.onclick=async()=>{
        const albumId=activeAlbum;
        remove.disabled=true;
        try{
          await albumAction({action:'remove',album_id:albumId,file_id:f.id});
          dialog.close();
          announce(inMontage?t("Removed from montage. The original is still in the collection."):t("Removed from album. The original is still in the collection."));
        }catch{error.textContent=t("Unable to remove. Please try again.");remove.disabled=false;}
      };
      actions.append(remove);
    }
    const details=node('section',undefined,'viewer-details');
    const heading=node('h2',t("About this memory"));
    heading.id='viewer-details-title';
    dialog.setAttribute('aria-labelledby',heading.id);
    const editDetails=node('button',t("Edit details"),'small-button viewer-edit-details');
    editDetails.type='button';
    editDetails.onclick=()=>editMemory(f,()=>{
      const scroll=dialog.scrollTop;
      draw();
      dialog.scrollTop=scroll;
      dialog.querySelector('.viewer-edit-details').focus({preventScroll:true});
    });
    const detailsTop=node('div',undefined,'viewer-details-top');
    detailsTop.append(heading,editDetails);
    details.append(detailsTop);
    details.append(node('p',photoName(f),f.display_name?'viewer-photo-name':'viewer-filename original-filename'));
    details.append(node('p',t("Shared by ")+(s.name||t("Anonymous"))+' · '+(f.tribute_permission?t("Tribute permission recorded"):t("Just for family")),'meta viewer-credit'));
    const context=node('dl',undefined,'archive-context viewer-context');
    for(const [key,,label] of memoryFields){
      if(f.context?.[key])context.append(node('dt',t(label)),node('dd',f.context[key]));
    }
    if(context.children.length)details.append(context);
    else details.append(node('p',t("No details yet."),'meta viewer-empty-details'));
    if(f.transcript_chunks)details.append(transcriptDetails(f));
    if(f.recognized_text){const extracted=node('details');extracted.append(node('summary',t("Text recognized in this photo")),node('p',f.recognized_text,'story'));details.append(extracted);}
    dialog.append(top,media);
    if(openFullSize){
      const tools=node('div',undefined,'viewer-photo-tools');
      tools.append(unavailable,openFullSize);
      dialog.append(tools);
    }else dialog.append(unavailable);
    dialog.append(details,actions,error,memoryMenu(f));
  }
  dialog.addEventListener('keydown',e=>{
    if(e.target.matches('input,textarea,video,audio'))return;
    const button=e.key==='ArrowLeft'?dialog.querySelector('.viewer-prev'):e.key==='ArrowRight'?dialog.querySelector('.viewer-next'):null;
    if(button&&!button.disabled){e.preventDefault();button.click();}
  });
  dialog.onclose=()=>{cleanVideo?.();const lastId=items[index].f.id;dialog.remove();renderArchive();if(notice.hidden||!notice.contains(document.activeElement))focusMemory(lastId);};document.body.append(dialog);draw();dialog.showModal();
}
function memoryCard(s){
  const card=node('article',undefined,'memory'),title=node('h2',s.name||t("Anonymous"));
  const when=new Date(s.created).toLocaleString(document.documentElement.lang);
  const status=s.status==='submitted'?t("Complete"):t("Partial upload");
  const permission=s.consent?t("Tribute permission recorded"):t("Just for family");
  card.append(title,node('p',when+' · '+status,'meta'),node('p',permission,'meta'));
  if(s.story)card.append(node('p',s.story,'story'));
  const gallery=node('div',undefined,'media-grid');for(const f of s.files)gallery.append(fileCard(f));card.append(gallery);return card;
}
async function load(){
  if(loading)return;loading=true;const generation=loadGeneration;$('more').disabled=true;$('retryArchive').hidden=true;
  try{
    const data=await getPage(offset,true);if(generation!==loadGeneration)return;
    for(const s of data.submissions)if(!records.some(r=>r.id===s.id))records.push(s);
    offset+=data.submissions.length;$('more').hidden=!data.more;renderArchive();
    if(offset===data.submissions.length)scheduleBackgroundMedia();
  }catch(error){
    if(generation===loadGeneration){
      $('archiveStatus').textContent=t(error.quota?"Memories are temporarily unavailable because the database reached its daily limit.":
        error.status===401?"Your family sign-in has expired.":"Couldn’t load memories.");
      $('retryArchive').hidden=Boolean(error.quota);
    }
  }
  finally{if(generation===loadGeneration){loading=false;$('more').disabled=false;}}
}
$('retryArchive').onclick=load;
function reloadSearch(){loadGeneration++;loading=false;offset=0;records=[];resetSelection();$('memories').replaceChildren();$('archiveStatus').textContent=t("Finding memories…");load();}
function renderDiscover(){
  $('discoverTools').hidden=view!=='discover';if(view!=='discover')return;
  const labels=[['',t("All categories")],['celebrations',t("Celebrations")],['holidays',t("Holidays")],['outdoors',t("Outdoors")],['travel',t("Travel")],['music',t("Music")],['gatherings',t("Gatherings")],['videos',t("Videos")],['recordings',t("Voice recordings")]];
  $('discoverCategories').replaceChildren(...labels.map(([id,label])=>{const button=node('button',label,'small-button');button.type='button';button.setAttribute('aria-pressed',String(category===id));button.onclick=()=>{category=id;reloadSearch();};return button;}));
}
async function refreshAlbums(){const r=await fetch('/api/family/albums',{cache:'no-store'});if(!r.ok)throw Error('Albums unavailable');albumData=await r.json();}
async function albumAction(data){
  const response=await fetch('/api/family/albums',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!response.ok)throw Error('Unable to save');
  const result=await response.json();
  await refreshAlbums();
  return result;
}
const albumLabel=album=>album.id==='marco-memories'?t('Homepage Memories'):album.name;
function albumPath(a){const names=[albumLabel(a)],seen=new Set([a.id]);while(a.parent_id){a=albumData.albums.find(x=>x.id===a.parent_id);if(!a||seen.has(a.id))break;seen.add(a.id);names.unshift(albumLabel(a));}return names.join(' / ');}
async function chooseAlbum(f){
  try{await refreshAlbums();const dialog=node('dialog',undefined,'album-dialog'),title=node('h2',t("Add to album"));dialog.append(title);
  for(const a of albumData.albums.filter(a=>!isMontageAlbum(a.id)&&a.id!=='marco-memories')){const label=node('label',undefined,'album-choice'),cb=node('input');cb.type='checkbox';cb.checked=albumData.memberships.some(m=>m.album_id===a.id&&m.file_id===f.id);cb.onchange=async()=>{cb.disabled=true;try{await albumAction({action:cb.checked?'add':'remove',album_id:a.id,file_id:f.id});}catch{cb.checked=!cb.checked;$('archiveStatus').textContent=t("Unable to save album change.");}finally{cb.disabled=false;}};label.append(cb,document.createTextNode(albumPath(a)));dialog.append(label);}
  const create=node('button',t("Create album"),'small-button');create.onclick=async()=>{const name=prompt(t("Album name"));if(!name?.trim())return;try{await albumAction({action:'create',name});dialog.close();chooseAlbum(f);}catch{$('archiveStatus').textContent=t("Unable to create album.");}};
  const close=node('button',t("Done"),'small-button');close.onclick=()=>dialog.close();dialog.append(create,close);dialog.onclose=()=>{dialog.remove();renderArchive();};document.body.append(dialog);dialog.showModal();
  }catch{$('archiveStatus').textContent=t("Unable to open albums.");}
}
const MONTAGE='marco-montage';
function isMontageAlbum(id){const seen=new Set();while(id&&!seen.has(id)){if(id===MONTAGE)return true;seen.add(id);id=albumData.albums.find(a=>a.id===id)?.parent_id;}return false;}
async function montageAction(data){const res=await fetch('/api/family/montage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!res.ok)throw Error('Unable to save montage');await refreshAlbums();}
function albumPositions(id){
  return new Map((albumData.order||[]).filter(row=>row.album_id===id).map(row=>[row.item_id,row.position]));
}
function renderAlbums(){
  $('albumTools').hidden=!['albums','montage'].includes(view);$('montageTools').hidden=view!=='montage';if(!['albums','montage'].includes(view))return;
  const current=albumData.albums.find(a=>a.id===activeAlbum);$('albumTitle').textContent=current?albumLabel(current):t("Your albums");$('albumBack').hidden=!current||current.id===MONTAGE;
  const parent=albumData.albums.find(a=>a.id===current?.parent_id);
  $('albumBack').textContent=parent?t("Back to ")+parent.name:t("Back to albums");$('manageAlbum').hidden=!current||current.id===MONTAGE;$('newAlbum').textContent=view==='montage'?t("Add chapter"):t("New album");$('downloadAlbum').hidden=!current;if(current){$('downloadAlbum').href=(view==='montage'?'/api/family/montage-export?id=':'/api/family/album-export?id=')+encodeURIComponent(current.id);$('downloadAlbum').textContent=view==='montage'?t("Download this chapter"):t("Download album");}
  const positions=albumPositions(activeAlbum);
  const folders=albumData.albums.filter(a=>a.id!==MONTAGE&&(a.parent_id||null)===activeAlbum);
  folders.sort((a,b)=>(positions.get('a:'+a.id)??Infinity)-(positions.get('a:'+b.id)??Infinity));
  $('albumFolders').replaceChildren(...folders.map(a=>{const button=node('button',undefined,'album-tile');button.type='button';const cover=node('div',undefined,'album-cover');if(a.cover_id){const img=node('img');img.alt='';img.loading='lazy';img.hidden=true;img.addEventListener('preview-loaded',()=>{img.hidden=false;});cover.append(img);previewImage(img,a.cover_id,{thumbnail:true});}else cover.append(node('span','📁'));button.append(cover,node('span',albumLabel(a)));button.onclick=()=>{resetSelection();activeAlbum=a.id;renderArchive();};return button;}));
}
function renderMontageOrder(){
  if(view!=='montage')return;
  const box=$('montageOrder');box.replaceChildren();
  const children=albumData.albums.filter(a=>a.parent_id===activeAlbum).map(a=>({id:'a:'+a.id,label:a.name}));
  const members=(albumData.montage_items||[]).filter(m=>m.album_id===activeAlbum).map(m=>({id:'f:'+m.id,label:m.name}));
  const order=new Map((albumData.order||[]).filter(o=>o.album_id===activeAlbum).map(o=>[o.item_id,o.position]));
  const items=[...children,...members].sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9));
  items.forEach((item,i)=>{const row=node('div',undefined,'archive-actions'),up=node('button','↑','small-button'),down=node('button','↓','small-button');up.setAttribute('aria-label','Move '+item.label+' up');down.setAttribute('aria-label','Move '+item.label+' down');up.disabled=i===0;down.disabled=i===items.length-1;
    const move=async delta=>{const list=items.map(x=>x.id);[list[i],list[i+delta]]=[list[i+delta],list[i]];try{await montageAction({action:'order',album_id:activeAlbum,items:list});renderArchive();}catch{$('archiveStatus').textContent=t("Unable to save order.");}};
    up.onclick=()=>move(-1);down.onclick=()=>move(1);row.append(node('span',String(i+1)+'. '+item.label),up,down);
    if(item.id.startsWith('f:')){const edit=node('button',t("Notes"),'small-button');edit.onclick=()=>editMontageNotes(item.id.slice(2),item.label);row.append(edit);}
    box.append(row);
  });
}
function editMontageNotes(fileId,label){
  const albumId=activeAlbum,existing=(albumData.notes||[]).find(n=>n.album_id===albumId&&n.file_id===fileId)||{};
  const dialog=node('dialog',undefined,'album-dialog'),caption=node('input'),note=node('textarea'),error=node('p','','meta');caption.value=existing.caption||'';caption.maxLength=500;note.value=existing.note||'';note.maxLength=4000;
  const a=node('label',t("Caption (optional)"),'memory-edit-label'),z=node('label',t("Editing notes (optional)"),'memory-edit-label');a.append(caption);z.append(note);
  const save=node('button',t("Save"),'small-button'),cancel=node('button',t("Cancel"),'small-button');save.onclick=async()=>{save.disabled=true;try{await montageAction({action:'notes',album_id:albumId,file_id:fileId,caption:caption.value,note:note.value});dialog.close();renderArchive();}catch{save.disabled=false;error.textContent=t("Unable to save notes.");}};cancel.onclick=()=>dialog.close();dialog.append(node('h2',label),a,z,save,cancel,error);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
function latestPhotoVersions(files){
  if(!['recent','timeline','discover'].includes(view))return files;
  const latest=new Map();
  for(const file of files){
    if(!file.photo_root_id||file.trashed)continue;
    const previous=latest.get(file.photo_root_id);
    if(!previous||file.photo_edit_created>previous.photo_edit_created||
      (file.photo_edit_created===previous.photo_edit_created&&file.id>previous.id)){
      latest.set(file.photo_root_id,file);
    }
  }
  const seen=new Set();
  return files.flatMap(file=>{
    if(!file.photo_root_id)return [file];
    if(file.trashed||seen.has(file.photo_root_id))return [];
    seen.add(file.photo_root_id);
    return [latest.get(file.photo_root_id)];
  });
}
function renderArchive(){renderAlbums();renderDiscover();visibleMedia=[];
  const kind=$('kind').value,permission=$('permission').value;
  const visible=records.filter(s=>{
    if(kind==='story'&&!s.story&&view!=='trash'&&view!=='favorites')return false;
    if(!['all','story'].includes(kind)&&!s.files.some(f=>f.mime.startsWith(kind+'/')))return false;
    return true;
  });
  const out=$('memories');out.replaceChildren();
  const showingStories=view==='stories'||(kind==='story'&&view!=='trash'&&view!=='favorites');
  const hasFilters=Boolean($('search').value.trim()||kind!=='all'||permission!=='all'||category);
  $('clearFilters').hidden=!hasFilters;
  const stories=showingStories?visible.filter(s=>s.story&&(permission==='all'||Boolean(s.consent)===(permission==='yes'))):[];
  if(showingStories){
    for(const s of stories)out.append(memoryCard({...s,files:[]}));
    if(!stories.length)out.append(node('p',!$('more').hidden?t("No stories on this page. Load more to keep looking."):hasFilters?t("No stories match these filters."):t("Written memories will appear here."),'meta'));
  }
  else{
    const groups=new Map();
    for(const s of visible)for(const f of latestPhotoVersions(s.files)){
      if(view==='trash'?!f.trashed:f.trashed)continue;
      if(view==='favorites'&&!f.favorite)continue;
      if(kind!=='all'&&kind!=='story'&&!f.mime.startsWith(kind+'/'))continue;
      if(['albums','montage'].includes(view)&&(!activeAlbum||!albumData.memberships.some(m=>m.album_id===activeAlbum&&m.file_id===f.id)))continue;
      if(permission!=='all'&&Boolean(f.tribute_permission)!==(permission==='yes'))continue;
      if(view==='montage'&&!f.tribute_permission)continue;
      const key=semanticMode?t("Search by meaning"):view==='timeline'?memoryYear(f.context?.approximate_date):['albums','montage'].includes(view)?t("Memories"):new Date(s.created).toLocaleDateString(document.documentElement.lang,{year:'numeric',month:'long',day:'numeric'});
      if(!groups.has(key))groups.set(key,[]);groups.get(key).push({s,f});
    }
    const keys=[...groups.keys()];if(view==='timeline')keys.sort((a,b)=>compareMemoryDates(groups.get(a)[0].f.context.approximate_date,groups.get(b)[0].f.context.approximate_date));
    if(view==='albums'||view==='montage'){
      const positions=albumPositions(activeAlbum);
      for(const group of groups.values())group.sort((a,b)=>(positions.get('f:'+a.f.id)??Infinity)-(positions.get('f:'+b.f.id)??Infinity));
    }
    visibleMedia=keys.flatMap(key=>groups.get(key));for(const key of keys){out.append(node('h2',t(key)));const gallery=node('div',undefined,'media-grid compact-grid');for(const {f} of groups.get(key))gallery.append(fileCard(f));out.append(gallery);}
    if(!keys.length)out.append(node('p',!$('more').hidden?t("No matches on this page. Load more to keep looking."):hasFilters?t("No memories match these filters."):view==='albums'?t("Add memories to this album when you like."):view==='trash'?t("Trash is empty."):view==='favorites'?t("Tap the heart on any memory to save it here."):t("No memories yet. When you’re ready, bring a little piece of Marco here."),'meta'));
  }
  renderMontageOrder();renderSelection();$('archiveStatus').textContent=showingStories?t(t("{count} stories"),{count:stories.length}):t(t("{count} memories"),{count:visibleMedia.length});
  $('archiveTotals').textContent=records.length+' loaded contributions · '+records.reduce((n,s)=>n+s.files.length,0)+' files'+(!$('more').hidden?' · Load more to search additional memories':'');
}
$('search').addEventListener('input',()=>{semanticMode=false;clearTimeout(searchTimer);searchTimer=setTimeout(reloadSearch,250);});
$('semanticSearch').onclick=()=>{if(!$('search').value.trim())return;clearTimeout(searchTimer);semanticMode=true;reloadSearch();};
for(const filter of ['kind','permission'])$(filter).addEventListener('change',()=>{resetSelection();renderArchive();});
$('clearFilters').onclick=()=>{
  clearTimeout(searchTimer);
  $('search').value='';
  $('kind').value='all';
  $('permission').value='all';
  category='';
  semanticMode=false;
  reloadSearch();
  $('search').focus();
};
$('more').onclick=load;
document.querySelectorAll('[data-view]').forEach(button=>button.onclick=async()=>{resetSelection();const previous=view;view=button.dataset.view;activeAlbum=view==='montage'?MONTAGE:null;if(previous==='discover'&&view!=='discover'){category='';reloadSearch();}document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));if(['albums','montage'].includes(view))try{await refreshAlbums();}catch{$('archiveStatus').textContent=t("Albums unavailable.");}renderArchive();});
$('albumBack').onclick=()=>{resetSelection();activeAlbum=albumData.albums.find(a=>a.id===activeAlbum)?.parent_id||null;renderArchive();};
$('newAlbum').onclick=async()=>{const name=prompt(t("Album name"));if(!name?.trim())return;try{await albumAction({action:'create',name,parent_id:activeAlbum});renderArchive();}catch{$('archiveStatus').textContent=t("Unable to create album.");}};

$('refresh').onclick=reloadSearch;
$('export').onclick=async()=>{
  const button=$('export');button.disabled=true;
  try{
    let start=0,more=true;const list=[];
    while(more){const page=await getPage(start);list.push(...page.submissions);start+=page.submissions.length;more=page.more&&page.submissions.length>0;}
    const blob=new Blob([JSON.stringify({archive:'Remembering Marco',exported:new Date().toISOString(),submissions:list},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=node('a');a.href=url;a.download='marco-memory-index.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch{$('archiveStatus').textContent='Export failed';}finally{button.disabled=false;}
};
$('selectMode').onclick=()=>{if(selecting)resetSelection();else selecting=true;renderArchive();};
$('selectAll').onclick=()=>{for(const {f} of visibleMedia)selected.add(f.id);renderArchive();};
$('bulkAlbum').onclick=async()=>{
  try{await refreshAlbums();const dialog=node('dialog',undefined,'album-dialog'),error=node('p','','meta');dialog.append(node('h2','Add '+selected.size+' memories to an album'));
    const select=node('select');for(const a of albumData.albums.filter(a=>!isMontageAlbum(a.id)&&a.id!=='marco-memories')){const option=node('option',albumPath(a));option.value=a.id;select.append(option);}dialog.append(select);
    const create=node('button',t("New album"),'small-button');create.onclick=async()=>{const name=prompt(t("Album name"));if(!name?.trim())return;try{const {id}=await albumAction({action:'create',name});const a=albumData.albums.find(album=>album.id===id);const option=node('option',albumPath(a));option.value=a.id;select.append(option);select.value=a.id;save.disabled=false;}catch{error.textContent=t("Unable to create album.");}};
    const save=node('button',t("Add memories"),'small-button');save.disabled=!select.options.length;save.onclick=async()=>{save.disabled=true;try{const ids=[...selected];for(let i=0;i<ids.length;i+=50)await albumAction({action:'bulk_add',album_id:select.value,file_ids:ids.slice(i,i+50)});resetSelection();dialog.close();renderArchive();}catch{error.textContent='Some memories may already have been added. Retry safely.';save.disabled=false;}};
    const cancel=node('button',t("Cancel"),'small-button');cancel.onclick=()=>dialog.close();dialog.append(create,save,cancel,error);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
  }catch{$('archiveStatus').textContent=t("Unable to open albums.");}
};
async function arrangeAlbum(albumId){
  const dialog=node('dialog',undefined,'album-dialog'),list=node('div');
  const save=node('button',t("Save order"),'small-button'),cancel=node('button',t("Cancel"),'small-button'),error=node('p','','meta');
  save.disabled=true;cancel.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  dialog.append(node('h2',t("Arrange album")),list,error,save,cancel);document.body.append(dialog);dialog.showModal();
  try{
    const response=await fetch('/api/family/albums?contents='+encodeURIComponent(albumId));
    if(!response.ok)throw Error();
    const {items}=await response.json();
    function draw(){
      list.replaceChildren();
      items.forEach((item,index)=>{
        const row=node('div',undefined,'storage-row');row.append(node('span',item.name));
        for(const [offset,label] of [[-1,'up'],[1,'down']]){
          const button=node('button',offset===-1?'↑':'↓','small-button');button.disabled=!items[index+offset];
          button.setAttribute('aria-label','Move '+item.name+' '+label);
          button.onclick=()=>{[items[index],items[index+offset]]=[items[index+offset],items[index]];draw();};
          row.append(button);
        }
        list.append(row);
      });
      save.disabled=items.length<2;
    }
    draw();
    save.onclick=async()=>{
      save.disabled=true;
      try{await albumAction({action:'order',album_id:albumId,items:items.map(item=>item.id)});dialog.close();renderArchive();}
      catch{error.textContent='Unable to save order. Please try again.';save.disabled=false;}
    };
  }catch{error.textContent=t("Unable to load album contents.");}
}
$('manageAlbum').onclick=async()=>{
  try{await refreshAlbums();const current=albumData.albums.find(a=>a.id===activeAlbum);if(!current)return;
    if(['marco-memories','marco-art'].includes(current.id)){location.href='/family-memorial.html'+(current.id==='marco-memories'?'#homepage-memories':'#homepage');return;}
    const dialog=node('dialog',undefined,'album-dialog'),name=node('input'),parent=node('select'),error=node('p','','meta');name.value=current.name;const root=node('option',t("Main albums"));root.value='';parent.append(root);
    for(const a of albumData.albums.filter(a=>isMontageAlbum(a.id)===isMontageAlbum(current.id))){let p=a,seen=new Set();while(p&&p.id!==current.id&&!seen.has(p.id)){seen.add(p.id);p=albumData.albums.find(x=>x.id===p.parent_id);}if(p?.id===current.id)continue;const opt=node('option',albumPath(a));opt.value=a.id;parent.append(opt);}
    parent.value=current.parent_id||'';const nameLabel=node('label',t("Album name"),'memory-edit-label'),parentLabel=node('label',t("Inside album"),'memory-edit-label');nameLabel.append(name);parentLabel.append(parent);
    const save=node('button',t("Save changes"),'small-button');save.onclick=async()=>{save.disabled=true;try{if(name.value.trim()!==current.name)await albumAction({action:'rename',album_id:current.id,name:name.value});if(parent.value!==(current.parent_id||''))await albumAction({action:'move',album_id:current.id,parent_id:parent.value||null});dialog.close();renderArchive();}catch{error.textContent='Unable to save all changes. Please try again.';save.disabled=false;}};
    const cancel=node('button',t("Cancel"),'small-button');cancel.onclick=()=>dialog.close();const auto=node('button',t("Use automatic cover"),'small-button');auto.onclick=async()=>{try{await albumAction({action:'cover',album_id:current.id,file_id:null});dialog.close();renderArchive();}catch{error.textContent=t("Unable to reset cover.");}};
    const remove=node('button',t("Remove album"),'small-button');remove.onclick=async()=>{if(!confirm(t("Remove this album? Original memories will remain in All Memories. Any subalbums will be moved up one level.")))return;remove.disabled=true;try{await albumAction({action:'remove_album',album_id:current.id});activeAlbum=current.parent_id||null;dialog.close();renderArchive();}catch{remove.disabled=false;error.textContent=t("Unable to remove album.");}};
    dialog.append(node('h2',t("Manage album")),nameLabel,parentLabel,save,cancel,auto);
    if(!isMontageAlbum(current.id)){
      const arrange=node('button',t("Arrange album"),'small-button');
      arrange.onclick=()=>{dialog.close();void arrangeAlbum(current.id);};
      dialog.append(arrange);
    }
    dialog.append(remove,error);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
  }catch{$('archiveStatus').textContent=t("Unable to open album settings.");}
};
$('bulkMontage').onclick=async()=>{
  const selectedIds=[...selected],eligible=records.flatMap(s=>s.files).filter(f=>f.tribute_permission&&!f.trashed&&selected.has(f.id)).map(f=>f.id);
  if(!eligible.length){$('archiveStatus').textContent=t("No selected memories have tribute permission.");return;}
  try{await refreshAlbums();const dialog=node('dialog',undefined,'album-dialog'),select=node('select'),error=node('p','','meta');for(const a of albumData.albums.filter(a=>isMontageAlbum(a.id))){const opt=node('option',albumPath(a));opt.value=a.id;select.append(opt);}
    const save=node('button','Add '+eligible.length+' memories','small-button'),cancel=node('button',t("Cancel"),'small-button');
    save.onclick=async()=>{save.disabled=true;try{for(let i=0;i<eligible.length;i+=50)await montageAction({action:'bulk_add',album_id:select.value,file_ids:eligible.slice(i,i+50)});resetSelection();dialog.close();renderArchive();}catch{save.disabled=false;error.textContent='Unable to add all memories. Retry safely.';}};cancel.onclick=()=>dialog.close();
    dialog.append(node('h2',t("Add to montage")),node('p',String(selectedIds.length-eligible.length)+' selected memories excluded because tribute permission is unavailable.','meta'),select,save,cancel,error);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
  }catch{$('archiveStatus').textContent=t("Unable to open montage.");}
};
$('montageSoundtrack').onclick=()=>{
  const albumId=activeAlbum,dialog=node('dialog',undefined,'album-dialog');
  const field=node('label',t("Songs, links and timing notes"),'memory-edit-label'),note=node('textarea');
  note.maxLength=4000;note.value=albumData.soundtrack?.find(row=>row.album_id===albumId)?.note||'';field.append(note);
  const save=node('button',t("Save soundtrack notes"),'small-button'),cancel=node('button',t("Cancel"),'small-button'),error=node('p','','meta');
  save.onclick=async()=>{save.disabled=true;try{await montageAction({action:'soundtrack',album_id:albumId,note:note.value});dialog.close();}catch{save.disabled=false;error.textContent='Unable to save soundtrack notes.';}};
  cancel.onclick=()=>dialog.close();dialog.append(node('h2',t("Soundtrack plan")),field,error,save,cancel);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
};
$('sortMontage').onclick=async()=>{
  const albumId=activeAlbum,button=$('sortMontage');button.disabled=true;
  try{await refreshAlbums();const files=new Map((albumData.montage_items||[]).map(f=>[f.id,f]));
    const members=(albumData.montage_items||[]).filter(m=>m.album_id===albumId),children=albumData.albums.filter(a=>a.parent_id===albumId);
    const order=new Map((albumData.order||[]).filter(o=>o.album_id===albumId).map(o=>[o.item_id,o.position]));
    const ids=[...children.map(a=>'a:'+a.id),...members.map(m=>'f:'+m.id)].sort((a,b)=>(order.get(a)??1e9)-(order.get(b)??1e9));
    const date=id=>files.get(id.slice(2))?.approximate_date;
    const sorted=ids.filter(id=>id.startsWith('f:')).sort((a,b)=>compareMemoryDates(date(a),date(b)));let i=0;
    await montageAction({action:'order',album_id:albumId,items:ids.map(id=>id.startsWith('f:')?sorted[i++]:id)});renderArchive();
  }catch{$('archiveStatus').textContent='Unable to arrange memories.';}finally{button.disabled=false;}
};
$('storageSettings').onclick=async()=>{
  const dialog=node('dialog',undefined,'album-dialog storage-dialog'),body=node('div'),close=node('button',t("Done"),'small-button');close.onclick=()=>dialog.close();dialog.append(node('h2',t("Storage & cleanup")),body,close);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
  const size=bytes=>bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':(bytes/1e6).toFixed(1)+' MB';
  async function refresh(){
    body.replaceChildren(node('p',t("Checking storage…"),'meta'));
    try{
      const res=await fetch('/api/family/storage',{cache:'no-store'});if(!res.ok)throw Error();const data=await res.json();
      body.replaceChildren(node('h3',size(data.used)+' of '+size(data.budget)),node('p','Estimated monthly storage at current usage: '+new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(data.estimatedMonthlyStorage),'meta'),node('p','Reserved including unfinished uploads: '+size(data.reserved),'meta'));
      const meter=node('progress');meter.max=data.budget;meter.value=data.used;body.append(meter);
      for(const item of data.totals)body.append(node('p',item.category+' · '+item.count+' files · '+size(item.bytes),'meta'));
      const backup=node('a',t("Download complete backup"),'small-button');backup.href='/api/family/export?scope=all';const duplicates=node('button',t("Find exact duplicates"),'small-button');duplicates.onclick=async()=>{
        duplicates.disabled=true;const results=node('section');duplicates.after(results);
        try{
          const get=async()=>{const res=await fetch('/api/family/duplicates',{cache:'no-store'});if(!res.ok)throw Error();return res.json();};
          let review=await get(),done=0,failed=0;
          for(const f of review.pending){if(!dialog.open)return;results.textContent='Checking matching-size files '+(++done)+' of '+review.pending.length+'…';try{const res=await fetch('/api/family/duplicates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:f.id})});if(!res.ok)failed++;}catch{failed++;}}
          review=await get();results.replaceChildren(node('h3',t("Exact duplicate files")),node('p',review.groups.length+' matching groups. '+(failed?failed+' files could not be checked. ':'')+'Identical files may have different stories or permissions. Review before removing anything.','meta'));
          for(const group of review.groups){const section=node('div');section.append(node('h4',size(group[0].size)+' each · '+group.length+' copies'));for(const f of group){const row=node('div',undefined,'storage-row'),info=node('div');info.append(node('strong',f.name),node('p',(f.contributor||t("Anonymous"))+(f.trashed?' · In Trash':''),'meta'));const link=node('a',t("View original"));link.href='/api/family/media/'+encodeURIComponent(f.id);link.target='_blank';link.rel='noopener';info.append(link);const button=node('button',f.trashed?t("Restore"):t("Move to Trash"),'small-button');button.onclick=async()=>{if(!f.trashed&&!confirm('Move this copy to Trash? Its separate contribution details may differ.'))return;button.disabled=true;try{await saveMemory(f,'trash',!f.trashed);reloadSearch();await refresh();}catch{button.disabled=false;}};row.append(info,button);section.append(row);}results.append(section);}
        }catch{results.textContent='Unable to complete duplicate review. Retry to continue.';}finally{duplicates.disabled=false;}
      };const similar=node('button',t("Find similar photos"),'small-button');similar.onclick=async()=>{
        similar.disabled=true;const results=node('section');similar.after(results);
        try{
          const res=await fetch('/api/family/similarity',{cache:'no-store'});if(!res.ok)throw Error();const {photos}=await res.json();let checked=0,failed=0;
          for(const f of photos){if(!dialog.open||!results.isConnected)return;if(!f.visual_hash){try{const hash=await localPhotoHash(photoUrl(f.id));const saved=await fetch('/api/family/similarity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:f.id,visual_hash:hash})});if(!saved.ok)throw Error();f.visual_hash=hash;}catch{failed++;}}results.textContent='Checking photos '+(++checked)+' of '+photos.length+'…';}
          const pairs=similarPairs(photos);results.replaceChildren(node('h3',t("Similar photographs")),node('p',pairs.length+' possible matches. '+(failed?failed+' photos could not be decoded or saved. ':'')+'These are suggestions, not proof of duplicates. Nothing is removed automatically.','meta'));
          let cursor=0;const more=node('button',t("Show more matches"),'small-button');function draw(){for(const pair of pairs.slice(cursor,cursor+20)){const row=node('div',undefined,'media-grid');for(const f of [pair.a,pair.b]){const item=node('div'),img=node('img');img.alt=f.name;img.loading='lazy';img.className='memory-thumb';const link=node('a',t("View original"));link.href='/api/family/media/'+encodeURIComponent(f.id);link.target='_blank';link.rel='noopener';const trash=node('button',t("Move to Trash"),'small-button');trash.onclick=async()=>{if(!confirm('Move this photo to Trash? Similar photos may be different memories.'))return;try{await saveMemory(f,'trash',true);reloadSearch();await refresh();}catch{results.append(node('p','Unable to save.'));}};item.append(img,node('p',f.name),node('p',f.contributor||t("Anonymous"),'meta'),link,trash);previewImage(img,f.id,{thumbnail:true});row.append(item);}results.insertBefore(row,more);}cursor+=20;more.hidden=cursor>=pairs.length;}more.onclick=draw;results.append(more);draw();
        }catch{results.textContent='Unable to complete similarity review. Try again.';}finally{similar.disabled=false;}
      };body.append(backup,duplicates,similar,node('h3',t("Largest files")));
      if(data.previewBytes)body.append(node('p','Private photo previews: '+size(data.previewBytes),'meta'));
      for(const f of [...data.largest,...(data.trash||[]).filter(f=>!data.largest.some(x=>x.id===f.id))]){const row=node('div',undefined,'storage-row'),info=node('div');info.append(node('strong',f.name),node('p',size(f.size)+' · '+(f.contributor||t("Anonymous"))+(f.trashed?' · In Trash':''),'meta'));const button=node('button',f.trashed?t("Restore"):t("Move to Trash"),'small-button');button.onclick=async()=>{if(!f.trashed&&!confirm('Move this file to Trash? The original will be retained.'))return;button.disabled=true;try{await saveMemory(f,'trash',!f.trashed);reloadSearch();await refresh();}catch{button.disabled=false;body.append(node('p',t("We couldn’t save that. Please try again."),'meta'));}};const download=node('a',t("Download original"));download.href='/api/family/media/'+encodeURIComponent(f.id)+'?download=1';info.append(download);row.append(info);if(f.state!=='deleting')row.append(button);if(f.trashed){const remove=node('button',f.state==='deleting'?t("Retry deletion"):t("Delete permanently"),'small-button');remove.onclick=async()=>{remove.disabled=true;try{if(await deleteForever(f)){reloadSearch();await refresh();}else remove.disabled=false;}catch{remove.disabled=false;body.append(node('p','Unable to delete. Retry safely.','meta'));}};row.append(remove);}body.append(row);}
      body.append(node('p','Trash still counts toward storage. Only permanent deletion frees space. Nothing is automatically deleted.','meta'));
    }catch{body.replaceChildren(node('p','Unable to load storage details. Please try again.','meta'));}
  }
  refresh();
};
const MEDIA_IDLE_DELAY=8000;
let mediaIdleTimer, mediaInteraction=Date.now(), mediaRunning=false, mediaStarted=false, mediaFinished=false;

function scheduleBackgroundMedia(){
  mediaStarted=true;
  clearTimeout(mediaIdleTimer);
  if(mediaRunning||mediaFinished||document.visibilityState!=='visible')return;
  mediaIdleTimer=setTimeout(runBackgroundMedia,MEDIA_IDLE_DELAY);
}

async function runBackgroundMedia(){
  const canRun=()=>document.visibilityState==='visible'&&!document.querySelector('dialog[open]')&&
    Date.now()-mediaInteraction>=MEDIA_IDLE_DELAY&&!foregroundPhotoRequestsPending();
  if(!canRun()){scheduleBackgroundMedia();return;}
  mediaRunning=true;
  const startedAfter=mediaInteraction;
  try{
    await prepareArchivePreviews(canRun);
    if(canRun())await scanArchivePhotoText(canRun);
    if(canRun())await scanArchiveTranscripts(canRun);
    mediaFinished=canRun()&&mediaInteraction===startedAfter;
  }finally{
    mediaRunning=false;
    if(!mediaFinished)scheduleBackgroundMedia();
  }
}

function postponeBackgroundMedia(){
  mediaInteraction=Date.now();
  if(mediaStarted)scheduleBackgroundMedia();
}
for(const event of ['pointerdown','keydown','scroll','visibilitychange']){
  document.addEventListener(event,postponeBackgroundMedia,{passive:true});
}
async function openCollection(){
  const url=new URL(location.href);
  if(url.searchParams.get('return')!=='photo'){await load();return;}
  url.searchParams.delete('return');
  history.replaceState(history.state,'',url);
  let saved;
  try{
    saved=JSON.parse(sessionStorage.getItem(photoReturnKey)||'null');
    sessionStorage.removeItem(photoReturnKey);
  }catch{/* Open the regular collection if the tab lost its saved position. */}
  if(!saved){await load();return;}
  ({view,activeAlbum,category,semanticMode}=saved);
  for(const field of ['search','kind','permission'])$(field).value=saved[field];
  document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===view)));
  try{if(['albums','montage'].includes(view))await refreshAlbums();}
  catch{view='recent';activeAlbum=null;}
  await load();
  while(!$('more').hidden&&offset<saved.offset){
    const previous=offset;
    await load();
    if(offset===previous)break;
  }
  window.scrollTo(0,saved.scroll);
  const savedFile=records.flatMap(submission=>submission.files).find(file=>file.id===saved.id);
  const latest=visibleMedia.find(({f})=>f.id===saved.id)||
    visibleMedia.find(({f})=>savedFile?.photo_root_id&&f.photo_root_id===savedFile.photo_root_id);
  if(latest)openMemory(latest.f.id);
}
void openCollection();
