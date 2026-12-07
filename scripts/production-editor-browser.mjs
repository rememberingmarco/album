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
    canvas.width=320;
    canvas.height=240;
    const context=canvas.getContext('2d');
    context.fillStyle='#3060a0';
    context.fillRect(0,0,320,240);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
    const editor=new window.FilerobotImageEditor(document.getElementById('editor'),{
      source:URL.createObjectURL(blob),
      defaultTabId:window.FilerobotImageEditor.TABS.ADJUST
    });
    editor.render();
  });
  await page.locator('.FIE_rotate-tool-button').waitFor({state:'visible'});
  assert.equal((await page.request.get(origin+'/family-photo-editor.html')).status(),401);
  console.log('PASS: iPhone-profile WebKit loaded the real production script and rendered editing tools with a synthetic photograph in '+Math.round(performance.now()-started)+' ms.');
} finally {
  await browser.close();
}
