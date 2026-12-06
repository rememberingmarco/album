import {chromium} from 'playwright';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd(),temp=mkdtempSync(join(tmpdir(),'marco-qa-'));
const origin='http://localhost:8787',password='isolated-test-only-password-12345';
let server,browser;
try{
 cpSync(join(root,'src'),join(temp,'src'),{recursive:true});
 cpSync(join(root,'public'),join(temp,'public'),{recursive:true});
 // Cloudflare's official dummy verification response uses example.com.
 // Only the isolated local copy permits that dummy hostname.
 const worker=join(temp,'src/worker.js');
 const code=readFileSync(worker,'utf8');
 assert.ok(code.includes('result.hostname===new URL(req.url).hostname'));
 writeFileSync(worker,code.replace('result.hostname===new URL(req.url).hostname','(result.hostname===new URL(req.url).hostname||result.hostname==="example.com")'));
 const cfg=JSON.parse(readFileSync(join(root,'wrangler.jsonc'),'utf8'));
 cfg.name='marco-isolated-qa';cfg.vars={FAMILY_PASSWORD:password,TURNSTILE_SITE_KEY:'1x00000000000000000000AA',TURNSTILE_SECRET:'1x0000000000000000000000000000000AA'};
 cfg.d1_databases=[{binding:'DB',database_name:'marco-qa',database_id:'00000000-0000-4000-8000-000000000001'}];
 cfg.r2_buckets=[{binding:'MEDIA',bucket_name:'marco-qa'}];
 delete cfg.triggers;
 writeFileSync(join(temp,'wrangler.jsonc'),JSON.stringify(cfg));
 const env={...process.env,WRANGLER_SEND_METRICS:'false'};delete env.CLOUDFLARE_API_TOKEN;delete env.CLOUDFLARE_ACCOUNT_ID;
 server=spawn(resolve(root,'node_modules/.bin/wrangler'),['dev','--local','--ip','127.0.0.1','--port','8787','--config',join(temp,'wrangler.jsonc'),'--persist-to',join(temp,'state')],{cwd:temp,env,stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>process.stdout.write(d));server.stderr.on('data',d=>process.stderr.write(d));
 let ready=false;for(let i=0;i<40;i++){try{const r=await fetch(origin+'/api/config');if(r.ok&&(await r.json()).enabled){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
 assert.ok(ready,'Local Worker failed to start');
 const photo=join(temp,'qa.png'),video=join(temp,'qa.mp4'),audio=join(temp,'qa.wav');
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=320x240:d=1','-frames:v','1',photo],{stdio:'ignore'});
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=320x240:rate=15','-t','2','-c:v','libx264','-pix_fmt','yuv420p',video],{stdio:'ignore'});
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','sine=frequency=440:duration=1',audio],{stdio:'ignore'});
 browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const ctx=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 // Mock only the external widget in the isolated local browser, never on production.
 await ctx.route('https://challenges.cloudflare.com/turnstile/v0/api.js?*',route=>route.fulfill({contentType:'application/javascript',body:'window.turnstile={ready:f=>f(),render:(e,o)=>{queueMicrotask(()=>o.callback("XXXX.DUMMY.TOKEN.XXXX"));return 1},reset:()=>{}};'}));
 const page=await ctx.newPage();
 page.on('pageerror',e=>console.log('Browser error:',e.message));
 await page.goto(origin);
 await page.locator('#name').fill('Isolated QA');
 await page.locator('#story').fill('Synthetic memory');
 await page.locator('#photos').setInputFiles([photo,video]);
 await page.locator('#audio').setInputFiles(audio);
 const details=page.locator('.file-context').first();
 await details.locator('input').nth(0).fill('Summer 2015');
 await details.locator('input').nth(1).fill('Test location');
 await details.locator('input').nth(2).fill('Test occasion');
 await details.locator('textarea').fill('Synthetic description');
 await page.locator('#es').click();assert.equal(await page.locator('.file-context input').first().inputValue(),'Summer 2015');
 await page.locator('#en').click();await page.locator('#record').click();await page.waitForTimeout(1200);await page.locator('#record').click();
 await page.waitForFunction(()=>document.querySelectorAll('#files li').length===4);
 await page.waitForFunction(()=>!document.querySelector('#submit').disabled,{},{timeout:30000});
 await page.locator('#submit').click();
 await page.locator('#thankYou').waitFor({state:'visible',timeout:60000});
 console.log('PASS: complete browser submission with photo, video, uploaded audio, recorded audio and context');
 const auth={Authorization:'Basic '+Buffer.from('family:'+password).toString('base64')};
 assert.equal((await fetch(origin+'/api/family')).status,401);
 const response=await fetch(origin+'/api/family',{headers:auth});assert.equal(response.status,200);
 const archive=await response.json();assert.equal(archive.submissions.length,1);
 const s=archive.submissions[0];assert.equal(s.story,'Synthetic memory');assert.equal(s.files.length,4);
 const p=s.files.find(f=>f.name==='qa.png');assert.deepEqual(p.context,{approximate_date:'Summer 2015',location:'Test location',occasion:'Test occasion',description:'Synthetic description'});
 for(const f of s.files){
   const url=origin+'/api/family/media/'+f.id;
   assert.equal((await fetch(url)).status,401);
   const r=await fetch(url+'?download=1',{headers:auth});assert.equal(r.status,200);
   const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.length,f.size);
   const original={'qa.png':photo,'qa.mp4':video,'qa.wav':audio}[f.name];if(original)assert.deepEqual(bytes,readFileSync(original));
 }
 console.log('PASS: authenticated archive, original-byte downloads, metadata and anonymous denial');
 const family=await browser.newContext({httpCredentials:{username:'family',password}});
 const gallery=await family.newPage();await gallery.goto(origin+'/family');
 await gallery.locator('.memory').waitFor();assert.equal(await gallery.locator('.media-item').count(),4);
 assert.match(await gallery.locator('.archive-context').innerText(),/Summer 2015/);
 console.log('PASS: private family gallery renders all four contributions and context');
}finally{
 await browser?.close();server?.kill('SIGTERM');rmSync(temp,{recursive:true,force:true});
}
