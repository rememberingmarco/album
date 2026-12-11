import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium,devices,webkit} from 'playwright';
import {startIsolatedPortal} from './isolated-portal.mjs';

const mobile=process.argv.includes('--webkit');
const {origin,temp,password,auth,stop}=await startIsolatedPortal(8789);
const image=join(temp,'memory.png'),secondPhoto=join(temp,'second-photo.png'),video=join(temp,'memory.mp4');
const memoryAlbum='marco-memories',storyVoice=join(temp,'story-voice.m4a');
const png=()=>readFileSync(image);
const request=(path,options={})=>fetch(origin+path,{...options,headers:{Origin:origin,...options.headers}});
const family=(path,body)=>request('/api/family/'+path,{
  method:body?'POST':'GET',headers:{...auth,...(body?{'Content-Type':'application/json'}:{})},body:body&&JSON.stringify(body)
});
const curate=data=>family('memorial-curation',data);
const parse=async response=>{
  assert.ok(response.ok,await response.clone().text());
  return response.json();
};

let browser;
try{
  execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=1200x900:d=1','-frames:v','1','-threads','1',image],{stdio:'ignore'});
  execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=red:s=160x120:d=1','-frames:v','1','-threads','1',secondPhoto],{stdio:'ignore'});
  execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=160x120:rate=15','-t','1','-c:v','libx264','-pix_fmt','yuv420p',
    '-metadata','comment=PRIVATE ORIGINAL METADATA',video],{stdio:'ignore'});
  browser=mobile?await webkit.launch():await chromium.launch(process.env.MARCO_QA_CHROMIUM_BIN?
    {executablePath:process.env.MARCO_QA_CHROMIUM_BIN,args:['--no-zygote','--single-process']}:{});
  const layout=mobile?devices['iPhone 15']:{viewport:{width:1280,height:900}};
  const publicContext=await browser.newContext(layout);
  const page=await publicContext.newPage();
  const failures=[];
  page.on('pageerror',error=>failures.push(error.message));
  const detailLoads=[];
  page.on('request',request=>{
    if(request.method()==='GET'&&new URL(request.url()).searchParams.get('view')==='detail'){
      detailLoads.push(new URL(request.url()).pathname);
    }
  });
  await page.route(/https:\/\/(www\.youtube-nocookie\.com|open\.spotify\.com)\//,route=>route.fulfill({body:'Embedded provider fixture'}));
  await page.goto(origin+'/contribute?lang=es');
  assert.equal(new URL(page.url()).hash,'#contribute');
  await page.getByText('Agrega un recuerdo',{exact:true}).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'),'es');
  await page.getByRole('link',{name:'Contacta a la familia'}).waitFor();
  await page.locator('#en').click();

  const sectionOrder=()=>page.locator('main > :is(header,section,details,footer)').evaluateAll(nodes=>nodes.map(node=>node.id||node.tagName));
  const checkLayout=async expected=>{
    assert.deepEqual(await sectionOrder(),expected);
    const memorySections=await page.locator('#memory-section > :is(section,details)').evaluateAll(nodes=>nodes.map(node=>node.id));
    assert.deepEqual(memorySections,memorySections.includes('memories')?['memories','voice-notes','contribute']:['voice-notes','contribute']);
    assert.equal(await page.locator('main > details[open]').count(),0);
    assert.equal(await page.locator('input[type=checkbox]').count(),0);
    assert.equal(await page.locator('a[href^="mailto:"]').count(),1);
    assert.equal(await page.locator('footer a').getAttribute('href'),'mailto:Marcoarango1986@gmail.com');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  };
  await checkLayout(['hero','memory-section','add-story','artwork','FOOTER']);
  console.log('PASS: empty homepage, language, legacy link, collapsed forms and footer');

  await page.locator('#add-story > summary').click();
  await page.locator('#story').fill('A synthetic memory <with markup>');
  await page.locator('#storyName').fill('A test visitor');
  await page.locator('#shareStory').click();
  await page.locator('#stories').getByText('A synthetic memory <with markup>',{exact:true}).waitFor();
  assert.deepEqual(await sectionOrder(),['hero','memory-section','stories','add-story','artwork','FOOTER']);
  for(let i=2;i<=5;i++){
    await page.locator('#story').fill(('This is a longer memory that continues across several lines for story '+i+'. ').repeat(10));
    await page.locator('#storyName').fill('Fixture Author '+i);
    await page.locator('#shareStory').click();
    await page.locator('#stories').getByText('Fixture Author '+i,{exact:true}).waitFor();
  }
  const storyCards=page.locator('#stories .memorial-story:visible');
  assert.equal(await storyCards.count(),4);
  const firstStory=storyCards.first();
  const storyBody=firstStory.locator('[data-story-body]');
  const clipped=await storyBody.evaluate(el=>({visible:el.clientHeight,line:parseFloat(getComputedStyle(el).lineHeight),full:el.scrollHeight}));
  assert.ok(Math.abs(clipped.visible-clipped.line*2)<=1&&clipped.full>clipped.visible);
  await firstStory.getByRole('button',{name:'Read more',exact:true}).click();
  assert.ok((await storyBody.evaluate(el=>el.clientHeight))>clipped.visible);
  await firstStory.getByRole('button',{name:'Show less',exact:true}).click();
  assert.equal(await storyBody.evaluate(el=>el.clientHeight),clipped.visible);
  await page.locator('#stories summary').click();
  assert.equal(await storyCards.count(),5);
  await page.locator('#stories summary').click();
  assert.equal(await storyCards.count(),4);
  await page.locator('#add-story > summary').click();
  console.log('PASS: story refresh, four two-line cards, author, inline toggle and See all');

  execFileSync('ffmpeg',['-y','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','aac','-movflags','+faststart',storyVoice],{stdio:'ignore'});
  await page.evaluate(base64=>{
    const file=Uint8Array.from(atob(base64),character=>character.charCodeAt(0));
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>({getTracks:()=>[{stop(){}}]})});
    window.MediaRecorder=class {
      static isTypeSupported(type){return type==='audio/mp4';}
      mimeType='audio/mp4';
      start(){this.state='recording';}
      stop(){
        this.state='inactive';
        this.ondataavailable({data:new Blob([file],{type:this.mimeType})});
        this.onstop();
      }
    };
  },readFileSync(storyVoice).toString('base64'));
  await page.locator('#add-story > summary').click();
  await page.getByRole('button',{name:'Record your story',exact:true}).click();
  await page.getByRole('button',{name:'Stop recording',exact:true}).click();
  const previewAudio=page.locator('#storyAudioPreview');
  await previewAudio.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.getElementById('storyAudioPreview')?.duration>0);
  await page.getByRole('button',{name:'Remove recording',exact:true}).click();
  assert.ok(await previewAudio.isHidden());
  await page.getByRole('button',{name:'Record your story',exact:true}).click();
  await page.getByRole('button',{name:'Stop recording',exact:true}).click();
  await page.locator('#storyName').fill('Fixture Voice Author');
  await page.locator('#shareStory').click();
  const voiceCard=page.locator('#stories .memorial-story').filter({hasText:'Fixture Voice Author'});
  const publishedVoice=voiceCard.locator('audio');
  await publishedVoice.waitFor({state:'visible'});
  await publishedVoice.evaluate(audio=>audio.load());
  await page.waitForFunction(()=>document.querySelector('#stories .memorial-story audio')?.duration>0);
  assert.equal(await voiceCard.locator('[data-story-body]').count(),0);
  await page.locator('#add-story > summary').click();
  console.log('PASS: voice preview, removal, audio-only story submission and decoded inline playback');

  await page.locator('#contribute > summary').click();
  await page.locator('#photos').setInputFiles([image,secondPhoto,video]);
  const uploadCards=page.locator('#files .file-entry');
  const photoName='Marco’s picnic photo';
  const secondName='Another picnic photo';
  for(const [index,name,channel] of [[0,photoName,2],[1,secondName,0]]){
    const card=uploadCards.nth(index);
    const preview=card.locator('.upload-file-preview img');
    await preview.locator('..').scrollIntoViewIfNeeded();
    await preview.waitFor({state:'visible'});
    const pixel=await preview.evaluate(img=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=1;
      const context=canvas.getContext('2d');
      context.drawImage(img,0,0,1,1);
      return Array.from(context.getImageData(0,0,1,1).data);
    });
    assert.ok(pixel[channel]>200&&pixel[2-channel]<20);
    await card.getByRole('textbox',{name:'Photo name (optional)',exact:true}).fill(name);
  }
  await page.locator('#es').click();
  assert.equal(await uploadCards.nth(1).getByRole('textbox',{name:'Nombre de la foto (opcional)',exact:true}).inputValue(),secondName);
  await uploadCards.nth(1).getByRole('button',{name:'Quitar',exact:true}).click();
  await page.locator('#en').click();
  assert.equal(await uploadCards.first().getByRole('textbox',{name:'Photo name (optional)',exact:true}).inputValue(),photoName);
  console.log('PASS: multiple selected photos show distinct local previews, retain per-photo names and survive language changes and removal.');
  await page.getByRole('textbox',{name:'Photo name (optional)',exact:true}).fill(photoName);
  await page.locator('#es').click();
  assert.equal(await page.getByRole('textbox',{name:'Nombre de la foto (opcional)',exact:true}).inputValue(),photoName);
  await page.locator('#en').click();
  const photoContext=page.locator('#files .file-context').first();
  const publishedDetails=[
    ['When was this taken?','Date','Summer 1992'],
    ['Who is in this photo?','People','Marco & cousins'],
    ['Where was this taken?','Location','Half Moon Bay'],
    ['What was the occasion?','Occasion','Family picnic']
  ];
  for(const [field,,value] of publishedDetails)await photoContext.getByLabel(field,{exact:true}).fill(value);
  await photoContext.locator('textarea').fill('Marco at the picnic <3');
  const videoContext=page.locator('#files .file-context').nth(1);
  await videoContext.locator('summary').click();
  await videoContext.locator('textarea').fill('A little video from the picnic.');
  const originalGate=Promise.withResolvers();
  const previewGate=Promise.withResolvers();
  const originalRequests=new Set();
  let previewRequested=false;
  await page.route('**/api/part?*',async route=>{
    originalRequests.add(new URL(route.request().url()).searchParams.get('file'));
    if(originalRequests.size===2)originalGate.resolve();
    await originalGate.promise;
    await route.continue();
  });
  await page.route('**/api/public-rendition?*',async route=>{
    previewRequested=true;
    await previewGate.promise;
    await route.continue();
  });
  try{
    await page.locator('#submit').click();
    await page.locator('#thankYou').waitFor({state:'visible',timeout:20000});
    assert.equal(originalRequests.size,2);
    assert.match(await page.locator('#mediaPending').innerText(),/Your files are saved/);
    const archive=await parse(await request('/api/family',{headers:auth}));
    assert.ok(archive.submissions.some(row=>row.status==='submitted'&&row.files.some(file=>file.name==='memory.mp4')));
    await page.waitForFunction(()=>document.querySelector('#mediaPending')?.dataset.t==='preparingMedia');
  }finally{
    originalGate.resolve();
    previewGate.resolve();
  }
  const galleryTiles=()=>page.locator('#memories template[data-gallery-items]').evaluate(template=>
    Array.from(template.content.querySelectorAll('[data-view]'),tile=>({kind:tile.dataset.view,href:tile.getAttribute('href')})));
  await page.waitForFunction(()=>document.querySelector('#memories template[data-gallery-items]')?.content.querySelectorAll('[data-view]').length===2);
  assert.equal(previewRequested,true);
  await page.unroute('**/api/part?*');
  await page.unroute('**/api/public-rendition?*');
  await page.locator('#mediaPending').waitFor({state:'hidden'});
  assert.equal(await page.locator('#memories .gallery-preview:visible [data-view=video]').count(),0);
  assert.equal(await page.locator('#memories .gallery-preview:visible [data-view=image]').count(),1);
  await page.waitForFunction(()=>document.querySelector('#memories img')?.naturalWidth>0);
  const photoUrl=await page.locator('#memories [data-view=image]').getAttribute('href');
  const videoUrl=(await galleryTiles()).find(tile=>tile.kind==='video').href;
  const imageResponse=await request(photoUrl);
  assert.equal(imageResponse.headers.get('content-type'),'image/jpeg');
  assert.equal(imageResponse.headers.get('cache-control'),'private, no-cache');
  const etag=imageResponse.headers.get('etag');
  assert.ok(etag);
  assert.equal((await request(photoUrl,{headers:{'If-None-Match':etag}})).status,304);
  assert.notDeepEqual(Buffer.from(await imageResponse.arrayBuffer()),png());
  const posterResponse=await request(videoUrl+'?poster=1');
  assert.equal(posterResponse.status,200);
  assert.equal(posterResponse.headers.get('content-type'),'image/jpeg');
  assert.ok((await posterResponse.arrayBuffer()).byteLength<256*1024);
  const videoResponse=await request(videoUrl);
  assert.equal(videoResponse.headers.get('content-type'),'video/mp4');
  assert.ok(!Buffer.from(await videoResponse.arrayBuffer()).includes('PRIVATE ORIGINAL METADATA'));
  const range=await request(videoUrl,{headers:{Range:'bytes=0-19'}});
  assert.equal(range.status,206);
  assert.equal((await range.arrayBuffer()).byteLength,20);
  assert.equal(detailLoads.length,0,'The homepage grid must not request high-resolution photos');
  assert.ok(await page.locator('#memories .gallery-preview:visible img').evaluate(img=>Math.max(img.naturalWidth,img.naturalHeight)<=480));
  await page.locator('#memories [data-view=image]').click();
  await page.waitForFunction(()=>document.querySelector('.memorial-gallery-dialog[open] img')?.naturalWidth===1200);
  assert.deepEqual(detailLoads,[photoUrl]);
  await page.getByRole('button',{name:'Actual size',exact:true}).click();
  assert.equal(await page.locator('.gallery-viewer-stage.is-zoomed').count(),1);
  await page.getByRole('button',{name:'Fit photo',exact:true}).click();
  assert.equal(await page.locator('dialog[open] .viewer-caption').innerText(),'Marco at the picnic <3');
  assert.equal(await page.locator('dialog[open] .viewer-photo-title').innerText(),photoName);
  const contextViewer=page.locator('.memorial-gallery-dialog');
  const visibleDetails=()=>contextViewer.locator('.viewer-details :is(dt, dd)').allTextContents();
  assert.deepEqual(await visibleDetails(),publishedDetails.flatMap(([,label,value])=>[label,value]));
  await page.getByRole('button',{name:'Close'}).click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  console.log('PASS: photo and video display copies, decoded gallery image, lightbox and video range');

  const familyContext=await browser.newContext({...layout,httpCredentials:{username:'family',password}});
  const familyGallery=await familyContext.newPage();
  await familyGallery.goto(origin+'/family');
  await familyGallery.getByRole('button',{name:'Open '+photoName,exact:true}).click();
  await familyGallery.getByRole('button',{name:'Edit details',exact:true}).click();
  const familyName=familyGallery.getByRole('textbox',{name:'Photo name',exact:true});
  assert.equal(await familyName.inputValue(),photoName);
  await familyName.fill('Marco at the family picnic');
  await familyGallery.getByRole('textbox',{name:'Where was this taken?',exact:true}).fill('San Mateo County');
  await familyGallery.getByRole('textbox',{name:'What was the occasion?',exact:true}).fill('');
  const savedDetails=familyGallery.waitForResponse(response=>new URL(response.url()).pathname==='/api/family/details'&&response.request().method()==='POST');
  await familyGallery.getByRole('button',{name:'Save details',exact:true}).click();
  assert.ok((await savedDetails).ok());
  await page.goto(origin+'/?lang=en&fixture=photo-name');
  await page.locator('#memories').getByRole('link',{name:'Open photo · Marco at the family picnic',exact:true}).click();
  assert.equal(await page.locator('dialog[open] .viewer-photo-title').innerText(),'Marco at the family picnic');
  assert.deepEqual(await visibleDetails(),['Date','Summer 1992','People','Marco & cousins','Location','San Mateo County']);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  console.log('PASS: contributor photo name survives language changes, family can rename it, and the public photo shows the saved title');
  const editor=await familyContext.newPage();
  if(!mobile)await editor.setViewportSize({width:390,height:844});
  // The family editor must paint its signed-in thumbnails without native public image requests.
  await editor.route('**/memorial-media/marco-memories/**',route=>
    route.request().resourceType()==='image'?route.abort():route.continue());
  editor.on('pageerror',error=>failures.push('Memorial editor: '+error.message));
  await editor.goto(origin+'/family');
  await editor.getByRole('link',{name:'Homepage Memories',exact:true}).click();
  assert.equal(new URL(editor.url()).hash,'#homepage-memories');
  assert.equal(await editor.locator('#homepage-memories[open] > summary').innerText(),'Homepage Memories');
  await editor.getByText('Private draft ready.',{exact:true}).waitFor();
  await editor.getByText('Montage and playlist',{exact:true}).click();
  await editor.locator('#liveYoutube').fill('https://youtu.be/abcdefghijk');
  await editor.getByRole('button',{name:'Save montage'}).click();
  await editor.getByText('Homepage updated.',{exact:true}).waitFor();
  assert.equal((await parse(await curate())).youtube,'https://youtu.be/abcdefghijk');
  await page.goto(origin+'/?lang=en&fixture=montage');
  await checkLayout(['hero','montage','memory-section','stories','add-story','artwork','FOOTER']);
  assert.match(await page.locator('#montage iframe').getAttribute('src'),/youtube-nocookie\.com\/embed\/abcdefghijk/);

  await editor.locator('#homepage-memories[open]').waitFor();
  const photoId=photoUrl.split('/').pop(),videoId=videoUrl.split('/').pop();
  const photoRow=editor.locator('[data-item-id="'+photoId+'"]');
  const videoRow=editor.locator('[data-item-id="'+videoId+'"]');
  const controls=editor.locator('#selectedMemoryActions');
  const select=row=>row.getByRole('button',{name:/^Select memory/}).click();
  await photoRow.scrollIntoViewIfNeeded();
  await editor.waitForFunction(id=>document.querySelector('[data-item-id="'+id+'"] img')?.naturalWidth>0,photoId);
  assert.equal(await editor.locator('#homepageMemories button:visible').count(),2);
  assert.equal(await editor.locator('.homepage-grid-toolbar').evaluate(node=>getComputedStyle(node).position),'sticky');
  assert.ok(await editor.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await select(photoRow);
  await controls.getByRole('button',{name:'Pin',exact:true}).click();
  await controls.getByRole('button',{name:'Unpin',exact:true}).waitFor();
  await select(videoRow);
  await controls.getByRole('button',{name:'Pin',exact:true}).click();
  await controls.getByRole('button',{name:'Move earlier'}).click();
  await editor.waitForFunction(id=>document.querySelector('#homepageMemories .homepage-curation-card')?.dataset.itemId===id,videoId);
  const order=()=>editor.locator('#homepageMemories .homepage-curation-card').evaluateAll(cards=>cards.map(card=>card.dataset.itemId));
  assert.deepEqual(await order(),[videoId,photoId]);
  async function dragCard(source,target,first,touch=false){
    const handle=source.getByRole('button',{name:/^Drag to move/});
    await handle.scrollIntoViewIfNeeded();
    const from=await handle.boundingBox(),to=await target.locator('.public-tile').boundingBox();
    assert.ok(from&&to);
    const start={x:from.x+from.width/2,y:from.y+from.height/2};
    const end={x:to.x+to.width/2,y:to.y+to.height/2};
    if(touch){
      const cdp=await familyContext.newCDPSession(editor);
      await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
      for(let step=1;step<=8;step++){
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{
          x:start.x+(end.x-start.x)*step/8,y:start.y+(end.y-start.y)*step/8
        }]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
      await cdp.detach();
    }else{
      await editor.mouse.move(start.x,start.y);
      await editor.mouse.down();
      await editor.mouse.move(end.x,end.y,{steps:8});
      await editor.mouse.up();
    }
    await editor.waitForFunction(id=>document.querySelector('#homepageMemories .homepage-curation-card')?.dataset.itemId===id,first);
  }
  await controls.getByRole('button',{name:'Move',exact:true}).click();
  await select(photoRow);
  await editor.waitForFunction(id=>document.querySelector('#homepageMemories .homepage-curation-card')?.dataset.itemId===id,photoId);
  await page.goto(origin+'/?lang=en&fixture=tap-photos-first');
  assert.equal((await galleryTiles())[0].href,photoUrl);
  await dragCard(videoRow,photoRow,videoId,!mobile);
  await editor.getByRole('button',{name:'Homepage preview',exact:true}).click();
  assert.equal(await editor.locator('#homepageMemories .public-tile img').count(),1);
  assert.equal(await editor.locator('#homepageMemories .public-tile video').count(),0);
  await editor.getByRole('button',{name:'Arrange gallery',exact:true}).click();
  console.log('PASS: drag saves to the public gallery, pins stay grouped, and Homepage preview matches the photo grid');

  await page.goto(origin+'/?lang=en&fixture=update-1');
  assert.equal((await galleryTiles())[0].href,videoUrl);
  await select(photoRow);
  await controls.getByRole('button',{name:'Hide from homepage'}).click();
  await editor.getByRole('button',{name:'Off the homepage',exact:true}).click();
  await photoRow.getByRole('button',{name:'Restore to homepage'}).waitFor();
  for(const method of ['GET','HEAD']){
    for(const format of ['', '?view=thumb','?view=detail']){
      assert.equal((await request(photoUrl+format,{method,headers:{'If-None-Match':etag}})).status,404);
    }
  }
  await page.goto(origin+'/?lang=en&fixture=update-2');
  assert.equal((await galleryTiles()).length,1);
  assert.equal(await page.locator('#memories .gallery-preview:visible').count(),0);
  await photoRow.getByRole('button',{name:'Restore to homepage'}).click();
  await editor.locator('#homepageMemories .homepage-curation-card[data-item-id="'+photoId+'"]').waitFor();
  await page.goto(origin+'/?lang=en&fixture=update-3');
  assert.equal((await galleryTiles()).length,2);
  assert.equal(await page.locator('#memories .gallery-preview:visible [data-view=video]').count(),0);
  assert.equal((await galleryTiles())[0].href,videoUrl);
  const fileId=photoUrl.split('/').pop();
  assert.equal((await request('/api/family/media/'+fileId)).status,401);
  assert.deepEqual(Buffer.from(await (await request('/api/family/media/'+fileId,{headers:auth})).arrayBuffer()),png());
  await curate({album:memoryAlbum,id:videoId,action:'hide'}).then(parse);
  assert.equal((await request(videoUrl+'?poster=1')).status,404);
  await curate({album:memoryAlbum,id:videoId,action:'restore'}).then(parse);
  assert.equal((await request(videoUrl+'?poster=1')).status,200);
  console.log('PASS: montage position, family pin order, hide, direct URL revocation and restoration');

  const privateSession=await parse(await family('import',{name:'Family-only fixture',files:[{name:'painting.png',size:png().length,type:'image/png'}]}));
  const painting=privateSession.files[0].id;
  const token={Authorization:'Bearer '+privateSession.token};
  await parse(await request('/api/part?part=1&file='+painting,{method:'PUT',headers:token,body:png()}));
  await parse(await request('/api/complete-file?file='+painting,{method:'POST',headers:token}));
  await parse(await request('/api/finish',{method:'POST',headers:{...token,'Content-Type':'application/json'},body:JSON.stringify({id:privateSession.id})}));
  await parse(await family('albums',{action:'add',album_id:'marco-art',file_id:painting}));
  await page.goto(origin+'/?lang=en&fixture=update-4');
  assert.equal(await page.locator('#artwork').count(),0);
  assert.equal((await request('/memorial-media/'+memoryAlbum+'/'+painting)).status,404);
  await editor.reload();
  await editor.getByText("Marco's Art",{exact:true}).click();
  editor.once('dialog',dialog=>dialog.accept('Synthetic family approval'));
  await editor.locator('#homepageArt').getByRole('button',{name:'Show on homepage'}).click();
  await editor.getByRole('button',{name:'Confirm photo'}).click();
  await editor.locator('#homepageArt').getByText('On the homepage',{exact:true}).waitFor();
  await page.goto(origin+'/?lang=en&fixture=artwork');
  await page.locator('#artwork .gallery-preview img').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#artwork .gallery-preview img')?.naturalWidth>0);
  assert.equal((await galleryTiles()).length,2);
  assert.equal(await page.locator('#memories .gallery-preview:visible [data-view=video]').count(),0);

  let settings=await parse(await curate());
  await parse(await curate({action:'music',expected_live:settings.live,music:[{label:'Marco’s playlist',url:'https://open.spotify.com/playlist/0123456789abcdefghijkl'}]}));
  await page.goto(origin+'/?lang=en&fixture=update-5');
  await checkLayout(['hero','montage','memory-section','stories','add-story','artwork','playlist','FOOTER']);
  assert.match(await page.locator('#playlist iframe').getAttribute('src'),/^https:\/\/open\.spotify\.com\/embed\/playlist\//);
  settings=await parse(await curate());
  await parse(await curate({action:'music',expected_live:settings.live,music:[
    {label:'Marco’s playlist',url:'https://open.spotify.com/playlist/0123456789abcdefghijkl'},
    {label:'YouTube Music playlist',url:'https://music.youtube.com/playlist?list=PLcQi3aqJ2TIdRGigCJ4oHZa8fngxbQ0C-',credit:'Made by Marco · Shared by James Long'}
  ]}));
  await page.goto(origin+'/?lang=en&fixture=update-6');
  const playlists=page.locator('#playlist details');
  const youtubePlaylist=playlists.nth(1);
  const playlistPlayer=youtubePlaylist.locator('iframe');
  assert.ok(await playlists.first().evaluate(panel=>panel.open));
  assert.ok(!(await youtubePlaylist.evaluate(panel=>panel.open)));
  assert.ok(!(await playlistPlayer.isVisible()));
  assert.equal(await youtubePlaylist.locator('.playlist-name').textContent(),'YouTube Music playlist');
  assert.equal(await youtubePlaylist.locator('.playlist-credit').textContent(),'Made by Marco · Shared by James Long');
  await youtubePlaylist.locator('summary').click();
  assert.ok(await youtubePlaylist.evaluate(panel=>panel.open));
  assert.ok(await playlistPlayer.isVisible());
  assert.match(await playlistPlayer.getAttribute('src'),/youtube-nocookie\.com\/embed\/videoseries\?list=PLcQi3aqJ2TIdRGigCJ4oHZa8fngxbQ0C-/);
  assert.equal(await playlistPlayer.getAttribute('referrerpolicy'),'strict-origin');
  const tracks=page.getByRole('list',{name:'Playlist tracks'});
  const links=tracks.getByRole('link');
  assert.equal(await links.count(),45);
  assert.ok(await tracks.evaluate(list=>list.scrollHeight>list.clientHeight));
  assert.ok(!(await playlistPlayer.getAttribute('src')).includes('autoplay=1'));
  await links.nth(1).click();
  assert.equal(new URL(page.url()).origin,origin);
  const selectedTrack=new URL(await playlistPlayer.getAttribute('src'));
  assert.equal(selectedTrack.pathname,'/embed/3u2jaju71IQ');
  assert.equal(selectedTrack.searchParams.get('list'),'PLcQi3aqJ2TIdRGigCJ4oHZa8fngxbQ0C-');
  assert.equal(selectedTrack.searchParams.get('autoplay'),'1');
  await links.last().scrollIntoViewIfNeeded();
  assert.ok(await tracks.evaluate(list=>list.scrollTop>0));
  assert.equal(await page.getByRole('link',{name:'Open in YouTube Music',exact:true}).count(),1);
  await youtubePlaylist.locator('summary').click();
  assert.ok(!(await playlistPlayer.isVisible()));
  await page.locator('#contribute > summary').click();
  await page.locator('#photos').setInputFiles(Array.from({length:16},(_,i)=>({
    name:'more-memory-'+i+'.png',mimeType:'image/png',buffer:png()
  })));
  await page.locator('#submit').click();
  await page.locator('#thankYou').waitFor({state:'visible',timeout:90000});
  const preview=page.locator('#memories .gallery-preview:visible');
  await preview.locator('[data-view]').nth(mobile?11:15).waitFor({state:'visible'});
  assert.equal(await preview.locator('[data-view=image]').count(),mobile?12:16);
  const photoLinks=await preview.locator('a').evaluateAll(items=>items.map(item=>item.getAttribute('href')));
  assert.equal(new Set(photoLinks).size,photoLinks.length);
  assert.equal(photoLinks[0],photoUrl);
  assert.equal(await preview.locator('[data-view=video]').count(),0);
  assert.deepEqual((await galleryTiles()).slice(0,2).map(tile=>tile.href),[videoUrl,photoUrl]);

  const seeAll=page.locator('#memories').getByRole('button',{name:'See all',exact:true});
  await page.locator('.public-gallery-dialog').evaluate(dialog=>{dialog.style.maxHeight='190px';});
  const beforeGallery=detailLoads.length;
  await seeAll.click();
  const gallery=page.locator('.public-gallery-dialog[open]');
  assert.equal(await gallery.locator('[data-view]:visible').count(),18);
  await gallery.getByRole('button',{name:'Photos',exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('.public-gallery-dialog [data-view=image] img')]
    .slice(0,3).every(img=>img.naturalWidth>0));
  assert.equal(await gallery.locator('video').count(),0);
  const laterPhoto=gallery.locator('[data-view=image] img').last();
  const outsideViewport=await laterPhoto.evaluate(img=>img.getBoundingClientRect().top>
    img.closest('dialog').getBoundingClientRect().bottom+48);
  assert.equal(outsideViewport,true);
  assert.equal(await laterPhoto.getAttribute('src'),null);
  await laterPhoto.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>[...document.querySelectorAll('.public-gallery-dialog [data-view=image] img')].at(-1)?.naturalWidth>0);
  await gallery.evaluate(dialog=>{dialog.style.maxHeight='';dialog.scrollTop=0;});
  assert.equal(await gallery.locator('[data-view=image]:visible').count(),17);
  assert.equal(await gallery.locator('[data-view=video]:visible').count(),0);
  assert.equal(detailLoads.length,beforeGallery);
  const photos=gallery.locator('[data-view=image]:visible');
  const openingPhoto=await photos.first().getAttribute('href');
  const nextPhoto=await photos.nth(1).getAttribute('href');
  await photos.first().click();
  await page.waitForFunction(()=>document.querySelector('.memorial-gallery-dialog[open] img')?.naturalWidth===1200);
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.memorial-gallery-dialog[open] img')?.naturalWidth===1200);
  await page.getByRole('button',{name:'Previous',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.memorial-gallery-dialog[open] img')?.naturalWidth===1200);
  assert.deepEqual(detailLoads.slice(beforeGallery),[openingPhoto,nextPhoto,openingPhoto]);
  await page.getByRole('button',{name:'Back to gallery',exact:true}).click();
  await gallery.getByRole('button',{name:'Videos',exact:true}).click();
  assert.equal(await gallery.locator('[data-view]:visible').count(),1);
  const videoTile=gallery.locator('[data-view=video]:visible');
  await page.waitForFunction(()=>document.querySelector('.public-gallery-dialog [data-view=video]:not([hidden]) img')?.naturalWidth>0);
  assert.equal(await videoTile.locator('video').count(),0);
  await videoTile.click();
  const viewer=page.locator('.memorial-gallery-dialog[open]');
  await viewer.locator('video').waitFor({state:'visible'});
  assert.equal(await viewer.locator('.viewer-caption').innerText(),'A little video from the picnic.');
  assert.equal(await viewer.getByRole('button',{name:'Next',exact:true}).isDisabled(),true);
  await viewer.getByRole('button',{name:'Back to gallery',exact:true}).click();
  await gallery.getByRole('button',{name:'Videos',exact:true}).waitFor();
  assert.equal(await gallery.getByRole('button',{name:'Videos',exact:true}).getAttribute('aria-pressed'),'true');
  await gallery.getByRole('button',{name:'All',exact:true}).click();
  assert.equal(await gallery.locator('[data-view]:visible').count(),18);
  await gallery.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  await page.waitForFunction(()=>document.activeElement?.matches('#memories [data-open-gallery]'));
  await page.locator('#es').click();
  await page.locator('#memories').getByRole('button',{name:'Ver todo',exact:true}).click();
  await gallery.getByRole('button',{name:'Fotos',exact:true}).waitFor();
  await gallery.getByRole('link',{name:'Abrir foto · Marco at the family picnic',exact:true}).click();
  assert.deepEqual(await visibleDetails(),['Fecha','Summer 1992','Personas','Marco & cousins','Lugar','San Mateo County']);
  const adjacent=contextViewer.getByRole('button',{name:'Anterior',exact:true});
  assert.equal(await adjacent.isDisabled(),false);
  await adjacent.click();
  assert.equal(await contextViewer.locator('.viewer-details').isHidden(),true);
  assert.deepEqual(await visibleDetails(),[]);
  await contextViewer.getByRole('button',{name:'Siguiente',exact:true}).click();
  assert.deepEqual(await visibleDetails(),['Fecha','Summer 1992','Personas','Marco & cousins','Lugar','San Mateo County']);
  await contextViewer.getByRole('button',{name:'Volver a la galería',exact:true}).click();
  await gallery.getByRole('button',{name:'Cerrar',exact:true}).click();
  console.log('PASS: responsive gallery limits, See all window, Photos and Videos filters, captions and return focus');
  const visibleOrder=async()=>(await galleryTiles()).map(tile=>tile.href.split('/').pop());
  const beforeNewFamilyUpload=await visibleOrder();
  const importer=await familyContext.newPage();
  importer.on('pageerror',error=>failures.push('Family upload: '+error.message));
  for(const path of ['/family/add','/family-import.html','/family/upload-folders','/api/family/upload-config']){
    assert.equal((await request(path)).status,401);
  }
  assert.equal(await familyGallery.locator('a.family-add').getAttribute('href'),'/family/add');
  const folderLink=familyGallery.locator('details.archive-downloads a[href="/family/upload-folders"]');
  assert.equal(await folderLink.count(),1);
  const folder=await request('/family/upload-folders',{headers:auth});
  assert.equal(folder.status,200);
  assert.match(await folder.text(),/id="importForm"/);
  await importer.goto(origin+'/family-import.html?lang=en');
  assert.equal(new URL(importer.url()).pathname,'/family/add');
  assert.equal(new URL(importer.url()).search,'?lang=en');
  assert.equal(await importer.locator('#importForm, #folder').count(),0);
  assert.ok(!(await importer.locator('body').innerText()).includes('a name for this collection'));
  assert.equal(await importer.locator('#photos').getAttribute('multiple'),'');
  const saveButton=importer.locator('#submit');
  try{
    await importer.waitForFunction(()=>!document.getElementById('submit')?.disabled,{},{timeout:10000});
    await importer.locator('#es').click();
    await importer.waitForFunction(()=>document.documentElement.lang==='es');
    assert.equal(await saveButton.textContent(),'Guardar recuerdos');
    await importer.locator('#en').click();
    await importer.waitForFunction(()=>document.documentElement.lang==='en');
  }catch(error){
    throw Error('Family upload setup: '+JSON.stringify(await importer.evaluate(()=>({
      lang:document.documentElement.lang,open:document.getElementById('contribute')?.open,
      submit:document.getElementById('submit')?.textContent,status:document.getElementById('status')?.textContent,
      verification:document.getElementById('verificationNotice')?.textContent
    })))+'; browser errors: '+failures.join(', '),{cause:error});
  }
  const familyFiles=['default-public.png','deselected-private.png',
    ...Array.from({length:10},(_,i)=>'extra-family-'+i+'.png')];
  await importer.locator('#photos').setInputFiles(familyFiles.map(name=>({
    name,mimeType:'image/png',buffer:png()
  })));
  const shareOptions=importer.getByRole('checkbox',{name:'Show on the homepage',exact:true});
  assert.equal(await shareOptions.first().isChecked(),true);
  assert.equal(await shareOptions.last().isChecked(),true);
  for(const checkbox of (await shareOptions.all()).slice(1))await checkbox.uncheck();
  await importer.getByRole('textbox',{name:'Photo name (optional)',exact:true}).first().fill('Family picnic');
  await importer.getByRole('textbox',{name:'Uploaded by (optional)',exact:true}).fill('Family test uploader');
  let partFailures=0,interruptedFile;
  await importer.route('**/api/part?*', async route=>{
    const file=new URL(route.request().url()).searchParams.get('file');
    interruptedFile??=file;
    if(file===interruptedFile&&partFailures++<3)await route.abort('failed');
    else await route.continue();
  });
  await importer.locator('#submit').click();
  await importer.getByRole('button',{name:'Try again',exact:true}).click();
  await importer.getByText('Your memories are saved.',{exact:true}).waitFor();
  await importer.unroute('**/api/part?*');
  await importer.locator('#mediaPending').waitFor({state:'hidden'});
  const imports=(await parse(await curate())).items;
  const publicPhoto=imports.find(item=>item.name==='default-public.png');
  const privatePhoto=imports.find(item=>item.name==='deselected-private.png');
  assert.ok(publicPhoto?.eligible&&publicPhoto?.ready);
  assert.equal(publicPhoto.display_name,'Family picnic');
  assert.equal(imports.filter(item=>item.name==='default-public.png').length,1);
  assert.ok(privatePhoto&&!privatePhoto.eligible);
  const {submissions}=await parse(await request('/api/family',{headers:auth}));
  const familySubmission=submissions.find(submission=>submission.files.some(file=>file.id===publicPhoto.id));
  assert.equal(familySubmission?.name,'Family test uploader');
  assert.equal(familySubmission?.files.length,12);
  const display=id=>'/memorial-media/'+memoryAlbum+'/'+id;
  const displayResponse=await request(display(publicPhoto.id));
  assert.equal(displayResponse.status,200);
  assert.equal((await request(display(privatePhoto.id))).status,404);
  const familyMedia='/api/family/media/'+publicPhoto.id;
  const thumbnail=familyMedia+'?preview=1&only=1&thumbnail=1';
  assert.equal((await request(thumbnail)).status,401);
  const signedInThumbnail=await request(thumbnail,{headers:auth});
  assert.equal(signedInThumbnail.status,200);
  assert.deepEqual(Buffer.from(await signedInThumbnail.arrayBuffer()),Buffer.from(await displayResponse.arrayBuffer()));
  const archiveAfterUpload=await familyContext.newPage();
  let archiveOriginalRequests=0;
  await archiveAfterUpload.route('**'+familyMedia,route=>{
    archiveOriginalRequests++;
    return route.abort('failed');
  });
  let failedListings=0;
  await archiveAfterUpload.route('**/api/family?*',async route=>{
    if(failedListings++<2)return route.fulfill({status:503,body:'Archive temporarily unavailable'});
    return route.continue();
  });
  await archiveAfterUpload.goto(origin+'/family?lang=en');
  const retryArchive=archiveAfterUpload.getByRole('button',{name:'Try again',exact:true});
  await retryArchive.waitFor({state:'visible'});
  assert.equal(failedListings,2);
  await retryArchive.click();
  const uploadedTile=archiveAfterUpload.locator('[data-memory-id="'+publicPhoto.id+'"]');
  await uploadedTile.scrollIntoViewIfNeeded();
  await archiveAfterUpload.waitForFunction(id=>{
    const img=document.querySelector('[data-memory-id="'+id+'"] img');
    return img&&!img.hidden&&img.naturalWidth>0;
  },publicPhoto.id);
  assert.equal(archiveOriginalRequests,0);
  await archiveAfterUpload.close();
  await page.goto(origin+'/?lang=en&fixture=family-import');
  assert.ok((await galleryTiles()).some(tile=>tile.href===display(publicPhoto.id)));
  assert.ok(!(await galleryTiles()).some(tile=>tile.href===display(privatePhoto.id)));
  assert.ok(!(await page.content()).includes('Family test uploader'));
  assert.deepEqual((await visibleOrder()).filter(id=>id!==publicPhoto.id),beforeNewFamilyUpload);
  const reordered=[...beforeNewFamilyUpload.slice(0,2),...beforeNewFamilyUpload.slice(2).reverse()];
  await parse(await curate({action:'arrange',expected:beforeNewFamilyUpload,items:reordered}));
  await page.goto(origin+'/?lang=en&fixture=upload-during-arrangement');
  assert.deepEqual(await visibleOrder(),[...reordered,publicPhoto.id]);
  await importer.getByRole('button',{name:'Add another memory',exact:true}).click();
  await importer.locator('#photos').setInputFiles({name:'family-original-only.png',mimeType:'image/png',buffer:png()});
  await importer.route('**/api/public-rendition?*',route=>route.abort('failed'));
  await importer.getByRole('button',{name:'Save memories',exact:true}).click();
  await importer.getByText('Your memories are saved.',{exact:true}).waitFor();
  await importer.getByText(/Some photos or videos still need a display copy/).waitFor();
  const savedOriginal=(await parse(await curate())).items.find(item=>item.name==='family-original-only.png');
  assert.ok(savedOriginal?.eligible&&!savedOriginal.ready);
  const original=await request('/api/family/media/'+savedOriginal.id,{headers:auth});
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),png());
  console.log('PASS: shared family form, multipart retry, public defaults, private selection, and original preservation on display failure');
  assert.deepEqual(failures,[]);
  console.log('PASS: private artwork stays off the homepage until authorized, playlist embeds and fallback links');
}finally{
  await browser?.close();
  await stop();
}
