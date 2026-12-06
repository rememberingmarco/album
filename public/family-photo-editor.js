let loading;
function library(){
  if(window.FilerobotImageEditor)return Promise.resolve(window.FilerobotImageEditor);
  if(!loading)loading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor/filerobot-image-editor.min.js';script.onload=()=>window.FilerobotImageEditor?resolve(window.FilerobotImageEditor):reject(Error('Editor unavailable'));script.onerror=()=>reject(Error('Editor unavailable'));document.head.append(script);}).catch(e=>{loading=null;throw e;});
  return loading;
}
export async function editPhoto(file,onSaved){
  const dialog=document.createElement('dialog');dialog.className='photo-editor-dialog';const status=document.createElement('p');status.setAttribute('role','status');status.textContent='Loading photo editor…';const host=document.createElement('div');host.className='photo-editor-host';const close=document.createElement('button');close.textContent='Close editor';close.className='small-button';let instance,saving=false;close.onclick=()=>{if(!saving)dialog.close();};dialog.append(close,status,host);document.body.append(dialog);dialog.showModal();dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});dialog.onclose=()=>{instance?.terminate();dialog.remove();};
  try{
    const Editor=await library();if(!dialog.open)return;
    instance=new Editor(host,{source:'/api/family/media/'+encodeURIComponent(file.id),defaultSavedImageType:'jpeg',defaultSavedImageQuality:0.95,tabsIds:[Editor.TABS.ADJUST,Editor.TABS.FINETUNE,Editor.TABS.FILTERS],defaultTabId:Editor.TABS.ADJUST,defaultToolId:Editor.TOOLS.CROP,onSave:async image=>{
      saving=true;close.disabled=true;status.textContent='Saving edited copy…';
      try{const blob=await (await fetch(image.imageBase64)).blob();const result=await fetch('/api/family/photo-edit?original='+encodeURIComponent(file.id),{method:'POST',headers:{'Content-Type':blob.type},body:blob});if(!result.ok)throw Error('Unable to save edited copy. The original is unchanged.');status.textContent='Edited copy saved.';saving=false;dialog.close();onSaved(await result.json());}catch(e){status.textContent=e.message;throw e;}finally{saving=false;close.disabled=false;}
    }});
    instance.render({onClose:()=>{if(!saving)dialog.close();}});status.textContent='Changes are saved as a separate copy. Your original stays intact.';
  }catch(e){status.textContent='This photograph could not be opened in the editor. The original is unchanged.';}
}
