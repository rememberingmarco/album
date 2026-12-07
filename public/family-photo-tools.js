import {t} from './family-language.js';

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

export async function sharpenPixels(image, strength) {
  const {data,width,height}=image;
  if(width<3||height<3||strength===0)return;
  const row=()=>new Float32Array(width);
  let previous=row(),center=row(),next=row();
  function luminance(y,target){
    for(let x=0,i=y*width*4;x<width;x++,i+=4){
      target[x]=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
    }
  }
  luminance(0,previous);
  luminance(1,center);
  for(let y=1;y<height-1;y++){
    luminance(y+1,next);
    for(let x=1,i=(y*width+1)*4;x<width-1;x++,i+=4){
      if(data[i+3]!==255)continue;
      const detail=center[x]-(previous[x]+next[x]+center[x-1]+center[x+1])/4;
      const delta=Math.sign(detail)*Math.min(23,Math.max(0,Math.abs(detail)-2)*strength);
      data[i]+=delta;data[i+1]+=delta;data[i+2]+=delta;
    }
    [previous,center,next]=[center,next,previous];
    if(y%128===127)await yieldToPage();
  }
}

async function sharpen(canvas,strength){
  const context=canvas.getContext('2d');
  const image=context.getImageData(0,0,canvas.width,canvas.height);
  await sharpenPixels(image,strength);
  context.putImageData(image,0,0);
  return canvas;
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
  let process;
  if(mode==='straighten'){
    process=addCornerControls(body,source,apply,status);
  }else{
    const label=element('label','Sharpness','memory-edit-label');
    const slider=element('input');
    slider.type='range';slider.min='0';slider.max='100';slider.value='30';
    label.append(slider);
    body.append(label);
    process=()=>sharpen(source,Number(slider.value)/100);
  }
  actions.append(cancel,apply);
  dialog.append(heading,body,status,actions);
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(dialog.getAttribute('aria-busy')==='true')event.preventDefault();};
  dialog.onclose=()=>{source.width=source.height=1;dialog.remove();};
  apply.onclick=async()=>{
    dialog.setAttribute('aria-busy','true');
    apply.disabled=cancel.disabled=true;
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
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}
