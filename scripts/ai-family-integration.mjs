import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import worker from '../src/worker.js';
import {VISION_MODEL} from '../src/memory-index.js';
import {EMBEDDING_MODEL,EMBEDDING_VERSION} from '../src/semantic-search.js';
import {captureDateImages} from '../test/fixtures/capture-date-images.mjs';
import {makeD1,makeMedia} from '../test/fixtures/worker-storage.mjs';

const account=process.env.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(/^[a-f0-9]{32}$/.test(account||'')&&token,'Missing dedicated Cloudflare authorization.');
const origin='https://family-integration.example';
const password=randomUUID();
const auth='Basic '+Buffer.from('family:'+password).toString('base64');
const sqlite=new DatabaseSync(':memory:');
const usage={vision:0,embeddings:0};
let unavailable=false;
const env={
  DB:makeD1(sqlite),MEDIA:makeMedia(),FAMILY_PASSWORD:password,TURNSTILE_SECRET:'test-only',
  MEMORY_AI_ENABLED:'true',MEMORY_AI_LICENSE_ACCEPTED:'true',MEMORY_AI_PRIVACY_VERIFIED:'true',
  MEMORY_AI_BUDGET_VERIFIED:'true',MEMORY_AI_ACCEPTANCE_PASSED:'true',MEMORY_AI_DAILY_NEURONS:'10000',
  MEMORY_SEMANTIC_ENABLED:'true',
  AI:{async run(model,input){
    if(unavailable)throw Error('Synthetic provider interruption');
    assert.ok(model===VISION_MODEL||model===EMBEDDING_MODEL);
    if(model===VISION_MODEL)assert.ok(++usage.vision<=2);
    else assert.ok(++usage.embeddings<=5);
    const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+model,{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(40000)
    });
    const body=await response.json();
    if(!response.ok||body.success!==true){
      const codes=(body.errors||[]).map(error=>error.code).filter(Number.isInteger);
      console.error('Provider call failed: HTTP '+response.status+' ('+codes.join(',')+').');
      throw Error('Approved AI provider request failed');
    }
    return body.result;
  }}
};
const request=(path,{method='GET',body,authorization=auth,site=origin,contentType}={})=>worker.fetch(new Request(origin+path,{
  method,headers:{Origin:site,...(authorization?{Authorization:authorization}:{}),...(contentType||typeof body==='string'?{'Content-Type':contentType||'application/json'}:{})},body
}),env);
const post=(path,body,options={})=>request(path,{method:'POST',body:JSON.stringify(body),...options});
async function json(response,label){
  assert.equal(response.status,200,label+' returned HTTP '+response.status);
  return response.json();
}
function files(data){return data.submissions.flatMap(submission=>submission.files);}

try{
  sqlite.exec('PRAGMA foreign_keys=ON;');
  await json(await request('/api/family'),'Archive schema initialization');
  const png=Buffer.from(captureDateImages.png,'base64');
  const heic=Buffer.from(captureDateImages.heic,'base64');
  const session=await json(await post('/api/family/import',{name:'Synthetic test',files:[
    {name:'fixture.heic',type:'image/heic',size:heic.length,context:{approximate_date:'2011 to 2013',description:'Birthday party, birthday cake with candles and balloons'}},
    {name:'fixture-other.png',type:'image/png',size:png.length,context:{description:'Submarine exploring a deep sea trench and gathering mineral samples'}}
  ]}),'Synthetic private import');
  const authorization='Bearer '+session.token;
  for(const [i,{id}] of session.files.entries()){
    assert.equal((await request('/api/part?file='+id+'&part=1',{method:'PUT',body:i===0?heic:png,authorization})).status,200);
    assert.equal((await request('/api/complete-file?file='+id,{method:'POST',authorization})).status,200);
  }
  assert.equal((await post('/api/finish',{id:session.id},{authorization})).status,200);
  const [photo,other]=session.files.map(file=>file.id);

  // Only the HEIC prepared rendition goes to vision. The second photo supplies dissimilar search context.
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYxLjE5LjEwMQD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABQEBAQAAAAAAAAAAAAAAAAAAAAcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAwADADASIAAhEAAxEA/9oADAMBAAIRAxEAPwC8AkqigAAAAAAAAAAAAAAAP//Z','base64');
  const preview=await request('/api/family/photo-preview?file='+photo,{method:'PUT',body:jpeg,contentType:'image/jpeg'});
  assert.equal(preview.status,201,'Compatible HEIC rendition');
  // Preserve one provider call for scheduled vision and one for Ask AI.
  sqlite.prepare("INSERT INTO memory_visual_index(file_id,version,description,state,updated) VALUES(?,4,?,'complete',?)")
    .run(other,'A scale model of a submarine underwater.',Date.now());
  const jobs=[];
  await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:job=>jobs.push(job)});
  await Promise.all(jobs);
  const caption=sqlite.prepare('SELECT description,state FROM memory_visual_index WHERE file_id=?').get(photo);
  assert.equal(caption?.state,'complete','Scheduled provider caption must be saved');
  assert.ok(caption?.description);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM memory_embeddings WHERE version=?').get(EMBEDDING_VERSION).count,2);
  console.log('PASS: scheduled Cloudflare vision on an isolated HEIC rendition and real multilingual embeddings for both synthetic memories.');

  const query='celebración de cumpleaños con tarta y velas';
  const semantic='/api/family/semantic-search';
  assert.equal((await post(semantic,{query},{authorization:''})).status,401);
  assert.equal((await post(semantic,{query},{site:'https://untrusted.example'})).status,403);
  const literal=await json(await request('/api/family?q='+encodeURIComponent(query)),'Keyword control');
  assert.ok(!files(literal).some(file=>file.id===photo));
  const matches=await json(await post(semantic,{query}),'Provider semantic query');
  assert.equal(files(matches)[0]?.id,photo,'The bilingual query must rank the related photo first');
  await json(await post('/api/family/details',{file_id:photo,action:'trash',value:true}),'Trash synthetic item');
  const filtered=await json(await post(semantic,{query:'birthday cake'}),'Provider search after Trash');
  assert.ok(!files(filtered).some(file=>file.id===photo));
  await json(await post('/api/family/details',{file_id:photo,action:'trash',value:false}),'Restore synthetic item');
  const discoveries=await json(await request('/api/family?category=celebrations'),'Discover');
  assert.ok(files(discoveries).some(file=>file.id===photo));
  console.log('PASS: authenticated bilingual semantic ranking, ordinary search control, Discover and Trash exclusion.');

  const dateInput={file_id:photo,context:'This synthetic fixture represents a family event with a host-confirmed calendar year of 2012.'};
  if(sqlite.prepare('SELECT uncertain FROM memory_ai_usage').get()?.uncertain){
    const deferred=await post('/api/family/photo-date',dateInput);
    assert.equal(deferred.status,429,'Missing caption usage must defer further vision calls in the same ledger day.');
    sqlite.prepare("UPDATE memory_ai_usage SET day='2000-01-01'").run();
    console.log('PASS: missing provider receipt deferred same-day vision in the isolated ledger before the dating test.');
  }
  const date=await json(await post('/api/family/photo-date',dateInput),'Provider Ask AI');
  assert.equal(typeof date.estimate,'string');
  assert.ok(date.evidence);
  assert.ok(!date.estimate||/2012/.test(date.estimate),'A suggested period must reflect the supplied event evidence');
  const saved=await json(await request('/api/family'),'Archive after Ask AI');
  const unchanged=files(saved).find(file=>file.id===photo);
  assert.equal(unchanged.context.approximate_date,'2011 to 2013');
  assert.equal(unchanged.date_source,'contributor');
  const ledger=sqlite.prepare('SELECT SUM(attempts) AS attempts,SUM(neurons) AS neurons,SUM(uncertain) AS uncertain,SUM(in_flight) AS in_flight FROM memory_ai_usage').get();
  assert.equal(ledger.attempts,2);
  assert.equal(ledger.in_flight,0);
  assert.ok(ledger.neurons>0||ledger.uncertain>0);
  console.log('PASS: real vision dating produced '+(date.estimate?'an evidence-based estimate':'a safe abstention')+' without changing the contributor date. Usage outcome recorded.');

  const reference=sqlite.prepare('SELECT vector FROM memory_embeddings WHERE file_id=?').get(photo).vector;
  const makeSubmission=sqlite.prepare("INSERT INTO submissions VALUES (?,'synthetic','','',0,'en','submitted',?,?,?)");
  const makeFile=sqlite.prepare("INSERT INTO files (id,submission_id,name,mime,size,object_key,state) VALUES (?,?,'synthetic-archive-item.png','image/png',?,?,'complete')");
  const makeContext=sqlite.prepare("INSERT INTO file_context(file_id,description) VALUES (?,'Birthday gathering with cake and candles')");
  const makeEmbedding=sqlite.prepare('INSERT INTO memory_embeddings VALUES(?,?,0,?)');
  const now=Date.now();
  sqlite.exec('BEGIN');
  for(let i=0;i<60;i++){
    const id='scale-'+i;
    makeSubmission.run(id,png.length,now+i,now+i);
    makeFile.run(id,id,png.length,'synthetic-object');
    makeContext.run(id);
    makeEmbedding.run(id,EMBEDDING_VERSION,reference);
  }
  sqlite.exec('COMMIT');
  const firstPage=await json(await post(semantic,{query}),'First semantic results page');
  const secondPage=await json(await post(semantic,{query,offset:50}),'Second semantic results page');
  assert.equal(firstPage.submissions.length,50);
  assert.equal(firstPage.more,true);
  assert.ok(secondPage.submissions.length>=11);
  assert.equal(secondPage.more,false);
  const resultIds=[...firstPage.submissions,...secondPage.submissions].map(submission=>submission.id);
  assert.equal(new Set(resultIds).size,resultIds.length);
  assert.equal(resultIds.filter(id=>id.startsWith('scale-')).length,60);
  console.log('PASS: sixty seeded memories and the original related photo appeared once across two ranked result pages.');

  unavailable=true;
  const fallback=await json(await post(semantic,{query:'mineral samples'}),'Keyword fallback during simulated provider failure');
  assert.ok(files(fallback).some(file=>file.id===other));
  console.log('PASS: provider interruption preserved private keyword search.');
}finally{sqlite.close();}
