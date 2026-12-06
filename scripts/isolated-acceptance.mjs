import {chromium,devices,webkit} from 'playwright';
import {execFileSync} from 'node:child_process';
import {readFileSync,cpSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {captureDateImages} from '../test/fixtures/capture-date-images.mjs';
import {startIsolatedPortal} from './isolated-portal.mjs';

const safari=process.argv.includes('--webkit');
const iphone=devices['iPhone 15'];
const {origin,password,temp,stop,auth}=await startIsolatedPortal();
let browser;
try{
 const photo=join(temp,'qa.png'),video=join(temp,'qa.mp4'),audio=join(temp,'qa.wav'),heic=join(temp,'qa.heic');
 if(safari)writeFileSync(heic,Buffer.from(captureDateImages.heic,'base64'));
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=320x240:d=1','-frames:v','1','-threads','1',photo],{stdio:'ignore'});
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=320x240:rate=15','-t','2','-c:v','libx264','-pix_fmt','yuv420p',video],{stdio:'ignore'});
 execFileSync('ffmpeg',['-y','-f','lavfi','-i','sine=frequency=440:duration=1',audio],{stdio:'ignore'});
 browser=safari?await webkit.launch():await chromium.launch({
   ...(process.env.MARCO_QA_CHROMIUM_BIN?{executablePath:process.env.MARCO_QA_CHROMIUM_BIN}:{}),
   args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',...(process.env.MARCO_QA_CHROMIUM_BIN?['--no-zygote','--single-process']:[])]
 });
 const ctx=await browser.newContext({...iphone,...(safari?{}:{permissions:['microphone']})});
 const page=await ctx.newPage();
 page.on('pageerror',e=>console.log('Browser error:',e.message));
 await page.goto(origin);
 await page.locator('#name').fill('Isolated QA');
 await page.locator('#story').fill('Synthetic memory');
 await page.locator('#photos').setInputFiles(safari?[photo,video,heic]:[photo,video]);
 await page.locator('#audio').setInputFiles(audio);
 const details=page.locator('.file-context').first();
 await details.locator('input').nth(0).fill('Summer 2015');
 await details.locator('input').nth(1).fill('Test location');
 await details.locator('input').nth(2).fill('Synthetic Person');
 await details.locator('input').nth(3).fill('Test occasion');
 await details.locator('textarea').fill('Synthetic description');
 await page.locator('#es').click();assert.equal(await page.locator('.file-context input').first().inputValue(),'Summer 2015');
 await page.locator('#en').click();
 const expectedFiles=4;
 if(!safari){
   await page.locator('#record').click();
   await page.waitForTimeout(1200);
   await page.locator('#record').click();
 }
 await page.waitForFunction(count=>document.querySelectorAll('#files li').length===count,expectedFiles);
 await page.waitForFunction(()=>!document.querySelector('#submit').disabled,{},{timeout:30000});
 await page.locator('#submit').click();
 await page.locator('#thankYou').waitFor({state:'visible',timeout:60000});
 console.log(safari
   ? 'PASS: iPhone-profile WebKit submitted PNG and HEIC photos, video, audio and bilingual context'
   : 'PASS: complete browser submission with photo, video, uploaded audio, recorded audio and context');
 assert.equal((await fetch(origin+'/api/family')).status,401);
 const response=await fetch(origin+'/api/family',{headers:auth});assert.equal(response.status,200);
 const archive=await response.json();assert.equal(archive.submissions.length,1);
 const s=archive.submissions[0];assert.equal(s.story,'Synthetic memory');assert.equal(s.files.length,expectedFiles);
 const p=s.files.find(f=>f.name==='qa.png');assert.deepEqual(p.context,{approximate_date:'Summer 2015',location:'Test location',people:'Synthetic Person',occasion:'Test occasion',description:'Synthetic description'});
 for(const f of s.files){
   const url=origin+'/api/family/media/'+f.id;
   assert.equal((await fetch(url)).status,401);
   const r=await fetch(url+'?download=1',{headers:auth});assert.equal(r.status,200);
   const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.length,f.size);
   const original={'qa.png':photo,'qa.mp4':video,'qa.wav':audio,'qa.heic':heic}[f.name];if(original)assert.deepEqual(bytes,readFileSync(original));
 }
 console.log('PASS: authenticated archive, original-byte downloads, metadata and anonymous denial');
 const family=await browser.newContext({...iphone,httpCredentials:{username:'family',password,origin}});
 const gallery=await family.newPage();await gallery.goto(origin+'/family');
 await gallery.locator('.memory-tile').first().waitFor();assert.equal(await gallery.locator('.media-item').count(),expectedFiles);
 await gallery.getByRole('button',{name:'Open qa.png'}).click();
 assert.match(await gallery.locator('.archive-context').innerText(),/Summer 2015/);
 const datingRoute='**/api/family/photo-date';
 const dateContexts=[];
 await gallery.route(datingRoute,route=>{
   const request=route.request().postDataJSON();
   dateContexts.push(request.context);
   assert.equal(request.file_id,p.id);
   return route.fulfill({json:dateContexts.length===1
     ? {estimate:'',evidence:'The first synthetic response abstains.'}
     : {estimate:'2012-2014',evidence:'The synthetic response uses the additional event context.'}});
 });
 await gallery.locator('.memory-viewer[open] .memory-menu summary').click();
 await gallery.getByRole('button',{name:'Edit details',exact:true}).click();
 const editor=gallery.locator('.album-dialog[open]');
 const dateField=editor.getByLabel('When was this taken?');
 await editor.getByRole('button',{name:'Ask AI',exact:true}).click();
 await editor.getByText('No reliable estimate',{exact:true}).waitFor();
 await editor.getByRole('button',{name:'Decline',exact:true}).click();
 assert.equal(await dateField.inputValue(),'Summer 2015');
 await editor.getByRole('button',{name:'Ask AI',exact:true}).click();
 await editor.getByRole('button',{name:'Add context and reconsider'}).click();
 await editor.getByLabel('Additional dating context').fill('Synthetic event opened in 2012');
 await editor.getByRole('button',{name:'Reconsider with context'}).click();
 await editor.getByText('Suggested period: 2012-2014',{exact:true}).waitFor();
 assert.match(dateContexts.at(-1),/Synthetic event opened in 2012/);
 const acceptEstimate=editor.getByRole('button',{name:'Accept estimate'});
 gallery.once('dialog',dialog=>dialog.dismiss());
 await acceptEstimate.click();
 assert.equal(await dateField.inputValue(),'Summer 2015');
 gallery.once('dialog',dialog=>dialog.accept());
 await acceptEstimate.click();
 assert.equal(await dateField.inputValue(),'2012-2014');
 async function savedPhoto(){
   const archive=await (await fetch(origin+'/api/family',{headers:auth})).json();
   return archive.submissions.flatMap(submission=>submission.files).find(file=>file.id===p.id);
 }
 assert.equal((await savedPhoto()).date_source,'contributor');
 await editor.getByRole('button',{name:'Save details',exact:true}).click();
 await editor.waitFor({state:'detached'});
 const edited=await savedPhoto();
 assert.equal(edited.date_source,'ai_estimate');
 assert.equal(edited.context.approximate_date,'2012-2014');
 assert.equal(edited.context.location,'Test location');
 await gallery.unroute(datingRoute);
 console.log('PASS: dating abstention, decline, reconsideration, confirmed replacement and provenance on save');
 if(safari){
   await gallery.getByRole('button',{name:'Open qa.heic'}).click();
   await gallery.waitForFunction(()=>document.querySelector('.memory-viewer[open] img.viewer-media')?.naturalWidth>0);
   console.log('PASS: iPhone-profile WebKit displays the HEIC in the private viewer');
 }
 console.log('PASS: private family gallery renders all submitted media and viewer context');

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

 const montage=await family.newPage();
 await montage.goto(origin+'/family');
 await montage.getByRole('button',{name:'Open qa.wav',exact:true}).click();
 await montage.getByRole('button',{name:'Add to montage',exact:true}).click();
 await montage.getByRole('button',{name:'Add memory',exact:true}).click();
 await montage.getByText('Added to montage.',{exact:true}).waitFor();
 await montage.getByRole('button',{name:'Close',exact:true}).click();
 await montage.getByRole('button',{name:'Montage',exact:true}).click();
 await montage.getByRole('button',{name:'Soundtrack plan',exact:true}).click();
 await montage.getByRole('textbox',{name:'Songs, links and timing notes'}).fill('Synthetic opening voice cue');
 await montage.getByRole('button',{name:'Save soundtrack notes'}).click();
 await montage.getByRole('button',{name:'Arrange memories by date'}).click();
 await montage.getByRole('button',{name:'Open qa.wav',exact:true}).waitFor();
 const montageResponse=await fetch(origin+'/api/family/montage-export',{headers:auth});
 assert.equal(montageResponse.status,200);
 const montageZip=Buffer.from(await montageResponse.arrayBuffer());
 assert.ok(montageZip.includes(readFileSync(audio)));
 assert.ok(montageZip.includes('Synthetic opening voice cue'));
 console.log('PASS: montage retained the voice clip byte for byte with its soundtrack note');

 if(safari||process.argv.includes('--photo-editor')){
   const source=safari?heic:photo;
   const file=s.files.find(file=>file.name===(safari?'qa.heic':'qa.png'));
   const editorPage=await family.newPage();
   await editorPage.goto(origin+'/family');
   await editorPage.getByRole('button',{name:'Open '+file.name,exact:true}).click();
   await editorPage.getByRole('button',{name:'Edit photo',exact:true}).click();
   await editorPage.waitForURL('**/family-photo-editor.html?file=*');
   await editorPage.getByText('Changes are saved as a separate copy.',{exact:false}).waitFor();
   const saveButtons=editorPage.getByRole('button',{name:'Save',exact:true});
   await saveButtons.first().click();
   if(await saveButtons.count()>1)await saveButtons.last().click();
   await editorPage.waitForURL('**/family',{timeout:30000});
   const versionsResponse=await fetch(origin+'/api/family/photo-versions?file='+file.id,{headers:auth});
   assert.equal(versionsResponse.status,200);
   const {versions}=await versionsResponse.json();
   assert.equal(versions.length,2);
   const original=await fetch(origin+'/api/family/media/'+file.id+'?download=1',{headers:auth});
   assert.deepEqual(Buffer.from(await original.arrayBuffer()),readFileSync(source));
   console.log('PASS: the photo editor saved a separate linked copy and preserved every original byte');
 }
}finally{
 await browser?.close();
 await stop();
}
