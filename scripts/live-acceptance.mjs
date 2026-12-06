import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const origin='https://marcoforever.com';
const marker='AUTOMATED QA '+process.env.GITHUB_RUN_ID;
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
const base='https://api.cloudflare.com/client/v4/accounts/'+account;
async function api(path,method='GET',body){
 const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const j=await r.json();if(!r.ok||!j.success)throw Error('Cloudflare API '+r.status+' '+path.split('?')[0]);return j.result;
}
const dbs=await api('/d1/database?name=remembering-marco-archive');
const db=dbs.find(x=>x.name==='remembering-marco-archive');assert.ok(db);
async function sql(sql,params=[]){const r=await api('/d1/database/'+db.uuid+'/query','POST',{sql,params});return r[0].results||[];}
execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=320x240:d=1','-frames:v','1','/tmp/qa.png'],{stdio:'ignore'});
execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=320x240:rate=15','-t','2','-c:v','libx264','-pix_fmt','yuv420p','/tmp/qa.mp4'],{stdio:'ignore'});
execFileSync('ffmpeg',['-y','-f','lavfi','-i','sine=frequency=440:duration=1','/tmp/qa.wav'],{stdio:'ignore'});
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
 const context=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const page=await context.newPage();
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.locator('#name').fill(marker);
 await page.locator('#story').fill('Synthetic test only; not a memory of Marco.');
 await page.locator('#photos').setInputFiles(['/tmp/qa.png','/tmp/qa.mp4']);
 await page.locator('#audio').setInputFiles('/tmp/qa.wav');
 const details=page.locator('.file-context').first();
 await details.locator('input').nth(0).fill('Summer 2015');
 await details.locator('input').nth(1).fill('Test location');
 await details.locator('input').nth(2).fill('Test occasion');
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
 // Production anti-abuse remains enabled. Do not bypass or use test keys on the public portal.
 await page.waitForFunction(()=>!document.querySelector('#submit').disabled,{},{timeout:25000});
 await page.locator('#submit').click();
 await page.locator('#thankYou').waitFor({state:'visible',timeout:60000});
 const rows=await sql('SELECT id,name,story,status FROM submissions WHERE name=?',[marker]);
 assert.equal(rows.length,1);assert.equal(rows[0].status,'submitted');assert.match(rows[0].story,/Synthetic test/);
 const files=await sql('SELECT f.id,f.name,f.size,f.state,f.object_key,c.approximate_date,c.location,c.occasion,c.description FROM files f LEFT JOIN file_context c ON c.file_id=f.id WHERE f.submission_id=?',[rows[0].id]);
 assert.equal(files.length,4);assert.ok(files.every(f=>f.state==='complete'));
 const photo=files.find(f=>f.name==='qa.png');assert.equal(photo.approximate_date,'Summer 2015');assert.equal(photo.location,'Test location');assert.equal(photo.occasion,'Test occasion');assert.equal(photo.description,'Synthetic description');
 for(const f of files){
  const r=await fetch(base+'/r2/buckets/remembering-marco-media/objects/'+f.object_key,{headers:{Authorization:'Bearer '+token}});
  assert.equal(r.status,200);const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.length,f.size);
  if(['qa.png','qa.mp4','qa.wav'].includes(f.name))assert.deepEqual(bytes,readFileSync('/tmp/'+f.name));
  const denied=await fetch(origin+'/api/family/media/'+f.id);assert.equal(denied.status,401);
 }
 console.log('PASS: live submission, four original media objects, written story, context and anonymous download denial');
}finally{
 await browser.close();
 const rows=await sql('SELECT id FROM submissions WHERE name=?',[marker]);
 for(const row of rows){
  const files=await sql('SELECT id,object_key FROM files WHERE submission_id=?',[row.id]);
  for(const f of files){
   assert.equal(f.object_key,'memories/'+row.id+'/'+f.id);
   const r=await fetch(base+'/r2/buckets/remembering-marco-media/objects/'+f.object_key,{method:'DELETE',headers:{Authorization:'Bearer '+token}});
   if(!r.ok&&r.status!==404)throw Error('Synthetic object cleanup failed '+r.status);
  }
  await sql('DELETE FROM file_context WHERE file_id IN (SELECT id FROM files WHERE submission_id=?)',[row.id]);
  await sql('DELETE FROM parts WHERE file_id IN (SELECT id FROM files WHERE submission_id=?)',[row.id]);
  await sql('DELETE FROM files WHERE submission_id=?',[row.id]);
  await sql('DELETE FROM submissions WHERE id=? AND name=?',[row.id,marker]);
 }
 assert.equal((await sql('SELECT id FROM submissions WHERE name=?',[marker])).length,0);
 console.log('PASS: synthetic submission cleanup; no real memories modified');
}
