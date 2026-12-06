export function applyPhotoFrame(image,frame){
  const x=Math.max(0,Math.min(100,Number(frame.x))),y=Math.max(0,Math.min(100,Number(frame.y)));
  const zoom=Math.max(100,Math.min(250,Number(frame.zoom)));
  if(![x,y,zoom].every(Number.isFinite))return;
  const position=x+'% '+y+'%';
  image.style.objectPosition=position;
  image.style.transformOrigin=position;
  image.style.transform='scale('+zoom/100+')';
}
if(typeof document!=='undefined'){
  for(const image of document.querySelectorAll('.memorial-frame-wrap img[data-frame-x]')){
    applyPhotoFrame(image,{x:image.dataset.frameX,y:image.dataset.frameY,zoom:image.dataset.frameZoom});
  }
}
