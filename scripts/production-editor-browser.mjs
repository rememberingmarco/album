import assert from 'node:assert/strict';
import {devices,webkit} from 'playwright';
import {editorAsset,editorIntegrity} from '../public/editor-library-resource.js';

const origin='https://marcoforever.com';
const browser=await webkit.launch();
try {
  const page=await browser.newPage(devices['iPhone 15']);
  const harness=origin+'/__editor_browser_acceptance__';
  await page.route(harness,route=>route.fulfill({
    contentType:'text/html',
    headers:{'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:"},
    body:'<!doctype html><div id="editor" style="height:600px"></div>'
  }));
  await page.goto(harness);
  const started=performance.now();
  const response=page.waitForResponse(result=>result.url()===origin+editorAsset);
  await page.evaluate(({asset,integrity})=>new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=asset;
    script.integrity=integrity;
    script.onload=()=>resolve();
    script.onerror=()=>reject(Error('Production script failed native loading or integrity verification'));
    document.head.append(script);
  }),{asset:editorAsset,integrity:editorIntegrity});
  assert.equal((await response).status(),200);
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=3200;
    canvas.height=2400;
    const context=canvas.getContext('2d');
    context.fillStyle='#505050';
    context.fillRect(0,0,3200,2400);
    context.fillStyle='#b0b0b0';
    for(let x=1;x<3200;x+=2)context.fillRect(x,0,1,2400);
    context.fillStyle='#d02020';
    context.fillRect(0,0,48,48);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const editor=new window.FilerobotImageEditor(document.getElementById('editor'),{
      source:URL.createObjectURL(blob),
      defaultTabId:window.FilerobotImageEditor.TABS.ADJUST
    });
    editor.render();
    window.syntheticEditor=editor;
  });
  await page.locator('.FIE_rotate-tool-button').waitFor({state:'visible'});
  // The tools can appear before Filerobot has initialized its image layer.
  // Wait for its actual native-size rendering before judging the export.
  const rendered=await page.waitForFunction(()=>{
    try{
      const canvas=window.syntheticEditor.getCurrentImgData({extension:'png'},1).imageData?.imageCanvas;
      if(!canvas?.width)return false;
      const pixels=canvas.getContext('2d').getImageData(1600,1200,2,1).data;
      return {width:canvas.width,height:canvas.height,contrast:Math.abs(pixels[0]-pixels[4])};
    }catch(error){
      if(error instanceof TypeError&&String(error.message).includes('attrs'))return false;
      throw error;
    }
  },null,{timeout:10000,polling:250});
  const native=await rendered.jsonValue();
  assert.deepEqual([native.width,native.height],[3200,2400]);
  assert.ok(native.contrast>80,'The production editor must export actual one-pixel detail at full resolution');
  // A mark in the top left moves to the bottom left after the first left
  // turn. Check each corner and the native dimensions across a full cycle.
  const rotate=page.locator('.FIE_rotate-tool-button');
  await rotate.getByText('Rotate left',{exact:true}).waitFor();
  for(const turn of [1,2,3,4]){
    await rotate.click();
    await page.waitForFunction(count=>{
      const canvas=window.syntheticEditor.getCurrentImgData({extension:'png'},1).imageData.imageCanvas;
      const {width,height}=canvas;
      if(width!==(count%2?2400:3200)||height!==(count%2?3200:2400))return false;
      const x=count===2||count===3?width-11:10;
      const y=count===1||count===2?height-11:10;
      const pixel=canvas.getContext('2d').getImageData(x,y,1,1).data;
      return pixel[0]>180&&pixel[1]<80&&pixel[2]<80;
    },turn,{timeout:10000,polling:250});
  }
  assert.equal(await page.locator('.FIE_rotate-slider,.FIE_rotate_button_right').count(),0);
  assert.equal((await page.request.get(origin+'/family-photo-editor.html')).status(),401);
  console.log('PASS: iPhone-profile WebKit loaded the real production script and rendered editing tools and verified a 3200 × 2400 native-detail export and four left quarter turns on a synthetic photograph in '+Math.round(performance.now()-started)+' ms.');
} finally {
  await browser.close();
}
