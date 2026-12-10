import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MAX_PHOTO_DETAIL_BYTES,MAX_VIDEO_THUMBNAIL_BYTES,PHOTO_DETAIL_EDGES} from '../public/photo-preview-policy.js';
import {stripJpegMetadata} from '../src/display-jpeg.js';
import {DEFAULT_PUBLIC_MEMORY} from '../src/memorial-eligibility.js';
import {CAP,RESERVED_BYTES} from '../src/storage-budget.js';

const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.match(account||'',/^[a-f0-9]{32}$/);
assert.ok(token,'Cloudflare authorization is required');
const api='https://api.cloudflare.com/client/v4/accounts/'+account;
const mode=process.argv[2];
const recoverGallery=mode==='--recover-public-gallery';
const auditGallery=mode==='--audit-public-gallery';
const sharp=recoverGallery?(await import('sharp')).default:null;
const videoLimit=32*1024*1024;
const sourceLimit=128*1024*1024;
const videoFormats={'video/mp4':'mov','video/quicktime':'mov','video/3gpp':'mov',
  'video/webm':'matroska','video/mpeg':'mpeg','video/x-msvideo':'avi'};

function deferQuota(details){
  if((!mode||recoverGallery||auditGallery)&&/exceeded D1's free tier daily row (read|write) limit/i.test(details)){
    console.log('Rendition backfill deferred because Cloudflare D1 reached its daily limit.');
    process.exit(0);
  }
}
async function request(path,options={}){
  const response=await fetch(api+path,{...options,headers:{...options.headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(45000)});
  if(!response.ok)deferQuota(await response.clone().text());
  assert.ok(response.ok,'Archive request failed with HTTP '+response.status);
  return response;
}
async function json(path,options){
  const body=await (await request(path,options)).json();
  if(!body.success)deferQuota(JSON.stringify(body.errors));
  assert.ok(body.success,'Archive request failed');
  return body.result;
}
const databases=await json('/d1/database?name=remembering-marco-archive');
const database=databases.find(item=>item.name==='remembering-marco-archive');
assert.ok(database,'Archive database is unavailable');
async function sql(statement,params=[]){
  const [result]=await json('/d1/database/'+database.uuid+'/query',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sql:statement,params})
  });
  if(!result.success)deferQuota(JSON.stringify(result));
  assert.ok(result.success,'Archive query failed');
  return result;
}
const objectPath=key=>'/r2/buckets/remembering-marco-media/objects/'+key.split('/').map(encodeURIComponent).join('/');
const candidates=`
  FROM family_album_files af JOIN files f ON f.id=af.file_id
  JOIN submissions s ON s.id=f.submission_id
  LEFT JOIN family_memory_details m ON m.file_id=f.id
  LEFT JOIN memorial_contributions c ON c.submission_id=s.id
  LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
  LEFT JOIN memorial_curation h ON h.album_id=af.album_id AND h.file_id=f.id
  LEFT JOIN photo_previews pp ON pp.file_id=f.id AND pp.state='ready'
  LEFT JOIN memorial_display_assets d ON d.file_id=f.id
  WHERE af.album_id='marco-memories' AND f.state='complete' AND COALESCE(m.trashed,0)=0
    AND COALESCE(h.hidden,0)=0 AND (f.mime LIKE 'image/%' OR f.mime LIKE 'video/%')
    AND ${DEFAULT_PUBLIC_MEMORY}
`;
async function readObject(key,size){
  assert.ok(size>0&&size<=sourceLimit,'Source exceeds the rendition job limit');
  const response=await request(objectPath(key));
  const declared=response.headers.get('content-length');
  if(declared!==null)assert.equal(Number(declared),size);
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length,size);
  return bytes;
}

async function jpegEdge(bytes){
  if(sharp){
    const {width,height}=await sharp(bytes).metadata();
    return Math.max(width,height);
  }
  const result=execFileSync('ffprobe',['-v','error','-select_streams','v:0',
    '-show_entries','stream=width,height','-of','csv=s=x:p=0','-i','pipe:0'],
    {input:bytes,encoding:'utf8',stdio:['pipe','pipe','ignore'],timeout:10000}).trim();
  const dimensions=result.split('x').map(Number);
  assert.ok(dimensions.length===2&&dimensions.every(value=>Number.isFinite(value)&&value>0));
  return Math.max(...dimensions);
}
async function encodePublicPhoto(source,edges,maxBytes){
  for(const edge of edges){
    const jpeg=sharp?await sharp(source).autoOrient().flatten({background:'#fff'}).resize({
      width:edge,height:edge,fit:'inside',withoutEnlargement:true
    }).jpeg({quality:88}).toBuffer():execFileSync('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','pipe','-i','pipe:0',
      '-map','0:v:0','-frames:v','1','-map_metadata','-1','-vf',
      `scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease`,
      '-c:v','mjpeg','-q:v','3','-threads','1','-f','image2pipe','pipe:1'],
    {input:source,maxBuffer:maxBytes*8,timeout:20000,stdio:['pipe','pipe','ignore']});
    const safe=stripJpegMetadata(jpeg);
    if(safe&&safe.length<=maxBytes)return safe;
  }
  throw Error('Photo display copy could not be prepared');
}
async function encodeOriginal(file,edges,maxBytes){
  const source=await readObject(file.object_key,file.size);
  try{return await encodePublicPhoto(source,edges,maxBytes);}
  catch(error){
    if(!['image/heic','image/heif'].includes(file.mime))throw error;
    const {default:convert}=await import('heic-convert').catch(error=>{
      if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;
      return {};
    });
    if(convert){
      const jpeg=await convert({buffer:source,format:'JPEG',quality:0.95});
      return encodePublicPhoto(Buffer.from(jpeg),edges,maxBytes);
    }
    const dir=mkdtempSync(join(tmpdir(),'marco-heif-'));
    try{
      const input=join(dir,'original.heic'),output=join(dir,'converted.jpg');
      writeFileSync(input,source);
      execFileSync('heif-convert',['-q','95',input,output],{timeout:20000,stdio:'ignore'});
      return encodePublicPhoto(readFileSync(output),edges,maxBytes);
    }finally{rmSync(dir,{recursive:true,force:true});}
  }
}
async function preparePhoto(file){
  if(file.preview_key){
    try{
      return await encodePublicPhoto(await readObject(file.preview_key,file.preview_size),[480,320,240],MAX_VIDEO_THUMBNAIL_BYTES);
    }catch{/* Fall back to the original if a referenced preview is unavailable. */}
  }
  return encodeOriginal(file,[480,320,240],MAX_VIDEO_THUMBNAIL_BYTES);
}

async function prepareVideo(file){
  const format=videoFormats[file.mime];
  assert.ok(format,'Unsupported video container');
  const temp=mkdtempSync(join(tmpdir(),'marco-display-'));
  try{
    const input=join(temp,'original'),output=join(temp,'display.mp4');
    writeFileSync(input,await readObject(file.object_key,file.size));
    const read=['-nostdin','-v','error','-protocol_whitelist','file','-f',format];
    const duration=Number(execFileSync('ffprobe',['-v','error','-protocol_whitelist','file','-f',format,
      '-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',input],
    {encoding:'utf8',timeout:15000,stdio:['ignore','pipe','ignore']}));
    const bitrate=Math.min(1500000,Math.floor(videoLimit*6/duration)-96000);
    assert.ok(Number.isFinite(duration)&&duration>0&&bitrate>=64000,'Video needs a separate display copy');
    execFileSync('ffmpeg',[...read,'-i',input,'-map','0:v:0','-map','0:a:0?','-map_metadata','-1','-map_chapters','-1',
      '-vf',"scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-b:v',String(bitrate),'-maxrate',String(bitrate),
      '-bufsize',String(bitrate*2),'-c:a','aac','-b:a','96k','-movflags','+faststart',output],
    {timeout:120000,stdio:'ignore'});
    const {size}=statSync(output);
    assert.ok(size>32&&size<=videoLimit,'Video display copy exceeds the transfer limit');
    return readFileSync(output);
  }finally{rmSync(temp,{recursive:true,force:true});}
}

async function saveRendition(file,eligibility,args,{table='memorial_display_assets',encode}={}){
  const existing=(await sql('SELECT state FROM '+table+' WHERE file_id=?',[file.id])).results[0];
  if(existing)return existing.state==='ready'?'ready':'deferred';
  const video=file.mime.startsWith('video/'),mime=video?'video/mp4':'image/jpeg';
  let bytes;
  try{bytes=await (encode?encode():video?prepareVideo(file):preparePhoto(file));}
  catch{return 'deferred';}
  const key='prepared-media/'+randomUUID();
  const claim=await sql(`INSERT INTO ${table}(file_id,object_key,size,created,state)
    SELECT f.id,?,?,?,'writing' ${eligibility} AND f.id=? AND ${RESERVED_BYTES}+?<=?
    ON CONFLICT(file_id) DO NOTHING`,[key,bytes.length,Date.now(),...args,file.id,bytes.length,CAP]);
  if(!claim.meta.changes)return 'deferred';
  await request(objectPath(key),{method:'PUT',headers:{'Content-Type':mime},body:bytes});
  const stored=await readObject(key,bytes.length);
  assert.ok(stored.equals(bytes),'Display copy storage verification failed');
  const done=await sql("UPDATE "+table+" SET state='ready' WHERE file_id=? AND object_key=? AND state='writing'",[file.id,key]);
  assert.ok(done.meta.changes>0,'Display copy state was not updated');
  return 'created';
}

const publicPhotos=`
  FROM family_album_files af JOIN files f ON f.id=af.file_id
  JOIN submissions s ON s.id=f.submission_id
  JOIN memorial_display_assets d ON d.file_id=f.id AND d.state='ready'
  LEFT JOIN family_memory_details m ON m.file_id=f.id
  LEFT JOIN memorial_contributions c ON c.submission_id=s.id
  LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
  LEFT JOIN memorial_display_permission x ON x.file_id=f.id AND x.object_key=d.object_key
  LEFT JOIN memorial_curation h ON h.album_id=af.album_id AND h.file_id=f.id
  WHERE f.state='complete' AND f.mime LIKE 'image/%' AND s.status IN ('submitted','partial')
    AND COALESCE(m.trashed,0)=0 AND COALESCE(h.hidden,0)=0
    AND ((af.album_id='marco-memories' AND ${DEFAULT_PUBLIC_MEMORY})
      OR (p.granted=1 AND x.file_id IS NOT NULL AND (af.album_id='marco-art'
        OR (af.album_id='marco-memories' AND (h.listed=1 OR f.id IN (
          SELECT j.value FROM memorial_live l JOIN memorial_versions v ON v.id=l.version_id
          JOIN json_each(v.content,'$.gallery') j WHERE json_extract(v.content,'$.mode')<>'gathering'
        ))))))
`;

async function backfillPhotoQuality(){
  const {results:photos}=await sql(`SELECT DISTINCT f.id,f.object_key,f.size,f.mime,
      d.object_key AS grid_key,d.size AS grid_size ${publicPhotos}
      AND NOT EXISTS(SELECT 1 FROM memorial_viewer_assets a WHERE a.file_id=f.id)
    ORDER BY f.id`);
  let detailed=0, smallerGrids=0, pending=0;
  for(const photo of photos){
    let base,edge;
    try{
      base=await readObject(photo.grid_key,photo.grid_size);
      edge=await jpegEdge(base);
    }catch{pending++;continue;}
    if(edge>480||base.length>MAX_VIDEO_THUMBNAIL_BYTES){
      const result=await saveRendition(photo,publicPhotos,[],{
        table:'memorial_thumbnail_assets',encode:()=>encodePublicPhoto(base,[480,320,240],MAX_VIDEO_THUMBNAIL_BYTES)
      });
      if(result==='created')smallerGrids++;
      if(result==='deferred'){pending++;continue;}
    }
    const result=await saveRendition(photo,publicPhotos,[],{
      table:'memorial_viewer_assets',encode:()=>encodeOriginal(photo,PHOTO_DETAIL_EDGES,MAX_PHOTO_DETAIL_BYTES)
    });
    if(result==='created')detailed++;else if(result==='deferred')pending++;
  }
  console.log(JSON.stringify({detailed,smallerGrids,pendingPhotoDetails:pending}));
}

async function auditRecentGallery(){
  // Compare contributor records with the anonymous HTML without logging memory identifiers.
  const since=Date.now()-3*24*60*60*1000;
  const {results:photos}=await sql(`SELECT f.id,s.status,f.state,d.state AS copy_state,
    CASE WHEN c.hidden=1 OR h.hidden=1 OR p.granted=0 OR m.trashed=1 THEN 1 ELSE 0 END AS withheld,
    af.file_id IS NOT NULL AS member,fp.digest,
    (SELECT prepared.created FROM memorial_viewer_assets prepared WHERE prepared.file_id=f.id) AS detail_created
    FROM memorial_contributions c JOIN submissions s ON s.id=c.submission_id JOIN files f ON f.submission_id=s.id
    LEFT JOIN family_album_files af ON af.file_id=f.id AND af.album_id='marco-memories'
    LEFT JOIN memorial_curation h ON h.file_id=f.id AND h.album_id='marco-memories'
    LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
    LEFT JOIN family_memory_details m ON m.file_id=f.id
    LEFT JOIN memorial_display_assets d ON d.file_id=f.id
    LEFT JOIN memory_fingerprints fp ON fp.file_id=f.id
    WHERE c.kind='memory' AND f.mime LIKE 'image/%' AND s.created>=?`,[since]);
  const response=await fetch('https://marcoforever.com/',{cache:'no-store',signal:AbortSignal.timeout(15000)});
  assert.ok(response.ok,'Public homepage did not respond');
  const html=await response.text();
  assert.ok(!html.includes('data-t="memorialUnavailable"'),'The public gallery is temporarily unavailable');
  const [preview,template]=html.split('id="memories"')[1]?.split('<template data-gallery-items>')||[];
  const tileIds=part=>new Set([...part.matchAll(/href="\/(?:memorial-media\/marco-memories\/|memorial-photo\/)([^"]+)" data-view="image"/g)]
    .map(match=>decodeURIComponent(match[1])));
  const listed=tileIds(template?.split('</template>')[0]||''),featured=tileIds(preview||'');
  const {results:duplicatePhotos}=await sql('SELECT file_id,digest FROM memory_fingerprints WHERE digest IN (SELECT digest FROM memory_fingerprints GROUP BY digest HAVING COUNT(*)>1)');
  const visibleDigests=new Set(duplicatePhotos.filter(photo=>listed.has(photo.file_id)).map(photo=>photo.digest));
  const report={duplicateRepresented:0,received:0,incomplete:0,withheld:0,missingMembership:0,missingCopy:0,listed:0,homepagePreview:0,readyWithoutTile:0};
  for(const photo of photos){
    if(photo.state==='complete')report.received++;
    if(photo.status!=='submitted'||photo.state!=='complete')report.incomplete++;
    else if(photo.withheld)report.withheld++;
    else if(!photo.member)report.missingMembership++;
    else if(photo.copy_state!=='ready')report.missingCopy++;
    else if(!listed.has(photo.id)){
      if(visibleDigests.has(photo.digest))report.duplicateRepresented++;
      else report.readyWithoutTile++;
    }
    else{
      report.listed++;
      if(featured.has(photo.id))report.homepagePreview++;
    }
  }
  console.log(JSON.stringify({recentPublicSubmissions:report}));
  const sample=photos.filter(photo=>listed.has(photo.id)).sort((a,b)=>(b.detail_created||0)-(a.detail_created||0)).slice(0,3);
  const {default:verifyImage}=await import('sharp');
  for(const photo of sample){
    const url='https://marcoforever.com/memorial-media/marco-memories/'+encodeURIComponent(photo.id);
    for(const view of ['thumb','detail']){
      const image=await fetch(url+'?view='+view,{signal:AbortSignal.timeout(15000)});
      assert.ok(image.ok&&image.headers.get('Content-Type')?.startsWith('image/jpeg'),'Gallery JPEG could not be retrieved');
      const {info}=await verifyImage(Buffer.from(await image.arrayBuffer())).raw().toBuffer({resolveWithObject:true});
      assert.ok(info.width>0&&info.height>0,'Gallery JPEG did not decode');
    }
  }
  console.log(JSON.stringify({productionPhotoPairsDecoded:sample.length}));
}

const photoSnapshot=recoverGallery?null:mode;
if(auditGallery){
  await auditRecentGallery();
}else if(photoSnapshot){
  assert.match(photoSnapshot,/^--publish-existing-photos-before=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const cutoff=Date.parse(photoSnapshot.split('=')[1]);
  assert.ok(Number.isFinite(cutoff)&&cutoff<Date.now());
  const scope=`
    FROM family_album_files af JOIN files f ON f.id=af.file_id
    JOIN submissions s ON s.id=f.submission_id
    LEFT JOIN photo_edits edit ON edit.file_id=f.id
    LEFT JOIN family_memory_details m ON m.file_id=f.id
    LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
    LEFT JOIN memorial_curation h ON h.album_id=af.album_id AND h.file_id=f.id
    LEFT JOIN photo_previews pp ON pp.file_id=f.id AND pp.state='ready'
    WHERE af.album_id='marco-memories' AND f.state='complete' AND f.mime LIKE 'image/%'
      AND s.status IN ('submitted','partial') AND s.token_hash<>'restored-closed'
      AND COALESCE(m.trashed,0)=0 AND s.created<=? AND s.updated<=? AND COALESCE(edit.created,0)<=?
  `;
  const safe=scope+" AND COALESCE(h.hidden,0)=0 AND COALESCE(p.granted,1)=1";
  const args=[cutoff,cutoff,cutoff];
  const {results:photos}=await sql(`
    WITH RECURSIVE lineage(file_id,root_id) AS (
      SELECT id,id FROM files WHERE NOT EXISTS(SELECT 1 FROM photo_edits e WHERE e.file_id=files.id)
      UNION ALL
      SELECT e.file_id,l.root_id FROM photo_edits e JOIN lineage l ON e.original_id=l.file_id
    ), versions AS (
      SELECT f.id,f.object_key,f.mime,f.size,pp.object_key AS preview_key,pp.size AS preview_size,
        ROW_NUMBER() OVER(PARTITION BY lineage.root_id ORDER BY COALESCE(edit.created,0) DESC,f.id DESC) AS version_rank,
        MAX(CASE WHEN h.hidden=1 OR p.granted=0 THEN 1 ELSE 0 END) OVER(PARTITION BY lineage.root_id) AS withheld
      ${scope.replace(' JOIN submissions',' JOIN lineage ON lineage.file_id=f.id JOIN submissions')}
    ) SELECT * FROM versions WHERE version_rank=1 AND withheld=0 ORDER BY id
  `,args);
  let published=0,pending=0;
  const evidence='Owner confirmed these existing uploaded photos are public on December 6, 2026.';
  for(const file of photos){
    const state=await saveRendition(file,safe,args);
    if(state==='deferred'){pending++;continue;}
    await sql(`INSERT INTO memorial_photo_permission(file_id,granted,evidence,updated)
      SELECT f.id,1,?,? ${safe} AND f.id=? ON CONFLICT(file_id) DO NOTHING`,[evidence,Date.now(),...args,file.id]);
    await sql(`INSERT INTO memorial_display_permission(file_id,object_key)
      SELECT f.id,(SELECT d.object_key FROM memorial_display_assets d WHERE d.file_id=f.id AND d.state='ready')
      ${safe} AND f.id=? AND p.granted=1 AND EXISTS(SELECT 1 FROM memorial_display_assets d WHERE d.file_id=f.id AND d.state='ready')
      ON CONFLICT(file_id) DO NOTHING`,[...args,file.id]);
    await sql(`INSERT INTO memorial_curation(album_id,file_id,listed)
      SELECT af.album_id,f.id,1 ${safe} AND f.id=? AND p.granted=1
      AND EXISTS(SELECT 1 FROM memorial_display_assets d JOIN memorial_display_permission x
        ON x.file_id=d.file_id AND x.object_key=d.object_key WHERE d.file_id=f.id AND d.state='ready')
      ON CONFLICT(album_id,file_id) DO UPDATE SET listed=1 WHERE memorial_curation.hidden=0`,[...args,file.id]);
    const {results:[listed]}=await sql(`SELECT h.listed ${safe} AND f.id=? AND p.granted=1`,[...args,file.id]);
    if(listed?.listed)published++;else pending++;
  }
  console.log(JSON.stringify({existingPhotos:photos.length,published,pending}));
  assert.equal(pending,0,'Some approved photos still need display copies');
}else{
  const scope=candidates+(recoverGallery?" AND f.mime LIKE 'image/%'":"");
  const needDisplay=scope+" AND d.file_id IS NULL";
  const summary=async()=>(await sql(`SELECT COUNT(*) AS eligible,
    COUNT(*) FILTER (WHERE d.file_id IS NULL) AS missing,
    COUNT(*) FILTER (WHERE d.state<>'ready') AS unfinished,
    COUNT(*) FILTER (WHERE s.created>=? AND d.file_id IS NULL) AS recentMissing
    ${scope}`,
    [Date.now()-3*24*60*60*1000])).results[0];
  if(recoverGallery)console.log(JSON.stringify({before:await summary()}));
  let after='',created=0,deferred=0;
  for(;;){
    const {results}=await sql(`SELECT f.id,f.object_key,f.size,f.mime,pp.object_key AS preview_key,pp.size AS preview_size
      ${needDisplay} AND f.id>? ORDER BY f.id LIMIT 20`,[after]);
    if(!results.length)break;
    for(const file of results){
      after=file.id;
      const state=await saveRendition(file,needDisplay,[]);
      if(state==='created')created++;
      if(state==='deferred')deferred++;
    }
  }
  console.log(JSON.stringify({created,deferred,after:await summary()}));
  if(recoverGallery){
    await backfillPhotoQuality();
    assert.equal(deferred,0,'Some eligible originals still need a gallery copy');
  }else{
    const {results:[photoInventory]}=await sql(`WITH RECURSIVE versions(file_id,root_id) AS (
      SELECT f.id,f.id FROM files f WHERE f.mime LIKE 'image/%' AND NOT EXISTS(SELECT 1 FROM photo_edits e WHERE e.file_id=f.id)
      UNION ALL SELECT e.file_id,v.root_id FROM photo_edits e JOIN versions v ON v.file_id=e.original_id)
      SELECT COUNT(*) AS activePhotoFiles,COUNT(DISTINCT v.root_id) AS photoVersionGroups
      FROM versions v JOIN files f ON f.id=v.file_id JOIN submissions s ON s.id=f.submission_id
      JOIN family_album_files a ON a.file_id=f.id AND a.album_id='marco-memories'
      LEFT JOIN family_memory_details m ON m.file_id=f.id
      WHERE f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0`);
    console.log(JSON.stringify(photoInventory));
    await backfillPhotoQuality();
  }
}
