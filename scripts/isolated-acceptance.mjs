import {chromium} from 'playwright';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,rmSync,mkdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd(),temp=mkdtempSync(join(tmpdir(),'marco-qa-'));
const origin='http://localhost:8787',password='isolated-test-only-password-12345';
let server,browser;
try{
 cpSync(join(root,'src'),join(temp,'src'),{recursive:true});
 cpSync(join(root,'public'),join(temp,'public'),{recursive:true});
 symlinkSync(join(root,'node_modules'),join(temp,'node_modules'),'dir');
 // Cloudflare's official dummy verification response uses example.com.
 // Only the isolated local copy permits that dummy hostname.
 const worker=join(temp,'src/worker.js');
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
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=320x240:d=1','-frames:v','1','-threads','1',photo],{stdio:'ignore'});
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=320x240:rate=15','-t','2','-c:v','libx264','-pix_fmt','yuv420p',video],{stdio:'ignore'});
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','sine=frequency=440:duration=1',audio],{stdio:'ignore'});
 browser=await chromium.launch({
   ...(process.env.MARCO_QA_CHROMIUM_BIN?{executablePath:process.env.MARCO_QA_CHROMIUM_BIN}:{}),
   args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',...(process.env.MARCO_QA_CHROMIUM_BIN?['--no-zygote','--single-process']:[])]
 });
 const ctx=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 // Mock only the external widget in the isolated local browser, never on production.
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
 await details.locator('input').nth(2).fill('Synthetic Person');
 await details.locator('input').nth(3).fill('Test occasion');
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
 const p=s.files.find(f=>f.name==='qa.png');assert.deepEqual(p.context,{approximate_date:'Summer 2015',location:'Test location',people:'Synthetic Person',occasion:'Test occasion',description:'Synthetic description'});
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
 await gallery.locator('.memory-tile').first().waitFor();assert.equal(await gallery.locator('.media-item').count(),4);
 await gallery.getByRole('button',{name:'Open qa.png'}).click();
 assert.match(await gallery.locator('.archive-context').innerText(),/Summer 2015/);
 console.log('PASS: private family gallery renders all four media and viewer context');

 const directory=join(temp,'Recovered family photos'),child=join(directory,'Childhood');
 mkdirSync(child,{recursive:true});
 cpSync(photo,join(child,'folder-image.png'));
 cpSync(audio,join(directory,'folder-voice.wav'));
 const importer=await family.newPage();
 importer.on('dialog',dialog=>dialog.accept());
 await importer.goto(origin+'/family-import.html');
 await importer.locator('#folder').setInputFiles(directory);
 await importer.locator('#preserveFolders').check();
 await importer.locator('#name').fill('Isolated recovered folder');
 await importer.locator('#location').fill('Synthetic family archive');
 const intercept='**/api/finish';
 await importer.route(intercept,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'synthetic_interruption'})}));
 await importer.locator('#submit').click();
 await importer.getByText('Import interrupted:',{exact:false}).waitFor();
 await importer.unroute(intercept);
 await importer.reload();
 await importer.getByText('An unfinished import was saved.',{exact:false}).waitFor();
 await importer.locator('#folder').setInputFiles(directory);
 await importer.getByRole('button',{name:'Resume import'}).click();
 await importer.getByText('2 original files imported privately.').waitFor();
 const recovered=await (await fetch(origin+'/api/family',{headers:auth})).json();
 const imports=recovered.submissions.filter(s=>s.name==='Isolated recovered folder');
 assert.equal(imports.length,1);
 assert.equal(imports[0].consent,0);
 assert.equal(imports[0].files.length,2);
 const importedPhoto=imports[0].files.find(file=>file.name==='folder-image.png');
 assert.ok(importedPhoto);
 assert.equal(importedPhoto.context.location,'Synthetic family archive');
 const storedAlbums=await (await fetch(origin+'/api/family/albums',{headers:auth})).json();
 const parent=storedAlbums.albums.find(album=>album.name==='Recovered family photos');
 const sub=storedAlbums.albums.find(album=>album.name==='Childhood'&&album.parent_id===parent?.id);
 assert.ok(sub);
 assert.ok(storedAlbums.memberships.some(membership=>membership.album_id===sub.id&&membership.file_id===importedPhoto.id));
 const originalResponse=await fetch(origin+'/api/family/media/'+importedPhoto.id+'?download=1',{headers:auth});
 assert.deepEqual(Buffer.from(await originalResponse.arrayBuffer()),readFileSync(photo));
 console.log('PASS: directory selection, interrupted finish, reload and reselect resume, nested album and exact original bytes');
}finally{
 await browser?.close();server?.kill('SIGTERM');rmSync(temp,{recursive:true,force:true});
}
