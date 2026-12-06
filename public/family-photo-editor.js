import {t, localizeFamilyPage} from './family-language.js';
import {fullPhoto} from './family-photo-previews.js';

let loading;
function library(){
  if(window.FilerobotImageEditor)return Promise.resolve(window.FilerobotImageEditor);
  if(!loading)loading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor/filerobot-image-editor.min.js';script.onload=()=>window.FilerobotImageEditor?resolve(window.FilerobotImageEditor):reject(Error('Editor unavailable'));script.onerror=()=>reject(Error('Editor unavailable'));document.head.append(script);}).catch(e=>{loading=null;throw e;});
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
  let saving=false,instance;
  const retry=document.createElement('button');
  retry.type='button';retry.className='small-button';retry.textContent=t("Retry edited upload");retry.hidden=true;status.after(retry);
  async function send(blob,editId){
    retry.hidden=true;saving=true;status.textContent=t("Saving edited copy…");
    try{
      await uploadEditedPhoto(id,blob,editId,(part,total)=>{status.textContent=t("Saving edited copy… ")+Math.round(part/total*100)+'%';});
      location.replace('/family?return=photo');
    }catch{
      status.textContent=t("The edited copy could not be saved. Your original is still available.");
      retry.onclick=()=>send(blob,editId);retry.hidden=false;
    }finally{saving=false;}
  }
  window.addEventListener('beforeunload',e=>{if(saving){e.preventDefault();e.returnValue='';}});
  try{
    const Editor=await library();
    const source=URL.createObjectURL(await fullPhoto(id,{originalFirst:true}));
    window.addEventListener('pagehide',event=>{if(!event.persisted)URL.revokeObjectURL(source);});
    instance=new Editor(host,{source,defaultSavedImageType:'jpeg',defaultSavedImageQuality:0.95,tabsIds:[Editor.TABS.ADJUST,Editor.TABS.FINETUNE,Editor.TABS.FILTERS],defaultTabId:Editor.TABS.ADJUST,defaultToolId:Editor.TOOLS.CROP,onSave:async image=>{
      if(saving)return;
      try{const blob=await imageBlob(image);await send(blob,crypto.randomUUID());}
      catch{status.textContent=t("The editor could not prepare a copy. Your original is still available.");}
    }});
    instance.render({onClose:()=>{if(!saving)location.replace('/family?return=photo');}});status.textContent=t("Changes are saved as a separate copy. Your original stays intact.");
  }catch{status.textContent=t("This photograph could not be opened in the editor. The original is unchanged.");}
}
if(typeof document!=='undefined'&&document.getElementById('editorHost')){localizeFamilyPage();boot();}
