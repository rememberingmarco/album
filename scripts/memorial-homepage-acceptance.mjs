import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium,devices,webkit} from 'playwright';
import {startIsolatedPortal} from './isolated-portal.mjs';

const mobile=process.argv.includes('--webkit');
const {origin,temp,password,auth,stop}=await startIsolatedPortal(8789);
const image=join(temp,'memory.png'),video=join(temp,'memory.mp4');
const memoryAlbum='marco-memories';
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
  execFileSync('ffmpeg',['-y','-f','lavfi','-i','color=c=blue:s=160x120:d=1','-frames:v','1','-threads','1',image],{stdio:'ignore'});
  execFileSync('ffmpeg',['-y','-f','lavfi','-i','testsrc=size=160x120:rate=15','-t','1','-c:v','libx264','-pix_fmt','yuv420p',
    '-metadata','comment=PRIVATE ORIGINAL METADATA',video],{stdio:'ignore'});
  browser=mobile?await webkit.launch():await chromium.launch(process.env.MARCO_QA_CHROMIUM_BIN?
    {executablePath:process.env.MARCO_QA_CHROMIUM_BIN,args:['--no-zygote','--single-process']}:{});
  const layout=mobile?devices['iPhone 15']:{viewport:{width:1280,height:900}};
  const publicContext=await browser.newContext(layout);
  const page=await publicContext.newPage();
  const failures=[];
  page.on('pageerror',error=>failures.push(error.message));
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
    assert.equal(await page.locator('main > details[open]').count(),0);
    assert.equal(await page.locator('input[type=checkbox]').count(),0);
    assert.equal(await page.locator('a[href^="mailto:"]').count(),1);
    assert.equal(await page.locator('footer a').getAttribute('href'),'mailto:Marcoarango1986@gmail.com');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  };
  await checkLayout(['hero','contribute','add-story','FOOTER']);
  console.log('PASS: empty homepage, language, legacy link, collapsed forms and footer');

  await page.locator('#add-story > summary').click();
  await page.locator('#story').fill('A synthetic memory <with markup>');
  await page.locator('#storyName').fill('A test visitor');
  await page.locator('#storyForm button').click();
  await page.locator('#stories').getByText('A synthetic memory <with markup>',{exact:true}).waitFor();
  assert.deepEqual(await sectionOrder(),['hero','contribute','stories','add-story','FOOTER']);
  await page.locator('#add-story > summary').click();
  console.log('PASS: first public story renders above its form without reloading');

  await page.locator('#contribute > summary').click();
  await page.locator('#photos').setInputFiles([image,video]);
  await page.locator('#submit').click();
  await page.locator('#thankYou').waitFor({state:'visible',timeout:90000});
  assert.equal(await page.locator('#mediaPending').isVisible(),false);
  await page.waitForFunction(()=>document.querySelectorAll('#memories [data-view]').length===2);
  await page.waitForFunction(()=>document.querySelector('#memories img')?.naturalWidth>0);
  const photoUrl=await page.locator('#memories [data-view=image]').getAttribute('href');
  const videoUrl=await page.locator('#memories [data-view=video]').getAttribute('href');
  const imageResponse=await request(photoUrl);
  assert.equal(imageResponse.headers.get('content-type'),'image/jpeg');
  assert.notDeepEqual(Buffer.from(await imageResponse.arrayBuffer()),png());
  const videoResponse=await request(videoUrl);
  assert.equal(videoResponse.headers.get('content-type'),'video/mp4');
  assert.ok(!Buffer.from(await videoResponse.arrayBuffer()).includes('PRIVATE ORIGINAL METADATA'));
  const range=await request(videoUrl,{headers:{Range:'bytes=0-19'}});
  assert.equal(range.status,206);
  assert.equal((await range.arrayBuffer()).byteLength,20);
  await page.locator('#memories [data-view=image]').click();
  await page.locator('dialog[open] img').waitFor({state:'visible'});
  await page.getByRole('button',{name:'Close'}).click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  console.log('PASS: photo and video display copies, decoded gallery image, lightbox and video range');

  const familyContext=await browser.newContext({...layout,httpCredentials:{username:'family',password}});
  const editor=await familyContext.newPage();
  editor.on('pageerror',error=>failures.push(error.message));
  await editor.goto(origin+'/family-memorial.html');
  await editor.getByText('Montage and playlist',{exact:true}).click();
  await editor.locator('#liveYoutube').fill('https://youtu.be/abcdefghijk');
  await editor.getByRole('button',{name:'Save montage'}).click();
  await editor.getByText('Homepage updated.',{exact:true}).waitFor();
  await page.reload();
  await checkLayout(['hero','montage','memories','contribute','stories','add-story','FOOTER']);
  assert.match(await page.locator('#montage iframe').getAttribute('src'),/youtube-nocookie\.com\/embed\/abcdefghijk/);

  await editor.getByText('Memories on the homepage',{exact:true}).click();
  const photoRow=editor.locator('#homepageMemories .homepage-curation-row').filter({hasText:'memory.png'});
  const videoRow=editor.locator('#homepageMemories .homepage-curation-row').filter({hasText:'memory.mp4'});
  await photoRow.getByRole('button',{name:'Pin',exact:true}).click();
  await photoRow.getByRole('button',{name:'Unpin',exact:true}).waitFor();
  await videoRow.getByRole('button',{name:'Pin',exact:true}).click();
  await videoRow.getByRole('button',{name:'Move earlier'}).click();
  await videoRow.getByRole('button',{name:'Move later'}).waitFor();
  await page.reload();
  assert.equal(await page.locator('#memories [data-view]').first().getAttribute('href'),videoUrl);
  await photoRow.getByRole('button',{name:'Hide from homepage'}).click();
  await photoRow.getByRole('button',{name:'Restore to homepage'}).waitFor();
  for(const method of ['GET','HEAD'])assert.equal((await request(photoUrl,{method})).status,404);
  await page.reload();
  assert.equal(await page.locator('#memories [data-view]').count(),1);
  await photoRow.getByRole('button',{name:'Restore to homepage'}).click();
  await photoRow.getByRole('button',{name:'Hide from homepage'}).waitFor();
  await page.reload();
  assert.equal(await page.locator('#memories [data-view]').count(),2);
  assert.equal(await page.locator('#memories [data-view]').first().getAttribute('href'),videoUrl);
  const fileId=photoUrl.split('/').pop();
  assert.equal((await request('/api/family/media/'+fileId)).status,401);
  assert.deepEqual(Buffer.from(await (await request('/api/family/media/'+fileId,{headers:auth})).arrayBuffer()),png());
  console.log('PASS: montage position, family pin order, hide, direct URL revocation and restoration');

  const privateSession=await parse(await family('import',{name:'Family-only fixture',files:[{name:'painting.png',size:png().length,type:'image/png'}]}));
  const painting=privateSession.files[0].id;
  const token={Authorization:'Bearer '+privateSession.token};
  await parse(await request('/api/part?part=1&file='+painting,{method:'PUT',headers:token,body:png()}));
  await parse(await request('/api/complete-file?file='+painting,{method:'POST',headers:token}));
  await parse(await request('/api/finish',{method:'POST',headers:{...token,'Content-Type':'application/json'},body:JSON.stringify({id:privateSession.id})}));
  await parse(await family('albums',{action:'add',album_id:'marco-art',file_id:painting}));
  await page.reload();
  assert.equal(await page.locator('#artwork').count(),0);
  assert.equal((await request('/memorial-media/'+memoryAlbum+'/'+painting)).status,404);
  await editor.reload();
  await editor.getByText("Marco's Art",{exact:true}).click();
  editor.once('dialog',dialog=>dialog.accept('Synthetic family approval'));
  await editor.locator('#homepageArt').getByRole('button',{name:'Show on homepage'}).click();
  await editor.getByRole('button',{name:'Confirm photo'}).click();
  await editor.locator('#homepageArt').getByText('On the homepage',{exact:true}).waitFor();
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#artwork img')?.naturalWidth>0);
  assert.equal(await page.locator('#memories [data-view]').count(),2);

  let settings=await parse(await curate());
  await parse(await curate({action:'music',expected_live:settings.live,music:[{label:'Marco’s playlist',url:'https://open.spotify.com/playlist/0123456789abcdefghijkl'}]}));
  await page.reload();
  await checkLayout(['hero','montage','memories','contribute','stories','add-story','artwork','playlist','FOOTER']);
  assert.match(await page.locator('#playlist iframe').getAttribute('src'),/^https:\/\/open\.spotify\.com\/embed\/playlist\//);
  settings=await parse(await curate());
  await parse(await curate({action:'music',expected_live:settings.live,music:[{label:'YouTube playlist',url:'https://www.youtube.com/playlist?list=PL1234567890'}]}));
  await page.reload();
  assert.match(await page.locator('#playlist iframe').getAttribute('src'),/youtube-nocookie\.com\/embed\/videoseries\?list=PL1234567890/);
  assert.equal(await page.locator('#playlist a').count(),1);
  assert.deepEqual(failures,[]);
  console.log('PASS: private artwork stays off the homepage until authorized, playlist embeds and fallback links');
}finally{
  await browser?.close();
  await stop();
}
