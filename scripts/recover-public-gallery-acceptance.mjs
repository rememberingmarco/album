import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {readFileSync} from 'node:fs';
import worker from '../src/worker.js';
import {makeD1,makeMedia} from '../test/fixtures/worker-storage.mjs';

const sql=new DatabaseSync(':memory:');
const MEDIA=makeMedia();
const template=readFileSync('public/index.html','utf8');
const env={DB:makeD1(sql),MEDIA,ASSETS:{fetch:()=>new Response(template)},TURNSTILE_SECRET:'isolated',FAMILY_PASSWORD:'isolated-password'};
const req=(path,options)=>worker.fetch(new Request('https://fixture.test'+path,options),env);
await req('/');
const original=await sharp({create:{width:1200,height:900,channels:3,background:'#1462ef'}}).png().toBuffer();
const states=['public','hidden','private','revoked','trashed'];
for(const id of states){
  sql.prepare("INSERT INTO submissions VALUES (?,?,'','',0,'en','submitted',?,?,?)").run(id,'fixture',original.length,Date.now(),Date.now());
  sql.prepare("INSERT INTO files VALUES (?,?,?,'image/png',?,?,NULL,'complete')").run(id,id,id+'.png',original.length,'originals/'+id);
  sql.prepare("INSERT INTO family_album_files VALUES ('marco-memories',?)").run(id);
  if(id!=='private')sql.prepare("INSERT INTO memorial_contributions VALUES (?,'memory',0)").run(id);
  await MEDIA.put('originals/'+id,original);
}
sql.exec(`INSERT INTO memorial_curation(album_id,file_id,hidden) VALUES('marco-memories','hidden',1);
  INSERT INTO memorial_photo_permission VALUES ('revoked',0,'',0);
  INSERT INTO family_memory_details(file_id,trashed) VALUES('trashed',1)`);
const display=id=>'/memorial-media/marco-memories/'+id;
assert.equal((await req(display('public'))).status,404);
const writes=[];
globalThis.fetch=async(url,options={})=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/d1/database'))return Response.json({success:true,result:[{uuid:'fixture',name:'remembering-marco-archive'}]});
  if(path.endsWith('/query')){
    const {sql:statement,params}=JSON.parse(options.body);
    const query=sql.prepare(statement);
    const result=query.columns().length?{results:query.all(...params)}:{meta:{changes:Number(query.run(...params).changes)}};
    return Response.json({success:true,result:[{success:true,...result}]});
  }
  const key=decodeURIComponent(path.split('/objects/')[1]);
  if(options.method==='PUT'){
    assert.match(key,/^prepared-media\//);
    writes.push(key);
    await MEDIA.put(key,options.body);
    return new Response(null,{status:200});
  }
  const object=await MEDIA.get(key);
  return object?new Response(object.body,{headers:{'Content-Length':String(object.size)}}):new Response(null,{status:404});
};
process.env.CLOUDFLARE_ACCOUNT_ID='0'.repeat(32);
process.env.CLOUDFLARE_API_TOKEN='fixture-token';
process.argv[2]='--recover-public-gallery';
await import('./backfill-memorial-renditions.mjs?first');
assert.equal(writes.length,2,'Only one eligible original gets thumbnail and detail copies');
for(const view of ['thumb','detail']){
  const response=await req(display('public')+'?view='+view);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'image/jpeg');
  const bytes=Buffer.from(await response.arrayBuffer());
  const {data,info}=await sharp(bytes).raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height],view==='thumb'?[480,360]:[1200,900]);
  assert.ok(data[2]>220&&data[0]<30);
}
const html=await (await req('/')).text();
assert.ok(html.includes(display('public')));
for(const id of states.slice(1)){
  assert.ok(!html.includes(display(id)));
  assert.equal((await req(display(id))).status,404);
}
await import('./backfill-memorial-renditions.mjs?repeat');
assert.equal(writes.length,2,'A repeated recovery does not replace working copies');
for(const id of states)assert.deepEqual(Buffer.from(await new Response((await MEDIA.get('originals/'+id)).body).arrayBuffer()),original);
console.log('PASS: recovered a finished upload with no gallery copy, protected ineligible originals, and verified both image sizes and repeat safety');
