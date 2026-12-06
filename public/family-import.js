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
function boot(){
 let files=[],config=null,batches=null,index=0,session=null,done=0,total=0,busy=false,readingDrop=false,details=null,jobId=null;
 const status=s=>$('status').textContent=s;
 function selection(){ $('selection').textContent=files.length+' files selected · '+(files.reduce((n,f)=>n+f.size,0)/1e6).toFixed(1)+' MB';$('submit').disabled=busy||readingDrop||!config||!files.length;}
 function add(incoming){if(busy||batches)return;const list=Array.from(incoming),accepted=list.filter(supportedFile);files.push(...accepted);selection();status(list.length===accepted.length?'':(list.length-accepted.length)+' unsupported or empty files skipped.');}
 for(const id of ['files','folder'])$(id).onchange=e=>{add(e.target.files);e.target.value='';};
 $('dropZone').ondragover=e=>e.preventDefault();$('dropZone').ondrop=async e=>{e.preventDefault();if(busy||batches||readingDrop)return;readingDrop=true;selection();status('Reading dropped files and folders…');try{const incoming=await droppedFiles(e.dataTransfer);add(incoming);}catch{status('A dropped folder could not be read. No files from this drop were added. Try Choose folder instead.');}finally{readingDrop=false;selection();}};
 $('clear').onclick=()=>{if(!batches&&!busy&&!readingDrop){files=[];selection();status('');}};
 async function request(path,options={},retry=0){for(let attempt=0;;attempt++){try{const res=await fetch(path,{cache:'no-store',...options});const data=await res.json();if(!res.ok){const err=Error(data.error||'Upload failed');err.retryable=res.status>=500;throw err;}return data;}catch(e){if(attempt>=retry||e.retryable===false)throw e;}}}
 function progress(){const p=$('progress');p.hidden=false;p.value=total?Math.round(done/total*100):0;status('Importing '+Math.min(index+1,batches.length)+' of '+batches.length+' batches · '+p.value+'%');}
 $('importForm').onsubmit=async e=>{e.preventDefault();if(busy||readingDrop||!config||!files.length)return;
  if(!batches){if(files.some(f=>f.size>config.maxFile)){status('A file exceeds the current multipart size capability. Keep the original and choose the remaining files.');return;}batches=manifestBatches(files,config.manifestBatchSize);total=files.reduce((n,f)=>n+f.size,0);jobId=crypto.randomUUID();details={preserveFolders:$('preserveFolders').checked,name:$('name').value,story:$('story').value,context:{approximate_date:$('date').value,location:$('location').value,people:$('people').value,occasion:$('occasion').value,description:$('description').value}};}
  busy=true;$('importFields').disabled=true;selection();
  try{while(index<batches.length){const batch=batches[index];if(!session){const manifest={name:details.name,story:index===0?details.story:'',files:batch.map(f=>({name:f.name,type:f.type,size:f.size,context:details.context}))};const result=await request('/api/family/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(manifest)});session={...result,next:batch.map(()=>1),completed:batch.map(()=>false)};}
   const headers={Authorization:'Bearer '+session.token};progress();
   for(let i=0;i<batch.length;i++){if(session.completed[i])continue;const f=batch[i],id=encodeURIComponent(session.files[i].id);for(let n=session.next[i];n<=session.files[i].parts;n++){const part=f.slice((n-1)*session.partSize,Math.min(n*session.partSize,f.size));await request('/api/part?file='+id+'&part='+n,{method:'PUT',headers,body:part},2);session.next[i]=n+1;done+=part.size;progress();}await request('/api/complete-file?file='+id,{method:'POST',headers},2);session.completed[i]=true;}
   await request('/api/finish',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:session.id})},2);if(details.preserveFolders){const items=batch.map((f,i)=>({file_id:session.files[i].id,path:albumPath(f)})).filter(item=>item.path.length);if(items.length)await request('/api/family/import-organize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({job_id:jobId,items})},2);}session=null;index++;
  }const count=files.length;files=[];batches=null;index=0;done=0;status(count+' original files imported privately.');$('progress').value=100;$('submit').textContent='Import memories';$('importFields').disabled=false;
  }catch(e){status('Import interrupted: '+e.message+'. Keep this page open and retry to continue. Completed batches will not be repeated.');$('submit').textContent='Retry import';}finally{busy=false;selection();}
 };
 window.addEventListener('beforeunload',e=>{if(batches){e.preventDefault();e.returnValue='';}});
 request('/api/config').then(data=>{config=data;selection();}).catch(()=>status('Unable to load upload configuration. Reload to retry.'));
}
if(typeof document!=='undefined')boot();
