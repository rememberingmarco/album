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

const browser=await webkit.launch();
try{
  const context=await browser.newContext({
    ...devices['iPhone 15'],
    httpCredentials:{username:'family',password,origin},
    serviceWorkers:'block'
  });
  await context.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin||!['GET','HEAD'].includes(request.method()))return route.abort();
    // The read-only check should not start background recognition or download its inputs.
    if(['/api/family/photo-preview','/api/family/photo-text','/api/family/transcript'].includes(url.pathname)&&!url.searchParams.has('file')){
      return route.fulfill({json:{files:[]}});
    }
    return route.continue();
  });
  const page=await context.newPage();
  assert.equal((await page.goto(origin+'/family'))?.status(),200,'The signed-in Safari page did not load.');
  await page.getByRole('button',{name:'All Memories'}).waitFor();
  await page.waitForFunction(()=>/^(\d+ memories|\d+ stories)$/.test(document.querySelector('#archiveStatus')?.textContent||''));
  const tiles=page.locator('.memory-tile');
  if(await tiles.count()){
    await tiles.first().click();
    await page.locator('.memory-viewer[open]').waitFor();
    await page.getByRole('button',{name:'Close',exact:true}).click();
  }
  for(const view of ['Timeline','Favorites','Albums','Montage','All Memories']){
    const button=page.getByRole('button',{name:view,exact:true});
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'),'true');
  }
  assert.equal((await page.goto(origin+'/family-import.html'))?.status(),200,'The private importer did not open.');
  await page.locator('#importForm').waitFor();
  assert.equal((await page.goto(origin+'/family-memorial.html'))?.status(),200,'The private memorial editor did not open.');
  await page.getByText('Private draft ready.',{exact:true}).waitFor();
  const firstFile=archive.submissions.flatMap(submission=>submission.files||[]).find(file=>file.size>0&&!file.trashed);
  if(firstFile){
    const end=Math.min(31,firstFile.size-1);
    const response=await fetch(origin+'/api/family/media/'+encodeURIComponent(firstFile.id)+'?download=1',{
      headers:{Authorization:authorization,Range:'bytes=0-'+end},redirect:'error'
    });
    assert.ok([200,206].includes(response.status),'An authorized original range could not be read.');
    assert.equal((await response.arrayBuffer()).byteLength,end+1,'The authorized original range returned an unexpected byte count.');
  }
  console.log('PASS: signed-in production iPhone-profile WebKit, archive viewer and navigation, private importer, memorial draft and original access.');
}catch{
  console.error('Signed-in Safari acceptance failed. Browser details are suppressed to keep the family archive private.');
  process.exitCode=1;
}finally{await browser.close();}
