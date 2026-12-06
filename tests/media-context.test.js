import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../src/worker.js';

const origin='https://remembering-marco.example';
const password='test-only-not-a-real-password';
function makeD1(sqlite){
  function prep(sql,args=[]){
    const stmt=()=>sqlite.prepare(sql);
    return {
      bind:(...values)=>prep(sql,values),
      first:async()=>stmt().get(...args)||null,
      all:async()=>({results:stmt().all(...args)}),
      run:async()=>({meta:{changes:Number(stmt().run(...args).changes)}})
    };
  }
  return {prepare:prep,batch:async statements=>{
    sqlite.exec('BEGIN');
    try{const out=[];for(const s of statements)out.push(await s.run());sqlite.exec('COMMIT');return out;}
    catch(e){sqlite.exec('ROLLBACK');throw e;}
  }};
}
function makeMedia(){
  const uploads=new Map(),objects=new Map();
  function resume(key,id){
    return {uploadId:id,async uploadPart(n,body){
      const bytes=new Uint8Array(body);uploads.get(id).set(n,bytes);return {partNumber:n,etag:'etag-'+n};
    },async complete(parts){
      const chunks=parts.map(p=>uploads.get(id).get(p.partNumber));
      const size=chunks.reduce((n,b)=>n+b.length,0),bytes=new Uint8Array(size);
      let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      objects.set(key,bytes);uploads.delete(id);return {size};
    },async abort(){uploads.delete(id);}};
  }
  return {async createMultipartUpload(key){const id=crypto.randomUUID();uploads.set(id,new Map());return resume(key,id);},resumeMultipartUpload:resume,async put(key,bytes){objects.set(key,new Uint8Array(bytes));},async delete(key){objects.delete(key);},async head(key){return objects.has(key)?{size:objects.get(key).length}:null;},async get(key){const b=objects.get(key);return b?{size:b.length,body:b}:null;}};
}
test('optional per-file context survives upload, completion and authorized export while older files remain intact',async t=>{
  const sqlite=new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE submissions (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, name TEXT NOT NULL, story TEXT NOT NULL, consent INTEGER NOT NULL, lang TEXT NOT NULL, status TEXT NOT NULL, reserved INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL); CREATE TABLE files (id TEXT PRIMARY KEY, submission_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, object_key TEXT NOT NULL, upload_id TEXT, state TEXT NOT NULL, FOREIGN KEY(submission_id) REFERENCES submissions(id)); INSERT INTO submissions VALUES ('old','hash','Earlier contributor','Earlier story',1,'en','submitted',1,1,1); INSERT INTO files VALUES ('oldfile','old','old.jpg','image/jpeg',1,'oldkey',NULL,'complete');");
  const env={DB:makeD1(sqlite),MEDIA:makeMedia(),FAMILY_PASSWORD:password,TURNSTILE_SITE_KEY:'test',TURNSTILE_SECRET:'test'};
  const req=(path,method='GET',body,auth)=>worker.fetch(new Request(origin+path,{method,body,headers:{Origin:origin,...(auth?{Authorization:auth}:{}),...(typeof body==='string'?{'Content-Type':'application/json'}:{})}}),env);
  const context={approximate_date:'  Summer 2015 ',location:'Oakland, CA',people:'Marco, Test Friend',occasion:'Family BBQ',description:'Marco con sus amigos ♡'};
  const ticket=await req('/api/ticket','POST','{}');assert.equal(ticket.status,200);const challenge=(await ticket.json()).ticket;
  const start=await req('/api/start','POST',JSON.stringify({name:'Test contributor',story:'',lang:'es',consent:true,challenge,files:[{name:'photo.jpg',type:'image/jpeg',size:3,context},{name:'video.mov',type:'video/quicktime',size:2,context:{approximate_date:'2019',location:'México',occasion:'Vacation',description:'Another memory'}},{name:'voice.m4a',type:'audio/mp4',size:1}]}));
  assert.equal(start.status,200,await start.clone().text());
  const replay=await req('/api/start','POST',JSON.stringify({story:'Replay',challenge,files:[]}));assert.equal(replay.status,429);
  const session=await start.json(),auth='Bearer '+session.token;
  for(let i=0;i<session.files.length;i++){
    const id=session.files[i].id;
    const uploaded=await req('/api/part?file='+id+'&part=1','PUT',new Uint8Array(3-i).fill(i+1),auth);
    assert.equal(uploaded.status,200,await uploaded.clone().text());
    const completed=await req('/api/complete-file?file='+id,'POST',undefined,auth);
    assert.equal(completed.status,200,await completed.clone().text());
  }
  const finish=await req('/api/finish','POST',JSON.stringify({id:session.id}),auth);
  assert.equal(finish.status,200,await finish.clone().text());
  assert.equal((await req('/api/family')).status,401);
  const familyAuth='Basic '+btoa('family:'+password);
  const family=await req('/api/family','GET',undefined,familyAuth);
  assert.equal(family.status,200,await family.clone().text());
  const archive=await family.json();
  const current=archive.submissions.find(s=>s.id===session.id),old=archive.submissions.find(s=>s.id==='old');
  assert.ok(current&&old);
  const file=current.files.find(f=>f.name==='photo.jpg');
  assert.deepEqual(file.context,{...context,approximate_date:'Summer 2015'});
  assert.equal(current.files.find(f=>f.name==='video.mov').context.approximate_date,'2019');
  const empty={approximate_date:'',location:'',people:'',occasion:'',description:''};
  assert.deepEqual(current.files.find(f=>f.name==='voice.m4a').context,empty);
  assert.deepEqual(old.files[0].context,empty);
  assert.equal(old.story,'Earlier story');
  assert.equal((await req('/api/family/people')).status,401);
  const names=await req('/api/family/people','GET',undefined,familyAuth);
  assert.equal(names.status,200);assert.deepEqual((await names.json()).names,['Marco','Test Friend']);
  const edited=await req('/api/family/details','POST',JSON.stringify({file_id:file.id,action:'details',context:{...file.context,people:'Marco, Another Friend'}}),familyAuth);
  assert.equal(edited.status,200,await edited.clone().text());
  assert.equal(sqlite.prepare('SELECT contributed FROM memory_people WHERE file_id=?').get(file.id).contributed,'Marco, Test Friend');
  const editedArchive=await (await req('/api/family','GET',undefined,familyAuth)).json();
  assert.equal(editedArchive.submissions.find(s=>s.id===session.id).files.find(f=>f.id===file.id).context.people,'Marco, Another Friend');
  const cleared=await req('/api/family/details','POST',JSON.stringify({file_id:file.id,action:'details',context:{...file.context,people:''}}),familyAuth);
  assert.equal(cleared.status,200);
  const clearedArchive=await (await req('/api/family','GET',undefined,familyAuth)).json();
  assert.equal(clearedArchive.submissions.find(s=>s.id===session.id).files.find(f=>f.id===file.id).context.people,'');
  assert.equal(sqlite.prepare('SELECT contributed FROM memory_people WHERE file_id=?').get(file.id).contributed,'Marco, Test Friend');
  const albumPost=async data=>req('/api/family/albums','POST',JSON.stringify(data),familyAuth);
  const root=(await (await albumPost({action:'create',name:'Family'})).json()).id;
  const child=(await (await albumPost({action:'create',name:'Childhood',parent_id:root})).json()).id;
  assert.ok(root&&child);
  assert.equal((await albumPost({action:'add',album_id:root,file_id:file.id})).status,200);
  assert.equal((await albumPost({action:'add',album_id:child,file_id:file.id})).status,200);
  assert.equal((await albumPost({action:'cover',album_id:root,file_id:file.id})).status,200);
  const list=await (await req('/api/family/albums','GET',undefined,familyAuth)).json();
  assert.equal(list.albums.find(a=>a.id===root).cover_id,file.id);
  assert.equal((await req('/api/family/album-export?id='+root)).status,401);
  assert.equal((await albumPost({action:'remove_album',album_id:root})).status,200);
  assert.equal(sqlite.prepare('SELECT parent_id FROM family_albums WHERE id=?').get(child).parent_id,null);
  assert.ok(sqlite.prepare('SELECT id FROM files WHERE id=?').get(file.id));
  assert.ok(sqlite.prepare('SELECT file_id FROM family_album_files WHERE album_id=? AND file_id=?').get(child,file.id));
  const montage=await req('/api/family/montage','GET',undefined,familyAuth);
  assert.equal(montage.status,200);
  const montageId=(await montage.json()).id;
  assert.equal((await albumPost({action:'remove_album',album_id:montageId})).status,409);
  const chapter=(await (await albumPost({action:'create',name:'Opening',parent_id:montageId})).json()).id;
  assert.equal((await req('/api/family/montage','POST',JSON.stringify({action:'add',album_id:chapter,file_id:file.id}),familyAuth)).status,200);
  assert.equal((await req('/api/family/montage','POST',JSON.stringify({action:'order',album_id:montageId,items:['a:'+chapter]}),familyAuth)).status,200);
  assert.equal((await req('/api/family/montage-export')).status,401);
  assert.equal((await req('/api/family/montage','POST',JSON.stringify({action:'bulk_add',album_id:chapter,file_ids:[file.id]}),familyAuth)).status,200);
  assert.equal((await req('/api/family/montage','POST',JSON.stringify({action:'notes',album_id:chapter,file_id:file.id,caption:'Opening memory',note:'Use during intro'}),familyAuth)).status,200);
  const montageList=await (await req('/api/family/albums','GET',undefined,familyAuth)).json();
  assert.equal(montageList.notes.find(n=>n.album_id===chapter&&n.file_id===file.id).caption,'Opening memory');
  assert.equal((await req('/api/family/montage-export?id='+child,'GET',undefined,familyAuth)).status,404);
  const found=await (await req('/api/family?q=summer%20oakland','GET',undefined,familyAuth)).json();
  assert.ok(found.submissions.some(s=>s.files.some(f=>f.id===file.id)));
  assert.equal((await req('/api/family?q=oakland')).status,401);
  const discovered=await (await req('/api/family?category=gatherings','GET',undefined,familyAuth)).json();
  assert.ok(discovered.submissions.some(s=>s.files.some(f=>f.id===file.id)));
  const download=await req('/api/family/media/'+file.id+'?download=1','GET',undefined,familyAuth);
  assert.equal(download.status,200);
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()),new Uint8Array([1,1,1]));
  assert.equal((await req('/api/family/storage')).status,401);
  const storage=await (await req('/api/family/storage','GET',undefined,familyAuth)).json();assert.equal(storage.budget,250_000_000_000);assert.ok(storage.used>=6);assert.ok(storage.largest.some(f=>f.id===file.id));
  const remove=()=>req('/api/family/delete','POST',JSON.stringify({file_id:file.id,confirmation:'DELETE'}),familyAuth);
  assert.equal((await remove()).status,409);
  assert.equal((await req('/api/family/delete','POST',JSON.stringify({file_id:file.id,confirmation:'DELETE'}))).status,401);
  assert.equal((await req('/api/family/details','POST',JSON.stringify({file_id:file.id,action:'trash',value:true}),familyAuth)).status,200);
  assert.equal((await remove()).status,200);
  assert.equal((await remove()).status,200);
  assert.equal(sqlite.prepare('SELECT reserved FROM submissions WHERE id=?').get(session.id).reserved,3);
  assert.equal(sqlite.prepare('SELECT state FROM files WHERE id=?').get(file.id).state,'deleted');
  assert.equal((await req('/api/family/media/'+file.id,'GET',undefined,familyAuth)).status,404);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM family_album_files WHERE file_id=?').get(file.id).n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM montage_notes WHERE file_id=?').get(file.id).n,0);
  assert.equal((await req('/api/family/duplicates')).status,401);
  const duplicates=await (await req('/api/family/duplicates','GET',undefined,familyAuth)).json();
  assert.deepEqual(duplicates.groups,[]);
  assert.ok(duplicates.pending.some(f=>f.id==='oldfile'));
  assert.ok(duplicates.pending.some(f=>f.id===current.files.find(f=>f.name==='voice.m4a').id));
  const voice=current.files.find(f=>f.name==='voice.m4a');
  sqlite.prepare('INSERT INTO memory_fingerprints VALUES (?,?)').run('oldfile','same-fixture-digest');
  sqlite.prepare('INSERT INTO memory_fingerprints VALUES (?,?)').run(voice.id,'same-fixture-digest');
  const grouped=await (await req('/api/family/duplicates','GET',undefined,familyAuth)).json();
  assert.equal(grouped.groups.length,1);assert.equal(grouped.groups[0].length,2);assert.equal(grouped.pending.length,0);
  assert.equal((await req('/api/family/memorial')).status,401);
  assert.equal((await req('/family-memorial.html')).status,401);
  const original=await (await req('/api/family/memorial','GET',undefined,familyAuth)).json();
  assert.equal(original.revision,0);assert.equal(original.draft.mode,'gathering');
  const draft={...original.draft,mode:'memorial',biography:'Private synthetic story',youtube:'https://youtu.be/abcdefghijk',music:[{label:'Song',url:'https://example.com/song'}]};
  const saveDraft=async data=>req('/api/family/memorial','POST',JSON.stringify(data),familyAuth);
  assert.equal((await saveDraft({draft:{...draft,portrait:file.id},revision:0})).status,400);
  assert.equal((await saveDraft({draft:{...draft,youtube:'https://example.com/video'},revision:0})).status,400);
  assert.equal((await saveDraft({draft,revision:0})).status,200);
  assert.equal((await saveDraft({draft,revision:0})).status,409);
  const saved=await (await req('/api/family/memorial','GET',undefined,familyAuth)).json();
  assert.equal(saved.revision,1);assert.deepEqual(saved.draft,draft);
  const galleryDraft={...saved.draft,gallery:['oldfile'],portraitPosition:'top',coverPosition:'left'};
  assert.equal((await saveDraft({draft:galleryDraft,revision:1})).status,200);
  assert.equal((await saveDraft({draft:{...galleryDraft,gallery:[file.id]},revision:2})).status,400);
  assert.equal((await saveDraft({draft:{...galleryDraft,gallery:['oldfile','oldfile']},revision:2})).status,400);
  assert.equal((await saveDraft({draft:{...galleryDraft,coverPosition:'invalid'},revision:2})).status,400);
  assert.equal((await req('/family-photo-editor.js')).status,401);
  assert.equal((await req('/family-photo-editor.html')).status,401);
  const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4,5]);
  const editReq=(auth)=>worker.fetch(new Request(origin+'/api/family/photo-edit?original=oldfile',{method:'POST',headers:{Origin:origin,'Content-Type':'image/png',...(auth?{Authorization:auth}:{})},body:png}),env);
  assert.equal((await editReq()).status,401);
  const editedPhoto=await editReq(familyAuth);assert.equal(editedPhoto.status,200,await editedPhoto.clone().text());
  const editedId=(await editedPhoto.json()).id;
  assert.equal(sqlite.prepare('SELECT original_id FROM photo_edits WHERE file_id=?').get(editedId).original_id,'oldfile');
  assert.equal(sqlite.prepare('SELECT state FROM files WHERE id=?').get('oldfile').state,'complete');
  assert.equal(sqlite.prepare('SELECT reserved FROM submissions WHERE id=?').get('old').reserved,14);
  assert.equal((await req('/family-import.html')).status,401);
  assert.equal((await req('/family-import.js')).status,401);
  const importBody=JSON.stringify({name:'Family import',consent:true,files:[{name:'bulk.jpg',type:'image/jpeg',size:3,context:{location:'Oakland'}}]});
  assert.equal((await req('/api/family/import','POST',importBody)).status,401);
  const imported=await req('/api/family/import','POST',importBody,familyAuth);
  assert.equal(imported.status,200,await imported.clone().text());
  const imp=await imported.json(),impAuth='Bearer '+imp.token;
  assert.equal((await req('/api/part?file='+imp.files[0].id+'&part=1','PUT',new Uint8Array([5,6,7]),impAuth)).status,200);
  assert.equal((await req('/api/complete-file?file='+imp.files[0].id,'POST',undefined,impAuth)).status,200);
  assert.equal((await req('/api/finish','POST',JSON.stringify({id:imp.id}),impAuth)).status,200);
  assert.equal(sqlite.prepare('SELECT consent FROM submissions WHERE id=?').get(imp.id).consent,0);
  assert.equal(sqlite.prepare('SELECT location FROM file_context WHERE file_id=?').get(imp.files[0].id).location,'Oakland');
  const organizeBody=JSON.stringify({job_id:crypto.randomUUID(),items:[{file_id:imp.files[0].id,path:['Family photos','2015']}]});
  assert.equal((await req('/api/family/import-organize','POST',organizeBody)).status,401);
  assert.equal((await req('/api/family/import-organize','POST',organizeBody,familyAuth)).status,200);
  assert.equal((await req('/api/family/import-organize','POST',organizeBody,familyAuth)).status,200);
  const importedAlbum=sqlite.prepare("SELECT id,parent_id FROM family_albums WHERE name='2015'").get();
  assert.equal(sqlite.prepare("SELECT name FROM family_albums WHERE id=?").get(importedAlbum.parent_id).name,'Family photos');
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM family_albums WHERE name='2015'").get().n,1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM family_album_files WHERE album_id=? AND file_id=?").get(importedAlbum.id,imp.files[0].id).n,1);
  const batchKey=crypto.randomUUID()+':0';
  const keyed={batch_key:batchKey,name:'Retry safe',files:[{name:'retry.jpg',type:'image/jpeg',size:3}]};
  const createBatch=data=>req('/api/family/import','POST',JSON.stringify(data),familyAuth);
  const before=sqlite.prepare('SELECT COUNT(*) AS n FROM submissions').get().n;
  const firstBatch=await createBatch(keyed);assert.equal(firstBatch.status,200,await firstBatch.clone().text());
  const firstData=await firstBatch.json();
  const replayBatch=await createBatch(keyed);assert.equal(replayBatch.status,200);const replayData=await replayBatch.json();
  assert.equal(replayData.id,firstData.id);assert.equal(replayData.token,firstData.token);assert.equal(replayData.files[0].id,firstData.files[0].id);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM submissions').get().n,before+1);
  assert.equal((await createBatch({...keyed,name:'Changed manifest'})).status,409);
  const retryAuth='Bearer '+replayData.token;
  assert.equal((await req('/api/part?file='+replayData.files[0].id+'&part=1','PUT',new Uint8Array([7,8,9]),retryAuth)).status,200);
  assert.equal((await req('/api/complete-file?file='+replayData.files[0].id,'POST',undefined,retryAuth)).status,200);
  assert.equal((await req('/api/finish','POST',JSON.stringify({id:replayData.id}),retryAuth)).status,200);
  const completedReplay=await (await createBatch(keyed)).json();assert.equal(completedReplay.files[0].completed,true);
  const expiring={batch_key:crypto.randomUUID()+':0',name:'Expiry recovery',files:[{name:'done.jpg',type:'image/jpeg',size:2},{name:'unfinished.jpg',type:'image/jpeg',size:3}]};
  const expiry=await (await createBatch(expiring)).json(),expiryAuth='Bearer '+expiry.token;
  assert.equal((await req('/api/part?file='+expiry.files[0].id+'&part=1','PUT',new Uint8Array([1,2]),expiryAuth)).status,200);
  assert.equal((await req('/api/complete-file?file='+expiry.files[0].id,'POST',undefined,expiryAuth)).status,200);
  sqlite.prepare("UPDATE submissions SET updated=0 WHERE id=?").run(expiry.id);
  const renewed=await (await createBatch(expiring)).json();assert.equal(renewed.id,expiry.id);assert.equal(renewed.files[0].completed,true);
  sqlite.prepare("UPDATE submissions SET status='partial',reserved=2 WHERE id=?").run(expiry.id);
  sqlite.prepare("UPDATE files SET state='abandoned',upload_id=NULL WHERE id=?").run(expiry.files[1].id);
  const revivedResponse=await createBatch(expiring);assert.equal(revivedResponse.status,200,await revivedResponse.clone().text());const revived=await revivedResponse.json();
  assert.equal(revived.id,expiry.id);assert.equal(revived.files[0].completed,true);assert.equal(revived.files[1].completed,false);assert.equal(revived.files[1].next,1);
  assert.equal(sqlite.prepare("SELECT reserved FROM submissions WHERE id=?").get(expiry.id).reserved,5);
  assert.equal((await req('/api/part?file='+expiry.files[1].id+'&part=1','PUT',new Uint8Array([3,4,5]),expiryAuth)).status,200);
  assert.equal((await req('/api/complete-file?file='+expiry.files[1].id,'POST',undefined,expiryAuth)).status,200);
  assert.equal((await req('/api/finish','POST',JSON.stringify({id:expiry.id}),expiryAuth)).status,200);
  const permission=data=>req('/api/family/memorial-permission','POST',JSON.stringify(data),familyAuth);
  const grant={file_id:'oldfile',granted:true,evidence:'Synthetic rights holder approval',confirmed:true};
  assert.equal((await req('/api/family/memorial-permission','POST',JSON.stringify(grant))).status,401);
  assert.equal((await permission({...grant,evidence:''})).status,400);
  assert.equal((await permission({...grant,confirmed:false})).status,400);
  assert.equal((await permission(grant)).status,200);
  const eligible=await (await req('/api/family/memorial-photos','GET',undefined,familyAuth)).json();
  assert.equal(eligible.photos.find(f=>f.id==='oldfile').public_permission,1);
  assert.equal(eligible.photos.find(f=>f.id===editedId).public_permission,0);
  assert.equal((await permission({file_id:'oldfile',granted:false})).status,200);
  const revoked=await (await req('/api/family/memorial-photos','GET',undefined,familyAuth)).json();
  assert.equal(revoked.photos.find(f=>f.id==='oldfile').public_permission,0);
  const config=await req('/api/config');
  assert.equal((await config.json()).mediaContext,true);
});
