import assert from 'node:assert/strict';
import {devices,webkit} from 'playwright';

const origin='https://marcoforever.com';
const password=process.env.FAMILY_QA_PASSWORD;
if(!password){
  console.log('SKIPPED: signed-in production acceptance needs the temporary family credential.');
  process.exit(0);
}
const authorization='Basic '+Buffer.from('family:'+password).toString('base64');
const publicCheck=await fetch(origin+'/api/family',{redirect:'error'});
assert.equal(publicCheck.status,401,'The family API must require sign-in.');
const authenticated=await fetch(origin+'/api/family',{headers:{Authorization:authorization},redirect:'error'});
assert.equal(authenticated.status,200,'Production rejected the supplied family credential.');
const archive=await authenticated.json();
assert.ok(Array.isArray(archive.submissions),'The authenticated archive must return submissions.');

console.log('PASS: production credential accepted by the archive API and anonymous access denied.');
const activePhotos=archive.submissions.flatMap(submission=>submission.files||[])
  .filter(file=>file.mime.startsWith('image/')&&file.size>0&&!file.trashed);
const latestByRoot=new Map();
for(const file of activePhotos){
  const root=file.photo_root_id||file.id;
  const earlier=latestByRoot.get(root);
  if(!earlier||file.photo_edit_created>earlier.photo_edit_created||
    (file.photo_edit_created===earlier.photo_edit_created&&file.id>earlier.id)){
    latestByRoot.set(root,file);
  }
}
const sampledPhotos=[...latestByRoot.values()].sort((a,b)=>b.photo_edit_created-a.photo_edit_created).slice(0,3);
const sampledIds=new Set(sampledPhotos.map(file=>file.id));
const browser=await webkit.launch();
let stage='browser setup';
try{
  const context=await browser.newContext({
    ...devices['iPhone 15'],
    serviceWorkers:'block'
  });
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin||!['GET','HEAD'].includes(request.method()))return route.abort();
    // The read-only check should not start background recognition or download its inputs.
    if(['/api/family/photo-preview','/api/family/photo-text','/api/family/transcript'].includes(url.pathname)&&!url.searchParams.has('file')){
      return route.fulfill({json:{files:[]}});
    }
    if(url.pathname.startsWith('/api/family/media/')&&!sampledIds.has(url.pathname.split('/').pop()))return route.fulfill({status:404});
    const result=await route.fetch({headers:{...request.headers(),authorization},maxRedirects:0,timeout:15000});
    try{
      if(result.status()>=300&&result.status()<400)return await route.abort();
      await route.fulfill({response:result});
    }finally{await result.dispose();}
  });
  const page=await context.newPage();
  stage='family page';
  const galleryStarted=performance.now();
  const familyStatus=(await page.goto(origin+'/family'))?.status();
  if(familyStatus!==200){
    console.error('Family page HTTP status: '+(familyStatus||'unavailable'));
    throw Error('The signed-in Safari page did not load.');
  }
  await page.getByRole('button',{name:'All Memories'}).waitFor();
  stage='archive results';
  await page.waitForFunction(()=>/^(\d+ memories|\d+ stories)$/.test(document.querySelector('#archiveStatus')?.textContent||''));
  stage='visible photo tiles';
  assert.ok(sampledPhotos.length,'No active production photos are available to verify.');
  for(const photo of sampledPhotos){
    const tile=page.locator('[data-memory-id="'+photo.id+'"]');
    await tile.scrollIntoViewIfNeeded();
    await tile.locator('img').waitFor({state:'visible',timeout:30000});
    assert.ok(await tile.locator('img').evaluate(image=>image.complete&&image.naturalWidth>0));
  }
  const galleryMs=Math.round(performance.now()-galleryStarted);
  stage='visible full-size photograph';
  const viewerStarted=performance.now();
  await page.locator('[data-memory-id="'+sampledPhotos[0].id+'"]').click();
  const displayed=page.locator('.memory-viewer[open] img.viewer-media[data-photo-resolution="full"]');
  await displayed.waitFor({state:'visible',timeout:30000});
  assert.ok(await displayed.evaluate(image=>image.complete&&image.naturalWidth>0));
  const viewerMs=Math.round(performance.now()-viewerStarted);
  stage='photo editor opening';
  const editorStarted=performance.now();
  await page.getByRole('button',{name:'Edit photo',exact:true}).click();
  await page.waitForURL('**/family-photo-editor.html?file=*');
  await page.locator('.FIE_rotate-tool-button').waitFor({state:'visible',timeout:70000});
  const editorMs=Math.round(performance.now()-editorStarted);
  console.log(JSON.stringify({galleryMs,viewerMs,editorMs,latestEditedPhotosSampled:sampledPhotos.filter(photo=>photo.original_id).length}));
  await page.getByRole('link',{name:'Back to collection',exact:true}).click();
  await page.waitForURL('**/family');
  if(await page.locator('.memory-viewer[open]').count()){
    await page.getByRole('button',{name:'Close',exact:true}).click();
  }
  for(const view of ['Timeline','Favorites','Albums','Montage','All Memories']){
    stage=view+' view';
    const button=page.getByRole('button',{name:view,exact:true});
    await button.click();
    await page.waitForFunction(view=>[...document.querySelectorAll('nav button')].some(button=>button.textContent===view&&button.getAttribute('aria-pressed')==='true'),view);
  }
  stage='family upload from a saved link';
  assert.equal((await page.goto(origin+'/family-import.html?lang=en'))?.status(),200,'The regular family upload did not open.');
  assert.equal(new URL(page.url()).pathname,'/family/add');
  await page.locator('#memoryForm').waitFor();
  assert.equal(await page.locator('#importForm').count(),0);
  stage='folder upload';
  assert.equal((await page.goto(origin+'/family/upload-folders'))?.status(),200,'The folder uploader did not open.');
  await page.locator('#importForm').waitFor();
  stage='private memorial draft';
  assert.equal((await page.goto(origin+'/family-memorial.html'))?.status(),200,'The private memorial editor did not open.');
  await page.getByText('Private draft ready.',{exact:true}).waitFor();
  const firstFile=sampledPhotos[0];
  if(firstFile){
    stage='original range';
    const end=Math.min(31,firstFile.size-1);
    const response=await fetch(origin+'/api/family/media/'+encodeURIComponent(firstFile.id)+'?download=1',{
      headers:{Authorization:authorization,Range:'bytes=0-'+end},redirect:'error'
    });
    assert.ok([200,206].includes(response.status),'An authorized original range could not be read.');
    assert.equal((await response.arrayBuffer()).byteLength,end+1,'The authorized original range returned an unexpected byte count.');
  }
  console.log('PASS: signed-in production iPhone-profile WebKit, decoded production photographs in the gallery and full-size viewer, navigation, private importer, memorial draft and original access.');
}catch{
  console.error('Signed-in Safari acceptance failed at '+stage+'. Browser details are suppressed to keep the family archive private.');
  process.exitCode=1;
}finally{await browser.close();}
