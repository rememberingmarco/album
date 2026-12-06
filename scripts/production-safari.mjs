import assert from 'node:assert/strict';
import {devices,webkit} from 'playwright';

const origin='https://marcoforever.com';
const password=process.env.FAMILY_QA_PASSWORD;
if(!password){
  console.log('Signed-in production acceptance is waiting for the FAMILY_QA_PASSWORD repository secret.');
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
    if(url.pathname.startsWith('/api/family/media/')&&url.searchParams.get('only')!=='1')return route.abort();
    const result=await route.fetch({headers:{...request.headers(),authorization},maxRedirects:0,timeout:15000});
    try{
      if(result.status()>=300&&result.status()<400)return await route.abort();
      await route.fulfill({response:result});
    }finally{await result.dispose();}
  });
  const page=await context.newPage();
  stage='family page';
  const familyStatus=(await page.goto(origin+'/family'))?.status();
  if(familyStatus!==200){
    console.error('Family page HTTP status: '+(familyStatus||'unavailable'));
    throw Error('The signed-in Safari page did not load.');
  }
  await page.getByRole('button',{name:'All Memories'}).waitFor();
  stage='archive results';
  await page.waitForFunction(()=>/^(\d+ memories|\d+ stories)$/.test(document.querySelector('#archiveStatus')?.textContent||''));
  const tiles=page.locator('.memory-tile');
  if(await tiles.count()){
    stage='archive viewer';
    await tiles.first().click();
    await page.locator('.memory-viewer[open]').waitFor();
    await page.getByRole('button',{name:'Close',exact:true}).click();
  }
  for(const view of ['Timeline','Favorites','Albums','Montage','All Memories']){
    stage=view+' view';
    const button=page.getByRole('button',{name:view,exact:true});
    await button.click();
    await page.waitForFunction(view=>[...document.querySelectorAll('nav button')].some(button=>button.textContent===view&&button.getAttribute('aria-pressed')==='true'),view);
  }
  stage='private import';
  assert.equal((await page.goto(origin+'/family-import.html'))?.status(),200,'The private importer did not open.');
  await page.locator('#importForm').waitFor();
  stage='private memorial draft';
  assert.equal((await page.goto(origin+'/family-memorial.html'))?.status(),200,'The private memorial editor did not open.');
  await page.getByText('Private draft ready.',{exact:true}).waitFor();
  const firstFile=archive.submissions.flatMap(submission=>submission.files||[]).find(file=>file.size>0&&!file.trashed);
  if(firstFile){
    stage='original range';
    const end=Math.min(31,firstFile.size-1);
    const response=await fetch(origin+'/api/family/media/'+encodeURIComponent(firstFile.id)+'?download=1',{
      headers:{Authorization:authorization,Range:'bytes=0-'+end},redirect:'error'
    });
    assert.ok([200,206].includes(response.status),'An authorized original range could not be read.');
    assert.equal((await response.arrayBuffer()).byteLength,end+1,'The authorized original range returned an unexpected byte count.');
  }
  console.log('PASS: signed-in production iPhone-profile WebKit, archive viewer and navigation, private importer, memorial draft and original access.');
}catch{
  console.error('Signed-in Safari acceptance failed at '+stage+'. Browser details are suppressed to keep the family archive private.');
  process.exitCode=1;
}finally{await browser.close();}
