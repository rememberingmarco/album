import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MAX_PREVIEW_BYTES} from '../public/photo-preview-policy.js';
import {stripJpegMetadata} from '../src/display-jpeg.js';
import {DEFAULT_PUBLIC_MEMORY} from '../src/memorial-eligibility.js';
import {CAP,RESERVED_BYTES} from '../src/storage-budget.js';

const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.match(account||'',/^[a-f0-9]{32}$/);
assert.ok(token,'Cloudflare authorization is required');
const api='https://api.cloudflare.com/client/v4/accounts/'+account;
const videoLimit=32*1024*1024;
const sourceLimit=128*1024*1024;
const videoFormats={'video/mp4':'mov','video/quicktime':'mov','video/3gpp':'mov',
  'video/webm':'matroska','video/mpeg':'mpeg','video/x-msvideo':'avi'};

async function request(path,options={}){
  const response=await fetch(api+path,{...options,headers:{...options.headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(45000)});
  assert.ok(response.ok,'Archive request failed with HTTP '+response.status);
  return response;
}
async function json(path,options){
  const body=await (await request(path,options)).json();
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
  WHERE af.album_id='marco-memories' AND f.state='complete' AND COALESCE(m.trashed,0)=0
    AND COALESCE(h.hidden,0)=0 AND (f.mime LIKE 'image/%' OR f.mime LIKE 'video/%')
    AND ${DEFAULT_PUBLIC_MEMORY}
`;
const missing=candidates+' AND NOT EXISTS(SELECT 1 FROM memorial_display_assets d WHERE d.file_id=f.id)';
async function readObject(key,size){
  assert.ok(size>0&&size<=sourceLimit,'Source exceeds the rendition job limit');
  const response=await request(objectPath(key));
  const declared=response.headers.get('content-length');
  if(declared!==null)assert.equal(Number(declared),size);
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length,size);
  return bytes;
}

async function preparePhoto(file){
  if(file.preview_key){
    try{
      const safe=stripJpegMetadata(await readObject(file.preview_key,file.preview_size));
      if(safe&&safe.length<=MAX_PREVIEW_BYTES)return safe;
    }catch{/* Fall back to the original if a referenced preview is unavailable. */}
  }
  const bytes=await readObject(file.object_key,file.size);
  for(const edge of [2048,1536,1024]){
    const jpeg=execFileSync('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','pipe','-i','pipe:0',
      '-map','0:v:0','-frames:v','1','-map_metadata','-1','-vf',
      `scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease`,
      '-c:v','mjpeg','-q:v','4','-threads','1','-f','image2pipe','pipe:1'],
    {input:bytes,maxBuffer:MAX_PREVIEW_BYTES*4,timeout:20000,stdio:['pipe','pipe','ignore']});
    const safe=stripJpegMetadata(jpeg);
    if(safe&&safe.length<=MAX_PREVIEW_BYTES)return safe;
  }
  throw Error('Photo display copy could not be prepared');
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

let after='',created=0,deferred=0;
for(;;){
  const {results}=await sql(`SELECT f.id,f.object_key,f.size,f.mime,pp.object_key AS preview_key,pp.size AS preview_size
    ${missing} AND f.id>? ORDER BY f.id LIMIT 20`,[after]);
  if(!results.length)break;
  for(const file of results){
    after=file.id;
    const video=file.mime.startsWith('video/'),mime=video?'video/mp4':'image/jpeg';
    let bytes;
    try{bytes=await (video?prepareVideo(file):preparePhoto(file));}
    catch{deferred++;continue;}
    const key='prepared-media/'+randomUUID();
    const claim=await sql(`INSERT INTO memorial_display_assets(file_id,object_key,size,created,state)
      SELECT f.id,?,?,?,'writing' ${missing} AND f.id=? AND ${RESERVED_BYTES}+?<=?
      ON CONFLICT(file_id) DO NOTHING`,[key,bytes.length,Date.now(),file.id,bytes.length,CAP]);
    if(claim.meta.changes!==1)continue;
    await request(objectPath(key),{method:'PUT',headers:{'Content-Type':mime},body:bytes});
    const stored=await readObject(key,bytes.length);
    assert.ok(stored.equals(bytes),'Display copy storage verification failed');
    const done=await sql("UPDATE memorial_display_assets SET state='ready' WHERE file_id=? AND object_key=? AND state='writing'",[file.id,key]);
    assert.equal(done.meta.changes,1);
    created++;
  }
}
const {results:[summary]}=await sql(`SELECT COUNT(*) AS eligible,
  COUNT(*) FILTER (WHERE NOT EXISTS(SELECT 1 FROM memorial_display_assets d WHERE d.file_id=f.id AND d.state='ready')) AS pending
  ${candidates}`);
console.log(JSON.stringify({created,deferred,...summary}));
