import {t} from './family-language.js';
import {sharpenPixels,sharpenRadius} from './photo-unsharp-mask.js';

const defaultCorners = () => [[0, 0], [1, 0], [1, 1], [0, 1]];
const clamp = (value, maximum) => Math.max(0, Math.min(maximum, value));
const yieldToPage = () => new Promise(resolve => setTimeout(resolve, 0));
const encodeCanvas = canvas => new Promise((resolve,reject)=>{
  canvas.toBlob(value=>value?resolve(value):reject(Error('Edit unavailable')),'image/png');
});

export function printGeometry(corners, width, height) {
  const points = corners.map(([x, y]) => [x * width, y * height]);
  const distances = points.map(([x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % 4];
    return Math.hypot(nextX - x, nextY - y);
  });
  for (let index = 0; index < 4; index++) {
    const [x, y] = points[index], [nextX, nextY] = points[(index + 1) % 4];
    const [endX, endY] = points[(index + 2) % 4];
    if ((nextX - x) * (endY - nextY) - (nextY - y) * (endX - nextX) < 1) return null;
  }
  const [[x0,y0], [x1,y1], [x2,y2], [x3,y3]] = points;
  const dx1=x1-x2, dx2=x3-x2, dx3=x0-x1+x2-x3;
  const dy1=y1-y2, dy2=y3-y2, dy3=y0-y1+y2-y3;
  const determinant=dx1*dy2-dx2*dy1;
  if (!determinant) return null;
  const g=(dx3*dy2-dx2*dy3)/determinant, h=(dx1*dy3-dx3*dy1)/determinant;
  if (Math.min(1+g, 1+h, 1+g+h) <= 0) return null;
  const targetWidth = Math.max(distances[0], distances[2]);
  const targetHeight = Math.max(distances[1], distances[3]);
  const scale = Math.min(1, Math.sqrt(width * height / (targetWidth * targetHeight)));
  return {
    width:Math.max(1, Math.floor(targetWidth * scale)),
    height:Math.max(1, Math.floor(targetHeight * scale)),
    map:[x1-x0+g*x1, x3-x0+h*x3, x0, y1-y0+g*y1, y3-y0+h*y3, y0, g, h]
  };
}

async function straighten(canvas, geometry) {
  const {width, height, map:[a,b,c,d,e,f,g,h]} = geometry;
  const output = document.createElement('canvas');
  output.width=width;output.height=height;
  const context=output.getContext('2d');
  const source=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  const result=context.createImageData(width,height);
  const dst=result.data, stride=canvas.width*4;
  for (let y=0;y<height;y++) {
    const v=(y+.5)/height;
    for (let x=0;x<width;x++) {
      const u=(x+.5)/width, denominator=g*u+h*v+1;
      const sx=clamp((a*u+b*v+c)/denominator-.5,canvas.width-1);
      const sy=clamp((d*u+e*v+f)/denominator-.5,canvas.height-1);
      const ix=Math.floor(sx), iy=Math.floor(sy), fx=sx-ix, fy=sy-iy;
      const p=iy*stride+ix*4, right=ix+1<canvas.width?4:0, down=iy+1<canvas.height?stride:0;
      const w0=(1-fx)*(1-fy)*source[p+3],w1=fx*(1-fy)*source[p+right+3];
      const w2=(1-fx)*fy*source[p+down+3],w3=fx*fy*source[p+right+down+3];
      const alpha=w0+w1+w2+w3, dest=(y*width+x)*4;
      if(alpha){
        for(let channel=0;channel<3;channel++){
          const offset=p+channel;
          dst[dest+channel]=(w0*source[offset]+w1*source[offset+right]+w2*source[offset+down]+w3*source[offset+right+down])/alpha;
        }
      }
      dst[dest+3]=alpha;
    }
    if(y%64===63)await yieldToPage();
  }
  context.putImageData(result,0,0);
  return output;
}

// Read enough adjacent pixels that the detail view and full-size strips use
// exactly the same filter at shared coordinates.
function drawSharpenedRegion(source,target,x,y,width,height,strength,destinationY=0){
  const left=Math.max(0,x-sharpenRadius),top=Math.max(0,y-sharpenRadius);
  const right=Math.min(source.canvas.width,x+width+sharpenRadius);
  const bottom=Math.min(source.canvas.height,y+height+sharpenRadius);
  const image=source.getImageData(left,top,right-left,bottom-top);
  sharpenPixels(image,strength);
  target.putImageData(image,left-x,destinationY+top-y,x-left,y-top,width,height);
}

async function sharpen(canvas,strength){
  const output=document.createElement('canvas');
  output.width=canvas.width;
  output.height=canvas.height;
  const source=canvas.getContext('2d'),target=output.getContext('2d');
  try{
    for(let y=0;y<canvas.height;y+=128){
      drawSharpenedRegion(source,target,0,y,canvas.width,Math.min(128,canvas.height-y),strength,y);
      await yieldToPage();
    }
    return output;
  }catch(error){
    output.width=output.height=1;
    throw error;
  }
}

function element(tag, text, className){
  const item=document.createElement(tag);
  if(text)item.textContent=t(text);
  if(className)item.className=className;
  return item;
}

function addCornerControls(body, source, apply, status){
  const stage=element('div',null,'print-corner-stage');
  const guide=element('canvas');
  guide.setAttribute('aria-hidden','true');
  const scale=Math.min(1,900/Math.max(source.width,source.height));
  guide.width=Math.max(1,Math.round(source.width*scale));
  guide.height=Math.max(1,Math.round(source.height*scale));
  const context=guide.getContext('2d');
  const corners=defaultCorners();
  const labels=['Top left corner','Top right corner','Bottom right corner','Bottom left corner'];
  let geometry;
  const handles=labels.map((label,index)=>{
    const handle=element('button',null,'print-corner');
    handle.type='button';handle.setAttribute('aria-label',t(label));
    function move(x,y){
      corners[index]=[clamp(x,1),clamp(y,1)];
      draw();
    }
    handle.addEventListener('pointerdown',event=>{
      if(!event.isPrimary||event.button!==0)return;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove',event=>{
      if(!handle.hasPointerCapture(event.pointerId))return;
      const bounds=guide.getBoundingClientRect();
      move((event.clientX-bounds.left)/bounds.width,(event.clientY-bounds.top)/bounds.height);
    });
    handle.addEventListener('keydown',event=>{
      const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if(!delta)return;
      event.preventDefault();
      const [x,y]=corners[index],step=event.shiftKey ? .025 : .005;
      move(x+delta[0]*step,y+delta[1]*step);
    });
    return handle;
  });
  function draw(){
    context.clearRect(0,0,guide.width,guide.height);
    context.drawImage(source,0,0,guide.width,guide.height);
    geometry=printGeometry(corners,source.width,source.height);
    context.beginPath();
    corners.forEach(([x,y],index)=>{
      context.lineTo(x*guide.width,y*guide.height);
      handles[index].style.left=x*100+'%';
      handles[index].style.top=y*100+'%';
    });
    context.closePath();
    context.strokeStyle=geometry?'#fff5da':'#f78c82';
    context.lineWidth=2;
    context.stroke();
    apply.disabled=!geometry;
    status.textContent=geometry?'':t("Keep the corners in order around the print.");
  }
  stage.append(guide,...handles);
  body.append(element('p',"Drag each handle to a corner of the print. Use the arrow keys for small steps.",'meta'),stage);
  draw();
  return ()=>straighten(source,geometry);
}

function addSharpenControls(body,source,apply,status){
  const stage=element('div',null,'sharpen-stage');
  const detail=element('canvas',null,'sharpen-detail');
  const hint=element('p',"Drag the photo or use arrow keys to inspect detail.",'meta sharpen-hint');
  hint.id='sharpen-hint';
  detail.tabIndex=0;
  detail.setAttribute('aria-label',t("Full-resolution detail"));
  detail.setAttribute('aria-describedby',hint.id);
  const label=element('label',null,'sharpen-amount');
  label.htmlFor='sharpen-strength';
  const readout=element('span');
  readout.setAttribute('aria-hidden','true');
  label.append(element('span','Sharpness'),readout);
  const slider=element('input');
  slider.id='sharpen-strength';
  slider.type='range';slider.min='0';slider.max='100';slider.value='25';
  slider.autofocus=true;
  stage.append(detail);
  body.append(stage,hint,label,slider);

  const input=source.getContext('2d'),output=detail.getContext('2d');
  let x=source.width/2,y=source.height/2,frame,drag;
  const strength=()=>Number(slider.value)*.015;
  function paint(){
    frame=undefined;
    if(apply.closest('dialog')?.getAttribute('aria-busy')==='true')return;
    const density=Math.min(2,window.devicePixelRatio||1);
    const width=Math.min(source.width,Math.max(1,Math.floor(stage.clientWidth*density)));
    const height=Math.min(source.height,Math.max(1,Math.floor(Math.min(380,window.innerHeight*.43)*density)));
    const left=clamp(Math.round(x-width/2),source.width-width);
    const top=clamp(Math.round(y-height/2),source.height-height);
    x=left+width/2;y=top+height/2;
    detail.width=width;detail.height=height;
    detail.style.width=width/density+'px';
    detail.style.height=height/density+'px';
    try{
      drawSharpenedRegion(input,output,left,top,width,height,strength());
      apply.disabled=false;
    }catch{
      apply.disabled=true;
      status.textContent=t("Couldn’t apply this edit. Try again.");
    }
  }
  function schedule(){
    if(frame===undefined)frame=requestAnimationFrame(paint);
  }
  function showStrength(){
    readout.textContent=slider.value+'%';
    slider.setAttribute('aria-valuetext',readout.textContent);
    schedule();
  }
  slider.addEventListener('input',showStrength);
  detail.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return;
    detail.setPointerCapture(event.pointerId);
    drag=[event.clientX,event.clientY];
  });
  detail.addEventListener('pointermove',event=>{
    if(!drag||!detail.hasPointerCapture(event.pointerId))return;
    const scale=detail.width/detail.getBoundingClientRect().width;
    x+=(drag[0]-event.clientX)*scale;y+=(drag[1]-event.clientY)*scale;
    drag=[event.clientX,event.clientY];
    schedule();
  });
  detail.addEventListener('lostpointercapture',()=>{drag=null;});
  detail.addEventListener('keydown',event=>{
    const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(!direction)return;
    event.preventDefault();
    x+=direction[0]*48;y+=direction[1]*48;
    schedule();
  });
  const resize=new ResizeObserver(schedule);
  resize.observe(stage);
  showStrength();
  return {
    process:()=>sharpen(source,strength()),
    stop:()=>{
      resize.disconnect();
      cancelAnimationFrame(frame);
      detail.width=detail.height=1;
    }
  };
}

export function openPrintTool(mode, source, commit, reportFailure){
  const dialog=element('dialog',null,'album-dialog print-tool-dialog');
  const heading=element('h2',mode==='straighten'?'Straighten a print':'Sharpen');
  heading.id='print-tool-title';
  dialog.setAttribute('aria-labelledby',heading.id);
  const body=element('div'),status=element('p',null,'meta');
  status.setAttribute('role','status');
  const actions=element('div',null,'print-tool-actions');
  const apply=element('button','Apply','small-button'),cancel=element('button','Cancel','small-button');
  apply.type=cancel.type='button';
  let process,stopDetail;
  if(mode==='straighten'){
    process=addCornerControls(body,source,apply,status);
  }else{
    ({process,stop:stopDetail}=addSharpenControls(body,source,apply,status));
  }
  actions.append(cancel,apply);
  dialog.append(heading,body,status,actions);
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(dialog.getAttribute('aria-busy')==='true')event.preventDefault();};
  dialog.onclose=()=>{stopDetail?.();source.width=source.height=1;dialog.remove();};
  apply.onclick=async()=>{
    if(dialog.getAttribute('aria-busy')==='true')return;
    dialog.setAttribute('aria-busy','true');
    apply.disabled=cancel.disabled=true;
    const strength=body.querySelector('#sharpen-strength');
    if(strength)strength.disabled=true;
    status.textContent=t("Applying edit…");
    let result;
    try{
      await yieldToPage();
      const previous=await encodeCanvas(source);
      result=await process();
      await commit(await encodeCanvas(result),previous);
      dialog.close();
    }catch{
      if(mode==='sharpen'){
        dialog.close();
        reportFailure();
      }else status.textContent=t("Couldn’t apply this edit. Try again.");
    }finally{
      if(result&&result!==source)result.width=result.height=1;
      dialog.removeAttribute('aria-busy');
      apply.disabled=cancel.disabled=false;
      if(strength)strength.disabled=false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}
