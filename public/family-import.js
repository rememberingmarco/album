import {displayKind,makeRendition} from './memorial-rendition.js';
import {attachLocationSuggestions} from './family-location-suggestions.js';
import {t, localizeFamilyPage} from './family-language.js';
const $=id=>document.getElementById(id);
export function manifestBatches(files,size){if(!Number.isSafeInteger(size)||size<1)throw Error('Invalid batch size');const batches=[];for(let i=0;i<files.length;i+=size)batches.push(files.slice(i,i+size));return batches;}
export function supportedFile(f){return f.size>0&&(/^(image|video|audio)\//i.test(f.type)||/\.(jpg|jpeg|png|gif|webp|heic|heif|avif|bmp|mp4|mov|webm|m4v|mpg|avi|mp3|m4a|aac|wav|ogg|flac|caf|opus|3gp)$/i.test(f.name));}
const droppedPaths=new WeakMap();
export function albumPath(file){return String(droppedPaths.get(file)||file.webkitRelativePath||'').split('/').slice(0,-1).filter(Boolean).map(n=>n.trim().slice(0,100)).filter(Boolean);}
// Read every directory-reader page; browsers may return only 100 entries per call.
export async function droppedFiles(transfer){
 const items=Array.from(transfer.items||[]).filter(item=>item.kind==='file');
 const fallback=Array.from(transfer.files||[]);
 // Entry handles must be captured synchronously during the drop event.
 const sources=items.map(item=>({entry:item.webkitGetAsEntry?.()||null,file:item.getAsFile?.()||null}));
 if(!sources.length||!sources.some(s=>s.entry))return fallback;
 const result=[];
 async function visit(entry,parents=[]){
  if(entry.isFile){const file=await new Promise((resolve,reject)=>entry.file(resolve,reject));droppedPaths.set(file,[...parents,file.name].join('/'));result.push(file);return;}
  if(!entry.isDirectory)throw Error('Unsupported dropped entry');
  const reader=entry.createReader();
  for(;;){const page=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));if(!page.length)break;for(const child of page)await visit(child,[...parents,entry.name]);}
 }
 for(const source of sources){if(source.entry)await visit(source.entry);else if(source.file)result.push(source.file);else throw Error('Unable to read a dropped item');}
 return result;
}
export function fileIdentity(f){return JSON.stringify([f.name,f.size,f.lastModified||0,albumPath(f)]);}
export function matchSelection(expected,selected){
 const byId=new Map();for(const f of selected){const id=fileIdentity(f);if(!byId.has(id))byId.set(id,[]);byId.get(id).push(f);}
 const matched=[];for(const id of expected){const bucket=byId.get(id);if(!bucket?.length)return null;matched.push(bucket.shift());}return matched;
}
const checkpointKey='marco-private-import-v1';
function readCheckpoint(){try{const value=JSON.parse(localStorage.getItem(checkpointKey)||'null');return value?.version===1&&Array.isArray(value.identities)&&Number.isInteger(value.index)?value:null;}catch{return null;}}
// The browser releases a Web Lock automatically if its owning tab closes.
export async function withImportLock(locks,task,onBusy){
 if(!locks?.request)return task();
 return locks.request('marco-private-import',{mode:'exclusive',ifAvailable:true},lock=>lock?task():onBusy());
}
function boot(){
 localizeFamilyPage();
 attachLocationSuggestions($('location'));
 let observedCheckpoint=readCheckpoint();
 let keepPrivate=new WeakSet();
 let files=[],config=null,batches=null,index=0,session=null,done=0,total=0,busy=false,readingDrop=false,details=null,jobId=null,recovery=readCheckpoint(),batchSize=0;
 function checkpoint(){try{const value={version:1,identities:files.map(fileIdentity),batchSize,index,session,done,total,details,jobId};localStorage.setItem(checkpointKey,JSON.stringify(value));observedCheckpoint=readCheckpoint();return true;}catch{return false;}}
 function forgetCheckpoint(){try{localStorage.removeItem(checkpointKey);observedCheckpoint=null;}catch{}}
 const status=s=>$('status').textContent=s;
 function selection(){ $('selection').textContent=files.length?t(t("{count} files selected · {size} MB"),{count:files.length,size:(files.reduce((n,f)=>n+f.size,0)/1e6).toFixed(1)}):t(t("No memories picked yet."));$('submit').disabled=busy||readingDrop||!!recovery||!config||!files.length;}
 function photoSelection(){
  const photos=files.filter(file=>displayKind(file)==='image');
  const region=$('homepageSelection'),list=$('homepagePhotoList');
  region.hidden=!photos.length;
  list.replaceChildren();
  const updateCount=()=>{
   const count=batches?details.publicPhotos?.filter(Boolean).length||0:photos.filter(file=>!keepPrivate.has(file)).length;
   $('homepageSelectionLabel').textContent=t("Show photos on the homepage ({count} of {total})",{count,total:photos.length});
  };
  for(const file of photos){
   const label=document.createElement('label'),checkbox=document.createElement('input');
   checkbox.type='checkbox';
   checkbox.checked=batches?Boolean(details.publicPhotos?.[files.indexOf(file)]):!keepPrivate.has(file);
   checkbox.onchange=()=>{if(checkbox.checked)keepPrivate.delete(file);else keepPrivate.add(file);updateCount();};
   label.append(checkbox,document.createTextNode(file.name));
   list.append(label);
  }
  updateCount();
 }
 $('selectPublicPhotos').onclick=()=>{keepPrivate=new WeakSet();photoSelection();};
 $('clearPublicPhotos').onclick=()=>{keepPrivate=new WeakSet(files);photoSelection();};
 function add(incoming){if(busy||batches)return;const list=Array.from(incoming),accepted=list.filter(supportedFile);files.push(...accepted);if(accepted.length)$('afterImport').hidden=true;selection();photoSelection();if(recovery){const matched=matchSelection(recovery.identities,files);if(!matched){status('Reselect the original collection. '+files.length+' files selected; '+recovery.identities.length+' expected.');return;}files=matched;({batchSize,index,session,done,total,details,jobId}=recovery);batches=manifestBatches(files,batchSize);recovery=null;$('discardRecovery').hidden=true;$('importFields').disabled=true;$('submit').textContent=t("Resume import");status(t("Saved import recovered. Continue to resume without repeating completed batches."));selection();photoSelection();return;}status(list.length===accepted.length?'':(list.length-accepted.length)+' unsupported or empty files skipped.');}
 for(const id of ['files','folder'])$(id).onchange=e=>{add(e.target.files);e.target.value='';};
 $('dropZone').ondragover=e=>e.preventDefault();$('dropZone').ondrop=async e=>{e.preventDefault();if(busy||batches||readingDrop)return;readingDrop=true;selection();status(t("Reading dropped files and folders…"));try{const incoming=await droppedFiles(e.dataTransfer);add(incoming);}catch{status(t("A dropped folder could not be read. No files from this drop were added. Try Choose folder instead."));}finally{readingDrop=false;selection();}};
 $('clear').onclick=()=>{if(!batches&&!busy&&!readingDrop){files=[];selection();photoSelection();status('');}};
 async function request(path,options={},retry=0){for(let attempt=0;;attempt++){try{const res=await fetch(path,{cache:'no-store',...options});const data=await res.json();if(!res.ok){const err=Error(data.error||'Upload failed');err.retryable=res.status>=500;throw err;}return data;}catch(e){if(attempt>=retry||e.retryable===false)throw e;}}}
 function progress(){const p=$('progress');p.hidden=false;p.value=total?Math.round(done/total*100):0;status(t(t("Saving memories… {percent}%"),{percent:p.value}));}
 $('importForm').onsubmit=async e=>{e.preventDefault();if(busy||readingDrop||!config||!files.length)return;
  busy=true;selection();
  try{await withImportLock(navigator.locks,async()=>{
  const latest=readCheckpoint();
  if(JSON.stringify(latest)!==JSON.stringify(observedCheckpoint)){status(t("Import progress changed in another tab. Reload this page to recover the latest progress."));return;}
  if(!batches){if(files.some(f=>f.size>config.maxFile)){status('A file exceeds the current multipart size capability. Keep the original and choose the remaining files.');return;}batchSize=config.manifestBatchSize;batches=manifestBatches(files,batchSize);total=files.reduce((n,f)=>n+f.size,0);jobId=crypto.randomUUID();details={publicPhotos:files.map(f=>displayKind(f)==='image'&&!keepPrivate.has(f)),pendingPhotos:0,preserveFolders:$('preserveFolders').checked,name:$('name').value,story:$('story').value,context:{approximate_date:$('date').value,location:$('location').value,people:$('people').value,occasion:$('occasion').value,description:$('description').value}};}
  busy=true;$('importFields').disabled=true;selection();checkpoint();
  try{while(index<batches.length){const batch=batches[index];if(!session||session.files.every(f=>f.completed!==undefined)||session.replayKey){const manifest={batch_key:jobId+':'+index,name:details.name,story:index===0?details.story:'',files:batch.map((f,i)=>({name:f.name,type:f.type,size:f.size,context:details.context,
    ...(details.publicPhotos?.[index*batchSize+i]?{show_on_homepage:true}:{})}))};const result=await request('/api/family/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(manifest)},2);session={...result,replayKey:true,next:result.files.map(f=>f.next||1),completed:result.files.map(f=>!!f.completed)};done=batches.slice(0,index).flat().reduce((n,f)=>n+f.size,0)+batch.reduce((sum,f,i)=>sum+(session.completed[i]?f.size:Math.min(f.size,(session.next[i]-1)*(session.files[i].partSize||session.partSize))),0);checkpoint();}
   const headers={Authorization:'Bearer '+session.token};progress();
   for(let i=0;i<batch.length;i++){if(session.completed[i])continue;const f=batch[i],id=encodeURIComponent(session.files[i].id),partSize=session.files[i].partSize||session.partSize;for(let n=session.next[i];n<=session.files[i].parts;n++){const part=f.slice((n-1)*partSize,Math.min(n*partSize,f.size));await request('/api/part?file='+id+'&part='+n,{method:'PUT',headers,body:part},2);session.next[i]=n+1;done+=part.size;checkpoint();progress();}await request('/api/complete-file?file='+id,{method:'POST',headers},2);session.completed[i]=true;checkpoint();}
   let pending=0;
   for(let i=0;i<batch.length;i++){
    if(!details.publicPhotos?.[index*batchSize+i])continue;
    try{
     const copy=await makeRendition(batch[i],'image');
     await request('/api/public-rendition?file='+encodeURIComponent(session.files[i].id),
       {method:'PUT',headers:{...headers,'Content-Type':copy.type},body:copy},2);
    }catch{pending++;}
   }
   await request('/api/finish',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:session.id})},2);if(details.preserveFolders){const items=batch.map((f,i)=>({file_id:session.files[i].id,path:albumPath(f)})).filter(item=>item.path.length);if(items.length)await request('/api/family/import-organize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({job_id:jobId,items})},2);}details.pendingPhotos=(details.pendingPhotos||0)+pending;session=null;index++;checkpoint();
  }const count=files.length;forgetCheckpoint();files=[];batches=null;index=0;done=0;
   const countMessage=t("{count} original files imported.",{count});
   status(details.pendingPhotos?countMessage+' '+t("Some photos still need a display copy. You can retry from the memorial editor."):countMessage);
   keepPrivate=new WeakSet();photoSelection();$('afterImport').hidden=false;$('progress').value=100;$('submit').textContent=t("Import memories");$('importFields').disabled=false;
  }catch(e){status(t("Import interrupted: ")+e.message+'. Retry to continue. If you close the browser, reselect the original collection to recover saved progress.');$('submit').textContent=t("Retry import");}
  },()=>status(t("An import is active in another tab. Continue there, or close it and reload this page.")));}catch(e){status('Unable to coordinate import: '+e.message);}finally{busy=false;selection();}
 };
 window.addEventListener('beforeunload',e=>{if(batches||files.length){e.preventDefault();e.returnValue='';}});
 $('discardRecovery').onclick=async()=>{if(busy)return;await withImportLock(navigator.locks,()=>{if(JSON.stringify(readCheckpoint())!==JSON.stringify(observedCheckpoint)){status('Progress changed in another tab. Reload before discarding.');return;}if(!confirm(t("Discard saved import progress? Completed uploads remain in the collection. Unfinished uploads may expire.")))return;forgetCheckpoint();recovery=null;files=[];$('discardRecovery').hidden=true;selection();photoSelection();status(t("Saved progress discarded."));},()=>status(t("An import is active in another tab.")));};
 if(recovery){$('discardRecovery').hidden=false;status(t("An unfinished import was saved. Reselect the original files or folder to continue."));}
 request('/api/config').then(data=>{config=data;selection();}).catch(()=>status(t("Unable to load upload configuration. Reload to retry.")));
}
if(typeof document!=='undefined')boot();
