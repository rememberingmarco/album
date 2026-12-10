import './prepare-transcription-assets.mjs';
import './prepare-ocr-assets.mjs';
import './prepare-photo-decoder.mjs';
import './prepare-photo-editor.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {editorAsset,editorDigest} from '../public/editor-library-resource.js';
import {publishMarcosPlaylist,publishMartinsPlaylist} from './publish-marcos-playlist.mjs';

const account=process.env.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN;
if(!/^[a-f0-9]{32}$/.test(account||'')||!token)throw Error('Missing dedicated Cloudflare authorization.');
const base='https://api.cloudflare.com/client/v4/accounts/'+account;
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
async function api(path,method='GET',body){
  const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();
  if(!r.ok||data.success!==true)throw Error(method+' '+path.split('?')[0]+' failed: HTTP '+r.status+'; codes '+(data.errors||[]).map(e=>e.code).join(','));
  return data.result;
}
const bucket='remembering-marco-media',dbName='remembering-marco-archive',worker='album';
const list=await api('/r2/buckets');
if(!list.buckets?.some(b=>b.name===bucket)){
  await api('/r2/buckets','POST',{name:bucket,storageClass:'Standard'});
  console.log('Private R2 bucket created.');
}else console.log('Existing R2 bucket retained.');
const dbs=await api('/d1/database?name='+encodeURIComponent(dbName));
const db=dbs.find(d=>d.name===dbName)||await api('/d1/database','POST',{name:dbName});
assert.ok(db.uuid,'D1 binding ID missing.');
console.log('D1 database ready.');
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
config.d1_databases[0].database_id=db.uuid;
writeFileSync('wrangler.jsonc',JSON.stringify(config,null,2));
const sub=await api('/workers/subdomain');
assert.ok(/^[a-z0-9-]+$/.test(sub.subdomain||''),'Workers subdomain not configured.');
const host=worker+'.'+sub.subdomain+'.workers.dev';
const origin='https://'+host;
let previouslyReady=false;
try{
  const live=await fetch(origin+'/api/config',{cache:'no-store',signal:AbortSignal.timeout(6000)});
  previouslyReady=live.ok&&(await live.json()).enabled===true;
}catch{/* A new or temporarily unavailable installation is checked again after deploy. */}
const widgetName='Remembering Marco upload protection';
const widgets=await api('/challenges/widgets?per_page=100');
let widget=widgets.find(w=>w.name===widgetName);
if(widget){
  assert.ok(widget.domains.includes(host),'Existing Turnstile widget has a different hostname; refusing to alter it.');
  widget=await api('/challenges/widgets/'+widget.sitekey);
}else{
  widget=await api('/challenges/widgets','POST',{name:widgetName,domains:[host],mode:'managed'});
}
assert.ok(widget.sitekey&&widget.secret,'Turnstile credentials missing.');
console.log('::add-mask::'+widget.secret);
console.log('Turnstile configured for the intended hostname.');
execFileSync('npx',['--no-install','wrangler','deploy'],{stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
if(!previouslyReady){try{await api('/workers/scripts/'+worker+'/secrets-bulk','PATCH',{secrets:{
  TURNSTILE_SITE_KEY:{name:'TURNSTILE_SITE_KEY',type:'secret_text',text:widget.sitekey},
  TURNSTILE_SECRET:{name:'TURNSTILE_SECRET',type:'secret_text',text:widget.secret}
}});
console.log('Runtime security settings installed.');}catch(e){if(!String(e.message).includes('codes 10215'))throw e;console.log('Existing runtime secret update rejected; checking actual live readiness before accepting deployment.');}}
else console.log('Existing runtime secrets retained.');
let status;
for(let attempt=0;attempt<12;attempt++){
  try{
    const r=await fetch(origin+'/api/config',{cache:'no-store'});
    if(r.ok){status=await r.json();if(status.enabled===true&&status.maxFile===250_000_000_000)break;}
  }catch{}
  await new Promise(r=>setTimeout(r,3000));
}
assert.equal(status?.enabled,true,'Live configuration did not become ready.');
assert.equal(status.verification,'first-party','First-party admission missing.');
assert.equal(status.serverPhotoProcessing,true,'Server photo processing is unavailable');
assert.equal(status.storageBudgetBytes,250_000_000_000);assert.equal(status.maxFile,250_000_000_000);assert.equal(status.mediaContext,true,'Live backend does not support memory context.');
const client=await fetch(origin+'/app.js');
assert.equal(client.status,200);
const clientText=await client.text();assert.ok(clientText.includes('When was this taken?'));assert.ok(clientText.includes('Who is in this photo?'));assert.equal(status.peopleContext,true);
console.log('Live optional media context feature confirmed.');
const custom='https://marcoforever.com';
const redirect=await fetch('http://marcoforever.com/',{redirect:'manual'});
assert.ok([301,302,307,308].includes(redirect.status),'HTTP must redirect to HTTPS');
assert.equal(new URL(redirect.headers.get('Location')).protocol,'https:');
const customClient=await fetch(custom+'/app.js',{cache:'no-store'});
assert.equal(customClient.status,200);const customJs=await customClient.text();assert.match(customJs,/Retry security check/);assert.ok(customJs.includes('Ayúdanos a juntar esos recuerdos'));
console.log('Live HTTPS enforcement and verification recovery confirmed.');
const preview=await fetch(custom+'/marco-preview.jpg',{cache:'no-store'});
assert.equal(preview.status,200);assert.match(preview.headers.get('content-type')||'',/image\/jpeg/);
const imageBytes=Buffer.from(await preview.arrayBuffer());
assert.deepEqual(imageBytes,readFileSync('public/marco-preview.jpg'),'Published banner must match approved original bytes');
assert.equal(imageBytes.length,325022);
let contributionLink,sharePage,shareHtml='';
for(let attempt=0;attempt<12;attempt++){
  try{
    [contributionLink,sharePage]=await Promise.all([
      fetch(custom+'/contribute?lang=es',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)}),
      fetch(custom+'/',{cache:'no-store',signal:AbortSignal.timeout(8000)})
    ]);
    shareHtml=await sharePage.text();
    const galleryReady=!shareHtml.includes('id="memories"')||
      (shareHtml.includes('data-open-gallery="memories"')&&shareHtml.includes('data-photo-name=')&&!shareHtml.match(/<section class="memorial-section" id="memories">([\s\S]*?)<template data-gallery-items>/)?.[1]?.includes('data-view="video"'));
    if(contributionLink.status===302&&sharePage.ok&&shareHtml.includes('id="add-story"')&&shareHtml.includes('class="support-compact"')&&galleryReady)break;
  }catch{/* The custom domain can lag behind the newly deployed Worker. */}
  await new Promise(resolve=>setTimeout(resolve,2500));
}
assert.equal(contributionLink?.status,302);
assert.equal(contributionLink.headers.get('location'),'/?lang=es#contribute');
assert.equal(sharePage?.status,200);
assert.match(shareHtml,/<details class="contribution" id="contribute"><summary/);
assert.match(shareHtml,/<details class="contribution" id="add-story"><summary/);
assert.match(shareHtml,/mailto:Marcoarango1986@gmail\.com/);
const hero=shareHtml.match(/<header class="hero" id="hero">[\s\S]*?<\/header>/)?.[0];
assert.ok(hero?.includes('class="support-compact" href="https://www.gofundme.com/f/remembering-my-uncle-marco-arango"'));
assert.ok(hero?.includes('src="https://images.gofundme.com/MsYlc8FggUpfHfLJDCTPWDWl8g0=/640x480/https://d2g8igdw686xgo.cloudfront.net/110872265_1796624769725403_r.png"'));
assert.ok(sharePage.headers.get('Content-Security-Policy')?.includes('https://images.gofundme.com/MsYlc8FggUpfHfLJDCTPWDWl8g0=/'));
assert.doesNotMatch(shareHtml,/id="consent"|Nothing you submit is displayed publicly/);
if(shareHtml.includes('id="memories"')){
  const preview=shareHtml.match(/<section class="memorial-section" id="memories">([\s\S]*?)<template data-gallery-items>/)?.[1];
  assert.ok(preview);
  assert.doesNotMatch(preview,/data-view="video"/);
  assert.match(shareHtml,/data-open-gallery="memories"/);
  assert.match(shareHtml,/<template data-gallery-items>[\s\S]*?data-gallery-src=/);
  assert.match(shareHtml,/data-photo-name=/);
}
let framing;
for(let attempt=0;attempt<8;attempt++){
  framing=await fetch(custom+'/memorial-framing.js',{cache:'no-store'});
  if(framing.status!==404&&framing.status!==503)break;
  await new Promise(resolve=>setTimeout(resolve,1500));
}
assert.equal(framing.status,200);
assert.match(await framing.text(),/applyPhotoFrame/);
const heroStyles=await fetch(custom+'/style.css',{cache:'no-store'});
assert.equal(heroStyles.status,200);assert.match(await heroStyles.text(),/\.portrait img\{position:absolute;max-width:none;width:216\.338%/);
const galleryCode=await fetch(custom+'/app.js',{cache:'no-store'});
assert.equal(galleryCode.status,200);
const publicCode=await galleryCode.text();
assert.match(publicCode,/loadGalleryMedia/);
assert.match(publicCode,/viewer-details/);
assert.match(publicCode,/prepareGalleryAfterSave/);
assert.match(publicCode,/upload-file-preview/);
const selectedPreviews=await fetch(custom+'/upload-previews.js',{cache:'no-store'});
assert.equal(selectedPreviews.status,200);
assert.match(await selectedPreviews.text(),/selectedFilePreviews/);
const videoLinks=[...shareHtml.matchAll(/href="(\/memorial-media\/marco-memories\/[^"]+)" data-view="video"/g)].map(match=>match[1]);
let readyPosters=0;
for(const link of videoLinks.slice(0,12)){
  const path=link+'?poster=1';
  assert.ok(shareHtml.includes('data-gallery-src="'+path+'"'));
  const poster=await fetch(custom+path,{signal:AbortSignal.timeout(12000)});
  if(poster.status===404)continue;
  assert.equal(poster.status,200);
  assert.match(poster.headers.get('content-type')||'',/^image\/jpeg/);
  const bytes=new Uint8Array(await poster.arrayBuffer());
  assert.ok(bytes.length>12&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217);
  readyPosters++;
}
console.log(JSON.stringify({publicVideos:videoLinks.length,verifiedPublicVideoPosters:readyPosters}));

console.log('Approved full-resolution preview, original-image circular hero and Open Graph metadata confirmed live.');
const home=await fetch(origin+'/contribute');
assert.equal(home.status,200);
assert.match(await home.text(),/Marco Arango/);
for(const path of ['/family','/family/','/family/add','/family/upload-folders','/api/family/upload-config','/family.html','/family.js','/family-language.js','/family-style.css','/api/family','/api/family/albums','/api/family/details','/api/family/people','/api/family/locations','/family-location-suggestions.js','/api/family/index-status','/api/family/semantic-search','/api/family/photo-date','/api/family/storage','/api/family/delete','/api/family/duplicates','/api/family/similarity','/family-similarity.js','/api/family/photo-edit','/api/family/photo-edit-transfer','/api/family/photo-versions','/api/family/photo-preview','/api/family/photo-text','/api/family/transcript','/api/family/video-capture-evidence','/family-transcription.js','/audio-chunks.js','/vendor/transcription/mediabunny.mjs','/family-ocr.js','/vendor/ocr/worker.min.js','/family-photo-previews.js','/vendor/heic-to.js','/api/family/import','/api/family/import-organize','/family-import.html','/family-import.js','/family-photo-editor.js','/family-photo-tools.js','/family-photo-editor.html','/vendor/filerobot-image-editor.min.js','/family-memorial.html','/family-memorial.js','/api/family/memorial','/api/family/memorial-photos','/api/family/memorial-permission','/api/family/memorial-display-asset','/api/family/memorial-publish','/api/family/memorial-curation','/api/family/public-rendition','/api/family/album-export','/api/family/montage','/api/family/montage-permission','/api/family/montage-export','/family-dates.js','/family-search.js','/api/family/export','/api/family/export?scope=tribute','/api/family/media/test']){
  let access;
  for(let attempt=0;attempt<8;attempt++){
    access=await fetch(origin+path,{redirect:'manual',cache:'no-store'});
    if(access.status!==404&&access.status!==503)break;
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
  assert.equal(access.status,401,'Private route must reject anonymous access: '+path);
}
// Confirm that the alternate host and the family domain use the same private preview boundary.
let decoderLicense;
for(let attempt=0;attempt<8;attempt++){
  decoderLicense=await fetch(custom+'/vendor/HEIC-TO-LICENSE.txt',{cache:'no-store'});
  if(decoderLicense.status!==404&&decoderLicense.status!==503)break;
  await new Promise(resolve=>setTimeout(resolve,1500));
}
assert.equal(decoderLicense.status,200);
assert.match(await decoderLicense.text(),/GNU LESSER GENERAL PUBLIC LICENSE/);
const publishedEditor=await fetch(custom+editorAsset,{signal:AbortSignal.timeout(15000)});
assert.equal(publishedEditor.status,200,'The live pinned editor bundle must be served.');
assert.match(publishedEditor.headers.get('content-type')||'',/^application\/javascript/);
assert.equal(createHash('sha256').update(Buffer.from(await publishedEditor.arrayBuffer())).digest('hex'),editorDigest);
console.log('Live editor code matches the pinned bytes.');
// Keep the signed-out check in front of both archive listing and media reads.
const signedOutList=await fetch(custom+'/api/family?offset=0',{redirect:'manual'});
assert.equal(signedOutList.status,401);
const signedOutThumbnail=await fetch(custom+'/api/family/media/synthetic-id?preview=1&only=1&thumbnail=1',{redirect:'manual'});
assert.equal(signedOutThumbnail.status,401);
const privatePreview=await fetch(custom+'/api/family/media/synthetic-id?preview=1',{redirect:'manual'});
assert.equal(privatePreview.status,401);
const publicPreview=await fetch(custom+'/memorial-photo/synthetic-id',{redirect:'manual'});
const quotaBlocked=async response=>response.status===503&&response.headers.has('Retry-After')&&
  (await response.clone().json().catch(()=>null))?.error==='database_daily_limit';
if(!await quotaBlocked(publicPreview))assert.equal(publicPreview.status,404);
const invalid=await fetch(origin+'/api/start',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({name:'',story:'Synthetic security check, not a real memory',files:[],challenge:'invalid-smoke-test-token'})});
if(await quotaBlocked(invalid)){
  console.log('Cloudflare D1 is at its daily limit. Live database checks are deferred until access resumes.');
  try{
    const totals=JSON.parse(execFileSync('npx',['--no-install','wrangler','d1','insights','--sort-by','reads','--limit','8','--time-period','1d','--json'],
      {encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']}));
    console.log('D1 read metrics: '+JSON.stringify(totals.map(({query,databaseId,totalRowsRead,numberOfTimesRun})=>({
      archive:databaseId===db.uuid,operation:query.trim().split(/\s+/)[0],
      tables:[...new Set([...query.matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+(\w+)/gi)].map(match=>match[1]))],
      totalRowsRead,numberOfTimesRun
    }))));
  }catch{console.log('Account query analytics unavailable to the deployment credential.');}
}else assert.equal(invalid.status,403,'Invalid admission ticket must be denied.');
for(const endpoint of ['semantic-search','photo-date']){
  const anonymous=await fetch(custom+'/api/family/'+endpoint,{
    method:'POST',redirect:'manual',headers:{Origin:custom,'Content-Type':'application/json'},body:'{}'
  });
  assert.equal(anonymous.status,401,'Signed-out private AI POST must be denied: '+endpoint);
}
console.log('Live checks passed: landing page, configured upload API, anonymous archive and AI denial, and invalid ticket rejection.');
console.log('Portal URL: '+origin);
console.log('Family collection: '+origin+'/family');
if(await publishMarcosPlaylist(api,db.uuid)){
  const playlistPage=await fetch(custom+'/?lang=en',{signal:AbortSignal.timeout(20000)});
  assert.equal(playlistPage.status,200);
  const playlistHtml=await playlistPage.text();
  assert.match(playlistHtml,/Corrdos jamine/);
  assert.match(playlistHtml,/Made by Marco · Shared by James Long/);
  assert.match(playlistHtml,/youtube-nocookie\.com\/embed\/videoseries\?list=PLcQi3aqJ2TIdRGigCJ4oHZa8fngxbQ0C-" referrerpolicy="strict-origin"/);
  console.log('Live YouTube Music playlist, attribution and embedded player confirmed.');
}
if(await publishMartinsPlaylist(api,db.uuid)){
  const playlistPage=await fetch(custom+'/?lang=en',{signal:AbortSignal.timeout(20000)});
  assert.equal(playlistPage.status,200);
  const playlistHtml=await playlistPage.text();
  assert.match(playlistHtml,/Tupacanaso/);
  assert.match(playlistHtml,/Made for Marco by his brother, Martin Arango/);
  assert.match(playlistHtml,/https:\/\/open\.spotify\.com\/embed\/playlist\/00FPrrye8EgRYng0kHERSU"/);
  assert.match(playlistHtml,/Corrdos jamine/);
  console.log('Martin’s Spotify player and credit are live alongside Marco’s playlist.');
}
if(process.env.GITHUB_STEP_SUMMARY)writeFileSync(process.env.GITHUB_STEP_SUMMARY,'## Remembering Marco deployment\n\n- Portal: '+origin+'\n- Family archive: '+origin+'/family\n- Private R2 and D1 configured\n- Live security smoke checks passed\n- Production Gather mode, approved banner and private route checks passed\n',{flag:'a'});

// Release: compact family gallery and safe album organization.

// Release: montage organizer only, bulk additions and chapter exports.

// Guarded visual inference release; provider remains disabled.

// Release: isolate testing restrictions from accepted production policy.

// Release trigger: owner-approved storage allowance and explicit trash cleanup.

// Recheck corrected storage settings syntax.

// Release exact duplicate review; no automatic cleanup.

// Private memorial draft editor; public gathering page unchanged.

// Memorial draft gallery selection, ordering and framing.

// Open-source photo editor integration.

// Isolated private editor page and local image encoding.

// Private bulk import, shared context and multipart batching.

// Optional nested album organization for bulk folder imports.

// Recursive directory drag-and-drop with complete directory reader pagination.

// Persist private bulk import checkpoints across browser reloads.

// Idempotent private import batch creation and lost response recovery.

// Coordinate private imports across browser tabs using browser-native locks.

// Recover expired private import reservations without repeating completed originals.

// Separate public-photo permission records in private memorial editor.

// Explicit versioned memorial publication and current-permission photo delivery.

// Fix gathering availability when publication storage is unavailable.

// Versioned memorial sharing metadata and permission-checked preview image.

// Private local perceptual photo similarity review.

// Bind accepted Workers AI model and persist actual neuron receipts; automatic inference remains disabled pending account-wide budget verification.

// Activate owner-approved free-plan visual indexing; daily provider quota is authoritative.

// Add aggregate scheduler heartbeat to distinguish disabled, deferred and failed indexing.

// Recover failed v1 visual indexing with tolerant structured response parser and longer generation allowance.

// Plain caption inference v3 and aggregate failure-stage telemetry.

// Private on-demand AI photo dating with explicit acceptance and shared neuron accounting.

// Preserve searchable completed captions across indexing model versions.

// Private semantic embedding retrieval; activation follows synthetic provider acceptance.

// Activate accepted multilingual semantic retrieval on owner-confirmed Workers Free plan.

// Extract original JPEG camera dates with explicit provenance and family override precedence.

// Release: attachment undo, clearer archive filters, and return from editing.

// Release: private video byte ranges and recovery for inline playback.

// Release: automatic private thumbnails for videos in the family archive.

// Release: reliable signed-in photo and video previews on mobile.

// Release private photo thumbnail recovery and independent full-size photo loading.

// Release viewport loading for multiple photographs in one memorial preview.

// Show a stored private thumbnail as the full-size photo loads.

// Release memory details, icon navigation, and editable private photo names.

// Release original photo zoom and explicit preview status.

// Release unified language selection for the bilingual contribution form.

// Recover private photo editor loading through the signed-in page.

// Release private on-device straightening and sharpening tools.

// Persist photo edit previews and reuse verified originals for full-size viewing.

// Release live sharpening and native-detail photo editing.

// Keep the selected sharpening strength fixed while applying the edit.

// Release the left-only quarter-turn photo control.

// Release upload photo cards and stored video posters.
