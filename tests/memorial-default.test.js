import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../src/worker.js';
import {makeD1,makeMedia} from '../test/fixtures/worker-storage.mjs';

test('older eligible media show automatically and private states still control public access',async t=>{
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  const origin='https://example.test',password='synthetic-family-password-1234';
  const authorization='Basic '+btoa('family:'+password);
  const template=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  const DB=makeD1(sql),prepare=DB.prepare.bind(DB);
  let galleryScans=0;
  DB.prepare=statement=>{
    if(statement.includes('WITH RECURSIVE versions')&&statement.includes('montage_order'))galleryScans++;
    return prepare(statement);
  };
  const env={DB,MEDIA:makeMedia(),ASSETS:{fetch:()=>new Response(template)},
    TURNSTILE_SECRET:'synthetic',FAMILY_PASSWORD:password};
  const req=(path,options={})=>worker.fetch(new Request(origin+path,options),env);
  const family=(path,data)=>req('/api/family/'+path,data?
    {method:'POST',headers:{Authorization:authorization,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)}:
    {headers:{Authorization:authorization}});
  sql.exec(`CREATE TABLE family_albums (id TEXT PRIMARY KEY, parent_id TEXT, name TEXT NOT NULL, created INTEGER NOT NULL,
    FOREIGN KEY(parent_id) REFERENCES family_albums(id));
    INSERT INTO family_albums VALUES ('marco-memories',NULL,'Memories',0)`);
  await family('memorial-curation');
  const {albums}=await (await family('albums')).json();
  assert.equal(albums.find(album=>album.id==='marco-memories').name,'Homepage Memories');

  const addSubmission=sql.prepare("INSERT INTO submissions VALUES (?,?,'','',?,'en','submitted',0,1,1)");
  const addFile=sql.prepare("INSERT INTO files VALUES (?,?,?||'.jpg',?,1,?,NULL,'complete')");
  const addMembership=sql.prepare("INSERT INTO family_album_files VALUES ('marco-memories',?)");
  const addRendition=sql.prepare("INSERT INTO memorial_display_assets VALUES (?,?,1,1,'ready')");
  const files=['older-photo','older-video','private-import','no-consent','revoked','restored-backup','pending','older-version','exact-copy'];
  for(const id of files){
    addSubmission.run(id,id==='restored-backup'?'restored-closed':'synthetic',Number(!['no-consent','older-version'].includes(id)));
    addFile.run(id,id,id,id==='older-video'?'video/mp4':'image/jpeg','private/'+id);
    addMembership.run(id);
    await env.MEDIA.put('private/'+id,Uint8Array.of(7));
    if(id==='pending')continue;
    addRendition.run(id,'display/'+id);
    await env.MEDIA.put('display/'+id,Uint8Array.of(9));
  }
  sql.exec("INSERT INTO family_import_sources VALUES ('private-import'); INSERT INTO memorial_photo_permission VALUES ('revoked',0,'',1)");
  sql.exec(`INSERT INTO file_context(file_id,description,location) VALUES
    ('older-photo','Public <caption>','A place by the sea'),
    ('private-import','Family-only caption','Internal location'),
    ('revoked','Revoked caption','Internal location')`);
  sql.exec(`INSERT INTO family_photo_names VALUES
    ('older-photo','School <portrait>'),
    ('private-import','Private photo name'),
    ('revoked','Revoked photo name')`);
  sql.exec(`INSERT INTO photo_edits VALUES ('older-photo','older-version',100);
    INSERT INTO memory_fingerprints VALUES ('older-photo','verified-hash'),('exact-copy','verified-hash')`);
  const display=id=>'/memorial-media/marco-memories/'+id;
  const homepage=async()=>(await req('/')).text();
  const html=await homepage();
  assert.match(html,/data-description="Public &lt;caption&gt;"/);
  assert.match(html,/data-photo-name="School &lt;portrait&gt;"/);
  assert.match(html,/data-memory-location="A place by the sea"/);
  assert.doesNotMatch(html,/Family-only caption|Revoked caption|Internal location|Private photo name|Revoked photo name/);
  assert.match(html,/data-open-gallery="memories"/);
  const current=await (await family('memorial-curation')).json();
  assert.ok(current.items.some(item=>item.id==='older-photo'));
  assert.ok(!current.items.some(item=>['older-version','exact-copy'].includes(item.id)));
  const visible=current.items.filter(item=>item.eligible&&item.ready&&!item.hidden).map(item=>item.id);
  const arranged=[...visible].reverse();
  assert.equal((await family('memorial-curation',{action:'arrange',expected:visible,items:arranged})).status,200);
  assert.equal((await family('memorial-curation',{action:'arrange',expected:visible,items:arranged})).status,409);
  const afterArrangement=(await homepage()).split('<template data-gallery-items>')[1];
  assert.ok(afterArrangement.indexOf(display(arranged[0]))<afterArrangement.indexOf(display(arranged[1])));
  for(const id of ['older-photo','older-video']){
    assert.ok(html.includes(display(id)));
    assert.deepEqual(new Uint8Array(await (await req(display(id))).arrayBuffer()),Uint8Array.of(9));
    assert.equal((await req('/api/family/media/'+id)).status,401);
  }
  for(const id of ['private-import','no-consent','revoked','restored-backup','pending','older-version','exact-copy']){
    assert.ok(!html.includes(display(id)));
    assert.equal((await req(display(id),{method:'HEAD'})).status,404);
  }
  const scansAfterFirstMedia=galleryScans;
  for(let i=0;i<12;i++){
    assert.equal((await req(display('older-photo'))).status,200);
    assert.equal((await req(display('older-video'),{headers:{Range:'bytes=0-0'}})).status,206);
  }
  assert.equal(galleryScans,scansAfterFirstMedia,'Warm media requests must not rescan the gallery');
  for(const id of ['older-photo','older-video']){
    assert.equal((await family('memorial-curation',{action:'hide',album:'marco-memories',id})).status,200);
    assert.equal((await req(display(id))).status,404);
  }
  assert.doesNotMatch(await homepage(),/id="memories"/);
  assert.equal((await family('memorial-curation',{action:'restore',album:'marco-memories',id:'older-photo'})).status,200);
  assert.ok((await homepage()).includes(display('older-photo')));
  assert.ok(!(await homepage()).includes(display('older-video')));
  const renamed=await family('details',{action:'details',file_id:'older-photo',context:{display_name:'Family picnic'}});
  assert.equal(renamed.status,200);
  assert.match(await homepage(),/data-photo-name="Family picnic"/);
  assert.equal(sql.prepare("SELECT name FROM files WHERE id='older-photo'").get().name,'older-photo.jpg');
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAIAAgDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAICf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AHhPom3/2Q==','base64');
  assert.equal((await family('memorial-curation',{action:'restore',album:'marco-memories',id:'older-video'})).status,200);
  const urls=async()=>Array.from((await homepage()).split('<template data-gallery-items>')[1].matchAll(/href="([^"]+)"/g),match=>match[1]);
  const beforeEdit=await urls();
  const edit=await req('/api/family/photo-edit?original=older-photo',{method:'POST',
    headers:{Authorization:authorization,Origin:origin,'Content-Type':'image/jpeg'},body:jpeg});
  assert.equal(edit.status,200,await edit.clone().text());
  const latest=await edit.json();
  assert.equal(latest.public_copy,true);
  assert.ok((await homepage()).includes(display('older-photo')));
  const rendition=await req('/api/family/public-rendition?file='+latest.id,{method:'PUT',
    headers:{Authorization:authorization,Origin:origin,'Content-Type':'image/jpeg'},body:jpeg});
  assert.equal(rendition.status,201,await rendition.clone().text());
  assert.ok((await homepage()).includes(display(latest.id)));
  assert.ok(!(await homepage()).includes(display('older-photo')));
  assert.deepEqual(await urls(),beforeEdit.map(url=>url===display('older-photo')?display(latest.id):url));
  assert.equal((await req(display('older-photo'))).status,404);
});
