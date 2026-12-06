import {photoUrl} from './photo-preview-policy.js';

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
async function boot(){
  const host=document.getElementById('editorHost'),status=document.getElementById('editorStatus');
  const id=new URLSearchParams(location.search).get('file');if(!id){status.textContent='Choose a photo in the family collection first.';return;}
  let saving=false,instance;
  window.addEventListener('beforeunload',e=>{if(saving){e.preventDefault();e.returnValue='';}});
  try{
    const Editor=await library();
    let source='/api/family/media/'+encodeURIComponent(id);
    const probe=new Image();
    probe.src=source;
    try{await probe.decode();}catch{source=photoUrl(id);}
    instance=new Editor(host,{source,defaultSavedImageType:'jpeg',defaultSavedImageQuality:0.95,tabsIds:[Editor.TABS.ADJUST,Editor.TABS.FINETUNE,Editor.TABS.FILTERS],defaultTabId:Editor.TABS.ADJUST,defaultToolId:Editor.TOOLS.CROP,onSave:async image=>{
      if(saving)return;saving=true;status.textContent='Saving edited copy…';
      try{const blob=await imageBlob(image);const result=await fetch('/api/family/photo-edit?original='+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':blob.type},body:blob});if(!result.ok)throw Error('Unable to save edited copy. The original is unchanged.');await result.json();saving=false;location.href='/family';}catch(e){status.textContent=e.message;throw e;}finally{saving=false;}
    }});
    instance.render({onClose:()=>{if(!saving)location.href='/family';}});status.textContent='Changes are saved as a separate copy. Your original stays intact.';
  }catch{status.textContent='This photograph could not be opened in the editor. The original is unchanged.';}
}
if(typeof document!=='undefined'&&document.getElementById('editorHost'))boot();
