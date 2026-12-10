import {t, localizeFamilyPage} from './family-language.js';
import {homepagePhotoRows} from './homepage-photos.js';
import {videoThumbnail} from './video-thumbnail.js';
import {makeRendition,retryVideoRendition,savePhotoDetail} from './memorial-rendition.js';
import {applyPhotoFrame} from '/memorial-framing.js';
import {encodePreview, fullPhoto, originalPhotoForEditing, previewImage} from '/family-photo-previews.js';
localizeFamilyPage();
const $=id=>document.getElementById(id),node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
let liveVersion=null,revision=0,dirty=false,photos=[],gallery=[],frames={gallery:[]};
const keys=['mode','title','subtitle','biography','portrait','cover','youtube','portraitPosition','coverPosition','shareImage','shareTitle','shareDescription'];
const api=async(path,options={})=>{const res=await fetch('/api/family/'+path,{cache:'no-store',...options});if(!res.ok)throw Error(res.status===409?t("Another family member saved a newer draft. Reload before editing it."):t("Unable to complete request. Check your links and try again."));return res.json();};
function musicRow(item={}){
  const row=node('div');row.className='memorial-music';
  const name=node('input'),url=node('input'),credit=node('input'),remove=node('button',t('Remove'));
  name.placeholder=t('Song or playlist name');name.setAttribute('aria-label',name.placeholder);
  name.value=item.label||'';name.maxLength=200;
  url.type='url';url.placeholder='https://...';url.setAttribute('aria-label',t('Music link'));
  url.value=item.url||'';url.maxLength=2048;
  credit.placeholder=t('Playlist credit (optional)');credit.setAttribute('aria-label',credit.placeholder);
  credit.value=item.credit||'';credit.maxLength=200;
  remove.type='button';remove.className='small-button';remove.onclick=()=>{row.remove();dirty=true;};
  row.append(name,url,credit,remove);$('music').append(row);
}
function read(){return {gallery:[...gallery],frames,...Object.fromEntries(keys.map(k=>[k,$(k).value])),music:[...$('music').children].map(row=>({label:row.children[0].value,url:row.children[1].value,credit:row.children[2].value})).filter(x=>x.label||x.url)};}
function safeLink(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}}
async function prepareDisplay(f){
  if(f.display_ready)return;
  const blob=await encodePreview(await fullPhoto(f.id));
  const response=await fetch('/api/family/memorial-display-asset?file='+encodeURIComponent(f.id),{
    method:'PUT',headers:{'Content-Type':'image/jpeg'},body:blob
  });
  if(!response.ok)throw Error('Unable to prepare a compatible display copy. The original is still available.');
  f.display_ready=1;
}

async function preparePublicDetail(id){
  try{
    const {file}=await originalPhotoForEditing(id);
    const url='/api/family/public-rendition?file='+encodeURIComponent(id);
    const thumbnail=await makeRendition(file,'image');
    await fetch(url+'&view=thumb',{method:'PUT',headers:{'Content-Type':thumbnail.type},body:thumbnail,signal:AbortSignal.timeout?.(15000)});
    await savePhotoDetail(file,url,{},AbortSignal.timeout?.(15000));
  }catch{/* The current display image remains available. */}
}

function inspectDisplay(f){
  return new Promise(resolve=>{
    const dialog=node('dialog'),image=node('img'),title=node('h2',t("Confirm this public display photo"));
    dialog.className='album-dialog';
    image.src='/api/family/memorial-display-asset?file='+encodeURIComponent(f.id);
    image.alt=f.name;image.className='share-preview-image';
    const yes=node('button',t("Confirm photo")),no=node('button',t("Cancel"));
    yes.className=no.className='small-button';yes.disabled=true;
    image.onload=()=>{yes.disabled=false;};
    let approved=false;
    yes.onclick=()=>{approved=true;dialog.close();};no.onclick=()=>dialog.close();
    dialog.onclose=()=>{dialog.remove();resolve(approved);};
    dialog.append(title,image,node('p','Confirm that you have permission to display this exact photograph publicly.'),yes,no);
    document.body.append(dialog);dialog.showModal();
  });
}
function renderPermissions(){
 sharePreview();
 const box=$('publicPermissions');box.replaceChildren();
 const ids=[...new Set([$('portrait').value,$('cover').value,$('shareImage').value,...gallery].filter(Boolean))];
 if(!ids.length){box.append(node('p',t("Select photographs to review their public sharing permissions.")));return;}
 for(const id of ids){
   const f=photos.find(x=>x.id===id);if(!f)continue;
   const row=node('div');row.className='storage-row';const info=node('div');
   info.append(node('strong',f.name),node('p',f.display_authorized?'Public display copy authorized':f.public_permission?'Permission recorded. Confirm the display copy.':t("Just for family")));
   const record=node('button',f.public_permission?t("Confirm display copy"):t("Record public permission"));
   record.type='button';record.className='small-button';record.hidden=Boolean(f.display_authorized);
   record.onclick=async()=>{
     const evidence=prompt(t("Who gave permission to display this photograph on the public memorial website?"),f.permission_evidence||'');
     if(!evidence?.trim())return;
     record.disabled=true;
     try{
       await prepareDisplay(f);
       if(!await inspectDisplay(f))return;
       await api('memorial-permission',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:id,granted:true,evidence,confirmed:true})});
       void preparePublicDetail(id);
       f.public_permission=1;f.display_authorized=1;f.permission_evidence=evidence;renderPermissions();
     }catch(e){$('status').textContent=e.message;}finally{record.disabled=false;}
   };
   const revoke=node('button',t("Revoke public permission"));revoke.type='button';revoke.className='small-button';revoke.hidden=!f.public_permission;
   revoke.onclick=async()=>{
     if(!confirm(t("Revoke public display permission for this photograph?")))return;
     revoke.disabled=true;
     try{
       await api('memorial-permission',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:id,granted:false})});
       f.public_permission=0;f.display_authorized=0;f.permission_evidence='';renderPermissions();
     }catch(e){$('status').textContent=e.message;}finally{revoke.disabled=false;}
   };
   row.append(info,record,revoke);box.append(row);
 }
}
function frameFor(role,id){
  if(role==='gallery')return frames.gallery?.find(frame=>frame.id===id);
  return frames[role]?.id===id?frames[role]:undefined;
}
function framedPreview(image,role,frame){
  if(!frame)return image;
  const wrap=node('div');
  wrap.className='memorial-frame-wrap '+(role==='gallery'?'memorial-gallery-frame':'memorial-'+role);
  wrap.append(image);
  image.className='';
  applyPhotoFrame(image,frame);
  return wrap;
}
function editFrame(role,id){
  if(!id)return;
  const dialog=node('dialog'),image=node('img'),roleName=role==='gallery'?'gallery photo':role;
  dialog.className='album-dialog';
  previewImage(image,id);image.alt='Selected '+roleName;
  const saved=frameFor(role,id);
  const frame={id,x:saved?.x??50,y:saved?.y??50,zoom:saved?.zoom??100};
  dialog.append(node('h2','Frame '+roleName),framedPreview(image,role,frame));
  const controls=[];
  for(const [key,label,min,max,step] of [['x',t("Horizontal position"),0,100,1],['y',t("Vertical position"),0,100,1],['zoom',t("Zoom"),100,250,1]]){
    const wrap=node('label',label),range=node('input');
    wrap.className='memory-edit-label';range.type='range';range.min=min;range.max=max;range.step=step;range.value=frame[key];
    range.oninput=()=>{frame[key]=Number(range.value);applyPhotoFrame(image,frame);};
    controls.push(range);wrap.append(range);dialog.append(wrap);
  }
  const use=node('button',t("Use framing")),reset=node('button',t("Reset framing")),cancel=node('button',t("Cancel"));
  use.className=reset.className=cancel.className='small-button';
  use.onclick=()=>{
    if(role==='gallery')frames.gallery=[...(frames.gallery||[]).filter(item=>item.id!==id),frame];
    else frames[role]=frame;
    dirty=true;dialog.close();
  };
  reset.onclick=()=>{
    const defaults=[50,50,100];
    for(const [index,range] of controls.entries()){range.value=defaults[index];range.oninput();}
  };
  cancel.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  dialog.append(use,reset,cancel);document.body.append(dialog);dialog.showModal();
}
function renderGallery(){
  const picker=$('galleryPicker'),order=$('galleryOrder');picker.replaceChildren();order.replaceChildren();
  for(const f of photos){const label=node('label'),check=node('input'),img=node('img');check.type='checkbox';check.checked=gallery.includes(f.id);img.loading='lazy';img.alt=f.name;check.onchange=()=>{gallery=check.checked?[...gallery,f.id]:gallery.filter(id=>id!==f.id);dirty=true;renderGallery();};label.append(img,check,node('span',f.name));picker.append(label);previewImage(img,f.id,{thumbnail:true});}
  for(let i=0;i<gallery.length;i++){const id=gallery[i],f=photos.find(x=>x.id===id),row=node('div');row.className='storage-row';row.append(node('span',f?.name||t("Unavailable photograph")));for(const [delta,label] of [[-1,t("Move up")],[1,t("Move down")]]){const button=node('button',label);button.type='button';button.className='small-button';button.disabled=i+delta<0||i+delta>=gallery.length;button.onclick=()=>{[gallery[i],gallery[i+delta]]=[gallery[i+delta],gallery[i]];dirty=true;renderGallery();};row.append(button);}const remove=node('button',t("Remove"));remove.type='button';remove.className='small-button';remove.onclick=()=>{gallery=gallery.filter(x=>x!==id);dirty=true;renderGallery();};const frame=node('button',t("Frame photo"));frame.type='button';frame.className='small-button';frame.disabled=!f;frame.onclick=()=>editFrame('gallery',id);row.append(frame,remove);order.append(row);}
  renderPermissions();
}
function sharePreview(){
 const d=read(),box=$('sharePreview');box.replaceChildren();
 const image=node('img');if(d.shareImage)previewImage(image,d.shareImage,{thumbnail:true});else image.src='/marco-preview.jpg';image.alt=t("Sharing preview image");image.className='share-preview-image';
 box.append(image,node('strong',d.shareTitle||d.title||'Marco Arango'),node('p',d.shareDescription||d.subtitle),node('small','marcoforever.com'));
 if(d.shareImage&&!photos.find(f=>f.id===d.shareImage)?.display_authorized)box.append(node('p',t("This photograph requires public permission before publication.")));
}
function preview(){const d=read(),out=$('previewContent');out.replaceChildren();for(const [key,cls] of [['cover','memorial-cover'],['portrait','memorial-portrait']]){if(d[key]){const image=node('img');previewImage(image,d[key]);image.alt=key==='cover'?t("Selected family cover"):t("Selected portrait");image.className=cls+' crop-'+d[key+'Position'];out.append(framedPreview(image,key,frameFor(key,d[key])));}}out.append(node('h1',d.title||'Marco Arango'),node('p',d.subtitle));const bio=node('p',d.biography);bio.className='memorial-bio';out.append(bio);if(d.gallery.length){out.append(node('h2',t("Memories")));const grid=node('div');grid.className='memorial-gallery-preview';for(const id of d.gallery){const img=node('img');img.alt=t("Selected memory");img.loading='lazy';grid.append(framedPreview(img,'gallery',frameFor('gallery',id)));previewImage(img,id,{thumbnail:true});}out.append(grid);}if(d.music.length)out.append(node('h2',t("Music")));for(const item of d.music){const href=safeLink(item.url);if(!href)continue;const link=node('a',item.label);link.href=href;link.target='_blank';link.rel='noopener noreferrer';out.append(link);}if(d.youtube){const href=safeLink(d.youtube);if(href){const link=node('a',t("Watch memorial montage"));link.href=href;link.target='_blank';link.rel='noopener noreferrer';out.append(node('h2',t("Memorial montage")),link);}}const back=node('button',t("Back to editing"),'small-button');
back.type='button';
back.onclick=()=>{$('preview').hidden=true;$('previewButton').focus();};
out.prepend(back);
$('preview').hidden=false;
$('preview').scrollIntoView({block:'start'});
back.focus({preventScroll:true});}
for(const role of ['portrait','cover']){
  const position=$(role+'Position');
  const button=node('button','Frame '+role);button.type='button';button.className='small-button';
  button.onclick=()=>editFrame(role,$(role).value);position.parentElement.after(button);
  position.addEventListener('input',()=>{delete frames[role];});
}
for(const key of ['portrait','cover','shareImage'])$(key).addEventListener('change',renderPermissions);
$('addMusic').onclick=()=>{musicRow();dirty=true;};$('previewButton').onclick=preview;$('editor').addEventListener('input',()=>{dirty=true;sharePreview();});
$('editor').onsubmit=async e=>{e.preventDefault();$('fields').disabled=true;try{const result=await api('memorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,draft:read()})});revision=result.revision;dirty=false;$('status').textContent=t("Private draft saved.");}catch(e){$('status').textContent=e.message;}finally{$('fields').disabled=false;}};
async function refreshVersions(){
 const state=await api('memorial-publish');liveVersion=state.live;
 $('liveStatus').textContent=state.live?'Published version: '+(state.versions.find(v=>v.id===state.live)?.mode||'unknown'):t("Gathering page is live.");
 const select=$('versionSelect');select.replaceChildren();
 for(const v of state.versions){const option=node('option',v.mode+' · '+new Date(v.created).toLocaleString());option.value=v.id;select.append(option);}
 $('restoreVersion').disabled=!state.versions.length;
}
async function publishAction(action){
 if(action==='publish'&&dirty){$('status').textContent=t("Save your draft before publishing.");return;}
 if(!confirm(action==='gathering'?t("Return the public website to Gathering mode?"):t("Publish this version publicly? Only photographs with current public permission can be displayed.")))return;
 try{await api('memorial-publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,revision,version_id:$('versionSelect').value,expected_live:liveVersion,confirmed:true})});await refreshVersions();await refreshHomepageCuration(true);$('status').textContent=t("Public website updated.");}catch(e){$('status').textContent='Unable to publish. Check public photo permissions and reload if another family member changed the live version.';}
}
$('publishDraft').onclick=()=>publishAction('publish');$('restoreVersion').onclick=()=>publishAction('restore');$('returnGathering').onclick=()=>publishAction('gathering');
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function load(){try{const [data,media]=await Promise.all([api('memorial'),api('memorial-photos')]);revision=data.revision;photos=media.photos;gallery=data.draft.gallery||[];frames=data.draft.frames||{gallery:[]};renderGallery();for(const key of ['portrait','cover','shareImage']){const select=$(key),empty=node('option',t("Not selected"));empty.value='';select.append(empty);for(const f of media.photos){const o=node('option',f.name+' · '+(f.contributor||t("Anonymous")));o.value=f.id;select.append(o);}if(data.draft[key]&&!media.photos.some(f=>f.id===data.draft[key]))$('status').textContent='A previously selected photo is no longer available.';}for(const key of keys)$(key).value=data.draft[key];for(const item of data.draft.music)musicRow(item);renderPermissions();await refreshVersions();await refreshHomepageCuration(true);$('fields').disabled=false;$('publishDraft').disabled=false;$('returnGathering').disabled=false;$('status').textContent=t("Private draft ready.");}catch(e){$('status').textContent=e.message;}}

const homepageRequest=data=>api('memorial-curation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const homepageStatus=message=>{$('homepageStatus').textContent=t(message);};
const collectionStatus=message=>{$('homepageOrderStatus').textContent=t(message);};
function homepageButton(label,action){
  const button=node('button',t(label));
  button.type='button';
  button.className='small-button';
  button.onclick=async()=>{
    button.disabled=true;
    try{await action();}
    catch{homepageStatus('Unable to update the homepage. Try again.');}
    finally{button.disabled=false;}
  };
  return button;
}
async function authorizeHomepagePhoto(photo){
  const f=photos.find(item=>item.id===photo.id);
  if(!f)return;
  const evidence=prompt(t('Who gave permission to display this photograph on the public memorial website?'),f.permission_evidence||'');
  if(!evidence?.trim())return;
  await prepareDisplay(f);
  if(!await inspectDisplay(f))return;
  await api('memorial-permission',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({file_id:f.id,granted:true,evidence,confirmed:true})});
  if(photo.album==='marco-memories')await homepageRequest({action:'show',album:photo.album,id:f.id});
  void preparePublicDetail(f.id);
  f.public_permission=f.display_authorized=1;
  f.permission_evidence=evidence;
  renderPermissions();
  await refreshHomepageCuration();
}
function curationRow(item,pins){
  const row=node('div');
  row.className='storage-row homepage-curation-row';
  row.dataset.itemId=item.id;
  const details=node('div'),buttons=node('div');
  buttons.className='archive-actions';
  const video=item.mime.startsWith('video/');
  if(video||item.mime.startsWith('image/')){
    const image=node('img');
    image.className='homepage-curation-thumb';image.alt='';
    if(video){
      image.hidden=true;
      image.addEventListener('preview-loaded',()=>{image.hidden=false;});
    }
    previewImage(image,item.id,video?{onlyPrepared:true}:{thumbnail:true});
    row.append(image);
  }
  const state=item.hidden?'Hidden from the homepage':!item.eligible?'Just for family':item.ready?'On the homepage':'Display copy pending';
  details.append(node('strong',item.name),node('p',t(state)));
  function change(label,action){
    buttons.append(homepageButton(label,async()=>{
      await homepageRequest({action,id:item.id,album:item.album});
      await refreshHomepageCuration();homepageStatus('Homepage updated.');
    }));
  }
  if(item.eligible){
    change(item.hidden?'Restore to homepage':'Hide from homepage',item.hidden?'restore':'hide');
    if(!item.ready&&item.contribution){
      buttons.append(homepageButton('Prepare display copy',async()=>{
        const url='/api/family/media/'+encodeURIComponent(item.id);
        const blob=item.mime.startsWith('video/')?await retryVideoRendition(url,item.size):await makeRendition(await fullPhoto(item.id),'image');
        const response=await fetch('/api/family/public-rendition?file='+encodeURIComponent(item.id),
          {method:'PUT',headers:{'Content-Type':blob.type},body:blob});
        if(!response.ok)throw Error('Display copy unavailable');
        if(!video)void preparePublicDetail(item.id);
        if(video){
          try{
            const poster=await videoThumbnail(blob);
            await fetch('/api/family/photo-preview?kind=video&file='+encodeURIComponent(item.id),
              {method:'PUT',headers:{'Content-Type':poster.type},body:poster});
          }catch{/* The saved video remains playable while its poster is pending. */}
        }
        await refreshHomepageCuration();homepageStatus('Homepage updated.');
      }));
    }
    if(item.ready&&!item.hidden){
      change(item.pin===null?'Pin':'Unpin',item.pin===null?'pin':'unpin');
      const index=pins.indexOf(item.id);
      if(index>0)change('Move earlier','earlier');
      if(index>=0&&index<pins.length-1)change('Move later','later');
    }
  }else if(item.mime.startsWith('image/')){
    buttons.append(homepageButton('Show on homepage',()=>authorizeHomepagePhoto(item)));
  }
  row.append(details,buttons);
  return row;
}
let publicMemories=[],savingOrder=false,showingHomepagePreview=false,selectedMemoryId=null,choosingDestination=false;
const samePinGroup=(first,second)=>Boolean(first&&second&&(first.pin===null)===(second.pin===null));

function publicMemoryTile(item){
  const tile=node('div');
  tile.className='public-tile';
  const video=item.mime.startsWith('video/');
  const media=node('img');
  if(video){
    media.alt='';media.draggable=false;media.hidden=true;media.loading='lazy';
    media.addEventListener('preview-loaded',()=>{media.hidden=false;});
    const play=node('span','▶');play.setAttribute('aria-hidden','true');
    tile.append(media,play);
    previewImage(media,item.id,{onlyPrepared:true});
  }else{
    media.alt=item.display_name||'';
    media.loading='lazy';media.draggable=false;
    media.addEventListener('preview-unavailable',()=>{
      tile.classList.add('preview-missing');
      if(!tile.querySelector('.homepage-preview-message')){
        const note=node('small',t('Preview unavailable'));note.className='homepage-preview-message';tile.append(note);
      }
    });
    media.addEventListener('preview-loaded',()=>{
      tile.classList.remove('preview-missing');
      tile.querySelector('.homepage-preview-message')?.remove();
    });
    tile.append(media);
    previewImage(media,item.id,{thumbnail:true});
    if(item.frame)applyPhotoFrame(media,item.frame);
  }
  return tile;
}

function memoryAction(item,action,label){
  return homepageButton(label,async()=>{
    try{
      await homepageRequest({action,id:item.id,album:item.album});
      await refreshHomepageCuration();
      collectionStatus('Homepage updated.');
    }catch{
      collectionStatus('Unable to update the homepage. Try again.');
    }
  });
}

function updateHomepageSelection(){
  const selected=publicMemories.find(item=>item.id===selectedMemoryId);
  if(!selected){selectedMemoryId=null;choosingDestination=false;}
  const active=selected&&!showingHomepagePreview;
  const toolbar=$('selectedMemoryTools'),actions=$('selectedMemoryActions'),hint=$('arrangeHint');
  toolbar.hidden=!active;
  hint.hidden=showingHomepagePreview||!publicMemories.length;
  hint.textContent=t(choosingDestination?'Tap where this memory should go. Pinned memories stay first.':
    active?'Drag the selected memory or tap Move.':'Tap a memory to arrange it.');
  actions.replaceChildren();
  for(const card of $('homepageMemories').querySelectorAll('.homepage-curation-card')){
    const current=active&&card.dataset.itemId===selectedMemoryId;
    card.classList.toggle('is-selected',Boolean(current));
    card.querySelector('.homepage-select').setAttribute('aria-pressed',String(Boolean(current)));
    card.querySelector('.homepage-drag').hidden=!current||choosingDestination;
  }
  if(!active)return;
  $('selectedMemoryName').textContent=selected.display_name||selected.name;
  const index=publicMemories.indexOf(selected);
  const canMove=samePinGroup(selected,publicMemories[index-1])||samePinGroup(selected,publicMemories[index+1]);
  if(choosingDestination){
    const cancel=homepageButton('Cancel move',()=>{choosingDestination=false;updateHomepageSelection();});
    actions.append(cancel);
    return;
  }
  if(canMove){
    actions.append(homepageButton('Move',()=>{choosingDestination=true;updateHomepageSelection();}));
    for(const [step,label,icon] of [[-1,'Move earlier','←'],[1,'Move later','→']]){
      const neighbor=publicMemories[index+step];
      const button=homepageButton(label,()=>moveHomepageItem(selected,neighbor,step>0));
      button.setAttribute('aria-label',t(label));button.textContent=icon;button.disabled=!samePinGroup(selected,neighbor);
      actions.append(button);
    }
  }
  actions.append(
    memoryAction(selected,selected.pin===null?'pin':'unpin',selected.pin===null?'Pin':'Unpin'),
    memoryAction(selected,'hide','Hide from homepage'),
    homepageButton('Done',()=>{selectedMemoryId=null;updateHomepageSelection();})
  );
}

function renderHomepageGrid(){
  const grid=$('homepageMemories');
  $('arrangeMemories').setAttribute('aria-pressed',String(!showingHomepagePreview));
  $('previewMemories').setAttribute('aria-pressed',String(showingHomepagePreview));
  grid.classList.toggle('gallery-preview',showingHomepagePreview);
  if(showingHomepagePreview){
    const {mobile,desktop}=homepagePhotoRows(publicMemories.filter(item=>item.mime.startsWith('image/')));
    grid.replaceChildren(...(desktopHomepage.matches?desktop:mobile).map(publicMemoryTile));
    updateHomepageSelection();
    return;
  }
  grid.replaceChildren(...publicMemories.map((item,index)=>{
    const card=node('article');card.className='homepage-curation-card homepage-curation-row';card.dataset.itemId=item.id;
    const name=item.display_name||item.name;
    const select=node('button');select.type='button';select.className='homepage-select';
    select.setAttribute('aria-label',t('Select memory')+' · '+name);
    const caption=node('span',name);caption.className='homepage-curation-name';
    select.append(publicMemoryTile(item),caption);
    select.onclick=()=>{
      if(savingOrder)return;
      if(choosingDestination){
        const selected=publicMemories.find(photo=>photo.id===selectedMemoryId);
        if(item===selected){choosingDestination=false;updateHomepageSelection();return;}
        if(!samePinGroup(selected,item)){collectionStatus('Pinned memories stay first.');return;}
        const after=publicMemories.indexOf(selected)<index;
        choosingDestination=false;moveHomepageItem(selected,item,after);
        return;
      }
      selectedMemoryId=selectedMemoryId===item.id?null:item.id;
      updateHomepageSelection();
    };
    const drag=node('button','↕');drag.type='button';drag.className='small-button homepage-drag';
    drag.setAttribute('aria-label',t('Drag to move')+' · '+name);
    drag.disabled=!samePinGroup(publicMemories[index-1],item)&&!samePinGroup(publicMemories[index+1],item);
    drag.onpointerdown=event=>startHomepageDrag(event,item,card);
    card.append(select,drag);
    return card;
  }));
  updateHomepageSelection();
}

async function moveHomepageItem(item,target,after){
  if(savingOrder||item===target||!samePinGroup(item,target))return;
  const expected=publicMemories.map(photo=>photo.id);
  const items=expected.filter(id=>id!==item.id);
  items.splice(items.indexOf(target.id)+Number(after),0,item.id);
  if(items.every((id,index)=>id===expected[index]))return;
  savingOrder=true;
  $('homepageMemories').setAttribute('aria-busy','true');
  selectedMemoryId=item.id;
  try{
    await homepageRequest({action:'arrange',expected,items});
    await refreshHomepageCuration();
    collectionStatus('Order saved.');
  }catch{
    try{await refreshHomepageCuration();}catch{/* Leave the last rendered order available. */}
    collectionStatus('Unable to update the homepage. Try again.');
  }finally{
    savingOrder=false;
    $('homepageMemories').removeAttribute('aria-busy');
    const card=[...$('homepageMemories').children].find(node=>node.dataset.itemId===item.id);
    card?.querySelector('.homepage-select')?.focus({preventScroll:true});
  }
}

function startHomepageDrag(event,item,card){
  if(savingOrder||event.button!==0||!event.isPrimary)return;
  const handle=event.currentTarget,grid=$('homepageMemories');
  handle.setPointerCapture(event.pointerId);
  card.classList.add('is-dragging');
  let x=event.clientX,y=event.clientY,target,after=false,frame;
  function drawTarget(){
    const hit=document.elementFromPoint(x,y)?.closest('[data-item-id]');
    const candidate=hit&&grid.contains(hit)&&hit!==card&&publicMemories.find(photo=>photo.id===hit.dataset.itemId);
    const valid=samePinGroup(item,candidate);
    if(target)target.classList.remove('drop-before','drop-after');
    target=valid?hit:null;
    if(target){
      after=publicMemories.indexOf(candidate)>publicMemories.indexOf(item);
      target.classList.add(after?'drop-after':'drop-before');
    }
  }
  function scrollAndTarget(){
    const margin=64;
    const delta=y<margin?-10:y>window.innerHeight-margin?10:0;
    if(delta)window.scrollBy(0,delta);
    drawTarget();
    frame=requestAnimationFrame(scrollAndTarget);
  }
  function track(move){x=move.clientX;y=move.clientY;}
  function finish(end){
    cancelAnimationFrame(frame);
    handle.removeEventListener('pointermove',track);
    handle.removeEventListener('pointerup',finish);
    handle.removeEventListener('pointercancel',finish);
    handle.removeEventListener('lostpointercapture',finish);
    card.classList.remove('is-dragging');
    if(end.type==='pointerup'){track(end);drawTarget();}
    target?.classList.remove('drop-before','drop-after');
    if(end.type==='pointerup'&&target){
      const destination=publicMemories.find(photo=>photo.id===target.dataset.itemId);
      moveHomepageItem(item,destination,after);
    }
  }
  handle.addEventListener('pointermove',track);
  handle.addEventListener('pointerup',finish);
  handle.addEventListener('pointercancel',finish);
  handle.addEventListener('lostpointercapture',finish);
  frame=requestAnimationFrame(scrollAndTarget);
}

const desktopHomepage=matchMedia('(min-width:740px)');
desktopHomepage.addEventListener('change',()=>{if(showingHomepagePreview)renderHomepageGrid();});
$('arrangeMemories').onclick=()=>{showingHomepagePreview=false;choosingDestination=false;renderHomepageGrid();};
$('previewMemories').onclick=()=>{showingHomepagePreview=true;choosingDestination=false;renderHomepageGrid();};
$('findOffHomepage').onclick=()=>{
  $('offHomepage').open=true;
  $('offHomepage').scrollIntoView();
  $('offHomepage').querySelector('summary').focus({preventScroll:true});
};

let otherLivePlaylists=[];
async function refreshHomepageCuration(loadSettings=false){
  const state=await api('memorial-curation');
  const homepage=state.items.filter(item=>item.album==='marco-memories');
  publicMemories=homepage.filter(item=>item.eligible&&item.ready&&!item.hidden);
  const offHomepage=homepage.filter(item=>!publicMemories.includes(item));
  $('offHomepage').hidden=$('findOffHomepage').hidden=!offHomepage.length;
  $('offHomepageMemories').replaceChildren(...offHomepage.map(item=>curationRow(item,[])));
  renderHomepageGrid();
  const art=state.items.filter(item=>item.album==='marco-art');
  const artPins=art.filter(item=>item.pin!==null&&item.eligible&&item.ready&&!item.hidden).map(item=>item.id);
  $('homepageArt').replaceChildren(...art.map(item=>curationRow(item,artPins)));
  $('homepageStories').replaceChildren(...state.stories.map(item=>{
    const row=node('div'),info=node('div');
    row.className='storage-row homepage-curation-row';
    info.append(node('strong',item.name||t('Anonymous')));
    if(item.story)info.append(node('p',item.story));
    if(item.audio)info.append(node('p',t('Voice recording')));
    const button=homepageButton(item.hidden?'Restore to homepage':'Hide from homepage',async()=>{
      await homepageRequest({action:'story',id:item.id,hidden:!item.hidden});
      await refreshHomepageCuration();homepageStatus('Homepage updated.');
    });
    row.append(info,button);
    return row;
  }));
  if(loadSettings){
    liveVersion=state.live;
    $('liveYoutube').value=state.youtube;
    $('liveMusicName').value=state.music[0]?.label||'';
    $('liveMusicUrl').value=state.music[0]?.url||'';
    $('liveMusicCredit').value=state.music[0]?.credit||'';
    otherLivePlaylists=state.music.slice(1);
  }
}
for(const [id,action] of [['liveMontage','montage'],['liveMusic','music']]){
  $(id).onsubmit=async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('button');
    button.disabled=true;
    try{
      const payload=action==='montage'?{youtube:$('liveYoutube').value}:
        {music:[...($('liveMusicUrl').value?[{label:$('liveMusicName').value||t('Playlist'),url:$('liveMusicUrl').value,credit:$('liveMusicCredit').value}]:[]),...otherLivePlaylists]};
      const result=await homepageRequest({action,expected_live:liveVersion,...payload});
      liveVersion=result.live;
      if(action==='music')await refreshHomepageCuration(true);
      await refreshVersions();homepageStatus('Homepage updated.');
    }catch{homepageStatus('Unable to save this link. Check the address or reload the page.');}
    finally{button.disabled=false;}
  };
}
function openLinkedCollection(){
  if(location.hash!=='#homepage-memories')return;
  const collection=$('homepage-memories');
  collection.open=true;
  collection.scrollIntoView();
}
window.addEventListener('hashchange',openLinkedCollection);
openLinkedCollection();
load();
