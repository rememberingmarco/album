import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium, devices, webkit} from 'playwright';
import {captureDateImages} from '../test/fixtures/capture-date-images.mjs';
import {startIsolatedPortal} from './isolated-portal.mjs';

const safari=process.argv.includes('--webkit');
const {origin,password,temp,stop,auth}=await startIsolatedPortal(8790);
const codecs={jpeg:'mjpeg',png:'png',gif:'gif',bmp:'bmp'};
let browser;
try{
  const images=Object.entries(codecs).map(([extension,codec])=>{
    const name='fixture.'+extension,path=join(temp,name);
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=800x600','-frames:v','1','-threads','1','-c:v',codec,path]);
    return {name,buffer:readFileSync(path),mimeType:'image/'+extension};
  });
  // Encoded once from the same blue field; the macOS runner's FFmpeg lacks WebP encoding.
  const fixtures={
    webp:'UklGRq4DAABXRUJQVlA4IKIDAABwaQCdASogA1gCPpFIoU0lpCMiIAgAsBIJaW7hd2EbQAoMdOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ9YAA/v/OEF//+5wP/9nA//2cD+Ov/8O3NkW8lwDSgavfgQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    avif:'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAwAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAMgAAACWAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EEDAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAA4bWRhdAoLAAAAJM4/K7//MAgyIRAAkAAAAKAAAIAMgK33/8AfNNoRKQZYu3lDOlAtbqf0dg==',
  };
  for(const [extension,base64] of Object.entries(fixtures)){
    images.push({name:'fixture.'+extension,mimeType:'image/'+extension,buffer:Buffer.from(base64,'base64')});
  }
  for(const extension of ['heic','heif']){
    images.push({name:'fixture.'+extension,mimeType:'image/'+extension,buffer:Buffer.from(captureDateImages.heic,'base64')});
  }
  browser=safari?await webkit.launch():await chromium.launch(process.env.MARCO_QA_CHROMIUM_BIN?{
    executablePath:process.env.MARCO_QA_CHROMIUM_BIN,args:['--no-zygote','--single-process']
  }:{});
  const context=await browser.newContext({
    ...(safari?devices['iPhone 15']:{viewport:{width:1280,height:920}}),
    httpCredentials:{username:'family',password,origin}
  });
  // Exercise browsers without the newer timeout API and with native image auth denied.
  await context.addInitScript(()=>{
    AbortSignal.timeout=undefined;
    const decode=HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode=function(){
      return this.hidden?new Promise(()=>{}):decode.call(this);
    };
    window.IntersectionObserver=class {
      observe(){}
      unobserve(){}
      disconnect(){}
    };
  });
  const page=await context.newPage();
  await page.goto(origin+'/family/upload-folders');
  await page.locator('#files').setInputFiles(images);
  await page.locator('#homepageSelection > summary').click();
  await page.locator('#clearPublicPhotos').click();
  await page.locator('#date').fill('Summer 2015');
  await page.locator('#location').fill('Beach');
  await page.locator('#submit').click();
  await page.locator('#afterImport').waitFor({timeout:60000});
  const archive=await fetch(origin+'/api/family',{headers:auth}).then(r=>r.json());
  const files=archive.submissions.flatMap(s=>s.files);
  assert.equal(files.length,images.length);
  const jpeg=files.find(f=>f.mime==='image/jpeg');
  let failOnce=true, blockedPut=0;
  await context.route('**/api/family/media/**',route=>{
    const request=route.request();
    if(request.resourceType()==='image')return route.fulfill({status:401});
    if(failOnce&&request.url().includes(jpeg.id)&&request.url().includes('thumbnail=1')){
      failOnce=false;
      return route.fulfill({status:503});
    }
    return route.continue();
  });
  // A failed write must still leave the original photograph browsable.
  await context.route('**/api/family/photo-preview?**',route=>{
    if(route.request().method()==='PUT'&&route.request().url().includes(jpeg.id)&&blockedPut++===0){
      return route.fulfill({status:503});
    }
    return route.continue();
  });
  async function visibleImage(locator){
    await locator.locator('..').scrollIntoViewIfNeeded();
    await locator.waitFor({state:'visible',timeout:30000});
    await page.waitForFunction(image=>image.complete&&image.naturalWidth>0,await locator.elementHandle());
    return locator.evaluate(image=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=1;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0,1,1);
      return {width:image.naturalWidth,pixel:[...ctx.getImageData(0,0,1,1).data]};
    });
  }
  const backgroundRequests=[];
  const observeBackground=request=>{
    if(/\/api\/family\/(photo-preview|photo-text|transcript)\?/.test(request.url())&&
      request.method()==='GET')backgroundRequests.push(request.url());
  };
  page.on('request',observeBackground);
  await page.goto(origin+'/family?lang=en');
  for(const fixture of images){
    const tile=page.getByRole('button',{name:'Open '+fixture.name,exact:true});
    await tile.scrollIntoViewIfNeeded();
    const actual=await visibleImage(tile.locator('img'));
    if(fixture===images[0]){
      assert.equal(backgroundRequests.length,0,'Background storage and AI work must wait for visible photos');
      page.off('request',observeBackground);
    }
    if(!['image/heic','image/heif'].includes(fixture.mimeType)){
      assert.ok(actual.pixel[2]>150&&actual.pixel[3]===255,fixture.name+' should visibly render blue');
    }
    if(['image/jpeg','image/png','image/webp'].includes(fixture.mimeType))assert.equal(actual.width,480);
    const original=files.find(f=>f.name===fixture.name);
    const download=await fetch(origin+'/api/family/media/'+original.id+'?download=1',{headers:auth});
    assert.deepEqual(Buffer.from(await download.arrayBuffer()),fixture.buffer);
  }
  assert.equal(failOnce,false);
  assert.ok(blockedPut>0);
  const tile=page.getByRole('button',{name:'Open '+jpeg.name,exact:true});
  await tile.click();
  const full=await visibleImage(page.locator('.memory-viewer[open] img.viewer-media[data-photo-resolution="full"]'));
  assert.equal(full.width,800);
  assert.ok(full.pixel[2]>150);
  await page.getByRole('button',{name:'♡ Favorite',exact:true}).click();
  await page.getByRole('button',{name:'♥ Favorited',exact:true}).waitFor();
  const viewer=page.locator('.memory-viewer[open]');
  const originalPath='/api/family/media/'+jpeg.id;
  const originalLink=viewer.getByRole('link',{name:'Open full size',exact:true});
  await page.waitForFunction(()=>document.querySelector('.memory-viewer[open] .viewer-full-size')?.href.startsWith('blob:'));
  const originalTabPromise=context.waitForEvent('page');
  await originalLink.click();
  const originalTab=await originalTabPromise;
  await originalTab.waitForFunction(()=>document.querySelector('img')?.naturalWidth===800);
  assert.ok(originalTab.url().startsWith('blob:'));
  await originalTab.close();
  assert.equal(await originalLink.getAttribute('target'),'_blank');
  const inlineOriginal=await fetch(origin+originalPath,{headers:auth});
  assert.equal(inlineOriginal.headers.get('Content-Type'),'image/jpeg');
  assert.match(inlineOriginal.headers.get('Content-Disposition'),/^inline/);
  assert.deepEqual(Buffer.from(await inlineOriginal.arrayBuffer()),images.find(image=>image.name===jpeg.name).buffer);
  assert.equal((await fetch(origin+originalPath)).status,401);

  assert.equal(await viewer.getByRole('button',{name:'Close',exact:true}).innerText(),'×');
  assert.equal(await viewer.getByRole('button',{name:'Next memory',exact:true}).innerText(),'›');
  assert.equal(await viewer.getByRole('heading',{name:'About this memory',exact:true}).isVisible(),true);
  await viewer.getByText('Beach',{exact:true}).waitFor({state:'visible'});
  await viewer.getByRole('button',{name:'Edit details',exact:true}).click();
  const details=page.locator('.memory-details-editor[open]');
  const nameField=details.getByLabel('Photo name',{exact:true});
  const customName='Marco at the beach';
  await nameField.fill(customName);
  await details.getByRole('button',{name:'Save details',exact:true}).click();
  await details.waitFor({state:'detached'});
  await viewer.getByText(customName,{exact:true}).waitFor();
  assert.equal(await viewer.getByRole('link',{name:'Download',exact:true}).getAttribute('download'),jpeg.name);
  const named=await fetch(origin+'/api/family?q='+encodeURIComponent(customName),{headers:auth}).then(r=>r.json());
  assert.equal(named.submissions[0].files[0].display_name,customName);
  assert.equal(named.submissions[0].files[0].name,jpeg.name);
  await viewer.getByRole('button',{name:'Close',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Open '+customName,exact:true}).click();
  await viewer.getByRole('button',{name:'Edit details',exact:true}).click();
  assert.equal(await nameField.inputValue(),customName);
  await nameField.clear();
  await details.getByRole('button',{name:'Save details',exact:true}).click();
  await details.waitFor({state:'detached'});
  await viewer.getByText(jpeg.name,{exact:true}).waitFor();
  await viewer.getByRole('button',{name:'Close',exact:true}).click();
  console.log('PASS: icon navigation, visible memory details, persistent and searchable photo name, and unchanged download filename.');

  // A stored thumbnail remains visible in the opened viewer when the original cannot be delivered.
  const storedThumbnail=origin+'/api/family/media/'+jpeg.id+'?preview=1&only=1&thumbnail=1';
  await page.reload();
  await tile.scrollIntoViewIfNeeded();
  await visibleImage(tile.locator('img'));
  await page.waitForFunction(async url=>(await fetch(url)).ok,storedThumbnail);
  const originalRoute='**/api/family/media/'+jpeg.id+'*';
  const rejectFull=route=>new URL(route.request().url()).searchParams.get('only')==='1'
    ? route.fallback() : route.fulfill({status:503});
  await context.route(originalRoute,rejectFull);
  await page.reload();
  await tile.scrollIntoViewIfNeeded();
  await visibleImage(tile.locator('img'));
  await tile.click();
  const provisional=page.locator('.memory-viewer[open] img.viewer-media[data-photo-resolution="thumbnail"]');
  assert.equal((await visibleImage(provisional)).width,480);
  await viewer.getByText('Preview · full size couldn’t load.',{exact:false}).waitFor();
  assert.equal(await originalLink.getAttribute('href'),originalPath);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await context.unroute(originalRoute,rejectFull);

  for(const label of ['Timeline','Favorites','All Memories']){
    await page.getByRole('button',{name:label,exact:true}).click();
    await tile.scrollIntoViewIfNeeded();
    assert.equal((await visibleImage(tile.locator('img'))).width,480);
  }
  await page.getByRole('button',{name:'Discover',exact:true}).click();
  await page.getByRole('button',{name:'Outdoors',exact:true}).click();
  assert.equal((await visibleImage(tile.locator('img'))).width,480);
  await page.getByRole('button',{name:'All Memories',exact:true}).click();
  const results=page.waitForResponse(response=>response.url().includes('/api/family?')&&new URL(response.url()).searchParams.get('q')===jpeg.name);
  await page.locator('#search').fill(jpeg.name);
  await results;
  await page.waitForFunction(()=>document.querySelectorAll('.memory-tile').length===1);
  assert.equal((await visibleImage(tile.locator('img'))).width,480);
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();

  async function save(path,body){
    const result=await fetch(origin+'/api/family/'+path,{
      method:'POST',headers:{...auth,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    assert.ok(result.ok,path+' fixture setup failed');
    return result.json();
  }
  const album=await save('albums',{action:'create',name:'Picture test album'});
  await save('albums',{action:'add',album_id:album.id,file_id:jpeg.id});
  await page.getByRole('button',{name:'Albums',exact:true}).click();
  const albumButton=page.getByRole('button',{name:'Picture test album',exact:true});
  assert.equal((await visibleImage(albumButton.locator('img'))).width,480);
  await albumButton.click();
  assert.equal((await visibleImage(tile.locator('img'))).width,480);

  await save('montage-permission',{file_id:jpeg.id,granted:true,confirmed:true,evidence:'Synthetic acceptance fixture'});
  await save('montage',{action:'add',album_id:'marco-montage',file_id:jpeg.id});
  await page.goto(origin+'/family?lang=en');
  await tile.waitFor();
  await page.getByRole('button',{name:'Montage',exact:true}).click();
  await page.locator('#memories').getByRole('heading',{name:'Memories',exact:true}).waitFor();
  assert.equal((await visibleImage(tile.locator('img'))).width,480);
  await page.goto(origin+'/family-memorial.html?lang=en');
  const memorial=page.locator('#galleryPicker img[alt="fixture.jpeg"]');
  assert.equal((await visibleImage(memorial)).width,480);

  await page.reload();
  assert.equal((await visibleImage(memorial)).width,480);
  await page.locator('#galleryPicker label').filter({hasText:'fixture.jpeg'}).locator('input').check();
  await page.locator('#galleryPicker label').filter({hasText:'fixture.png'}).locator('input').check();
  await page.getByRole('button',{name:'Preview draft',exact:true}).click();
  const draftImages=page.locator('#previewContent .memorial-gallery-preview img');
  for(let index=0;index<2;index++)assert.equal((await visibleImage(draftImages.nth(index))).width,480);
  assert.equal((await fetch(storedThumbnail)).status,401);
  console.log('PASS: JPEG, PNG, WebP, HEIC, HEIF, GIF, BMP and AVIF visibly decoded. Full-size viewer, original bytes, persisted private thumbnail and transient error recovery verified.');
}finally{
  await browser?.close();
  await stop();
}
