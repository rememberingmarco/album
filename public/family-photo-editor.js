import {t, localizeFamilyPage} from './family-language.js';
import {fullPhoto, prepareEditedPhotoPreview} from './family-photo-previews.js';
import {openPrintTool} from './family-photo-tools.js';

const editorDigest='6fcd7c93ecfca5e31f82c1b0f999ca55815af97763028d3fe822479d36bf2b2c';
const editorAsset='/vendor/filerobot-image-editor.min.js?v='+editorDigest;
let loading;

async function loadEditorLibrary(){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),25000);
  let bytes;
  try{
    const response=await fetch(editorAsset,{credentials:'same-origin',signal:controller.signal});
    if(!response.ok)throw Error('Editor asset unavailable');
    bytes=await response.arrayBuffer();
  }finally{clearTimeout(timeout);}
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const hex=Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
  if(hex!==editorDigest)throw Error('Editor asset integrity check failed');
  // The signed-in fetch reuses the page credentials. The pinned bundle alone is executed.
  const url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
  try{
    return await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=url;
      const scriptTimeout=setTimeout(finish,10000);
      function finish(){
        clearTimeout(scriptTimeout);
        script.remove();
        if(typeof window.FilerobotImageEditor==='function')resolve(window.FilerobotImageEditor);
        else reject(Error('Editor library unavailable'));
      }
      script.onload=script.onerror=finish;
      document.head.append(script);
    });
  }finally{URL.revokeObjectURL(url);}
}

function library(){
  if(typeof window.FilerobotImageEditor==='function')return Promise.resolve(window.FilerobotImageEditor);
  if(!loading)loading=loadEditorLibrary().catch(error=>{loading=null;throw error;});
  return loading;
}
export function editPhoto(file){location.href='/family-photo-editor.html?file='+encodeURIComponent(file.id);}
export function imageBlob(image){
  if(image.imageCanvas?.toBlob)return new Promise((resolve,reject)=>image.imageCanvas.toBlob(blob=>blob?resolve(blob):reject(Error('Cannot encode image')),'image/jpeg',0.95));
  const match=String(image.imageBase64||'').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if(!match)throw Error('Invalid edited image');
  const binary=atob(match[2]),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return Promise.resolve(new Blob([bytes],{type:match[1]}));
}
export async function uploadEditedPhoto(originalId,blob,editId,progress){
  const url='/api/family/photo-edit-transfer?edit='+encodeURIComponent(editId);
  async function request(action,options){
    for(let attempt=0;attempt<3;attempt++){
      try{
        const response=await fetch(url+'&action='+action,options);
        if(response.ok)return response.json();
        if(response.status<500)throw Object.assign(Error('The edited copy could not be saved.'),{terminal:true});
      }catch(error){if(error.terminal||attempt===2)throw error;}
      if(attempt<2)await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
    }
    throw Error('The edited upload was interrupted. Retry to resume.');
  }
  const transfer=await request('start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({original_id:originalId,mime:blob.type,size:blob.size})});
  if(transfer.complete)return transfer;
  const received=new Set(transfer.received);
  for(let part=1;part<=transfer.parts;part++){
    if(!received.has(part)){
      const offset=(part-1)*transfer.partSize;
      await request('part&part='+part,{method:'PUT',body:blob.slice(offset,offset+transfer.partSize)});
    }
    progress(part,transfer.parts);
  }
  return request('finish',{method:'POST'});
}
async function boot(){
  const host=document.getElementById('editorHost'),status=document.getElementById('editorStatus');
  const id=new URLSearchParams(location.search).get('file');if(!id){status.textContent=t("Choose a photo in the family collection first.");return;}
  let saving=false;
  const retry=document.createElement('button');
  retry.type='button';retry.className='small-button';retry.textContent=t("Retry edited upload");retry.hidden=true;status.after(retry);
  async function send(blob,editId,preview){
    retry.hidden=true;saving=true;status.textContent=t("Saving edited copy…");
    try{
      const edit=await uploadEditedPhoto(id,blob,editId,(part,total)=>{status.textContent=t("Saving edited copy… ")+Math.round(part/total*100)+'%';});
      await (await preview)?.(edit.id);
      location.replace('/family?return=photo');
    }catch{
      status.textContent=t("The edited copy could not be saved. Your original is still available.");
      retry.onclick=()=>send(blob,editId,preview);retry.hidden=false;
    }finally{saving=false;}
  }
  window.addEventListener('beforeunload',e=>{if(saving){e.preventDefault();e.returnValue='';}});
  const openRetry=document.createElement('button');
  openRetry.type='button';openRetry.className='small-button';openRetry.textContent=t("Retry opening editor");
  openRetry.hidden=true;status.after(openRetry);
  const tools=document.getElementById('printTools'),undoPrint=document.getElementById('undoPrint');
  let photo,Editor,instance,source,priorPrintEdit;
  tools.setAttribute('aria-label',t("Print tools"));

  function mount(file){
    const url=URL.createObjectURL(file);
    instance?.terminate();
    try{
      instance=new Editor(host,{source:url,observePluginContainerSize:true,defaultSavedImageType:'jpeg',defaultSavedImageQuality:0.95,tabsIds:[Editor.TABS.ADJUST,Editor.TABS.FINETUNE,Editor.TABS.FILTERS],defaultTabId:Editor.TABS.ADJUST,defaultToolId:Editor.TOOLS.CROP,onSave:async image=>{
        if(saving)return;
        try{const blob=await imageBlob(image);await send(blob,crypto.randomUUID(),prepareEditedPhotoPreview(blob).catch(()=>null));}
        catch{status.textContent=t("The editor could not prepare a copy. Your original is still available.");}
      }});
      instance.render({onClose:()=>{if(!saving)location.replace('/family?return=photo');}});
    }catch(error){
      URL.revokeObjectURL(url);
      throw error;
    }
    if(source)URL.revokeObjectURL(source);
    source=url;
  }
  window.addEventListener('pagehide',event=>{if(source&&!event.persisted)URL.revokeObjectURL(source);});

  function reportPrintFailure(){
    status.textContent=t("Couldn’t apply this edit. Try again.");
  }
  function editPrint(mode){
    if(saving||!instance)return;
    let snapshot;
    try{
      snapshot=instance.getCurrentImgData({extension:'png'},1);
      if(!snapshot.imageData?.imageCanvas?.width)throw Error('Photo still loading');
    }catch{
      status.textContent=t("The photo is still loading. Try again in a moment.");
      return;
    }
    openPrintTool(mode,snapshot.imageData.imageCanvas,(file,previous)=>{
      try{mount(file);}
      catch(error){mount(previous);throw error;}
      priorPrintEdit=previous;
      undoPrint.hidden=false;
      status.textContent=t("Print edit applied. Save to keep an edited copy.");
    },reportPrintFailure);
  }
  document.getElementById('straightenPrint').onclick=()=>editPrint('straighten');
  document.getElementById('sharpenPrint').onclick=()=>editPrint('sharpen');
  undoPrint.onclick=()=>{
    if(saving||!priorPrintEdit)return;
    try{
      mount(priorPrintEdit);
      priorPrintEdit=null;
      undoPrint.hidden=true;
      status.textContent=t("Print edit undone.");
    }catch{reportPrintFailure();}
  };

  async function open(){
    openRetry.hidden=true;
    status.textContent=t("Loading photo editor…");
    try{
      const [EditorClass, file]=await Promise.all([
        library().catch(()=>{throw Error(t("The editing tools couldn’t load."));}),
        photo||=(fullPhoto(id,{originalFirst:true,timeout:60000}).catch(()=>{
          photo=null;
          throw Error(t("This photograph couldn’t load for editing."));
        }))
      ]);
      Editor=EditorClass;
      mount(file);
      tools.hidden=false;
      status.textContent=t("Changes are saved as a separate copy. Your original stays intact.");
    }catch(error){
      tools.hidden=true;
      host.replaceChildren();
      status.textContent=Editor?t("This photograph could not be opened in the editor. The original is unchanged."):error.message;
      openRetry.hidden=false;
    }
  }
  openRetry.onclick=()=>void open();
  await open();
}
if(typeof document!=='undefined'&&document.getElementById('editorHost')){localizeFamilyPage();boot();}
