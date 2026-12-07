import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,mkdtempSync,openAsBlob,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {getPlatformProxy} from 'wrangler';
import portal from '../src/worker.js';

const [recoveryRoot,expectedPhotoName,...extra]=process.argv.slice(2);
assert.ok(recoveryRoot&&extra.length===0,'Pass a freshly recovered family backup directory and an optional expected photo name.');
const root=resolve(recoveryRoot);
const manifest=read('archive.json');
assert.equal(manifest.version,1);
assert.equal(manifest.archive,'Marco Forever');
const synthetic=mkdtempSync(join(tmpdir(),'marco-isolated-restore-'));
const config=join(synthetic,'wrangler.jsonc');
writeFileSync(config,JSON.stringify({
  name:'marco-isolated-restore',compatibility_date:'2026-12-01',
  d1_databases:[{binding:'DB',database_name:'fresh-restore',database_id:'00000000-0000-4000-8000-000000000001'}],
  r2_buckets:[{binding:'MEDIA',bucket_name:'fresh-restore'}]
}));
const password=randomUUID(),authorization='Basic '+btoa('family:'+password);
const origin='http://localhost';
let platform;
try{
  platform=await getPlatformProxy({configPath:config,persist:false});
  const env={...platform.env,FAMILY_PASSWORD:password};
  const request=(path,auth=authorization)=>portal.fetch(new Request(origin+path,{headers:auth?{Authorization:auth}:{}}),env);
  assert.equal((await request('/api/family')).status,200);
  const run=async(sql,...values)=>env.DB.prepare(sql).bind(...values).run();
  const originals=new Map(),pendingEdits=[];
  for(const entry of readdirSync(root,{withFileTypes:true})){
    if(!entry.isDirectory()||entry.name==='display')continue;
    const group=read(join(entry.name,'memory.json'));
    const size=group.files.reduce((total,file)=>total+file.size,0);
    await run("INSERT INTO submissions(id,token_hash,name,story,consent,lang,status,reserved,created,updated) VALUES(?,'restored-closed',?,?,?,?,?,?,?,?)",
      group.id,group.name,group.story,group.consent,group.lang,group.status,size,group.created,group.created);
    if(group.family_import)await run('INSERT INTO family_import_sources(submission_id) VALUES(?)',group.id);
    for(const file of group.files){
      const path=safePath(join(entry.name,file.archivePath));
      const blob=await openAsBlob(path,{type:file.mime});
      assert.equal(blob.size,file.size);
      const key='restored-originals/'+randomUUID();
      await env.MEDIA.put(key,blob,{httpMetadata:{contentType:file.mime}});
      await run("INSERT INTO files(id,submission_id,name,mime,size,object_key,state) VALUES(?,?,?,?,?,?,'complete')",file.id,group.id,file.name,file.mime,file.size,key);
      originals.set(file.id,path);
      const contribution=file.contribution_context||{...file,approximate_date:file.date_source==='contributor'?file.approximate_date:''};
      const family=file.family_context||{approximate_date:['family','cleared','ai_estimate'].includes(file.date_source)?file.approximate_date:null};
      await run('INSERT INTO file_context(file_id,approximate_date,location,occasion,description) VALUES(?,?,?,?,?)',
        file.id,contribution.approximate_date||'',contribution.location||'',contribution.occasion||'',contribution.description||'');
      await run('INSERT INTO family_memory_details(file_id,favorite,trashed,approximate_date,location,occasion,description) VALUES(?,?,?,?,?,?,?)',
        file.id,file.favorite||0,file.trashed||0,family.approximate_date??null,family.location??null,family.occasion??null,family.description??null);
      if(contribution.people||family.people!=null)await run('INSERT INTO memory_people(file_id,contributed,family_override) VALUES(?,?,?)',
        file.id,contribution.people||'',family.people??null);
      if(file.date_source==='ai_estimate')await run("INSERT INTO family_date_provenance(file_id,source) VALUES(?,'ai_estimate')",file.id);
      if(file.camera_date)await run('INSERT INTO memory_camera_dates(file_id,capture_date,source) VALUES(?,?,?)',file.id,file.camera_date,file.camera_date_evidence||'camera_exif');
      if(file.montage_permission_evidence)await run('INSERT INTO montage_permissions(file_id,granted,evidence,updated) VALUES(?,?,?,?)',
        file.id,file.montage_permission_granted||0,file.montage_permission_evidence,group.created);
      if(file.display_name)await run('INSERT INTO family_photo_names(file_id,display_name) VALUES(?,?)',file.id,file.display_name);
      if(file.original_id)pendingEdits.push({id:file.id,original:file.original_id,group:group.id,date:group.created});
    }
    for(const text of optional(join(entry.name,'photo-text.json')))await run('INSERT INTO memory_photo_text(file_id,version,text,confidence,updated) VALUES(?,?,?,?,?)',
      text.file_id,text.version,text.text,text.confidence,text.updated);
    const speech=optional(join(entry.name,'transcripts.json'));
    for(const chunk of speech){
      await run("INSERT OR IGNORE INTO memory_transcriptions(file_id,state,updated) VALUES(?,?,?)",chunk.file_id,chunk.state,group.created);
      if(chunk.number!==null){
        const normalized=chunk.text.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en');
        await run('INSERT INTO memory_transcript_chunks(file_id,number,text,normalized,seconds) VALUES(?,?,?,?,?)',
          chunk.file_id,chunk.number,chunk.text,normalized,chunk.seconds);
        await run('UPDATE memory_transcriptions SET next_chunk=MAX(next_chunk,?) WHERE file_id=?',chunk.number+1,chunk.file_id);
      }
    }
  }
  for(const edit of pendingEdits){
    if(!originals.has(edit.original))await run("INSERT OR IGNORE INTO files(id,submission_id,name,mime,size,object_key,state) VALUES(?,?,'Deleted original','image/jpeg',0,'','deleted')",edit.original,edit.group);
    await run('INSERT INTO photo_edits(file_id,original_id,created) VALUES(?,?,?)',edit.id,edit.original,edit.date);
  }
  for(const album of manifest.albums)await run('INSERT OR IGNORE INTO family_albums(id,name,created) VALUES(?,?,?)',album.id,album.name,album.created);
  for(const album of manifest.albums){
    if(album.parent_id)await run('UPDATE family_albums SET parent_id=? WHERE id=?',album.parent_id,album.id);
    if(album.cover_file_id)await run('INSERT INTO family_album_covers(album_id,file_id) VALUES(?,?)',album.id,album.cover_file_id);
  }
  for(const row of manifest.memberships)await run('INSERT OR IGNORE INTO family_album_files(album_id,file_id) VALUES(?,?)',row.album_id,row.file_id);
  for(const row of manifest.order)await run('INSERT INTO montage_order(album_id,item_id,position) VALUES(?,?,?)',row.album_id,row.item_id,row.position);
  for(const row of manifest.montage.notes)await run('INSERT INTO montage_notes(album_id,file_id,caption,note) VALUES(?,?,?,?)',row.album_id,row.file_id,row.caption,row.note);
  for(const row of manifest.montage.soundtrack)await run('INSERT INTO montage_soundtrack(album_id,note) VALUES(?,?)',row.album_id,row.note);
  const displayKeys=new Map();
  for(const asset of manifest.display_assets){
    const key='restored-display/'+randomUUID();
    const mime=asset.archivePath.endsWith('.mp4')?'video/mp4':'image/jpeg';
    const blob=await openAsBlob(safePath(asset.archivePath),{type:mime});
    assert.equal(blob.size,asset.size);
    await env.MEDIA.put(key,blob,{httpMetadata:{contentType:mime}});
    await run("INSERT INTO memorial_display_assets(file_id,object_key,size,created,state) VALUES(?,?,?,?,'ready')",asset.file_id,key,asset.size,Date.now());
    displayKeys.set(asset.file_id,key);
  }
  for(const row of manifest.public_photo_permissions){
    await run('INSERT INTO memorial_photo_permission(file_id,granted,evidence,updated) VALUES(?,?,?,?)',row.file_id,row.granted,row.evidence,row.updated);
    if(row.display_authorized&&displayKeys.has(row.file_id))await run('INSERT INTO memorial_display_permission(file_id,object_key) VALUES(?,?)',row.file_id,displayKeys.get(row.file_id));
  }
  for(const row of manifest.memorial.curation||[])await run('INSERT INTO memorial_curation(album_id,file_id,hidden,listed,pin) VALUES(?,?,?,?,?)',row.album_id,row.file_id,1,row.listed,row.pin);
  await run("INSERT OR IGNORE INTO memorial_curation(album_id,file_id,hidden) SELECT album_id,file_id,1 FROM family_album_files WHERE album_id='marco-art'");
  // A recovered archive keeps every contribution private until the family reactivates it.
  for(const row of manifest.memorial.contributions||[])await run('INSERT INTO memorial_contributions(submission_id,kind,hidden) VALUES(?,?,1)',row.submission_id,row.kind);
  for(const version of manifest.memorial.versions)await run('INSERT INTO memorial_versions(id,content,created) VALUES(?,?,?)',version.id,JSON.stringify(version.content),version.created);
  const draft=manifest.memorial.draft;
  if(draft)await run('INSERT INTO memorial_draft(id,content,revision,updated) VALUES(1,?,?,?)',JSON.stringify(draft.content),draft.revision,draft.updated);

  for(const [id,path] of originals){
    const response=await request('/api/family/media/'+encodeURIComponent(id)+'?download=1');
    assert.equal(response.status,200);
    assert.equal(await digest(response.body),await digest(createReadStream(path)));
  }
  if(expectedPhotoName){
    const archive=await (await request('/api/family?q='+encodeURIComponent(expectedPhotoName))).json();
    assert.ok(archive.submissions.some(group=>group.files.some(file=>file.display_name===expectedPhotoName)),
      'Private photo name survived backup and restore');
  }
  const publication=await (await request('/api/family/memorial-publish')).json();
  assert.equal(publication.live,null);
  assert.equal(publication.versions.length,manifest.memorial.versions.length);
  for(const id of displayKeys.keys())assert.equal((await request('/memorial-photo/'+encodeURIComponent(id),null)).status,404);
  const restoredAlbums=await (await request('/api/family/albums')).json();
  const albumById=new Map(restoredAlbums.albums.map(album=>[album.id,album]));
  for(const album of manifest.albums){
    const restored=albumById.get(album.id);
    const name=album.id==='marco-memories'?'Homepage Memories':album.name;
    assert.deepEqual([restored?.name,restored?.parent_id],[name,album.parent_id]);
  }
  const pairs=rows=>rows.map(row=>JSON.stringify([row.album_id,row.file_id])).sort();
  assert.deepEqual(pairs(restoredAlbums.memberships),pairs(manifest.memberships));
  const keyed=rows=>rows.map(row=>JSON.stringify(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)))).sort();
  assert.deepEqual(keyed(restoredAlbums.order),keyed(manifest.order));
  assert.deepEqual(keyed(restoredAlbums.notes),keyed(manifest.montage.notes));
  assert.deepEqual(keyed(restoredAlbums.soundtrack),keyed(manifest.montage.soundtrack));
  if(draft){
    const saved=await (await request('/api/family/memorial')).json();
    assert.equal(saved.revision,draft.revision);
    assert.deepEqual(saved.draft,draft.content);
  }
  console.log('Restored and byte-verified '+originals.size+' originals in fresh isolated D1 and R2, including album and montage structure. Public display stayed disabled.');
}finally{
  await platform?.dispose();
  rmSync(synthetic,{recursive:true,force:true});
}
function safePath(path){
  const target=resolve(root,path),fromRoot=relative(root,target);
  assert.ok(fromRoot&&!fromRoot.startsWith('..')&&!isAbsolute(fromRoot),'An archive path is outside the recovery directory.');
  return target;
}
function read(path){return JSON.parse(readFileSync(safePath(path),'utf8'));}
function optional(path){
  try{return read(path);}catch(error){if(error.code==='ENOENT')return [];throw error;}
}
async function digest(stream){
  const sha=createHash('sha256');
  for await(const bytes of stream)sha.update(bytes);
  return sha.digest('hex');
}
