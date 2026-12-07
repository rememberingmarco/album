import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const origin='https://marcoforever.com';
assert.match(process.env.GITHUB_RUN_ID||'',/^\d+$/);
assert.match(process.env.GITHUB_RUN_ATTEMPT||'',/^\d+$/);
const marker='AUTOMATED QA '+process.env.GITHUB_RUN_ID+' '+process.env.GITHUB_RUN_ATTEMPT;
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
const base='https://api.cloudflare.com/client/v4/accounts/'+account;
async function api(path,method='GET',body){
 const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const j=await r.json();if(!r.ok||!j.success)throw Error('Cloudflare API '+r.status+' '+path.split('?')[0]);return j.result;
}
const dbs=await api('/d1/database?name=remembering-marco-archive');
const db=dbs.find(x=>x.name==='remembering-marco-archive');assert.ok(db);
async function sql(sql,params=[]){const r=await api('/d1/database/'+db.uuid+'/query','POST',{sql,params});return r[0].results||[];}
async function cleanupFixture(fixture,resume=false){
 assert.match(fixture,/^AUTOMATED QA \d+ \d+$/);
 const story='Synthetic test only; not a memory of Marco.';
 const rows=await sql(`SELECT s.id FROM submissions s WHERE s.name=? AND s.story=?${resume
  ? " AND EXISTS(SELECT 1 FROM files WHERE submission_id=s.id) AND NOT EXISTS(SELECT 1 FROM files WHERE submission_id=s.id AND state<>'deleting')" : ''}`,[fixture,story]);
 for(const row of rows){
  // Isolate this workflow's synthetic reservations before touching their objects.
  assert.match(row.id,/^[a-f0-9-]{36}$/);
  await sql("UPDATE files SET state='deleting' WHERE submission_id=? AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND name=?)",[row.id,row.id,fixture]);
  const files=await sql('SELECT id,object_key FROM files WHERE submission_id=?',[row.id]);
  const derivatives=await sql("SELECT d.object_key FROM photo_previews d JOIN files f ON f.id=d.file_id WHERE f.submission_id=? UNION ALL SELECT d.object_key FROM memorial_display_assets d JOIN files f ON f.id=d.file_id WHERE f.submission_id=?",[row.id,row.id]);
  for(const copy of derivatives){
   assert.match(copy.object_key,/^(?:private-previews|prepared-photos)\/[a-f0-9-]{36}$/);
   const removal=await fetch(base+'/r2/buckets/remembering-marco-media/objects/'+copy.object_key,{method:'DELETE',headers:{Authorization:'Bearer '+token}});
   assert.ok(removal.ok||removal.status===404,'Synthetic display cleanup failed');
  }
  for(const f of files){
   assert.equal(f.object_key,'memories/'+row.id+'/'+f.id);
   const r=await fetch(base+'/r2/buckets/remembering-marco-media/objects/'+f.object_key,{method:'DELETE',headers:{Authorization:'Bearer '+token}});
   if(!r.ok&&r.status!==404)throw Error('Synthetic object cleanup failed '+r.status);
  }
  const present=new Set((await sql("SELECT name FROM sqlite_schema WHERE type='table'")).map(row=>row.name));
  for(const table of [
   'family_photo_names','family_album_covers','family_album_files','montage_notes','montage_permissions','memorial_display_permission',
   'memorial_display_assets','memorial_photo_permission','photo_previews','memory_embeddings','memory_search_revisions',
   'memory_visual_index','memory_fingerprints','photo_similarity','memory_camera_dates','family_date_provenance',
   'memory_photo_text','memory_transcript_chunks','memory_transcriptions','memory_people','file_context','family_memory_details'
  ])if(present.has(table))await sql('DELETE FROM '+table+' WHERE file_id IN (SELECT id FROM files WHERE submission_id=?)',[row.id]);
  await sql('DELETE FROM parts WHERE file_id IN (SELECT id FROM files WHERE submission_id=?)',[row.id]);
  await sql('DELETE FROM files WHERE submission_id=?',[row.id]);
  await sql('DELETE FROM submissions WHERE id=? AND name=?',[row.id,fixture]);
 }
 if(rows.length||!resume)assert.equal((await sql('SELECT id FROM submissions WHERE name=? AND story=?',[fixture,story])).length,0);
 if(resume&&rows.length)console.log('PASS: resumed cleanup of the interrupted synthetic submission.');
 if(!resume)console.log('PASS: synthetic submission cleanup; no real memories modified');
}
await cleanupFixture('AUTOMATED QA 47715442525 1',true);
execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=320x240:d=1','-frames:v','1','-threads','1','/tmp/qa.png'],{stdio:'ignore'});
execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=320x240:rate=15','-t','2','-c:v','libx264','-pix_fmt','yuv420p','/tmp/qa.mp4'],{stdio:'ignore'});
execFileSync('ffmpeg',['-y','-f','lavfi','-i','sine=frequency=440:duration=1','/tmp/qa.wav'],{stdio:'ignore'});
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
 const context=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const page=await context.newPage();
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.locator('#contribute > summary').click();
 // Exercise the upload controls with synthetic content kept in the private archive.
 await page.route('**/api/start',route=>{
   const {public_contribution,...manifest}=route.request().postDataJSON();
   return route.continue({postData:{...manifest,story:'Synthetic test only; not a memory of Marco.'}});
 });
 await page.route('**/api/public-rendition?*',route=>route.fulfill({json:{ok:true}}));
 await page.locator('#name').fill(marker);
 await page.locator('#photos').setInputFiles(['/tmp/qa.png','/tmp/qa.mp4']);
 await page.locator('#audio').setInputFiles('/tmp/qa.wav');
 const details=page.locator('.file-context').first();
 await details.locator('input').nth(0).fill('Summer 2015');
 await details.locator('input').nth(1).fill('Test location');
 await details.locator('input').nth(2).fill('Synthetic Person');
 await details.locator('input').nth(3).fill('Test occasion');
 await details.locator('textarea').fill('Synthetic description');
 await page.locator('#es').click();
 assert.equal(await page.locator('.file-context input').first().inputValue(),'Summer 2015');
 await page.locator('#en').click();
 console.log('PASS: file selection, optional context, language switch preserves details');
 await page.locator('#record').click();
 await page.waitForTimeout(1200);
 await page.locator('#record').click();
 await page.waitForFunction(()=>document.querySelectorAll('#files li').length===4,{},{timeout:10000});
 console.log('PASS: browser microphone recording produces an audio file');
 // Production first-party admission remains enabled.
 await page.waitForFunction(()=>!document.querySelector('#submit').disabled,{},{timeout:25000});
 await page.locator('#submit').click();
 await page.locator('#thankYou').waitFor({state:'visible',timeout:60000});
 const rows=await sql('SELECT id,name,story,status FROM submissions WHERE name=?',[marker]);
 assert.equal(rows.length,1);assert.equal(rows[0].status,'submitted');assert.match(rows[0].story,/Synthetic test/);
 const files=await sql('SELECT f.id,f.name,f.size,f.state,f.object_key,c.approximate_date,c.location,c.occasion,c.description,p.contributed AS people FROM files f LEFT JOIN file_context c ON c.file_id=f.id LEFT JOIN memory_people p ON p.file_id=f.id WHERE f.submission_id=?',[rows[0].id]);
 assert.equal(files.length,4);assert.ok(files.every(f=>f.state==='complete'));
 const photo=files.find(f=>f.name==='qa.png');assert.equal(photo.approximate_date,'Summer 2015');assert.equal(photo.location,'Test location');assert.equal(photo.occasion,'Test occasion');assert.equal(photo.description,'Synthetic description');assert.equal(photo.people,'Synthetic Person');
 for(const f of files){
  const r=await fetch(base+'/r2/buckets/remembering-marco-media/objects/'+f.object_key,{headers:{Authorization:'Bearer '+token}});
  assert.equal(r.status,200);const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.length,f.size);
  if(['qa.png','qa.mp4','qa.wav'].includes(f.name))assert.deepEqual(bytes,readFileSync('/tmp/'+f.name));
  const denied=await fetch(origin+'/api/family/media/'+f.id);assert.equal(denied.status,401);
 }
 console.log('PASS: live submission, four original media objects, written story, context and anonymous download denial');
}finally{
 await browser.close();
 await cleanupFixture(marker);
}
