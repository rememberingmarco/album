import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../src/worker.js';
import {emptyMemorial,renderMemorial} from '../src/memorial.js';
import {AUDIO_RATE,monoWav} from '../public/audio-chunks.js';
import {makeD1,makeMedia} from '../test/fixtures/worker-storage.mjs';

test('voice stories publish only completed, visible recordings and support partial playback',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const origin='https://voice-story-fixture.test',password='fixture-only-password';
  const family='Basic '+Buffer.from('family:'+password).toString('base64');
  const files=makeMedia();
  const env={DB:makeD1(db),FAMILY_PASSWORD:password,TURNSTILE_SECRET:'fixture-secret',
    MEDIA:{...files,async get(key,options){
      const object=await files.get(key);
      if(!object||!options?.range)return object;
      const body=new Uint8Array(await new Response(object.body).arrayBuffer());
      const {offset,length}=options.range;
      return {...object,body:new Response(body.slice(offset,offset+length)).body};
    }},
    ASSETS:{fetch:()=>new Response(readFileSync(new URL('../public/index.html',import.meta.url)))}};
  function req(path,method='GET',data,auth,headers={}){
    const json=data&&!(data instanceof Uint8Array);
    return worker.fetch(new Request(origin+path,{method,headers:{Origin:origin,
      ...(json?{'Content-Type':'application/json'}:{}),...(auth?{Authorization:auth}:{}),...headers},
      body:json?JSON.stringify(data):data}),env);
  }
  const voice=monoWav(Float32Array.from({length:AUDIO_RATE},(_,i)=>Math.sin(i/8)*0.08));
  const entry={name:'story.wav',type:'audio/wav',size:voice.byteLength};
  const titled={...entry,display_name:'A recording <of Marco>',context:{approximate_date:'2023-11-26'}};
  async function start(kind,story,attachments){
    const {ticket}=await (await req('/api/ticket','POST',{})).json();
    return req('/api/start','POST',{name:'Voice fixture author',story,public_contribution:kind,challenge:ticket,files:attachments});
  }
  async function complete(upload){
    const id=upload.files[0].id,auth='Bearer '+upload.token;
    assert.equal((await req('/api/part?file='+id+'&part=1','PUT',voice,auth)).status,200);
    assert.equal((await req('/api/complete-file?file='+id,'POST',undefined,auth)).status,200);
    return {id,auth};
  }
  assert.equal((await start('story','',[entry,entry])).status,400);
  assert.equal((await start('story','',[{...entry,type:'image/jpeg'}])).status,400);
  const draftResponse=await start('story','',[titled]);
  assert.equal(draftResponse.status,200);
  const draft=await draftResponse.json();
  const {id,auth}=await complete(draft);
  const path='/memorial-story-audio/'+id;
  assert.equal((await req(path)).status,404);
  assert.doesNotMatch(await (await req('/')).text(),/Voice fixture author/);
  assert.equal((await req('/api/finish','POST',{id:draft.id},auth)).status,200);
  assert.equal((await req('/api/finish','POST',{id:draft.id},auth)).status,200);
  const home=await (await req('/')).text();
  assert.equal(home.split(path).length,2);
  assert.match(home,/Voice fixture author/);
  assert.match(home,/A recording &lt;of Marco&gt;/);
  assert.match(home,/story-recording-date[^>]+2023-11-26/);
  assert.match(home,/preload="none"/);
  const published=await req(path);
  assert.equal(published.headers.get('Content-Type'),'audio/wav');
  assert.deepEqual(new Uint8Array(await published.arrayBuffer()),voice);
  const range=await req(path,'GET',undefined,undefined,{Range:'bytes=0-43'});
  assert.equal(range.status,206);
  assert.equal(range.headers.get('Content-Range'),'bytes 0-43/'+voice.byteLength);
  assert.deepEqual(new Uint8Array(await range.arrayBuffer()),voice.slice(0,44));
  assert.equal((await req(path,'HEAD')).headers.get('Content-Length'),String(voice.byteLength));
  const hide=hidden=>req('/api/family/memorial-curation','POST',{action:'story',id:draft.id,hidden},family);
  assert.equal((await hide(true)).status,200);
  assert.equal((await req(path)).status,404);
  assert.doesNotMatch(await (await req('/')).text(),/Voice fixture author/);
  assert.equal((await hide(false)).status,200);
  assert.equal((await req(path)).status,200);
  assert.equal((await req('/api/family/details?file='+id,'POST',{file_id:id,action:'trash',value:true},family)).status,200);
  assert.equal((await req(path)).status,404);
  const memory=await (await start('memory','',[entry])).json();
  const separate=await complete(memory);
  assert.equal((await req('/api/finish','POST',{id:memory.id},separate.auth)).status,200);
  assert.equal((await req('/memorial-story-audio/'+separate.id)).status,404);
  const voicePath='/memorial-voice-note/'+separate.id;
  assert.equal((await req('/memorial-voice-note/'+id)).status,404);
  assert.match(await (await req('/')).text(),new RegExp('<section[^>]+id="voice-notes"[\\s\\S]*'+voicePath));
  const saved=await req(voicePath,'GET',undefined,undefined,{Range:'bytes=0-43'});
  assert.equal(saved.status,206);
  assert.equal(saved.headers.get('Content-Type'),'audio/wav');
  assert.deepEqual(new Uint8Array(await saved.arrayBuffer()),voice.slice(0,44));
  assert.equal((await req('/api/family/details?file='+separate.id,'POST',{file_id:separate.id,action:'trash',value:true},family)).status,200);
  assert.equal((await req(voicePath)).status,404);
  assert.ok(!(await (await req('/')).text()).includes(voicePath));
});

test('homepage previews the newest two of each story type and fills unused slots in date order',()=>{
  const cases=[
    {types:'wwwmwaa',preview:[0,1,3,5],archive:[2,4,6]},
    {types:'aaawww',preview:[0,1,3,4],archive:[2,5]},
    {types:'wwwwa',preview:[0,1,2,4],archive:[3]},
    {types:'aaaaaw',preview:[0,1,2,5],archive:[3,4]},
    {types:'wwaw',preview:[0,1,2,3],archive:[]},
    {types:'wwwww',preview:[0,1,2,3],archive:[4]},
    {types:'ww',preview:[0,1],archive:[]}
  ];
  for(const {types,preview,archive} of cases){
    const stories=[...types].map((type,index)=>({
      name:'Author '+index,
      story:type==='a'?'':'A written memory',
      audio:type==='w'?null:'recording-'+index
    }));
    const html=renderMemorial('<!-- stories -->',emptyMemorial(),new Set(),{stories});
    const [shown,rest='']=html.split('<details class="story-archive">');
    const authors=markup=>Array.from(markup.matchAll(/<cite>Author (\d+)<\/cite>/g),match=>Number(match[1]));
    assert.deepEqual(authors(shown),preview,types);
    assert.deepEqual(authors(rest),archive,types);
    assert.equal(Boolean(rest),archive.length>0,types);
  }
});
