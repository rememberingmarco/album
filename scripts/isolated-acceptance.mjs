import {chromium,devices,webkit} from 'playwright';
import {execFileSync} from 'node:child_process';
import {readFileSync,cpSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {captureDateImages} from '../test/fixtures/capture-date-images.mjs';
import {editorAsset,editorIntegrity} from '../public/editor-library-resource.js';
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
 await page.goto(origin+'/?lang=es');
 assert.equal(await page.locator('html').getAttribute('lang'),'es');
 assert.equal(await page.locator('html').getAttribute('translate'),'no');
 assert.equal(await page.locator('meta[name="google"]').getAttribute('content'),'notranslate');
 await page.goto(origin+'/?lang=en');
 assert.equal(await page.locator('html').getAttribute('lang'),'en');
 await page.locator('#contribute > summary').click();
 await page.locator('#name').fill('Isolated QA');
 await page.locator('#photos').setInputFiles(safari?[photo,video,heic]:[photo,video]);
 await page.locator('#audio').setInputFiles(audio);
 const details=page.locator('.file-context').first();
 await details.locator('input').nth(0).fill('Summer 2015');
 await details.locator('input').nth(1).fill('Test location');
 await details.locator('input').nth(2).fill('Synthetic Person');
 await details.locator('input').nth(3).fill('Test occasion');
 await details.locator('textarea').fill('Synthetic description');
 await page.locator('#es').click();
 assert.equal(new URL(page.url()).searchParams.get('lang'),'es');
 await page.getByText('Agrega una historia',{exact:true}).waitFor();
 assert.equal(await details.locator('summary').innerText(),'Agrega un poco de contexto (opcional) · Detalles agregados');
 assert.equal(await details.locator('textarea').getAttribute('placeholder'),'Lo que recuerdes de este momento...');
 assert.equal(await details.locator('input').first().inputValue(),'Summer 2015');
 await page.locator('#en').click();
 assert.equal(new URL(page.url()).searchParams.get('lang'),'en');
 await page.getByText('Add a story',{exact:true}).waitFor();
 assert.equal(await details.locator('summary').innerText(),'Add a little context (optional) · Details added');
 assert.equal(await details.locator('textarea').getAttribute('placeholder'),'Anything you remember about this moment...');
 assert.equal(await details.locator('textarea').inputValue(),'Synthetic description');
 console.log('PASS: the homepage and dynamically added upload fields follow the same language selection.');

 await page.locator('.file-heading').first().getByRole('button',{name:'Remove'}).click();
 await page.getByRole('button',{name:'Undo removal'}).click();
 assert.equal(await page.locator('.file-context input').first().inputValue(),'Summer 2015');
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
 const s=archive.submissions[0];assert.equal(s.story,'');assert.equal(s.files.length,expectedFiles);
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
 if(safari){
   const jpg=execFileSync('ffmpeg',['-v','error','-i',photo,'-frames:v','1','-f','image2pipe','-c:v','mjpeg','pipe:1']);
   const clip=s.files.find(file=>file.name==='qa.mp4');
   const saved=await fetch(origin+'/api/family/photo-preview?kind=video&file='+clip.id,{
     method:'PUT',headers:{...auth,Origin:origin,'Content-Type':'image/jpeg'},body:jpg
   });
   assert.equal(saved.status,201);
 }
 const gallery=await family.newPage();
 await gallery.route('**/api/family/media/**',route=>{
   if(route.request().resourceType()==='image')return route.fulfill({status:401,body:''});
   return route.continue();
 });
 await gallery.goto(origin+'/family?lang=en');
 await gallery.getByRole('heading',{name:'Remembering Marco',exact:true}).waitFor();
 const photoTile=gallery.getByRole('button',{name:'Open qa.png',exact:true});
 await photoTile.scrollIntoViewIfNeeded();
 await gallery.waitForFunction(()=>Array.from(document.querySelectorAll('.memory-tile img')).some(image=>image.alt==='qa.png'&&!image.hidden&&image.naturalWidth>0&&image.src.startsWith('blob:')));
 console.log('PASS: photo tile loads through signed-in fetch even with native image requests denied');
 {
   const clip=s.files.find(file=>file.name==='qa.mp4');
   const tile=gallery.getByRole('button',{name:'Open qa.mp4',exact:true});
   await tile.scrollIntoViewIfNeeded();
   await tile.locator('.video-thumb-play').waitFor({state:'visible',timeout:35000});
   const preview=origin+'/api/family/media/'+clip.id+'?preview=1&only=1';
   assert.equal((await fetch(preview)).status,401);
   const thumbnail=await fetch(preview,{headers:auth});
   assert.equal(thumbnail.status,200);
   assert.equal(thumbnail.headers.get('content-type'),'image/jpeg');
   assert.ok((await thumbnail.arrayBuffer()).byteLength<256*1024);
   const original=await fetch(origin+'/api/family/media/'+clip.id,{headers:auth});
   assert.deepEqual(Buffer.from(await original.arrayBuffer()),readFileSync(video));
   console.log('PASS: automatic private video thumbnail, play badge and exact original preserved');
 }

 await gallery.getByRole('button',{name:'Español',exact:true}).click();
 await gallery.getByRole('heading',{name:'Recordando a Marco',exact:true}).waitFor();
 await gallery.getByRole('button',{name:'Abrir qa.png',exact:true}).click();
 await gallery.getByRole('button',{name:'Cerrar',exact:true}).click();
 await gallery.getByRole('link',{name:'Agregar recuerdos',exact:true}).click();
 await gallery.locator('#contribute > summary').getByText('Agrega un recuerdo',{exact:true}).waitFor();
 assert.equal(await gallery.locator('html').getAttribute('lang'),'es');
 await gallery.getByRole('button',{name:'English',exact:true}).click();
 await gallery.getByRole('button',{name:'English',exact:true,pressed:true}).waitFor();
 await gallery.locator('#contribute > summary').getByText('Add a memory',{exact:true}).waitFor();
 await gallery.getByRole('link',{name:'Back to family memories',exact:true}).click();
 await gallery.getByRole('heading',{name:'Remembering Marco',exact:true}).waitFor();
 console.log('PASS: private English/Spanish preference, translated viewer, original filename and import navigation');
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
 await gallery.getByRole('button',{name:'Edit details',exact:true}).click();
 const editor=gallery.locator('.album-dialog[open]');
 const dateField=editor.getByLabel('When was this taken?');
 const peopleField=editor.getByLabel('Who is in this photo?');
 const locationField=editor.getByLabel('Where was this taken?');
 await locationField.fill('TEST loc');
 const existingLocation=editor.getByRole('button',{name:'Test location',exact:true});
 if(safari)await existingLocation.tap();else await existingLocation.click();
 assert.equal(await locationField.inputValue(),'Test location');

 await peopleField.fill('Synth');
 await editor.getByRole('button',{name:'Synthetic Person',exact:true}).click();
 assert.match(await peopleField.inputValue(),/Synthetic Person/);
 await peopleField.fill('Synthetic Person');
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
 const savedLocation='Synthetic School, Sample Bay';
 await locationField.fill(savedLocation);
 await editor.getByRole('button',{name:'Save details',exact:true}).click();
 await editor.waitFor({state:'detached'});
 await gallery.locator('.memory-viewer[open]').locator('.archive-context').getByText(/2012-2014/).waitFor();
 await gallery.getByRole('button',{name:'Edit details',exact:true}).click();
 await editor.getByLabel('Where was this taken?').fill('Unsaved location');
 gallery.once('dialog',dialog=>dialog.dismiss());
 await editor.getByRole('button',{name:'Cancel',exact:true}).click();
 assert.equal(await editor.getByLabel('Where was this taken?').inputValue(),'Unsaved location');
 gallery.once('dialog',dialog=>dialog.accept());
 await gallery.keyboard.press('Escape');
 await editor.waitFor({state:'detached'});
 await gallery.getByRole('button',{name:'Close',exact:true}).click();
 const edited=await savedPhoto();
 assert.equal(edited.date_source,'ai_estimate');
 assert.equal(edited.context.approximate_date,'2012-2014');
 assert.equal(edited.context.location,savedLocation);
 assert.equal((await fetch(origin+'/api/family/locations')).status,401);
 const suggestions=await (await fetch(origin+'/api/family/locations',{headers:auth})).json();
 assert.deepEqual(suggestions.locations,[savedLocation],'The saved family edit replaces the contributed location in suggestions');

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
 await importer.goto(origin+'/family/upload-folders');
 await importer.locator('#folder').setInputFiles(directory);
 await importer.locator('#homepageSelection summary').click();
 await importer.getByRole('button',{name:'Keep all photos private',exact:true}).click();
 await importer.locator('#preserveFolders').check();
 await importer.locator('#name').fill('Isolated recovered folder');
 await importer.locator('#location').fill('sample bay');
 const rememberedLocation=importer.getByRole('button',{name:savedLocation,exact:true});
 if(safari)await rememberedLocation.tap();else await rememberedLocation.click();
 assert.equal(await importer.locator('#location').inputValue(),savedLocation);
 const intercept='**/api/finish';
 await importer.route(intercept,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'synthetic_interruption'})}));
 await importer.locator('#submit').click();
 await importer.getByText('Import interrupted:',{exact:false}).waitFor();
 await importer.unroute(intercept);
 await importer.reload();
 await importer.getByText('An unfinished import was saved.',{exact:false}).waitFor();
 await importer.locator('#folder').setInputFiles(directory);
 await importer.getByRole('button',{name:'Resume import'}).click();
 await importer.getByText('2 original files imported.').waitFor();
 const recovered=await (await fetch(origin+'/api/family',{headers:auth})).json();
 const imports=recovered.submissions.filter(s=>s.name==='Isolated recovered folder');
 assert.equal(imports.length,1);
 assert.equal(imports[0].consent,0);
 assert.equal(imports[0].files.length,2);
 const importedPhoto=imports[0].files.find(file=>file.name==='folder-image.png');
 assert.ok(importedPhoto);
 assert.equal(importedPhoto.context.location,savedLocation);
 const reusedLocations=await (await fetch(origin+'/api/family/locations',{headers:auth})).json();
 assert.deepEqual(reusedLocations.locations,[savedLocation],'Reusing a place does not create duplicate suggestions');
 console.log('PASS: saved places are suggested privately, searched case-insensitively and reused intact in edits and batch imports.');
 const storedAlbums=await (await fetch(origin+'/api/family/albums',{headers:auth})).json();
 const parent=storedAlbums.albums.find(album=>album.name==='Recovered family photos');
 const sub=storedAlbums.albums.find(album=>album.name==='Childhood'&&album.parent_id===parent?.id);
 assert.ok(sub);
 assert.ok(storedAlbums.memberships.some(membership=>membership.album_id===sub.id&&membership.file_id===importedPhoto.id));
 const originalResponse=await fetch(origin+'/api/family/media/'+importedPhoto.id+'?download=1',{headers:auth});
 assert.deepEqual(Buffer.from(await originalResponse.arrayBuffer()),readFileSync(photo));
 console.log('PASS: directory selection, interrupted finish, reload and reselect resume, nested album and exact original bytes');

 const organization=await family.newPage();
 await organization.goto(origin+'/family');
 await organization.getByRole('button',{name:'Open qa.png',exact:true}).waitFor();
 await organization.getByText('More ways to find memories',{exact:true}).click();
 await organization.locator('#kind').selectOption('video');
 await organization.getByRole('button',{name:'Clear filters',exact:true}).click();
 await organization.getByRole('button',{name:'Open qa.png',exact:true}).waitFor();
 await organization.getByRole('button',{name:'Stories',exact:true}).click();
 await organization.getByRole('button',{name:'Timeline',exact:true}).click();
 await organization.locator('#memories').getByRole('heading',{name:/^2012.2014$/}).waitFor();
 await organization.locator('#memories').getByRole('heading',{name:'Undated memories',exact:true}).waitFor();
 await organization.getByRole('button',{name:'All Memories',exact:true}).click();
 await organization.getByRole('button',{name:'Open qa.png',exact:true}).click();
 await organization.getByRole('button',{name:'♡ Favorite',exact:true}).click();
 await organization.getByRole('button',{name:'♥ Favorited',exact:true}).waitFor();
 await organization.getByRole('button',{name:'Close',exact:true}).click();
 await organization.getByRole('button',{name:'Favorites',exact:true}).click();
 await organization.getByRole('button',{name:'Open qa.png',exact:true}).waitFor();
 assert.equal(await organization.locator('.memory-tile').count(),1);
 await organization.getByRole('button',{name:'All Memories',exact:true}).click();
 await organization.getByRole('button',{name:'Select',exact:true}).click();
 await organization.getByRole('button',{name:'Open qa.png',exact:true}).click();
 await organization.getByRole('button',{name:'Open qa.mp4',exact:true}).click();
 await organization.locator('#bulkAlbum').click();
 const bulk=organization.getByRole('dialog').filter({hasText:'Add 2 memories to an album'});
 await bulk.getByRole('combobox').selectOption(parent.id);
 await bulk.getByRole('button',{name:'Add memories',exact:true}).click();
 await bulk.waitFor({state:'detached'});
 await organization.getByRole('button',{name:'Albums',exact:true}).click();
 await organization.locator('#albumFolders').getByRole('button',{name:'Recovered family photos',exact:true}).click();
 await organization.getByRole('button',{name:'Open qa.png',exact:true}).click();
 await organization.getByRole('button',{name:'Use as album cover',exact:true}).click();
 await organization.locator('.memory-viewer[open]').waitFor({state:'detached'});
 await organization.getByRole('button',{name:'Manage album',exact:true}).click();
 await organization.getByRole('button',{name:'Arrange album',exact:true}).click();
 const arrange=organization.getByRole('dialog').filter({hasText:'Arrange album'});
 await arrange.getByRole('button',{name:'Move Childhood down',exact:true}).click();
 await arrange.getByRole('button',{name:'Save order',exact:true}).click();
 await arrange.waitFor({state:'detached'});
 const reordered=await (await fetch(origin+'/api/family/albums?contents='+parent.id,{headers:auth})).json();
 assert.notEqual(reordered.items[0]?.id,'a:'+sub.id);
 const albumResponse=await fetch(origin+'/api/family/album-export?id='+parent.id,{headers:auth});
 assert.equal(albumResponse.status,200);
 const albumZip=Buffer.from(await albumResponse.arrayBuffer());
 assert.ok(albumZip.includes('folder-image.png'));
 assert.ok(albumZip.includes(readFileSync(video)));
 assert.ok(albumZip.includes(readFileSync(audio)));
 const coverData=await (await fetch(origin+'/api/family/albums',{headers:auth})).json();
 assert.equal(coverData.albums.find(album=>album.id===parent.id).cover_id,p.id);
 await organization.getByRole('button',{name:'Manage album',exact:true}).click();
 organization.once('dialog',dialog=>dialog.accept());
 await organization.getByRole('button',{name:'Remove album',exact:true}).click();
 await organization.locator('#albumFolders').getByRole('button',{name:'Childhood',exact:true}).waitFor();
 const moved=await (await fetch(origin+'/api/family/albums',{headers:auth})).json();
 assert.equal(moved.albums.find(album=>album.id===sub.id).parent_id,null);
 assert.ok(!moved.albums.some(album=>album.id===parent.id));
 const kept=await fetch(origin+'/api/family/media/'+p.id+'?download=1',{headers:auth});
 assert.deepEqual(Buffer.from(await kept.arrayBuffer()),readFileSync(photo));
 console.log('PASS: favorites, bulk album membership, custom cover, manual order, recursive original ZIP and child promotion after album removal');

 const playback=await family.newPage();
 const uploadedVideo=s.files.find(file=>file.name==='qa.mp4');
 const mediaPath='/api/family/media/'+uploadedVideo.id;
 const storedVideo=readFileSync(video);
 for(const [requested,first,last] of [
   ['bytes=0-1',0,1],['bytes=0-',0,storedVideo.length-1],
   ['bytes=-5',storedVideo.length-5,storedVideo.length-1]
 ]){
   const response=await fetch(origin+mediaPath,{headers:{...auth,Range:requested}});
   assert.equal(response.status,206);
   assert.equal(response.headers.get('content-range'),'bytes '+first+'-'+last+'/'+storedVideo.length);
   assert.deepEqual(Buffer.from(await response.arrayBuffer()),storedVideo.subarray(first,last+1));
 }
 const invalidRange=await fetch(origin+mediaPath,{headers:{...auth,Range:'bytes='+storedVideo.length+'-'}});
 assert.equal(invalidRange.status,416);
 await playback.route('**'+mediaPath,route=>{
   if(route.request().resourceType()!=='fetch')return route.fulfill({status:401,body:''});
   return route.continue();
 });
 await playback.goto(origin+'/family');
 const recoveryResponse=playback.waitForResponse(res=>res.url()===origin+mediaPath&&res.request().resourceType()==='fetch');
 await playback.getByRole('button',{name:'Open qa.mp4',exact:true}).click();
 const videoPlayer=playback.locator('.memory-viewer[open] video');
 // WebKit's separate media process does not always pass through page.route.
 await videoPlayer.evaluate(player=>{
   if(!player.src.startsWith('blob:')&&!player.error)player.dispatchEvent(new Event('error'));
 });
 await playback.waitForFunction(()=>document.querySelector('.memory-viewer[open] video')?.src.startsWith('blob:'),null,{timeout:10000});
 assert.equal(await videoPlayer.evaluate(player=>player.playsInline),true);
 assert.deepEqual(await (await recoveryResponse).body(),storedVideo);
 if(!safari){
   await videoPlayer.evaluate(async player=>{player.muted=true;await player.play();});
   await playback.waitForFunction(()=>document.querySelector('.memory-viewer[open] video')?.currentTime>0.1);
 }
 await playback.getByRole('button',{name:'Close',exact:true}).click();
 console.log(safari?'PASS: WebKit signed-in video ranges and original bytes recovered by the inline player':
   'PASS: signed-in video ranges, inline MP4 playback even when native media requests are denied, and player cleanup');

 const trash=await family.newPage();
 await trash.goto(origin+'/family');
 await trash.getByRole('button',{name:'Open qa.mp4',exact:true}).click();
 await trash.locator('.memory-viewer[open] .memory-menu summary').click();
 await trash.getByRole('button',{name:'Move to Trash',exact:true}).click();
 await trash.getByRole('button',{name:'Undo',exact:true}).click();
 await trash.getByRole('button',{name:'Open qa.mp4',exact:true}).click();
 await trash.locator('.memory-viewer[open] .memory-menu summary').click();
 await trash.getByRole('button',{name:'Move to Trash',exact:true}).click();
 await trash.locator('.memory-viewer[open]').waitFor({state:'detached'});
 assert.equal(await trash.getByRole('button',{name:'Open qa.mp4',exact:true}).count(),0);
 await trash.getByText('More options',{exact:true}).click();
 await trash.getByRole('button',{name:'Trash',exact:true}).click();
 await trash.getByRole('button',{name:'Open qa.mp4',exact:true}).click();
 await trash.locator('.memory-viewer[open] .memory-menu summary').click();
 await trash.getByRole('button',{name:'Restore memory',exact:true}).click();
 await trash.locator('.memory-viewer[open]').waitFor({state:'detached'});
 await trash.getByRole('button',{name:'All Memories',exact:true}).click();
 await trash.getByRole('button',{name:'Open qa.mp4',exact:true}).waitFor();
 const restored=await fetch(origin+'/api/family/media/'+s.files.find(file=>file.name==='qa.mp4').id+'?download=1',{headers:auth});
 assert.deepEqual(Buffer.from(await restored.arrayBuffer()),readFileSync(video));
 console.log('PASS: Trash and restore kept the video original byte for byte through the private browser');

 const montage=await family.newPage();
 await montage.goto(origin+'/family');
 for(const name of ['qa.wav','qa.mp4','qa.png']){
   await montage.getByRole('button',{name:'Open '+name,exact:true}).click();
   await montage.getByRole('button',{name:'Add to montage',exact:true}).click();
   await montage.getByRole('button',{name:'Add memory',exact:true}).click();
   await montage.getByText('Added to montage.',{exact:true}).waitFor();
   await montage.getByRole('button',{name:'Close',exact:true}).click();
 }
 await montage.getByRole('button',{name:'Montage',exact:true}).click();
 await montage.getByRole('button',{name:'Soundtrack plan',exact:true}).click();
 await montage.getByRole('textbox',{name:'Songs, links and timing notes'}).fill('Synthetic opening voice cue');
 await montage.getByRole('button',{name:'Save soundtrack notes'}).click();
 await montage.getByRole('button',{name:'Arrange memories by date'}).click();
 await montage.locator('#montageOrder').getByText('1. qa.png',{exact:true}).waitFor();
 const videoOrder=montage.locator('#montageOrder .archive-actions').filter({hasText:'qa.mp4'});
 await videoOrder.getByRole('button',{name:'Notes',exact:true}).click();
 const notes=montage.locator('.album-dialog[open]');
 await notes.getByLabel('Caption (optional)').fill('Synthetic video caption');
 await notes.getByLabel('Editing notes (optional)').fill('Synthetic video edit cue');
 await notes.getByRole('button',{name:'Save',exact:true}).click();
 await notes.waitFor({state:'detached'});
 await montage.getByRole('button',{name:'Open qa.wav',exact:true}).waitFor();
 const montageResponse=await fetch(origin+'/api/family/montage-export',{headers:auth});
 assert.equal(montageResponse.status,200);
 const montageZip=Buffer.from(await montageResponse.arrayBuffer());
 assert.ok(montageZip.includes(readFileSync(audio)));
 assert.ok(montageZip.includes('Synthetic opening voice cue'));
 assert.ok(montageZip.includes(readFileSync(video)));
 assert.ok(montageZip.includes('Synthetic video caption'));
 assert.ok(montageZip.includes('Synthetic video edit cue'));
 console.log('PASS: montage chronological order, unchanged voice and video originals, captions, edit notes and soundtrack cue');

 if(safari||process.argv.includes('--photo-editor')){
   const source=safari?heic:photo;
   const file=s.files.find(file=>file.name===(safari?'qa.heic':'qa.png'));
   const editorPage=await family.newPage();
   const editedIds=new Set();
   let blockEditedOriginals=false;
   await editorPage.route('**/api/family/media/*',route=>{
     const url=new URL(route.request().url());
     if(blockEditedOriginals&&editedIds.has(url.pathname.split('/').pop())&&url.searchParams.get('only')!=='1'){
       return route.fulfill({status:503});
     }
     return route.continue();
   });
   let editorFetches=0;
   await editorPage.route('**'+editorAsset,route=>{
     assert.equal(route.request().resourceType(),'script');
     if(++editorFetches===1)return route.fulfill({status:503});
     return route.continue();
   });
   await editorPage.goto(origin+'/family');
   await editorPage.getByRole('button',{name:'Timeline',exact:true}).click();
   await editorPage.getByRole('button',{name:'Open '+file.name,exact:true}).click();
   await editorPage.getByRole('button',{name:'Edit photo',exact:true}).click();
   await editorPage.waitForURL('**/family-photo-editor.html?file=*');
   await editorPage.getByText('The editing tools couldn’t load.',{exact:true}).waitFor();
   await editorPage.getByRole('button',{name:'Retry opening editor',exact:true}).click();
   await editorPage.getByText('Changes are saved as a separate copy.',{exact:false}).waitFor();
   assert.equal(editorFetches,2);
   const vendor=await fetch(origin+editorAsset);
   assert.equal(vendor.status,200);
   assert.match(vendor.headers.get('Cache-Control'),/^public, max-age=31536000, immutable$/);
   const scriptBytes=await vendor.arrayBuffer();
   const digest=Buffer.from(await crypto.subtle.digest('SHA-256',scriptBytes)).toString('base64');
   assert.equal('sha256-'+digest,editorIntegrity);
   assert.equal((await fetch(origin+'/family-photo-editor.html')).status,401);
   assert.equal((await fetch(origin+'/api/family/media/'+file.id)).status,401);
   console.log('PASS: the editor loads its pinned script natively after a transient failure while the editor page and photos stay private.');
   const rotate=editorPage.locator('.FIE_rotate-tool-button');
   await rotate.getByText('Rotate left',{exact:true}).waitFor();
   const undo=editorPage.locator('button[title="Undo last operation"]');
   const redo=editorPage.locator('button[title="Redo last operation"]');
   await rotate.click();
   await editorPage.waitForFunction(()=>!document.querySelector('button[title="Undo last operation"]')?.disabled);
   assert.equal(await editorPage.locator('.FIE_rotate-slider,.FIE_rotate_button_right').count(),0);
   await undo.click();
   await editorPage.waitForFunction(()=>!document.querySelector('button[title="Redo last operation"]')?.disabled);
   await redo.click();
   await editorPage.waitForFunction(()=>document.querySelector('button[title="Redo last operation"]')?.disabled);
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
   const firstEdit=versions.find(item=>item.original_id===file.id);
   await editorPage.locator('.memory-viewer[open]').getByText(firstEdit.name,{exact:true}).waitFor();
   assert.equal(await editorPage.getByRole('button',{name:'Timeline',exact:true}).getAttribute('aria-pressed'),'true');
   await editorPage.locator('.memory-viewer[open] .memory-menu summary').click();
   await editorPage.getByRole('button',{name:'See photo versions',exact:true}).click();
   const versionDialog=editorPage.getByRole('dialog').filter({has:editorPage.getByRole('heading',{name:'See photo versions',exact:true})});
   await versionDialog.getByRole('link',{name:'View original',exact:true}).waitFor();
   await versionDialog.getByRole('link',{name:'View edited copy',exact:true}).waitFor();
   assert.equal(await versionDialog.getByRole('link',{name:'Download file',exact:true}).count(),2);
   console.log('PASS: rotate, undo, redo, save a separate linked copy, navigate both photo versions and preserve every original byte');
   await versionDialog.getByRole('button',{name:'Done',exact:true}).click();
   await editorPage.getByRole('button',{name:'Edit photo',exact:true}).click();
   await editorPage.waitForURL('**/family-photo-editor.html?file=*');
   await editorPage.locator('.FIE_rotate-tool-button').waitFor();
   await editorPage.getByRole('button',{name:'Straighten a print',exact:true}).click();
   const printTool=editorPage.getByRole('dialog',{name:'Straighten a print'});
   await printTool.getByRole('button',{name:'Top left corner',exact:true}).press('Shift+ArrowRight');
   await printTool.getByRole('button',{name:'Top left corner',exact:true}).press('Shift+ArrowDown');
   await printTool.getByRole('button',{name:'Apply',exact:true}).click();
   await printTool.waitFor({state:'detached'});
   await editorPage.getByText('Print edit applied. Save to keep an edited copy.',{exact:true}).waitFor();
   await editorPage.locator('.FIE_rotate-tool-button').waitFor();
   await editorPage.getByRole('button',{name:'Undo print edit',exact:true}).click();
   await editorPage.getByText('Print edit undone.',{exact:true}).waitFor();
   await editorPage.locator('.FIE_rotate-tool-button').waitFor();
   await editorPage.getByRole('button',{name:'Straighten a print',exact:true}).click();
   await printTool.getByRole('button',{name:'Top left corner',exact:true}).press('Shift+ArrowRight');
   await printTool.getByRole('button',{name:'Apply',exact:true}).click();
   await printTool.waitFor({state:'detached'});
   await editorPage.locator('.FIE_rotate-tool-button').waitFor();
   await editorPage.getByRole('button',{name:'Sharpen',exact:true}).click();
   const sharpening=editorPage.getByRole('dialog',{name:'Sharpen'});
   await sharpening.getByRole('slider',{name:'Sharpness'}).press('ArrowRight');
   await sharpening.getByRole('button',{name:'Apply',exact:true}).click();
   await sharpening.waitFor({state:'detached'});
   await editorPage.getByText('Print edit applied. Save to keep an edited copy.',{exact:true}).waitFor();
   await saveButtons.first().click();
   if(await saveButtons.count()>1)await saveButtons.last().click();
   await editorPage.waitForURL('**/family',{timeout:30000});
   const printVersions=await (await fetch(origin+'/api/family/photo-versions?file='+file.id,{headers:auth})).json();
   assert.equal(printVersions.versions.length,3);
   const newest=printVersions.versions.find(item=>item.original_id===firstEdit.id);
   assert.ok(newest,'Print tools saved from the previous edit');
   await editorPage.locator('.memory-viewer[open]').getByText(newest.name,{exact:true}).waitFor();
   await editorPage.getByRole('button',{name:'Close',exact:true}).click();
   await editorPage.getByRole('button',{name:'All Memories',exact:true}).click();
   assert.equal(await editorPage.locator('[data-memory-id="'+file.id+'"]').count(),0);
   assert.equal(await editorPage.locator('[data-memory-id="'+firstEdit.id+'"]').count(),0);
   editedIds.add(newest.id);
   // Test a new document without a cached Blob and with the edited originals
   // failing. The exact latest edit still has to visibly render from storage.
   blockEditedOriginals=true;
   await editorPage.goto(origin+'/family');
   await editorPage.getByRole('button',{name:'All Memories',exact:true}).click();
   const latestTile=editorPage.locator('[data-memory-id="'+newest.id+'"]');
   await latestTile.scrollIntoViewIfNeeded();
   await editorPage.waitForFunction(id=>{
     const image=document.querySelector('[data-memory-id="'+id+'"] img');
     if(!image?.naturalWidth||image.hidden||!image.getBoundingClientRect().width)return false;
     const canvas=document.createElement('canvas');
     canvas.width=canvas.height=1;
     const context=canvas.getContext('2d');
     context.drawImage(image,0,0,1,1);
     return context.getImageData(0,0,1,1).data[3]===255;
   },newest.id);
   await latestTile.click();
   await editorPage.locator('.memory-viewer[open] img[data-photo-resolution="thumbnail"]').waitFor({state:'visible'});
   console.log('PASS: the latest saved edit visibly decodes in the gallery and viewer when full-size requests fail.');
   blockEditedOriginals=false;
   await editorPage.getByRole('button',{name:'Edit photo',exact:true}).click();
   await editorPage.locator('.FIE_rotate-tool-button').waitFor();
   assert.equal(new URL(editorPage.url()).searchParams.get('file'),newest.id);
   const search=await (await fetch(origin+'/api/family?q='+encodeURIComponent(file.name),{headers:auth})).json();
   assert.ok(search.submissions.flatMap(group=>group.files).some(item=>item.id===newest.id));
   const printOriginal=await fetch(origin+'/api/family/media/'+file.id+'?download=1',{headers:auth});
   assert.deepEqual(Buffer.from(await printOriginal.arrayBuffer()),readFileSync(source));
   console.log('PASS: four-corner straightening, undo, sharpening, and saving a linked copy while preserving original bytes.');

   const fullRes=join(temp,'qa-detail.png');
   execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',
     "nullsrc=s=3200x2400,geq=lum='80+96*mod(X,2)':cb=128:cr=128",
     '-frames:v','1','-threads','1',fullRes]);
   await editorPage.goto(origin+'/family/upload-folders');
   await editorPage.locator('#files').setInputFiles(fullRes);
   await editorPage.locator('#submit').click();
   await editorPage.locator('#afterImport').waitFor({timeout:60000});
   const imported=await (await fetch(origin+'/api/family',{headers:auth})).json();
   const fine=imported.submissions.flatMap(group=>group.files).find(file=>file.name==='qa-detail.png');
   assert.ok(fine);
   const imageRoute='**/api/family/media/'+fine.id+'*';
   let fullSourceUnavailable=true,previewRequests=0;
   await editorPage.route(imageRoute,route=>{
     if(new URL(route.request().url()).searchParams.has('preview')){
       previewRequests++;
       return route.fulfill({contentType:'image/png',body:readFileSync(photo)});
     }
     return fullSourceUnavailable?route.fulfill({status:503}):route.continue();
   });
   await editorPage.goto(origin+'/family-photo-editor.html?file='+fine.id);
   await editorPage.getByText('The full-size photo couldn’t load. Try again to edit it.').waitFor();
   assert.equal(previewRequests,0,'A working preview must never become the editor input');
   await editorPage.getByRole('button',{name:'Sharpen',exact:true}).waitFor({state:'hidden'});
   fullSourceUnavailable=false;
   await editorPage.getByRole('button',{name:'Retry opening editor',exact:true}).click();
   await editorPage.getByText('Full resolution · 3200 × 2400').waitFor();
   await editorPage.locator('.FIE_rotate-tool-button').waitFor();
   await editorPage.getByRole('button',{name:'Sharpen',exact:true}).click();
   const detail=editorPage.getByLabel('Full-resolution detail');
   const sharpness=editorPage.getByRole('slider',{name:'Sharpness'});
   await sharpness.press('Home');
   await editorPage.waitForFunction(()=>{
     const canvas=document.querySelector('.sharpen-detail');
     if(!canvas?.width)return false;
     const pixels=canvas.getContext('2d').getImageData(0,0,2,1).data;
     return pixels[3]===255&&Math.abs(pixels[0]-pixels[4])>70;
   });
   const contrast=await detail.evaluate(canvas=>{
     const pixel=canvas.getContext('2d').getImageData(0,0,2,1).data;
     return Math.abs(pixel[0]-pixel[4]);
   });
   await sharpness.press('End');
   await editorPage.waitForFunction(baseline=>{
     const canvas=document.querySelector('.sharpen-detail');
     const pixel=canvas.getContext('2d').getImageData(0,0,2,1).data;
     return Math.abs(pixel[0]-pixel[4])>baseline+20;
   },contrast);
   await editorPage.getByRole('dialog',{name:'Sharpen'}).getByRole('button',{name:'Apply'}).click();
   await editorPage.getByText('Print edit applied. Save to keep an edited copy.').waitFor();
   await saveButtons.first().click();
   if(await saveButtons.count()>1)await saveButtons.last().click();
   await editorPage.waitForURL('**/family');
   const detailVersions=await (await fetch(origin+'/api/family/photo-versions?file='+fine.id,{headers:auth})).json();
   const savedDetail=detailVersions.versions.find(version=>version.original_id===fine.id);
   assert.ok(savedDetail);
   const result=await editorPage.evaluate(async id=>{
     const response=await fetch('/api/family/media/'+id);
     const url=URL.createObjectURL(await response.blob());
     try{
       const image=new Image();
       image.src=url;
       await image.decode();
       const strip=document.createElement('canvas');
       strip.width=2;strip.height=1;
       const ctx=strip.getContext('2d');
       ctx.drawImage(image,1600,1200,2,1,0,0,2,1);
       const pixel=ctx.getImageData(0,0,2,1).data;
       return {width:image.naturalWidth,height:image.naturalHeight,contrast:Math.abs(pixel[0]-pixel[4])};
     }finally{URL.revokeObjectURL(url);}
   },savedDetail.id);
   assert.deepEqual([result.width,result.height],[3200,2400]);
   assert.ok(result.contrast>contrast+20,'The saved original-size image retains strengthened one-pixel detail');
   const untouched=await fetch(origin+'/api/family/media/'+fine.id+'?download=1',{headers:auth});
   assert.deepEqual(Buffer.from(await untouched.arrayBuffer()),readFileSync(fullRes));
   console.log('PASS: the editor refuses thumbnail input, sharpens native pixels live, and saves verified 3200 × 2400 detail without rewriting the original.');

 }
 if(process.argv.includes('--backup')){
   const named=await fetch(origin+'/api/family/details',{
     method:'POST',headers:{...auth,Origin:origin,'Content-Type':'application/json'},
     body:JSON.stringify({file_id:p.id,action:'details',context:{display_name:'Synthetic photo name'}})
   });
   assert.equal(named.status,200);
   const currentDraft=await (await fetch(origin+'/api/family/memorial',{headers:auth})).json();
   const savedDraft=await fetch(origin+'/api/family/memorial',{
     method:'POST',headers:{...auth,Origin:origin,'Content-Type':'application/json'},
     body:JSON.stringify({revision:currentDraft.revision,draft:{...currentDraft.draft,title:'Synthetic backup verification'}})
   });
   assert.equal(savedDraft.status,200);
   const archivePath=join(temp,'synthetic-family-backup.zip');
   const recovered=join(temp,'synthetic-family-restore');
   const exported=await fetch(origin+'/api/family/export?scope=all',{headers:auth});
   assert.equal(exported.status,200);
   writeFileSync(archivePath,Buffer.from(await exported.arrayBuffer()));
   execFileSync('python3',['scripts/verify-family-backup.py',archivePath,'--recover-to',recovered],{stdio:'inherit',timeout:60000});
   execFileSync(process.execPath,['scripts/verify-isolated-restore.mjs',recovered,'Synthetic photo name'],{stdio:'inherit',timeout:60000});
 }
}finally{
 await browser?.close();
 await stop();
}
