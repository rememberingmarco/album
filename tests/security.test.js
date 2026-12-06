import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const base='https://remembering-marco.example';
const req=(path,options)=>new Request(base+path,options);
const password='test-only-not-a-real-password';
const env={FAMILY_PASSWORD:password,TURNSTILE_SITE_KEY:'test',TURNSTILE_SECRET:'test',ASSETS:{fetch:r=>new Response(new URL(r.url).pathname)}};

test('public landing is served without exposing family data',async()=>{
  const r=await worker.fetch(req('/'),env);
  assert.equal(r.status,200);
  assert.equal(await r.text(),'/index.html');
  assert.match(r.headers.get('X-Robots-Tag'),/noindex/);
});
test('private routes require authorization',async()=>{
  for(const path of ['/family','/family/','/family.html','/family.js','/api/family','/api/family/media/example']){
    const r=await worker.fetch(req(path),env);
    assert.equal(r.status,401);
    assert.ok(r.headers.get('WWW-Authenticate'));
  }
});
test('correct family password serves the collection page',async()=>{
  const r=await worker.fetch(req('/family',{headers:{Authorization:'Basic '+btoa('family:'+password)}}),env);
  assert.equal(r.status,200);
  assert.equal(await r.text(),'/family.html');
  assert.equal(r.headers.get('Cache-Control'),'no-store');
});
test('unconfigured contribution API fails closed',async()=>{
  const config=await worker.fetch(req('/api/config'),{});
  assert.equal((await config.json()).enabled,false);
  const r=await worker.fetch(req('/api/start',{method:'POST',headers:{Origin:base}}),{});
  assert.equal(r.status,503);
});
test('cross-origin submissions are denied before storage access',async()=>{
  const r=await worker.fetch(req('/api/start',{method:'POST',headers:{Origin:'https://other.example'}}),env);
  assert.equal(r.status,403);
});
