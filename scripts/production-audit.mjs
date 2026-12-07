import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

const origin='https://marcoforever.com';
async function fetchRetry(url,options={}){
  const method=options.method||'GET',attempts=['GET','HEAD'].includes(method)?3:1;
  let failure;
  for(let attempt=0;attempt<attempts;attempt++){
    try{return await fetch(url,{cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(15000),...options});}
    catch(error){failure=error;if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));}
  }
  throw new Error(`${method} ${url} failed after ${attempts} attempt(s): ${failure}`);
}
const request=(path,options={})=>fetchRetry(origin+path,options);
const securityHeaders=['content-security-policy','permissions-policy','referrer-policy','x-content-type-options','x-frame-options','x-robots-tag'];
function assertSecurity(response,label){
  for(const name of securityHeaders)assert.ok(response.headers.get(name),`${label} missing ${name}`);
  assert.match(response.headers.get('x-content-type-options')||'',/nosniff/i);
  assert.match(response.headers.get('x-frame-options')||'',/deny/i);
  assert.match(response.headers.get('cache-control')||'',/no-store/i);
}

const [home,contribute,app,style,configResponse]=await Promise.all([
  request('/'),request('/contribute',{redirect:'manual'}),request('/app.js'),request('/style.css'),request('/api/config')
]);
assert.equal(home.status,200,'public homepage');
assert.equal(contribute.status,302,'contribution redirect');
assert.equal(contribute.headers.get('location'),'/#contribute');
assertSecurity(home,'homepage');
assert.equal(home.headers.get('content-type')?.split(';')[0],'text/html');
const html=await home.text();
for(const value of ['Marco Arango','Share photos &amp; videos','Share a voice recording','Add a story','mailto:Marcoarango1986@gmail.com'])
  assert.ok(html.includes(value),`public page missing ${value}`);
assert.match(html,/<details class="contribution" id="contribute"><summary/);
assert.match(html,/<details class="contribution" id="add-story"><summary/);
assert.doesNotMatch(html,/id="consent"|Nothing you submit is displayed publicly/);
assert.equal(app.status,200);assert.equal(style.status,200);
const appJs=await app.text(),css=await style.text();
assert.match(appJs,/Ayúdanos a juntar esos recuerdos/,'approved Spanish contribution copy');
assert.ok(!appJs.includes('Ayúdanos a reunir esos recuerdos'));
assert.match(css,/\.portrait img\{position:absolute;max-width:none/,'preserved circular portrait crop');

const preview=await request('/marco-preview.jpg');
assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type')?.split(';')[0],'image/jpeg');
const published=Buffer.from(await preview.arrayBuffer());
const approved=await readFile(new URL('../public/marco-preview.jpg',import.meta.url));
assert.deepEqual(published,approved,'the approved public image must remain byte-for-byte unchanged');
const head=await request('/marco-preview.jpg',{method:'HEAD'});
assert.equal(head.status,200);
assert.equal(head.headers.get('content-type'),preview.headers.get('content-type'));

const config=await configResponse.json();
assert.equal(configResponse.status,200);assert.equal(config.enabled,true);
assert.equal(config.storageBudgetBytes,250_000_000_000);
assert.equal(config.maxFile,config.storageBudgetBytes);assert.equal(config.maxTotal,config.storageBudgetBytes);
assert.equal(config.verification,'first-party');assert.equal(config.mediaContext,true);assert.equal(config.peopleContext,true);
for(const key of Object.keys(config))assert.doesNotMatch(key,/password|secret|token|credential/i,`private config key exposed: ${key}`);

const privateRoutes=[
  '/family','/family/','/family.html','/family.js','/family-dates.js','/family-search.js',
  '/family-photo-previews.js','/family-ocr.js','/family-transcription.js','/audio-chunks.js',
  '/family-similarity.js','/family-photo-editor.js','/family-photo-editor.html','/family-import.html','/family/add','/family/upload-folders',
  '/family-import.js','/vendor/filerobot-image-editor.min.js','/family-memorial.html','/family-memorial.js',
  '/api/family','/api/family/albums','/api/family/details','/api/family/people','/api/family/locations','/family-location-suggestions.js','/api/family/index-status',
  '/api/family/semantic-search','/api/family/photo-date','/api/family/storage','/api/family/delete',
  '/api/family/duplicates','/api/family/similarity','/api/family/photo-edit','/api/family/photo-versions',
  '/api/family/photo-preview','/api/family/photo-text','/api/family/transcript','/api/family/import',
  '/api/family/import-organize','/api/family/memorial','/api/family/memorial-photos',
  '/api/family/memorial-permission','/api/family/memorial-display-asset','/api/family/memorial-publish',
  '/api/family/montage','/api/family/montage-permission','/api/family/montage-export',
  '/api/family/album-export','/api/family/export?scope=all','/api/family/export?scope=tribute',
  '/api/family/media/synthetic-id','/api/family/media/synthetic-id?preview=1'
];
for(const path of privateRoutes){
  const response=await request(path);
  assert.equal(response.status,401,`anonymous private route ${path}`);
  assertSecurity(response,`private route ${path}`);
  assert.match(response.headers.get('www-authenticate')||'',/Basic/i);
}
for(const path of ['/api/family/semantic-search','/api/family/photo-date','/api/family/memorial-publish','/api/family/delete']){
  const response=await request(path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});
  assert.equal(response.status,401,`anonymous private POST ${path}`);
}
const crossOrigin=await request('/api/family',{headers:{Origin:'https://example.invalid'}});
assert.equal(crossOrigin.status,401,'private routes reject anonymous cross-origin requests');
const invalidAdmission=await request('/api/start',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});
assert.equal(invalidAdmission.status,400,'invalid contribution requests are rejected without creating a submission');
const deniedTicket=await request('/api/ticket',{method:'POST',headers:{Origin:'https://example.invalid','Content-Type':'application/json'},body:'{}'});
assert.equal(deniedTicket.status,403,'cross-origin admission requests are rejected');
const missing=await request('/memorial-photo/synthetic-audit-id');
assert.equal(missing.status,404,'unknown or unpublished memorial photos remain private');
const http=execFileSync('curl',['-sS','--max-time','15','--output','/dev/null','--write-out','%{http_code}\n%{redirect_url}','http://marcoforever.com/'],{encoding:'utf8'}).split('\n');
assert.equal(http[0],'308','HTTP is redirected before serving the collection');
assert.equal(new URL(http[1]).protocol,'https:');

console.log(`PASS: production public pages, bilingual copy, approved banner (${published.length} bytes), security headers, configured capacity, anonymous private-route denial (${privateRoutes.length} routes), cross-origin rejection, and no-write contribution boundary.`);
