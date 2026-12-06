const $=id=>document.getElementById(id),node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
let liveVersion=null,revision=0,dirty=false,photos=[],gallery=[];
const keys=['mode','title','subtitle','biography','portrait','cover','youtube','portraitPosition','coverPosition','shareImage','shareTitle','shareDescription'];
const api=async(path,options={})=>{const res=await fetch('/api/family/'+path,{cache:'no-store',...options});if(!res.ok)throw Error(res.status===409?'Another family member saved a newer draft. Reload before editing it.':'Unable to complete request. Check your links and try again.');return res.json();};
function musicRow(item={label:'',url:''}){const row=node('div');row.className='memorial-music';const name=node('input'),url=node('input'),remove=node('button','Remove');name.placeholder='Song or playlist name';name.setAttribute('aria-label','Song or playlist name');name.value=item.label;url.type='url';url.placeholder='https://...';url.setAttribute('aria-label','Music link');url.value=item.url;remove.type='button';remove.className='small-button';remove.onclick=()=>{row.remove();dirty=true;};row.append(name,url,remove);$('music').append(row);}
function read(){return {gallery:[...gallery],...Object.fromEntries(keys.map(k=>[k,$(k).value])),music:[...$('music').children].map(row=>({label:row.children[0].value,url:row.children[1].value})).filter(x=>x.label||x.url)};}
function safeLink(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function renderPermissions(){
 sharePreview();
 const box=$('publicPermissions');box.replaceChildren();
 const ids=[...new Set([$('portrait').value,$('cover').value,$('shareImage').value,...gallery].filter(Boolean))];
 if(!ids.length){box.append(node('p','Select photographs to review their public sharing permissions.'));return;}
 for(const id of ids){
   const f=photos.find(x=>x.id===id);if(!f)continue;
   const row=node('div');row.className='storage-row';const info=node('div');
   info.append(node('strong',f.name),node('p',f.public_permission?'Public permission recorded':'Private only'));
   const button=node('button',f.public_permission?'Revoke public permission':'Record public permission');button.type='button';button.className='small-button';
   button.onclick=async()=>{
     const granted=!f.public_permission;let evidence='';
     if(granted){
       evidence=prompt('Record how permission to display this exact photo publicly was obtained, including any relevant rights-holder permission. Tribute permission alone is not enough.','');
       if(!evidence?.trim())return;
       if(!confirm('Confirm that you have authorization to display this photograph on the public memorial website. This records permission only and does not publish the photo.'))return;
     }else if(!confirm('Revoke public display permission for this photograph?'))return;
     button.disabled=true;
     try{await api('memorial-permission',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:id,granted,evidence,confirmed:granted})});f.public_permission=granted?1:0;f.permission_evidence=evidence;renderPermissions();}catch(e){$('status').textContent=e.message;button.disabled=false;}
   };
   row.append(info,button);box.append(row);
 }
}
function renderGallery(){
  const picker=$('galleryPicker'),order=$('galleryOrder');picker.replaceChildren();order.replaceChildren();
  for(const f of photos){const label=node('label'),check=node('input'),img=node('img');check.type='checkbox';check.checked=gallery.includes(f.id);img.src='/api/family/media/'+encodeURIComponent(f.id);img.loading='lazy';img.alt=f.name;check.onchange=()=>{gallery=check.checked?[...gallery,f.id]:gallery.filter(id=>id!==f.id);dirty=true;renderGallery();};label.append(img,check,node('span',f.name));picker.append(label);}
  for(let i=0;i<gallery.length;i++){const id=gallery[i],f=photos.find(x=>x.id===id),row=node('div');row.className='storage-row';row.append(node('span',f?.name||'Unavailable photograph'));for(const [delta,label] of [[-1,'Move up'],[1,'Move down']]){const button=node('button',label);button.type='button';button.className='small-button';button.disabled=i+delta<0||i+delta>=gallery.length;button.onclick=()=>{[gallery[i],gallery[i+delta]]=[gallery[i+delta],gallery[i]];dirty=true;renderGallery();};row.append(button);}const remove=node('button','Remove');remove.type='button';remove.className='small-button';remove.onclick=()=>{gallery=gallery.filter(x=>x!==id);dirty=true;renderGallery();};row.append(remove);order.append(row);}
  renderPermissions();
}
function sharePreview(){
 const d=read(),box=$('sharePreview');box.replaceChildren();
 const image=node('img');image.src=d.shareImage?'/api/family/media/'+encodeURIComponent(d.shareImage):'/marco-preview.jpg';image.alt='Sharing preview image';image.className='share-preview-image';
 box.append(image,node('strong',d.shareTitle||d.title||'Marco Arango'),node('p',d.shareDescription||d.subtitle),node('small','marcoforever.com'));
 if(d.shareImage&&!photos.find(f=>f.id===d.shareImage)?.public_permission)box.append(node('p','This photograph requires public permission before publication.'));
}
function preview(){const d=read(),out=$('previewContent');out.replaceChildren();for(const [key,cls] of [['cover','memorial-cover'],['portrait','memorial-portrait']]){if(d[key]){const image=node('img');image.src='/api/family/media/'+encodeURIComponent(d[key]);image.alt=key==='cover'?'Selected family cover':'Selected portrait';image.className=cls+' crop-'+d[key+'Position'];out.append(image);}}out.append(node('h1',d.title||'Marco Arango'),node('p',d.subtitle));const bio=node('p',d.biography);bio.className='memorial-bio';out.append(bio);if(d.gallery.length){out.append(node('h2','Memories'));const grid=node('div');grid.className='memorial-gallery-preview';for(const id of d.gallery){const img=node('img');img.src='/api/family/media/'+encodeURIComponent(id);img.alt='Selected memory';img.loading='lazy';grid.append(img);}out.append(grid);}if(d.music.length)out.append(node('h2','Music'));for(const item of d.music){const href=safeLink(item.url);if(!href)continue;const link=node('a',item.label);link.href=href;link.target='_blank';link.rel='noopener noreferrer';out.append(link);}if(d.youtube){const href=safeLink(d.youtube);if(href){const link=node('a','Watch memorial montage');link.href=href;link.target='_blank';link.rel='noopener noreferrer';out.append(node('h2','Memorial montage'),link);}}$('preview').hidden=false;$('preview').scrollIntoView({block:'start'});}
for(const key of ['portrait','cover','shareImage'])$(key).addEventListener('change',renderPermissions);
$('addMusic').onclick=()=>{musicRow();dirty=true;};$('previewButton').onclick=preview;$('editor').addEventListener('input',()=>{dirty=true;sharePreview();});
$('editor').onsubmit=async e=>{e.preventDefault();$('fields').disabled=true;try{const result=await api('memorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,draft:read()})});revision=result.revision;dirty=false;$('status').textContent='Private draft saved.';}catch(e){$('status').textContent=e.message;}finally{$('fields').disabled=false;}};
async function refreshVersions(){
 const state=await api('memorial-publish');liveVersion=state.live;
 $('liveStatus').textContent=state.live?'Published version: '+(state.versions.find(v=>v.id===state.live)?.mode||'unknown'):'Gathering page is live.';
 const select=$('versionSelect');select.replaceChildren();
 for(const v of state.versions){const option=node('option',v.mode+' · '+new Date(v.created).toLocaleString());option.value=v.id;select.append(option);}
 $('restoreVersion').disabled=!state.versions.length;
}
async function publishAction(action){
 if(action==='publish'&&dirty){$('status').textContent='Save your draft before publishing.';return;}
 if(!confirm(action==='gathering'?'Return the public website to Gathering mode?':'Publish this version publicly? Only photographs with current public permission can be displayed.'))return;
 try{await api('memorial-publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,revision,version_id:$('versionSelect').value,expected_live:liveVersion,confirmed:true})});await refreshVersions();$('status').textContent='Public website updated.';}catch(e){$('status').textContent='Unable to publish. Check public photo permissions and reload if another family member changed the live version.';}
}
$('publishDraft').onclick=()=>publishAction('publish');$('restoreVersion').onclick=()=>publishAction('restore');$('returnGathering').onclick=()=>publishAction('gathering');
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function load(){try{const [data,media]=await Promise.all([api('memorial'),api('memorial-photos')]);revision=data.revision;photos=media.photos;gallery=data.draft.gallery||[];renderGallery();for(const key of ['portrait','cover','shareImage']){const select=$(key),empty=node('option','Not selected');empty.value='';select.append(empty);for(const f of media.photos){const o=node('option',f.name+' · '+(f.contributor||'Anonymous'));o.value=f.id;select.append(o);}if(data.draft[key]&&!media.photos.some(f=>f.id===data.draft[key]))$('status').textContent='A previously selected photo is no longer available.';}for(const key of keys)$(key).value=data.draft[key];for(const item of data.draft.music)musicRow(item);renderPermissions();await refreshVersions();$('fields').disabled=false;$('publishDraft').disabled=false;$('returnGathering').disabled=false;$('status').textContent='Private draft ready.';}catch(e){$('status').textContent=e.message;}}
load();
