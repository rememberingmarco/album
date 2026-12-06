import {photoUrl} from './photo-preview-policy.js';

const endpoint='/api/family/photo-text';
const assets='/vendor/ocr/';
let running=false;
let library;

function loadTesseract(){
  if(window.Tesseract)return Promise.resolve(window.Tesseract);
  if(!library)library=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=assets+'tesseract.min.js';
    script.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(Error('Photo text engine unavailable'));
    script.onerror=()=>reject(Error('Photo text engine unavailable'));
    document.head.append(script);
  }).catch(error=>{library=undefined;throw error;});
  return library;
}

async function scan(){
  let cursor='';
  let worker;
  try{
    while(document.visibilityState==='visible'){
      const response=await fetch(endpoint+'?after='+encodeURIComponent(cursor));
      if(!response.ok)return;
      const {files}=await response.json();
      if(!files.length)return;
      for(const {id} of files){
        if(document.visibilityState!=='visible')return;
        cursor=id;
        if(!worker){
          const {createWorker}=await loadTesseract();
          worker=await createWorker(['eng','spa'],1,{
            workerPath:assets+'worker.min.js',
            corePath:assets+'tesseract-core-lstm.wasm.js',
            langPath:assets.slice(0,-1),
            workerBlobURL:false,
            errorHandler:()=>{}
          });
        }
        try{
          const image=await fetch(photoUrl(id));
          if(!image.ok)continue;
          const blob=await image.blob();
          let timeout;
          const {data}=await Promise.race([
            worker.recognize(blob),
            new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Photo text engine stalled')),45000);})
          ]).finally(()=>clearTimeout(timeout));
          await fetch(endpoint+'?file='+encodeURIComponent(id),{
            method:'PUT',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({text:data.text.slice(0,16000),confidence:data.confidence})
          });
        }catch{
          // A slow decode must not block the rest of the archive. A later visit can retry this photo.
          await worker.terminate();
          worker=undefined;
        }
      }
    }
  }finally{await worker?.terminate();}
}

export async function scanArchivePhotoText(){
  if(running||document.visibilityState!=='visible')return;
  running=true;
  try{
    if(navigator.locks)await navigator.locks.request('marco-private-photo-ocr',{ifAvailable:true},lock=>lock?scan():undefined);
    else await scan();
  }catch{/* Photo browsing remains available if this browser cannot initialize OCR. */}
  finally{running=false;}
}
