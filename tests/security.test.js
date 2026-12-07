import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const base='https://remembering-marco.example';
const req=(path,options)=>new Request(base+path,options);
const password='test-only-not-a-real-password';
const env={FAMILY_PASSWORD:password,TURNSTILE_SITE_KEY:'test',TURNSTILE_SECRET:'test',DB:{},MEDIA:{},ASSETS:{fetch:r=>new Response(new URL(r.url).pathname)}};

test('public landing is served without exposing family data',async()=>{
  const r=await worker.fetch(req('/'),env);
  assert.equal(r.status,200);
  assert.equal(await r.text(),'/index.html');
  assert.match(r.headers.get('X-Robots-Tag'),/noindex/);
});
test('contribution links preserve the language and target the homepage forms',async()=>{const r=await worker.fetch(req('/contribute?lang=es'),env);assert.equal(r.status,302);assert.equal(r.headers.get('Location'),'/?lang=es#contribute');});
test('public photo access fails closed if publication storage is unavailable',async()=>{const r=await worker.fetch(req('/memorial-photo/example'),env);assert.ok(r.status>=400);});
test('private routes require authorization',async()=>{
  for(const path of ['/family','/family/','/family.html','/family.js','/api/family','/api/family/media/example','/api/family/memorial-curation','/api/family/public-rendition']){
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

test('hashed family credential grants access without storing the plaintext',async()=>{
  const shortFixture='qa-family1';
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('family:'+shortFixture))),n=>n.toString(16).padStart(2,'0')).join('');
  const hashed={...env,FAMILY_PASSWORD:undefined,FAMILY_PASSWORD_HASH:digest};
  const r=await worker.fetch(req('/family',{headers:{Authorization:'Basic '+btoa('family:'+shortFixture)}}),hashed);
  assert.equal(r.status,200);
  const denied=await worker.fetch(req('/family',{headers:{Authorization:'Basic '+btoa('family:'+digest)}}),hashed);
  assert.equal(denied.status,401);
});

test('public HTTP redirects before serving forms or private routes',async()=>{for(const path of ['/','/family','/api/config']){const r=await worker.fetch(new Request('http://marcoforever.com'+path),env);assert.equal(r.status,308);assert.equal(r.headers.get('Location'),'https://marcoforever.com'+path);}});

test('the family archive reports a database daily limit without reinitializing the database',async()=>{
  const password='synthetic-family-password-1234';
  let attempts=0;
  const env={
    FAMILY_PASSWORD:password,
    DB:{
      prepare(){
        return {bind(){return {async all(){
          attempts++;
          throw Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit.");
        }};}};
      },
      batch(){assert.fail('A quota error must not trigger schema initialization');}
    }
  };
  const response=await worker.fetch(new Request('https://example.test/api/family?offset=0',{
    headers:{Authorization:'Basic '+btoa('family:'+password)}
  }),env);
  assert.equal(attempts,1);
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:'database_daily_limit'});
  assert.ok(Number(response.headers.get('Retry-After'))>0);
});
