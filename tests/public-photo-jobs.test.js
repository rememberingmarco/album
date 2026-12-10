import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../src/worker.js';
import {captureDateImages} from '../test/fixtures/capture-date-images.mjs';
import {makeD1,makeMedia} from '../test/fixtures/worker-storage.mjs';

test('finalizing a public upload processes two gallery copies without any browser rendition requests',async t=>{
  const database=new DatabaseSync(':memory:');
  t.after(()=>database.close());
  database.exec('PRAGMA foreign_keys=ON');
  const original=Buffer.from(captureDateImages.png,'base64');
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYxLjE5LjEwMQD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABwEBAQAAAAAAAAAAAAAAAAAABQcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCOAL+Lf//Z','base64');
  const transformations=[];
  let unavailable=false;
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const env={
    DB:makeD1(database),MEDIA:makeMedia(),FAMILY_PASSWORD:'test-only-password-for-fixture',TURNSTILE_SECRET:'fixture',
    ASSETS:{fetch:()=>new Response(readFileSync(new URL('../public/index.html',import.meta.url)))},
    IMAGES:{input(stream){return {transform(options){return {async output({format}){
      transformations.push(options.width);
      assert.equal(format,'image/jpeg');
      assert.deepEqual(Buffer.from(await new Response(stream).arrayBuffer()),Buffer.from(original));
      await gate;
      if(unavailable)throw Error('Synthetic transient encoder error');
      return {response:()=>new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}})};
    }};}};}}
  };
  const origin='https://fixture.test',tasks=[];
  const ctx={waitUntil(task){tasks.push(task);}};
  const request=(path,init={})=>worker.fetch(new Request(origin+path,{...init,headers:{Origin:origin,...init.headers}}),env,ctx);
  const post=(path,body,headers={})=>request(path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  async function upload(publicMemory){
    const {ticket}=await (await post('/api/ticket',{})).json();
    const created=await post('/api/start',{challenge:ticket,files:[{name:'fixture.png',type:'image/png',size:original.length}],
      ...(publicMemory?{public_contribution:'memory'}:{})});
    assert.equal(created.status,200);
    const submission=await created.json();
    const headers={Authorization:'Bearer '+submission.token},id=submission.files[0].id;
    assert.equal((await request('/api/part?file='+id+'&part=1',{method:'PUT',headers,body:original})).status,200);
    assert.equal((await post('/api/complete-file?file='+id,{},headers)).status,200);
    assert.equal((await post('/api/finish',{id:submission.id},headers)).status,200);
    return {id,submission:submission.id,headers};
  }
  const open=await upload(true);
  assert.ok(database.prepare('SELECT file_id FROM public_photo_jobs WHERE file_id=?').get(open.id));
  const confidential=await upload(false);
  assert.equal(database.prepare('SELECT file_id FROM public_photo_jobs WHERE file_id=?').get(confidential.id),undefined);
  assert.equal((await post('/api/finish',{id:open.submission},open.headers)).status,200);
  release();
  await Promise.all(tasks);
  assert.deepEqual(transformations,[480,3200]);
  assert.equal(database.prepare('SELECT COUNT(*) AS jobs FROM public_photo_jobs').get().jobs,0);
  const address=id=>'/memorial-media/marco-memories/'+id;
  for(const view of ['thumb','detail']){
    const result=await request(address(open.id)+'?view='+view);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('Content-Type'),'image/jpeg');
    assert.ok((await result.arrayBuffer()).byteLength>100);
    assert.equal((await request(address(confidential.id)+'?view='+view)).status,404);
  }
  unavailable=true;
  const retrying=await upload(true);
  await Promise.all(tasks);
  assert.equal(database.prepare('SELECT attempts FROM public_photo_jobs WHERE file_id=?').get(retrying.id).attempts,1);
  assert.equal((await request(address(retrying.id)+'?view=thumb')).status,404);
  unavailable=false;
  database.prepare('UPDATE public_photo_jobs SET next_attempt=0 WHERE file_id=?').run(retrying.id);
  await worker.scheduled({cron:'*/5 * * * *'},env,ctx);
  await Promise.all(tasks);
  assert.equal((await request(address(retrying.id)+'?view=thumb')).status,200);
  assert.equal(database.prepare('SELECT COUNT(*) AS jobs FROM public_photo_jobs').get().jobs,0);
  const row=database.prepare('SELECT object_key FROM files WHERE id=?').get(open.id);
  assert.deepEqual(Buffer.from(await new Response((await env.MEDIA.get(row.object_key)).body).arrayBuffer()),Buffer.from(original));
});
