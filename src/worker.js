import {communityPlaylistId,communityPlaylistTracks,searchCommunitySongs,appendCommunitySong} from './community-youtube.js';
import {editorAsset} from '../public/editor-library-resource.js';
import {CAP, RESERVED_BYTES} from './storage-budget.js';
import {DEFAULT_PART_SIZE,uploadSizing} from './upload-sizing.js';
import {stripJpegMetadata} from './display-jpeg.js';
import {AUDIO_RATE, MAX_AUDIO_CHUNK, validMonoWav} from '../public/audio-chunks.js';
import {DIRECT_IMAGE_TYPES, MAX_PREVIEW_BYTES, MAX_PHOTO_DETAIL_BYTES, MAX_VIDEO_THUMBNAIL_BYTES, ORIGINAL_AI_BYTES, needsCompatiblePreview} from '../public/photo-preview-policy.js';
import {originalPhotoEvidence,quickTimeCaptureEvidence} from './photo-metadata.js';
import {EMBEDDING_VERSION,EMBEDDING_MODEL,parseEmbeddings,rankVectors,serializeVector} from './semantic-search.js';
import {DEFAULT_PUBLIC_MEMORY,FAMILY_PUBLIC_PHOTO,LEGACY_PUBLIC_SUBMISSION} from './memorial-eligibility.js';
import {emptyMemorial,normalizeMemorial,memorialIds,renderMemorial,renderUploadPage,playlistEmbed,youtubeId} from './memorial.js';
import {eligibleImage,describeImage,suggestPhotoDate,captionTopics,INDEX_VERSION,productionBudget,productionIndexingEnabled} from './memory-index.js';
import {matchesMemory,discoverCategories,searchWords} from '../public/family-search.js';
import {zipStream,textEntry,safeSegment} from './zip.js';
const MAX_FILE = CAP; // A single original shares the archive's available storage.
const MAX_SESSION = CAP;
const MEMORIES='marco-memories';
const ARTWORK='marco-art';
const MAX_PUBLIC_VIDEO_BYTES=32*1024*1024;
const IMAGE_BINDING_MAX_BYTES=20_000_000;
const IMAGE_BINDING_MONTHLY_FREE=5_000;
const IMAGE_BINDING_TYPES="'image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif'";
const MAX_FILES = 20; // internal manifest batch, not a contributor selection limit
const PREVIEW_TYPES_SQL = DIRECT_IMAGE_TYPES.map(type => "'"+type+"'").join(',');
const PREVIEW_CANDIDATE = "f.mime LIKE 'image/%' AND f.size>0 AND (f.mime NOT IN ("+PREVIEW_TYPES_SQL+") OR f.size>"+ORIGINAL_AI_BYTES+")";
const IMPORTED_SQL = "(EXISTS(SELECT 1 FROM family_import_sources i WHERE i.submission_id=f.submission_id) OR EXISTS(SELECT 1 FROM import_batches b WHERE b.submission_id=f.submission_id))";
const TRIBUTE_SQL = "(s.consent=1 OR EXISTS(SELECT 1 FROM montage_permissions mp WHERE mp.file_id=f.id AND mp.granted=1))";
const CAMERA_DATE_SQL = "(SELECT capture_date FROM memory_camera_dates WHERE file_id=f.id)";
const CAMERA_SOURCE_SQL = "(SELECT source FROM memory_camera_dates WHERE file_id=f.id)";
const FAMILY_DATE_SOURCE_SQL = "(SELECT source FROM family_date_provenance WHERE file_id=f.id)";
const DATE_VALUE_SQL = "COALESCE(m.approximate_date,NULLIF(c.approximate_date,''),(SELECT NULLIF(capture_date,'') FROM memory_camera_dates WHERE file_id=f.id AND source='verified_capture'),'')";
const DATE_SOURCE_SQL = "(CASE WHEN m.approximate_date='' THEN 'cleared' WHEN m.approximate_date IS NOT NULL THEN COALESCE("+FAMILY_DATE_SOURCE_SQL+",'family') WHEN NULLIF(c.approximate_date,'') IS NOT NULL THEN 'contributor' WHEN "+CAMERA_SOURCE_SQL+"='verified_capture' THEN 'camera_exif' ELSE 'unknown' END)";
const EXPORT_DATE_SQL = DATE_VALUE_SQL+" AS approximate_date,"+DATE_SOURCE_SQL+" AS date_source,"+CAMERA_DATE_SQL+" AS camera_date,"+CAMERA_SOURCE_SQL+" AS camera_date_evidence,(SELECT original_id FROM photo_edits WHERE file_id=f.id) AS original_id";
const MAX_AGE = 48 * 3600 * 1000;
const allowed = new Set([
  'image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif','image/avif','image/bmp',
  'video/mp4','video/quicktime','video/webm','video/3gpp','video/mpeg','video/x-msvideo',
  'audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm','audio/flac','audio/x-m4a','audio/x-caf','audio/3gpp'
]);
const extTypes = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',heic:'image/heic',heif:'image/heif',avif:'image/avif',bmp:'image/bmp',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',m4v:'video/mp4',mpg:'video/mpeg',avi:'video/x-msvideo',mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',ogg:'audio/ogg',flac:'audio/flac',caf:'audio/x-caf',opus:'audio/ogg','3gp':'video/3gpp'};
const security = {
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY',
  'Permissions-Policy':'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
};
function response(body,status=200,headers={}) { return new Response(body,{status,headers:{...security,...headers}}); }
function json(body,status=200) { return response(JSON.stringify(body),status,{'Content-Type':'application/json; charset=utf-8'}); }
class Problem extends Error { constructor(code,status=400) { super(code); this.code=code; this.status=status; } }
function requireThat(test,code,status=400){if(!test)throw new Problem(code,status);}
const now=()=>Date.now();
const databaseDailyLimit=error=>/exceeded D1's free tier daily row (read|write) limit/i.test(String(error?.message));
const db=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const first=(env,sql,...args)=>db(env,sql,...args).first();
const all=async(env,sql,...args)=>(await db(env,sql,...args).all()).results;
const run=(env,sql,...args)=>db(env,sql,...args).run();
// The media snapshot contains only authorization decisions and display keys.
const visibilityTables={
  files:'state,mime,submission_id',
  submissions:'status,consent,token_hash,created',
  family_memory_details:'trashed',
  family_album_files:'',
  memorial_display_assets:'',
  memorial_viewer_assets:'',
  memorial_thumbnail_assets:'',
  memorial_photo_permission:'granted',
  memorial_display_permission:'',
  memorial_contributions:'kind,hidden',
  memorial_curation:'hidden,listed,pin',
  memorial_live:'',
  photo_edits:'',
  memory_fingerprints:'',
  family_import_sources:'',
  import_batches:''
};
function visibilityTriggers(env){
  return Object.entries(visibilityTables).flatMap(([table,columns])=>['INSERT','UPDATE','DELETE'].map(action=>{
    const event=action==='UPDATE'&&columns?'UPDATE OF '+columns:action;
    return env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS visibility_${table}_${action.toLowerCase()}
      AFTER ${event} ON ${table} BEGIN UPDATE memorial_media_revision SET revision=revision+1 WHERE id=1; END`);
  }));
}
let schema;
async function ready(env){
  if(!schema) schema=env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, name TEXT NOT NULL, story TEXT NOT NULL, consent INTEGER NOT NULL, lang TEXT NOT NULL, status TEXT NOT NULL, reserved INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS import_batches (batch_key TEXT PRIMARY KEY, manifest_hash TEXT NOT NULL, submission_id TEXT NOT NULL UNIQUE, file_ids TEXT NOT NULL, FOREIGN KEY(submission_id) REFERENCES submissions(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, submission_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, object_key TEXT NOT NULL, upload_id TEXT, state TEXT NOT NULL, FOREIGN KEY(submission_id) REFERENCES submissions(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS photo_previews (file_id TEXT PRIMARY KEY, object_key TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('writing','ready','cleaning')), FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS photo_preview_cleanup ON photo_previews(state,created)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_import_sources (submission_id TEXT PRIMARY KEY, FOREIGN KEY(submission_id) REFERENCES submissions(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS montage_permissions (file_id TEXT PRIMARY KEY, granted INTEGER NOT NULL CHECK(granted IN (0,1)), evidence TEXT NOT NULL, updated INTEGER NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS parts (file_id TEXT NOT NULL, number INTEGER NOT NULL, etag TEXT NOT NULL, PRIMARY KEY(file_id,number), FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_camera_dates (file_id TEXT PRIMARY KEY, capture_date TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS file_context (file_id TEXT PRIMARY KEY, approximate_date TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', occasion TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS admission (id TEXT PRIMARY KEY, network TEXT NOT NULL, created INTEGER NOT NULL, bytes INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_date_provenance (file_id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source='ai_estimate'), FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_memory_details (file_id TEXT PRIMARY KEY, favorite INTEGER NOT NULL DEFAULT 0, trashed INTEGER NOT NULL DEFAULT 0, approximate_date TEXT, location TEXT, occasion TEXT, description TEXT, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_photo_names (file_id TEXT PRIMARY KEY REFERENCES files(id), display_name TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_photo_permission (file_id TEXT PRIMARY KEY, granted INTEGER NOT NULL CHECK(granted IN (0,1)), evidence TEXT NOT NULL, updated INTEGER NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_display_assets (file_id TEXT PRIMARY KEY REFERENCES files(id), object_key TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('writing','ready','cleaning')))"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS memorial_display_cleanup ON memorial_display_assets(state,created)"),
    ...['memorial_viewer_assets','memorial_thumbnail_assets'].flatMap(table=>[
      env.DB.prepare("CREATE TABLE IF NOT EXISTS "+table+" (file_id TEXT PRIMARY KEY REFERENCES files(id), object_key TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('ready','writing','cleaning')))"),
      env.DB.prepare("CREATE INDEX IF NOT EXISTS "+table+"_cleanup ON "+table+"(state,created)")
    ]),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_display_permission (file_id TEXT PRIMARY KEY REFERENCES files(id), object_key TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_versions (id TEXT PRIMARY KEY,content TEXT NOT NULL,created INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_live (id INTEGER PRIMARY KEY CHECK(id=1),version_id TEXT NOT NULL,FOREIGN KEY(version_id) REFERENCES memorial_versions(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_draft (id INTEGER PRIMARY KEY CHECK(id=1),content TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS import_album_paths (job_id TEXT NOT NULL, path TEXT NOT NULL, album_id TEXT NOT NULL, PRIMARY KEY(job_id,path), FOREIGN KEY(album_id) REFERENCES family_albums(id) ON DELETE CASCADE)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS photo_edit_transfers (id TEXT PRIMARY KEY, original_id TEXT NOT NULL REFERENCES files(id), object_key TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, mime TEXT NOT NULL, state TEXT NOT NULL, updated INTEGER NOT NULL, upload_id TEXT)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS photo_edit_transfer_cleanup ON photo_edit_transfers(state,updated)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS photo_edit_transfer_parts (edit_id TEXT NOT NULL REFERENCES photo_edit_transfers(id) ON DELETE CASCADE, number INTEGER NOT NULL, etag TEXT NOT NULL, PRIMARY KEY(edit_id,number))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS photo_edits (file_id TEXT PRIMARY KEY, original_id TEXT NOT NULL, created INTEGER NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id), FOREIGN KEY(original_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS photo_similarity (file_id TEXT PRIMARY KEY,visual_hash TEXT NOT NULL,FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_fingerprints (file_id TEXT PRIMARY KEY, digest TEXT NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_ai_heartbeat (id INTEGER PRIMARY KEY CHECK(id=1), started INTEGER NOT NULL, finished INTEGER, status TEXT NOT NULL, enabled INTEGER NOT NULL, processed INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_ai_failures (version INTEGER NOT NULL,stage TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(version,stage))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_ai_usage (day TEXT PRIMARY KEY, neurons REAL NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, uncertain INTEGER NOT NULL DEFAULT 0, in_flight INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_ai_daily (day TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_embeddings (file_id TEXT PRIMARY KEY, version INTEGER NOT NULL, caption_updated INTEGER NOT NULL, vector TEXT NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_search_revisions (file_id TEXT PRIMARY KEY REFERENCES files(id), updated INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_embedding_usage (day TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0, reported_neurons REAL NOT NULL DEFAULT 0, missing_receipts INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_visual_index (file_id TEXT PRIMARY KEY, version INTEGER NOT NULL, description TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT 'pending', updated INTEGER NOT NULL, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_photo_text (file_id TEXT PRIMARY KEY REFERENCES files(id), version INTEGER NOT NULL, text TEXT NOT NULL, confidence REAL NOT NULL, updated INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_transcriptions (file_id TEXT PRIMARY KEY REFERENCES files(id), next_chunk INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'pending', claim_at INTEGER, updated INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_transcript_chunks (file_id TEXT NOT NULL REFERENCES memory_transcriptions(file_id) ON DELETE CASCADE, number INTEGER NOT NULL, text TEXT NOT NULL, normalized TEXT NOT NULL, seconds REAL NOT NULL, PRIMARY KEY(file_id,number))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_transcript_usage (day TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0, audio_seconds REAL NOT NULL DEFAULT 0, reported_neurons REAL NOT NULL DEFAULT 0, missing_receipts INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memory_people (file_id TEXT PRIMARY KEY, contributed TEXT NOT NULL DEFAULT '', family_override TEXT, FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_albums (id TEXT PRIMARY KEY, parent_id TEXT, name TEXT NOT NULL, created INTEGER NOT NULL, FOREIGN KEY(parent_id) REFERENCES family_albums(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS montage_notes (album_id TEXT NOT NULL, file_id TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', PRIMARY KEY(album_id,file_id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS montage_soundtrack (album_id TEXT PRIMARY KEY REFERENCES family_albums(id) ON DELETE CASCADE, note TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS montage_order (album_id TEXT NOT NULL, item_id TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(album_id,item_id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_album_covers (album_id TEXT PRIMARY KEY, file_id TEXT NOT NULL, FOREIGN KEY(album_id) REFERENCES family_albums(id), FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS archive_migrations (name TEXT PRIMARY KEY)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_album_files (album_id TEXT NOT NULL, file_id TEXT NOT NULL, PRIMARY KEY(album_id,file_id), FOREIGN KEY(album_id) REFERENCES family_albums(id), FOREIGN KEY(file_id) REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_contributions (submission_id TEXT PRIMARY KEY REFERENCES submissions(id), kind TEXT NOT NULL CHECK(kind IN ('memory','story')), hidden INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS family_public_photos (file_id TEXT PRIMARY KEY REFERENCES files(id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS public_photo_jobs (file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE, next_attempt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS public_photo_jobs_due ON public_photo_jobs(next_attempt)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS public_photo_usage (month TEXT PRIMARY KEY, attempts INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_curation (album_id TEXT NOT NULL REFERENCES family_albums(id), file_id TEXT NOT NULL REFERENCES files(id), hidden INTEGER NOT NULL DEFAULT 0, listed INTEGER NOT NULL DEFAULT 0, pin INTEGER, PRIMARY KEY(album_id,file_id))"),
    db(env,"INSERT OR IGNORE INTO family_albums(id,parent_id,name,created) VALUES(?,NULL,'Homepage Memories',0),(?,NULL,?,0)",MEMORIES,ARTWORK,"Marco's Art"),
    db(env,"UPDATE family_albums SET name='Homepage Memories' WHERE id=? AND name='Memories'",MEMORIES),
    db(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) SELECT ?,f.id FROM files f JOIN submissions s ON s.id=f.submission_id WHERE NOT EXISTS(SELECT 1 FROM archive_migrations WHERE name='homepage-album-v1') AND f.state='complete' AND s.status IN ('submitted','partial') AND (f.mime LIKE 'image/%' OR f.mime LIKE 'video/%')",MEMORIES),
    env.DB.prepare("INSERT OR IGNORE INTO archive_migrations VALUES ('homepage-album-v1')"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS community_song_admission (id TEXT PRIMARY KEY,network TEXT NOT NULL,created INTEGER NOT NULL,bytes INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS community_song_network_time ON community_song_admission(network,created)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS community_song_writes (playlist TEXT NOT NULL,video TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(playlist,video))"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS admission_network_time ON admission(network,created)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS files_submission ON files(submission_id)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS submissions_recent ON submissions(created DESC,id DESC)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS photo_edits_original ON photo_edits(original_id)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS memory_fingerprints_digest ON memory_fingerprints(digest)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS submissions_updated ON submissions(status,updated)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memorial_media_revision (id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL)"),
    env.DB.prepare("INSERT OR IGNORE INTO memorial_media_revision VALUES (1,0)"),
    ...visibilityTriggers(env)
  ]).catch(e=>{schema=undefined;throw e;});
  await schema;
}
function randomToken(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');}
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');}
function same(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function familyConfigured(env){return Boolean(env.FAMILY_PASSWORD?.length>=20||/^[a-f0-9]{64}$/.test(env.FAMILY_PASSWORD_HASH||''));}
function configured(env){return Boolean(env.TURNSTILE_SECRET&&familyConfigured(env)&&env.DB&&env.MEDIA);}
async function sign(env,value){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.TURNSTILE_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
}
async function networkKey(req,env){
  // Never store a raw IP; rotate the keyed digest daily.
  const ip=req.headers.get('CF-Connecting-IP')||'local';
  return sign(env,'network:'+Math.floor(now()/86400000)+':'+ip);
}
async function ticket(req,env){
  const n=randomToken(),time=now(),net=await networkKey(req,env);
  const value=n+'.'+time;
  return json({ticket:value+'.'+await sign(env,'ticket:'+value+':'+net+':'+new URL(req.url).origin)});
}
async function admit(req,env,data,bytes,table='admission'){
  requireThat(typeof data.challenge==='string'&&/^[a-f0-9]{64}\.\d{13}\.[a-f0-9]{64}$/.test(data.challenge),'challenge',403);
  requireThat(!data.website,'challenge',403);
  const [id,time,sig]=data.challenge.split('.'),age=now()-Number(time),network=await networkKey(req,env);
  requireThat(age>=0&&age<3600000,'challenge',403);
  requireThat(same(sig,await sign(env,'ticket:'+id+'.'+time+':'+network+':'+new URL(req.url).origin)),'challenge',403);
  const result=await run(env,`INSERT OR IGNORE INTO ${table}(id,network,created,bytes) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM ${table} WHERE network=? AND created>?)<30 AND (SELECT COUNT(*) FROM ${table} WHERE created>?)<300`,id,network,now(),bytes,network,now()-3600000,now()-3600000);
  requireThat(result.meta.changes===1,'rate_limited',429);
}
async function communitySongs(req,env,action){
  const playlist=communityPlaylistId(env);
  requireThat(playlist,'not_found',404);
  const data=await readJson(req,4096);
  requireThat(data&&typeof data==='object'&&data.privacyAccepted===true,'invalid_request');
  const query=typeof data.query==='string'?data.query.trim().replace(/\s+/g,' '):'';
  const video=data.video;
  if(action==='search')requireThat(query.length>=2&&query.length<=120,'invalid_request');
  else requireThat(typeof video==='string'&&/^[A-Za-z0-9_-]{11}$/.test(video),'invalid_request');
  await admit(req,env,data,0,'community_song_admission');
  try{
    if(action==='search'){
      const items=await searchCommunitySongs(env,query);
      const expires=now()+15*60*1000;
      return json({items:await Promise.all(items.map(async item=>({...item,
        expires,proof:await sign(env,'community-song:'+playlist+':'+item.id+':'+expires)
      })))});
    }
    requireThat(Number.isSafeInteger(data.expires)&&data.expires>now()&&data.expires<now()+16*60*1000&&
      typeof data.proof==='string'&&same(data.proof,await sign(env,'community-song:'+playlist+':'+video+':'+data.expires)),
    'expired_song_search',409);
    const expires=now()+120000;
    const claim=await run(env,`INSERT INTO community_song_writes(playlist,video,expires) VALUES(?,?,?)
      ON CONFLICT(playlist,video) DO UPDATE SET expires=excluded.expires WHERE community_song_writes.expires<=?`,playlist,video,expires,now());
    requireThat(claim.meta.changes,'song_in_progress',409);
    try{return json(await appendCommunitySong(env,playlist,video));}
    finally{
      await run(env,'DELETE FROM community_song_writes WHERE playlist=? AND video=? AND expires=?',playlist,video,expires);
    }
  }catch(error){
    if(error instanceof Problem)throw error;
    throw new Problem(error.code==='youtube_quota'?'youtube_quota':'youtube_unavailable',503);
  }
}
function typeFor(f){const type=String(f.type||'').toLowerCase().split(';')[0].trim();return allowed.has(type)?type:extTypes[String(f.name).split('.').pop().toLowerCase()];}
function cleanName(s){return String(s||'').replace(/[\u0000-\u001f\u007f/\\]/g,'_').slice(0,180)||'memory';}
async function bounded(request,limit){
  const declared=request.headers.get('Content-Length');
  if(declared!==null)requireThat(Number(declared)<=limit,'too_large',413);
  if(!request.body)return new Uint8Array(0);
  const reader=request.body.getReader();const chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Problem('too_large',413);}chunks.push(value);}}finally{reader.releaseLock();}
  const result=new Uint8Array(size);let pos=0;for(const c of chunks){result.set(c,pos);pos+=c.byteLength;}return result;
}
async function readJson(req,limit=64*1024){try{return JSON.parse(new TextDecoder().decode(await bounded(req,limit)));}catch(e){if(e instanceof Problem)throw e;throw new Problem('invalid_request');}}
async function authorizeFamily(req,env){
  if(!familyConfigured(env))return false;
  const auth=req.headers.get('Authorization')||'';
  if(!auth.startsWith('Basic '))return false;
  try{const expected=env.FAMILY_PASSWORD?.length>=20?await hash('family:'+env.FAMILY_PASSWORD):env.FAMILY_PASSWORD_HASH;return same(await hash(atob(auth.slice(6))),expected);}catch{return false;}
}
const denied=()=>response('Private family collection',401,{'WWW-Authenticate':'Basic realm="Remembering Marco", charset="UTF-8"'});
async function session(req,env,id){
  const token=(req.headers.get('Authorization')||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  requireThat(token&&typeof id==='string','unauthorized',401);
  const s=await first(env,'SELECT * FROM submissions WHERE id=? AND token_hash=?',id,await hash(token));
  requireThat(s,'unauthorized',401);
  return s;
}
async function writable(req,env,id){
  const s=await session(req,env,id);requireThat(s.status==='pending'&&s.updated>now()-MAX_AGE,'expired',409);return s;
}
async function fileFor(req,env,id){
  const f=await first(env,'SELECT * FROM files WHERE id=?',id);requireThat(f,'not_found',404);
  const s=await writable(req,env,f.submission_id);return {f,s};
}
function cleanContext(raw){
  const c=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const field=(k,max)=>typeof c[k]==='string'?c[k].trim().slice(0,max):'';
  return {approximate_date:field('approximate_date',120),location:field('location',200),people:field('people',500),occasion:field('occasion',200),description:field('description',1500)};
}
function cleanMediaName(value,mime){
  requireThat(/^(image|audio|video)\//.test(mime)&&typeof value==='string'&&value.length<=120&&!/[\x00-\x1f\x7f]/.test(value),'invalid_request');
  return value.trim();
}
async function start(req,env,privateImport=false){
  const data=await readJson(req,512*1024);
  requireThat(data&&typeof data==='object'&&Array.isArray(data.files)&&data.files.length<=MAX_FILES,'invalid_request');
  const name=String(data.name||'').trim().slice(0,150),story=String(data.story||'').trim().slice(0,12000);
  requireThat(story||data.files.length,'empty');
  const contribution=privateImport?null:data.public_contribution;
  const artwork=data.collection==='artwork';
  requireThat(data.collection===undefined||(!privateImport&&artwork&&contribution==='memory'),'invalid_request');
  if(contribution!=null)requireThat(
    (contribution==='story'&&data.files.length<=1&&(story||data.files.length===1))||(contribution==='memory'&&!story&&data.files.length>0),
    'invalid_request');
  const manifest=data.files.map(f=>{
    requireThat(f&&Number.isSafeInteger(f.size)&&f.size>0&&f.size<=MAX_FILE,'too_large',413);
    const mime=typeFor(f);requireThat(mime,'unsupported');
    const displayName=f.display_name===undefined?'':cleanMediaName(f.display_name,mime);
    return {id:crypto.randomUUID(),name:cleanName(f.name),mime,size:f.size,context:cleanContext(f.context),
      ...(displayName?{displayName}:{}),
      ...(privateImport&&f.show_on_homepage===true&&mime.startsWith('image/')?{showOnHomepage:true}:{})};
  });
  if(contribution==='story')requireThat(manifest.every(f=>f.mime.startsWith('audio/')),'unsupported');
  if(artwork)requireThat(manifest.every(f=>/^(image|video)\//.test(f.mime)),'unsupported');
  const bytes=manifest.reduce((a,f)=>a+f.size,0);requireThat(bytes<=MAX_SESSION,'too_large',413);
  const batchKey=privateImport&&data.batch_key!==undefined?data.batch_key:null;
  if(batchKey!==null)requireThat(typeof batchKey==='string'&&/^[a-f0-9-]{36}:[0-9]+$/.test(batchKey),'invalid_request');
  const manifestHash=batchKey?await hash(JSON.stringify({name,story,files:manifest.map(({id,...f})=>f)})):null;
  async function replay(){
    if(!batchKey)return null;
    const saved=await first(env,'SELECT * FROM import_batches WHERE batch_key=?',batchKey);
    if(!saved)return null;
    requireThat(saved.manifest_hash===manifestHash,'import_manifest_conflict',409);
    let s=await first(env,'SELECT status,updated FROM submissions WHERE id=?',saved.submission_id);
    requireThat(s,'not_found',404);
    // A keyed, authenticated import can revive its own unfinished reservation.
    // Cleanup owns any batch already in the cleaning state; never race object deletion.
    if(s.status==='cleaning')throw new Problem('cleanup_in_progress',503);
    if(s.status==='pending'){
      await run(env,"UPDATE submissions SET updated=? WHERE id=? AND status='pending'",now(),saved.submission_id);
    }else if(s.status==='partial'){
      const reservation=await run(env,"UPDATE submissions SET status='pending',updated=?,reserved=(SELECT COALESCE(SUM(size),0) FROM files WHERE submission_id=? AND state IN ('complete','abandoned')) WHERE id=? AND status='partial' AND "+RESERVED_BYTES+"+(SELECT COALESCE(SUM(size),0) FROM files WHERE submission_id=? AND state='abandoned')<=? AND NOT EXISTS(SELECT 1 FROM files WHERE submission_id=? AND state NOT IN ('complete','abandoned'))",now(),saved.submission_id,saved.submission_id,saved.submission_id,CAP,saved.submission_id);
      if(reservation.meta.changes>0){
        // Reset only abandoned uploads; completed originals, context and album references are retained.
        await run(env,"UPDATE files SET state='pending',upload_id=NULL WHERE submission_id=? AND state='abandoned' AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND status='pending')",saved.submission_id,saved.submission_id);
      }else{
        s=await first(env,'SELECT status FROM submissions WHERE id=?',saved.submission_id);
        requireThat(s?.status==='pending'||s?.status==='submitted','storage_full',503);
      }
    }else requireThat(s.status==='submitted','expired',409);
    // Recover an interruption between reservation revival and resetting abandoned rows.
    await run(env,"UPDATE files SET state='pending',upload_id=NULL WHERE submission_id=? AND state='abandoned' AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND status='pending')",saved.submission_id,saved.submission_id);
    const ids=JSON.parse(saved.file_ids);
    const files=await all(env,'SELECT id,size,state FROM files WHERE submission_id=?',saved.submission_id);
    requireThat(ids.length===manifest.length&&ids.every(id=>files.some(f=>f.id===id&&['complete','pending'].includes(f.state))),'expired',409);
    const parts=await all(env,'SELECT p.file_id,p.number FROM parts p JOIN files f ON f.id=p.file_id WHERE f.submission_id=?',saved.submission_id);
    return json({id:saved.submission_id,token:await sign(env,'private-import:'+batchKey+':'+saved.submission_id),files:ids.map(id=>{const f=files.find(x=>x.id===id),sizing=uploadSizing(f.size),uploaded=new Set(parts.filter(p=>p.file_id===id).map(p=>p.number));let next=1;while(next<=sizing.parts&&uploaded.has(next))next++;return {id,...sizing,completed:f.state==='complete',next};}),partSize:DEFAULT_PART_SIZE});
  }
  const existing=await replay();if(existing)return existing;
  if(!privateImport)await admit(req,env,data,bytes);
  const id=crypto.randomUUID(),token=batchKey?await sign(env,'private-import:'+batchKey+':'+id):randomToken(),time=now();
  const stmts=[db(env,"INSERT INTO submissions(id,token_hash,name,story,consent,lang,status,reserved,created,updated) SELECT ?,?,?,?,?,?,'pending',?,?,? WHERE "+RESERVED_BYTES+"+?<=?",id,await hash(token),name,story,!privateImport&&(data.consent===true||contribution)?1:0,data.lang==='es'?'es':'en',bytes,time,time,bytes,CAP)];
  for(const f of manifest){
    stmts.push(db(env,"INSERT INTO files(id,submission_id,name,mime,size,object_key,state) SELECT ?,?,?,?,?,?,'pending' WHERE EXISTS(SELECT 1 FROM submissions WHERE id=?)",f.id,id,f.name,f.mime,f.size,'memories/'+id+'/'+f.id,id));
    if(artwork)stmts.push(db(env,'INSERT INTO family_album_files(album_id,file_id) SELECT ?,id FROM files WHERE id=?',ARTWORK,f.id));
    const c=f.context;
    if(Object.values(c).some(Boolean))stmts.push(db(env,"INSERT INTO file_context(file_id,approximate_date,location,occasion,description) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM files WHERE id=?)",f.id,c.approximate_date,c.location,c.occasion,c.description,f.id));
    if(f.displayName)stmts.push(db(env,"INSERT INTO family_photo_names(file_id,display_name) SELECT id,? FROM files WHERE id=?",f.displayName,f.id));
    if(f.showOnHomepage)stmts.push(db(env,"INSERT INTO family_public_photos(file_id) SELECT id FROM files WHERE id=?",f.id));
    if(c.people)stmts.push(db(env,"INSERT INTO memory_people(file_id,contributed) SELECT ?,? WHERE EXISTS(SELECT 1 FROM files WHERE id=?)",f.id,c.people,f.id));
  }
  if(contribution)stmts.push(db(env,"INSERT INTO memorial_contributions(submission_id,kind) SELECT id,? FROM submissions WHERE id=?",contribution,id));
  if(privateImport)stmts.push(db(env,"INSERT INTO family_import_sources(submission_id) SELECT id FROM submissions WHERE id=?",id));
  if(batchKey)stmts.push(db(env,"INSERT INTO import_batches(batch_key,manifest_hash,submission_id,file_ids) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM submissions WHERE id=?)",batchKey,manifestHash,id,JSON.stringify(manifest.map(f=>f.id)),id));
  let results;
  try{results=await env.DB.batch(stmts);}catch(e){const existing=await replay();if(existing)return existing;throw e;}
  if(!results[0].meta.changes){const existing=await replay();if(existing)return existing;throw new Problem('storage_full',503);}
  return json({id,token,files:manifest.map(f=>({id:f.id,...uploadSizing(f.size)})),partSize:DEFAULT_PART_SIZE});
}
async function uploadPart(req,env,url){
  const id=url.searchParams.get('file'),n=Number(url.searchParams.get('part'));
  const {f,s}=await fileFor(req,env,id);
  const {parts,partSize}=uploadSizing(f.size);
  requireThat(Number.isInteger(n)&&n>=1&&n<=parts,'invalid_request');
  if(f.state==='complete')return json({ok:true});
  requireThat(f.state==='pending','expired',409);
  if(await first(env,'SELECT number FROM parts WHERE file_id=? AND number=?',id,n))return json({ok:true});
  const expected=Math.min(partSize,f.size-(n-1)*partSize);
  const body=await bounded(req,expected);requireThat(body.byteLength===expected,'invalid_size');
  let uploadId=f.upload_id;
  if(!uploadId){
    const created=await env.MEDIA.createMultipartUpload(f.object_key,{httpMetadata:{contentType:f.mime}});
    const updated=await run(env,"UPDATE files SET upload_id=? WHERE id=? AND upload_id IS NULL AND state='pending'",created.uploadId,id);
    if(updated.meta.changes===1)uploadId=created.uploadId;
    else {await created.abort();uploadId=(await first(env,'SELECT upload_id FROM files WHERE id=?',id))?.upload_id;}
    requireThat(uploadId,'expired',409);
  }
  const part=await env.MEDIA.resumeMultipartUpload(f.object_key,uploadId).uploadPart(n,body);
  await env.DB.batch([
    db(env,'INSERT INTO parts(file_id,number,etag) VALUES(?,?,?) ON CONFLICT(file_id,number) DO UPDATE SET etag=excluded.etag',id,n,part.etag),
    db(env,"UPDATE submissions SET updated=? WHERE id=? AND status='pending'",now(),s.id)
  ]);
  return json({ok:true});
}
async function completeFile(req,env,url){
  const {f,s}=await fileFor(req,env,url.searchParams.get('file'));
  if(f.state==='complete')return json({ok:true});
  requireThat(f.state==='pending'&&f.upload_id,'incomplete',409);
  const parts=await all(env,'SELECT number,etag FROM parts WHERE file_id=? ORDER BY number',f.id);
  requireThat(parts.length===uploadSizing(f.size).parts&&parts.every((p,i)=>p.number===i+1),'incomplete',409);
  let object=await env.MEDIA.head(f.object_key);
  if(!object){try{object=await env.MEDIA.resumeMultipartUpload(f.object_key,f.upload_id).complete(parts.map(p=>({partNumber:p.number,etag:p.etag})));}catch(e){object=await env.MEDIA.head(f.object_key);if(!object)throw e;}}
  requireThat(object.size===f.size,'invalid_size',409);
  await env.DB.batch([
    db(env,"UPDATE files SET state='complete' WHERE id=? AND state='pending'",f.id),
    db(env,"UPDATE submissions SET updated=? WHERE id=?",now(),s.id)
  ]);
  return json({ok:true});
}
async function finish(req,env,ctx){
  const data=await readJson(req);const s=await session(req,env,data.id);
  if(s.status==='submitted'){
    startPhotoProcessing(env,ctx,s.id);
    return json({ok:true});
  }
  requireThat(s.status==='pending','expired',409);
  const [result]=await env.DB.batch([
    db(env,"UPDATE submissions SET status='submitted',updated=? WHERE id=? AND status='pending' AND NOT EXISTS(SELECT 1 FROM files WHERE submission_id=? AND state!='complete')",now(),s.id,s.id),
    db(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) SELECT ?,f.id FROM files f JOIN submissions s ON s.id=f.submission_id WHERE s.id=? AND s.status='submitted' AND f.state='complete' AND (f.mime LIKE 'image/%' OR f.mime LIKE 'video/%') AND NOT EXISTS(SELECT 1 FROM family_album_files a WHERE a.file_id=f.id AND a.album_id=?)",MEMORIES,s.id,ARTWORK),
    ...(env.IMAGES?[db(env,`INSERT OR IGNORE INTO public_photo_jobs(file_id,next_attempt)
      SELECT f.id,? FROM files f JOIN submissions s ON s.id=f.submission_id
      LEFT JOIN memorial_contributions c ON c.submission_id=s.id
      LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
      WHERE s.id=? AND f.state='complete' AND f.mime IN (${IMAGE_BINDING_TYPES}) AND f.size BETWEEN 1 AND ?
      AND ${DEFAULT_PUBLIC_MEMORY}`,now(),s.id,IMAGE_BINDING_MAX_BYTES)]:[])
  ]);
  requireThat(result.meta.changes>0||(await first(env,"SELECT id FROM submissions WHERE id=? AND status='submitted'",s.id)),'incomplete',409);
  startPhotoProcessing(env,ctx,s.id);
  return json({ok:true});
}
async function semanticEmbedding(env,texts){
  const day=new Date().toISOString().slice(0,10);
  await run(env,"INSERT INTO memory_embedding_usage(day,calls,reported_neurons,missing_receipts) VALUES(?,1,0,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1,missing_receipts=missing_receipts+1",day);
  const raw=await env.AI.run(EMBEDDING_MODEL,{text:texts});
  const value=raw?.usage?.neurons;
  if(typeof value==='number'&&Number.isFinite(value)&&value>=0){
    await run(env,"UPDATE memory_embedding_usage SET reported_neurons=reported_neurons+?,missing_receipts=MAX(0,missing_receipts-1) WHERE day=?",value,day);
  }
  return parseEmbeddings(raw,texts.length);
}
function semanticEnabled(env){return productionIndexingEnabled(env)&&env.MEMORY_SEMANTIC_ENABLED==='true';}
const SEMANTIC_REVISION="MAX(COALESCE(v.updated,0),COALESCE(o.updated,0),COALESCE(r.updated,0),COALESCE(t.updated,0))";
const TRANSCRIPT_EVIDENCE="COALESCE((SELECT group_concat(text,' ') FROM (SELECT text FROM memory_transcript_chunks WHERE file_id=f.id ORDER BY number LIMIT 8)),'')";
const SEMANTIC_SOURCES=" FROM files f LEFT JOIN memory_visual_index v ON v.file_id=f.id AND v.state='complete' LEFT JOIN memory_photo_text o ON o.file_id=f.id LEFT JOIN memory_search_revisions r ON r.file_id=f.id LEFT JOIN memory_transcriptions t ON t.file_id=f.id";
async function indexSemanticCaptions(env){
  if(!semanticEnabled(env))return;
  await ready(env);
  const files=await all(env,"SELECT f.id AS file_id,"+SEMANTIC_REVISION+" AS updated,TRIM(COALESCE(v.description,'')||' '||COALESCE(v.tags_json,'')||' '||COALESCE(m.location,c.location,'')||' '||COALESCE(m.occasion,c.occasion,'')||' '||COALESCE(m.description,c.description,'')||' '||COALESCE(o.text,'')||' '||"+TRANSCRIPT_EVIDENCE+") AS evidence"+SEMANTIC_SOURCES+" JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN file_context c ON c.file_id=f.id LEFT JOIN memory_embeddings e ON e.file_id=f.id WHERE (f.mime LIKE 'image/%' OR t.next_chunk>0) AND f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0 AND (LENGTH(COALESCE(v.description,''))>0 OR LENGTH(COALESCE(o.text,''))>0 OR t.next_chunk>0 OR LENGTH(COALESCE(m.location,c.location,'')||COALESCE(m.occasion,c.occasion,'')||COALESCE(m.description,c.description,''))>0) AND (e.file_id IS NULL OR e.version!=? OR e.caption_updated!="+SEMANTIC_REVISION+") ORDER BY f.id LIMIT 12",EMBEDDING_VERSION);
  if(!files.length)return;
  const vectors=await semanticEmbedding(env,files.map(f=>f.evidence.slice(0,7500)));
  await env.DB.batch(files.map((f,i)=>db(env,"INSERT INTO memory_embeddings(file_id,version,caption_updated,vector) SELECT ?,?,?,? WHERE EXISTS(SELECT 1"+SEMANTIC_SOURCES+" WHERE f.id=? AND f.state='complete' AND "+SEMANTIC_REVISION+"=?) ON CONFLICT(file_id) DO UPDATE SET version=excluded.version,caption_updated=excluded.caption_updated,vector=excluded.vector",f.file_id,EMBEDDING_VERSION,f.updated,serializeVector(vectors[i]),f.file_id,f.updated)));
}
async function semanticSearch(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  requireThat(semanticEnabled(env),'semantic_unavailable',503);
  const data=await readJson(req);
  requireThat(typeof data.query==='string'&&data.query.trim().length>0&&data.query.length<=200,'invalid_request');
  const rows=await all(env,"SELECT e.file_id,e.vector"+SEMANTIC_SOURCES+" JOIN memory_embeddings e ON e.file_id=f.id AND e.caption_updated="+SEMANTIC_REVISION+" LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE e.version IN (1,?) AND f.state='complete' AND COALESCE(m.trashed,0)=0",EMBEDDING_VERSION);
  let scores=new Map();
  if(rows.length){
    try{scores=rankVectors((await semanticEmbedding(env,[data.query.trim()]))[0],rows);}
    catch{/* The ordinary private keyword results remain usable during provider or quota failures. */}
  }
  const target=new URL('/api/family',url.origin);
  target.searchParams.set('q',data.query.trim());
  target.searchParams.set('offset',String(data.offset||0));
  if(typeof data.category==='string')target.searchParams.set('category',data.category);
  return familyList(env,target,scores);
}
async function indexCameraDates(env){
 await ready(env);
 const rows=await all(env,"SELECT f.id,f.object_key,f.mime FROM files f LEFT JOIN memory_camera_dates x ON x.file_id=f.id LEFT JOIN photo_edits e ON e.file_id=f.id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.state='complete' AND f.mime IN ('image/jpeg','image/png','image/heic','image/heif','image/webp','image/avif') AND x.file_id IS NULL AND e.file_id IS NULL AND COALESCE(m.trashed,0)=0 ORDER BY f.id LIMIT 20");
 for(const f of rows){
  try{
   // Read only the bounded original header. Unsupported layouts keep their dates unknown.
   const object=await env.MEDIA.get(f.object_key,{range:{offset:0,length:1048576}});
   if(!object)continue;
   const value=await originalPhotoEvidence(new Uint8Array(await new Response(object.body).arrayBuffer()),f.mime);
   await run(env,"INSERT OR IGNORE INTO memory_camera_dates(file_id,capture_date,source) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM files WHERE id=? AND state='complete')",f.id,value,value?f.mime.slice(6)+'_exif':'unknown',f.id);
  }catch{/* A transient read failure remains eligible for retry. */}
 }
}
async function familyList(env,url,semanticScores=null){
  const offset=Math.max(0,Math.min(1000000,Math.floor(Number(url.searchParams.get('offset'))||0)));
  const query=(url.searchParams.get('q')||'').trim().slice(0,200),category=url.searchParams.get('category')||'';
  const searching=Boolean(query||category);
  // Search all completed private media, not merely the first page of contributions.
  // Query-only requests never modify the archive.
  const rows=await all(env,"SELECT id,name,story,consent,lang,status,created FROM submissions WHERE status IN ('submitted','partial') OR EXISTS(SELECT 1 FROM files WHERE submission_id=submissions.id AND state='complete') ORDER BY created DESC,id DESC"+(searching?"":" LIMIT 51 OFFSET ?"),...(searching?[]:[offset]));
  const selected=searching?rows:rows.slice(0,50);
  const ids=selected.map(s=>s.id),media=[],edits=new Map();
  for(let i=0;i<ids.length;i+=50){
    const part=ids.slice(i,i+50);
    const placeholders=part.map(()=>'?').join(',');
    const relations=await all(env,"SELECT e.file_id,e.original_id,e.created FROM photo_edits e JOIN files f ON f.id=e.file_id WHERE f.submission_id IN ("+placeholders+")",...part);
    for(const relation of relations)edits.set(relation.file_id,relation);
    media.push(...await all(env,"SELECT f.id,f.submission_id,f.name,f.mime,f.size,(SELECT display_name FROM family_photo_names WHERE file_id=f.id) AS display_name,"+IMPORTED_SQL+" AS family_import,"+TRIBUTE_SQL+" AS tribute_permission,"+DATE_VALUE_SQL+" AS approximate_date,"+DATE_SOURCE_SQL+" AS date_source,"+CAMERA_DATE_SQL+" AS camera_date,COALESCE(m.location,c.location,'') AS location,COALESCE(p.family_override,p.contributed,'') AS people,COALESCE(m.occasion,c.occasion,'') AS occasion,COALESCE(m.description,c.description,'') AS description,COALESCE(m.favorite,0) AS favorite,COALESCE(m.trashed,0) AS trashed,COALESCE(v.description,'') AS visual_description,COALESCE(v.tags_json,'[]') AS visual_tags,COALESCE(o.text,'') AS recognized_text,COALESCE(t.next_chunk,0) AS transcript_chunks,t.state AS transcript_state FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN file_context c ON c.file_id=f.id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_people p ON p.file_id=f.id LEFT JOIN memory_visual_index v ON v.file_id=f.id AND v.state='complete' LEFT JOIN memory_photo_text o ON o.file_id=f.id LEFT JOIN memory_transcriptions t ON t.file_id=f.id WHERE f.state='complete' AND f.submission_id IN ("+placeholders+") ORDER BY f.id",...part));
  }
  const grouped=new Map(),roots=new Map();
  function photoRoot(id){
    const ancestors=new Set();
    let root=id;
    while(edits.has(root)&&!roots.has(root)&&!ancestors.has(root)){
      ancestors.add(root);
      root=edits.get(root).original_id;
    }
    root=roots.get(root)||root;
    for(const ancestor of ancestors)roots.set(ancestor,root);
    return root;
  }
  for(const {submission_id,approximate_date,camera_date,location,people,occasion,description,visual_description,visual_tags,...f} of media){
    const file={...f,camera_date:camera_date||'',context:{approximate_date,location,people,occasion,description}};
    if(f.mime.startsWith('image/')){
      const edit=edits.get(f.id);
      file.original_id=edit?.original_id??null;
      file.photo_root_id=photoRoot(f.id);
      file.photo_edit_created=edit?.created??0;
    }else file.original_id=null;
    let tags=[];try{tags=JSON.parse(visual_tags);if(!Array.isArray(tags))tags=[];}catch{};
    file.visual={description:visual_description,tags:tags.length?tags.filter(x=>typeof x==='string'):captionTopics(visual_description)};
    file.categories=discoverCategories(file);
    if(!grouped.has(submission_id))grouped.set(submission_id,[]);
    grouped.get(submission_id).push(file);
  }
  const spoken=await matchingTranscriptFiles(env,query);
  const submissions=[];
  for(const s of selected){
    let files=grouped.get(s.id)||[];
    if(searching){
      const storyMatch=query&&matchesMemory(query,[s.name,s.story]);
      const matched=files.filter(f=>(!semanticScores||!f.trashed)&&(!category||(!f.trashed&&f.categories.includes(category)))&&(!query||matchesMemory(query,[s.name,s.story,f.name,f.display_name,...Object.values(f.context),f.camera_date,f.recognized_text,f.visual.description,...f.visual.tags])||spoken.has(f.id)||(!f.trashed&&semanticScores?.has(f.id))));
      const matchedIds=new Set(matched.map(f=>f.id));
      const matchedPhotos=new Set(matched.filter(f=>f.photo_root_id&&!f.trashed).map(f=>f.photo_root_id));
      files=files.filter(f=>matchedIds.has(f.id)||(!f.trashed&&matchedPhotos.has(f.photo_root_id)));
      if(!files.length&&(!storyMatch||category))continue;
    }
    if(semanticScores)files.sort((a,b)=>(semanticScores.get(b.id)||0)-(semanticScores.get(a.id)||0));
    submissions.push({...s,files});
  }
  if(semanticScores)submissions.sort((a,b)=>Math.max(0,...b.files.map(f=>semanticScores.get(f.id)||0))-Math.max(0,...a.files.map(f=>semanticScores.get(f.id)||0)));
  return json({semantic:!!semanticScores,submissions:searching?submissions.slice(offset,offset+50):submissions,more:searching?submissions.length>offset+50:rows.length>50});
}
// Only the authenticated family browser generates compatibility copies. They have
// separate private keys, are never indexed as new memories, and have no public route.
async function photoPreview(req,env,url){
  const video=url.searchParams.get('kind')==='video';
  const compact=url.searchParams.get('kind')==='thumbnail';
  const candidate=video?"f.mime LIKE 'video/%' AND f.size>0":PREVIEW_CANDIDATE;
  if(req.method==='GET'){
    const files=await all(env,"SELECT f.id,f.size FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN photo_previews p ON p.file_id=f.id WHERE "+candidate+" AND f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0 AND p.file_id IS NULL AND f.id>? ORDER BY f.id LIMIT 12",url.searchParams.get('after')||'');
    return json({files});
  }
  requireThat(req.method==='PUT'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const id=url.searchParams.get('file');
  const file=await first(env,"SELECT f.id,f.mime,f.size,p.state AS preview_state,p.object_key AS preview_key,p.size AS preview_size FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN photo_previews p ON p.file_id=f.id WHERE f.id=? AND f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0",id);
  requireThat(file&&file.size>0&&(video?file.mime.startsWith('video/'):
    file.mime.startsWith('image/')&&compact!==needsCompatiblePreview(file)),'not_found',404);
  if(file.preview_state==='ready'){
    if(url.searchParams.get('repair')!=='1')return json({ok:true});
    const stored=await env.MEDIA.head(file.preview_key);
    if(stored)return json({ok:true});
  }else requireThat(!file.preview_state,'try_again',409);
  requireThat(req.headers.get('Content-Type')==='image/jpeg','unsupported');
  const bytes=await bounded(req,video||compact?MAX_VIDEO_THUMBNAIL_BYTES:MAX_PREVIEW_BYTES);
  requireThat(bytes.length>12&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217,'unsupported');
  if(file.preview_state==='ready'){
    const removed=await run(env,"DELETE FROM photo_previews WHERE file_id=? AND object_key=? AND state='ready'",id,file.preview_key);
    requireThat(removed.meta.changes===1,'try_again',409);
  }
  return savePreparedJpeg(env,id,bytes,'photo_previews');
}
async function savePreparedJpeg(env,id,bytes,table){
  return savePreparedAsset(env,id,bytes,table,'image/jpeg');
}
async function savePreparedAsset(env,id,bytes,table,mime,{pending=false,publicPhoto=false}={}){
  const key='prepared-media/'+crypto.randomUUID();
  const claim=await run(env,"INSERT INTO "+table+"(file_id,object_key,size,created,state) SELECT f.id,?,?,?,'writing' FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND (s.status IN ('submitted','partial') OR (?=1 AND s.status='pending')) AND COALESCE(m.trashed,0)=0 "+(publicPhoto?" AND "+PHOTO_JOB_SCOPE:"")+" AND "+RESERVED_BYTES+"+?<=? ON CONFLICT(file_id) DO NOTHING",key,bytes.length,now(),id,Number(pending),bytes.length,CAP);
  requireThat(claim.meta.changes>0,'preview_unavailable',409);
  await env.MEDIA.put(key,bytes,{httpMetadata:{contentType:mime}});
  const saved=await run(env,"UPDATE "+table+" SET state='ready' WHERE file_id=? AND object_key=? AND state='writing'",id,key);
  if(!saved.meta.changes){await env.MEDIA.delete(key);throw new Problem('try_again',409);}
  return json({ok:true},201);
}
function startPhotoProcessing(env,ctx,submissionId){
  if(env.IMAGES&&ctx)ctx.waitUntil(processPublicPhotos(env,submissionId).catch(()=>{}));
}
const PHOTO_JOB_SCOPE=`EXISTS(SELECT 1 FROM family_album_files af
  LEFT JOIN memorial_contributions c ON c.submission_id=s.id
  LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
  LEFT JOIN memorial_curation h ON h.album_id=af.album_id AND h.file_id=f.id
  WHERE af.file_id=f.id AND (af.album_id='marco-memories' OR (af.album_id='marco-art' AND c.kind='memory')) AND COALESCE(h.hidden,0)=0 AND ${DEFAULT_PUBLIC_MEMORY})`;

async function renderQueuedPhoto(env,photo,table,edge,quality,limit){
  const asset=await first(env,'SELECT state FROM '+table+' WHERE file_id=?',photo.id);
  if(asset?.state==='ready')return;
  requireThat(!asset,'try_again',409);
  const month=new Date().toISOString().slice(0,7);
  const usage=await run(env,`INSERT INTO public_photo_usage(month,attempts) VALUES(?,1)
    ON CONFLICT(month) DO UPDATE SET attempts=attempts+1 WHERE attempts<?`,month,IMAGE_BINDING_MONTHLY_FREE);
  requireThat(usage.meta.changes>0,'preview_unavailable',409);
  const original=await env.MEDIA.get(photo.object_key);
  requireThat(original?.size===photo.size,'not_found',404);
  const transformed=await env.IMAGES.input(original.body).transform({width:edge,height:edge,fit:'scale-down'})
    .output({format:'image/jpeg',quality,anim:false});
  const output=transformed.response();
  requireThat(output.ok,'preview_unavailable',503);
  const bytes=stripJpegMetadata(await bounded(output,limit));
  requireThat(bytes,'unsupported');
  await savePreparedAsset(env,photo.id,bytes,table,'image/jpeg',{publicPhoto:true});
}

async function processPublicPhotos(env,submissionId){
  await ready(env);
  const pending=await all(env,`SELECT j.file_id,j.attempts FROM public_photo_jobs j JOIN files f ON f.id=j.file_id
    WHERE j.next_attempt<=? ${submissionId?'AND f.submission_id=?':''}
    ORDER BY j.next_attempt,j.file_id LIMIT 12`,now(),...(submissionId?[submissionId]:[]));
  for(const job of pending){
    const claim=await run(env,`UPDATE public_photo_jobs SET next_attempt=?,attempts=attempts+1
      WHERE file_id=? AND next_attempt<=? AND attempts=?`,now()+5*60*1000,job.file_id,now(),job.attempts);
    if(!claim.meta.changes)continue;
    try{
      const photo=await first(env,`SELECT f.id,f.object_key,f.size FROM files f JOIN submissions s ON s.id=f.submission_id
        LEFT JOIN family_memory_details m ON m.file_id=f.id
        WHERE f.id=? AND f.state='complete' AND COALESCE(m.trashed,0)=0 AND ${PHOTO_JOB_SCOPE}`,job.file_id);
      if(photo){
        await renderQueuedPhoto(env,photo,'memorial_display_assets',480,78,MAX_VIDEO_THUMBNAIL_BYTES);
        await renderQueuedPhoto(env,photo,'memorial_viewer_assets',3200,88,MAX_PHOTO_DETAIL_BYTES);
      }
    }catch{
      // A later Worker pass retries twice. The independent native encoder covers persistent failures.
      if(job.attempts<2)continue;
    }
    await run(env,'DELETE FROM public_photo_jobs WHERE file_id=? AND attempts=?',job.file_id,job.attempts+1);
  }
}

async function recoverPhotoPreviews(env,table='photo_previews'){
  await ready(env);
  const stale=await all(env,"SELECT file_id,object_key,size,state FROM "+table+" WHERE state='cleaning' OR (state='writing' AND created<?) ORDER BY created LIMIT 10",now()-15*60*1000);
  for(const row of stale){
    try{
      if(row.state==='writing'){
        const object=await env.MEDIA.head(row.object_key);
        if(object?.size===row.size){
          await run(env,"UPDATE "+table+" SET state='ready' WHERE object_key=? AND state='writing'",row.object_key);
          continue;
        }
        const claim=await run(env,"UPDATE "+table+" SET state='cleaning' WHERE object_key=? AND state='writing'",row.object_key);
        if(!claim.meta.changes)continue;
      }
      await env.MEDIA.delete(row.object_key);
      await run(env,"DELETE FROM "+table+" WHERE object_key=? AND state='cleaning'",row.object_key);
    }catch{/* A later run retries the durable reservation. */}
  }
}
const OCR_VERSION=1;
async function photoText(req,env,url){
  if(req.method==='GET'){
    const files=await all(env,"SELECT f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN photo_previews p ON p.file_id=f.id AND p.state='ready' AND ("+PREVIEW_CANDIDATE+") LEFT JOIN memory_photo_text o ON o.file_id=f.id WHERE f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0 AND f.id>? AND (o.file_id IS NULL OR o.version<?) AND f.mime LIKE 'image/%' AND (p.file_id IS NOT NULL OR (f.mime IN ("+PREVIEW_TYPES_SQL+") AND f.size BETWEEN 1 AND "+ORIGINAL_AI_BYTES+")) ORDER BY f.id LIMIT 12",url.searchParams.get('after')||'',OCR_VERSION);
    return json({files});
  }
  requireThat(req.method==='PUT'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req,128*1024),id=url.searchParams.get('file');
  requireThat(typeof data.text==='string'&&data.text.length<=16000&&Number.isFinite(data.confidence)&&data.confidence>=0&&data.confidence<=100,'invalid_request');
  const text=data.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').trim();
  const saved=await run(env,"INSERT INTO memory_photo_text(file_id,version,text,confidence,updated) SELECT f.id,?,?,?,? FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND f.mime LIKE 'image/%' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0 ON CONFLICT(file_id) DO UPDATE SET version=excluded.version,text=excluded.text,confidence=excluded.confidence,updated=excluded.updated WHERE memory_photo_text.version<excluded.version",OCR_VERSION,text,data.confidence,now(),id);
  if(!saved.meta.changes)requireThat(await first(env,"SELECT 1 FROM memory_photo_text WHERE file_id=?",id),'not_found',404);
  return json({ok:true});
}
async function recordVideoCaptureEvidence(req,env,url){
  requireThat(req.method==='PUT'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req),id=url.searchParams.get('file');
  const tag=quickTimeCaptureEvidence(data.date);
  requireThat(tag,'invalid_request');
  const saved=await run(env,"INSERT OR IGNORE INTO memory_camera_dates(file_id,capture_date,source) SELECT f.id,?,'quicktime_capture_tag' FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.mime IN ('video/quicktime','video/mp4') AND f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0",tag,id);
  if(!saved.meta.changes)requireThat(await first(env,"SELECT 1 FROM memory_camera_dates WHERE file_id=?",id),'not_found',404);
  return json({ok:true});
}
const SPEECH_MODEL='@cf/openai/whisper-large-v3-turbo';
const SCAN_MEDIA="(f.mime LIKE 'audio/%' OR f.mime LIKE 'video/%')";
function audioBase64(bytes){
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  const parts=[],length=16383;
  for(let at=0;at<bytes.length;at+=length)parts.push(btoa(String.fromCharCode(...bytes.subarray(at,at+length))));
  return parts.join('');
}
async function matchingTranscriptFiles(env,query){
  const words=[...new Set(searchWords(query))];
  if(!words.length)return new Set();
  const matches=await all(env,"SELECT file_id FROM memory_transcript_chunks GROUP BY file_id HAVING "+words.map(()=>"(MAX(INSTR(normalized,?))>0)").join(' AND '),...words);
  return new Set(matches.map(row=>row.file_id));
}
async function transcripts(req,env,url){
  const id=url.searchParams.get('file');
  if(req.method==='GET'&&id){
    const accessible=await first(env,"SELECT t.state FROM files f JOIN memory_transcriptions t ON t.file_id=f.id WHERE f.id=? AND f.state='complete'",id);
    requireThat(accessible,'not_found',404);
    const after=Number(url.searchParams.get('after')??-1);
    requireThat(Number.isSafeInteger(after)&&after>=-1,'invalid_request');
    const chunks=await all(env,"SELECT number,text,seconds FROM memory_transcript_chunks WHERE file_id=? AND number>? ORDER BY number LIMIT 21",id,after);
    return json({state:accessible.state,chunks:chunks.slice(0,20),more:chunks.length>20});
  }
  requireThat(productionIndexingEnabled(env)&&env.MEMORY_TRANSCRIPTION_ENABLED==='true','transcription_unavailable',503);
  if(req.method==='GET'){
    const files=await all(env,"SELECT f.id,f.mime,COALESCE(t.next_chunk,0) AS next FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_transcriptions t ON t.file_id=f.id WHERE "+SCAN_MEDIA+" AND f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0 AND f.id>? AND (t.file_id IS NULL OR t.state='pending') ORDER BY f.id LIMIT 10",url.searchParams.get('after')||'');
    return json({files});
  }
  requireThat(['PUT','POST'].includes(req.method)&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const file=await first(env,"SELECT f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND "+SCAN_MEDIA+" AND f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0",id);
  requireThat(file,'not_found',404);
  const action=url.searchParams.get('action');
  if(req.method==='POST'&&action==='no-audio'){
    await run(env,"INSERT INTO memory_transcriptions(file_id,state,updated) VALUES(?,'no_audio',?) ON CONFLICT(file_id) DO NOTHING",id,now());
    return json({ok:true});
  }
  if(req.method==='POST'&&action==='finish'){
    const parts=Number(url.searchParams.get('parts'));
    requireThat(Number.isSafeInteger(parts)&&parts>0,'invalid_request');
    const saved=await run(env,"UPDATE memory_transcriptions SET state='complete',updated=? WHERE file_id=? AND next_chunk=? AND claim_at IS NULL AND state IN ('pending','complete')",now(),id,parts);
    requireThat(saved.meta.changes===1,'transcript_incomplete',409);
    return json({ok:true});
  }
  requireThat(req.method==='PUT'&&action==='chunk'&&req.headers.get('Content-Type')==='audio/wav','invalid_request');
  const part=Number(url.searchParams.get('part'));
  requireThat(url.searchParams.has('part')&&Number.isSafeInteger(part)&&part>=0,'invalid_request');
  if(await first(env,'SELECT 1 FROM memory_transcript_chunks WHERE file_id=? AND number=?',id,part))return json({ok:true});
  const bytes=await bounded(req,MAX_AUDIO_CHUNK);
  requireThat(validMonoWav(bytes),'unsupported');
  const claim=now();
  await run(env,"INSERT OR IGNORE INTO memory_transcriptions(file_id,updated) VALUES(?,?)",id,claim);
  const reserved=await run(env,"UPDATE memory_transcriptions SET claim_at=? WHERE file_id=? AND next_chunk=? AND state='pending' AND (claim_at IS NULL OR claim_at<?)",claim,id,part,claim-5*60*1000);
  if(!reserved.meta.changes){
    if(await first(env,'SELECT 1 FROM memory_transcript_chunks WHERE file_id=? AND number=?',id,part))return json({ok:true});
    throw new Problem('try_again',409);
  }
  const day=new Date().toISOString().slice(0,10),seconds=(bytes.length-44)/(AUDIO_RATE*2);
  try{
    await run(env,"INSERT INTO memory_transcript_usage(day,calls,audio_seconds,missing_receipts) VALUES(?,1,?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1,audio_seconds=audio_seconds+excluded.audio_seconds,missing_receipts=missing_receipts+1",day,seconds);
    const result=await env.AI.run(SPEECH_MODEL,{audio:audioBase64(bytes),task:'transcribe',vad_filter:true,condition_on_previous_text:false});
    const receipt=result?.usage?.neurons;
    if(typeof receipt==='number'&&Number.isFinite(receipt)&&receipt>=0){
      await run(env,"UPDATE memory_transcript_usage SET reported_neurons=reported_neurons+?,missing_receipts=MAX(0,missing_receipts-1) WHERE day=?",receipt,day);
    }
    if(typeof result?.text!=='string')throw Error('Invalid transcription response');
    const text=result.text.trim().slice(0,8000);
    await env.DB.batch([
      db(env,"INSERT INTO memory_transcript_chunks(file_id,number,text,normalized,seconds) SELECT t.file_id,?,?,?,? FROM memory_transcriptions t JOIN files f ON f.id=t.file_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE t.file_id=? AND t.claim_at=? AND f.state='complete' AND COALESCE(m.trashed,0)=0",part,text,searchWords(text).join(' '),seconds,id,claim),
      db(env,"UPDATE memory_transcriptions SET next_chunk=next_chunk+1,claim_at=NULL,updated=? WHERE file_id=? AND claim_at=? AND EXISTS(SELECT 1 FROM memory_transcript_chunks WHERE file_id=? AND number=?)",now(),id,claim,id,part)
    ]);
    requireThat(await first(env,'SELECT 1 FROM memory_transcript_chunks WHERE file_id=? AND number=?',id,part),'not_found',404);
    return json({ok:true});
  }catch(error){
    await run(env,"UPDATE memory_transcriptions SET claim_at=NULL WHERE file_id=? AND claim_at=?",id,claim);
    if(error instanceof Problem)throw error;
    const message=String(error?.message||'');
    throw new Problem('transcription_deferred',/quota|limit|429|3036/i.test(message)?429:503);
  }
}
async function scheduledVisualIndex(env){
  // Aggregate operational evidence only; never log file IDs, prompts or private content.
  await ready(env);
  const enabled=productionIndexingEnabled(env),started=now();
  await run(env,"INSERT INTO memory_ai_heartbeat(id,started,finished,status,enabled,processed) VALUES(1,?,NULL,'running',?,0) ON CONFLICT(id) DO UPDATE SET started=excluded.started,finished=NULL,status='running',enabled=excluded.enabled,processed=0",started,enabled?1:0);
  try{
    const result=await runVisualIndex(env);
    await run(env,"UPDATE memory_ai_heartbeat SET finished=?,status=?,processed=? WHERE id=1 AND started=?",now(),result.disabled?'disabled':result.deferred?'deferred':'complete',result.processed,started);
  }catch{
    await run(env,"UPDATE memory_ai_heartbeat SET finished=?,status='error' WHERE id=1 AND started=?",now(),started);
    throw Error('Scheduled visual indexing failed');
  }
}
async function runVisualIndex(env){
  if(!productionIndexingEnabled(env))return {processed:0,disabled:true};
  const maxDailyNeurons=productionBudget(env);
  await ready(env);
  const day=new Date().toISOString().slice(0,10);
  // Serialize requests per UTC day. A lost usage receipt stops further inference
  // until reconciliation; never assume a failed response was free.
  await run(env,"INSERT OR IGNORE INTO memory_ai_usage(day) VALUES(?)",day);
  const usage=await first(env,'SELECT neurons,uncertain,in_flight FROM memory_ai_usage WHERE day=?',day);
  if(usage&&(usage.uncertain||usage.in_flight||usage.neurons>=maxDailyNeurons))return {processed:0,deferred:true};
  const retryBefore=now()-3600000,staleBefore=now()-15*60*1000;
  const files=await all(env,"SELECT f.id,CASE WHEN p.file_id IS NULL THEN f.mime ELSE 'image/jpeg' END AS mime,COALESCE(p.size,f.size) AS size,f.state,COALESCE(p.object_key,f.object_key) AS object_key,COALESCE(m.trashed,0) AS trashed FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_visual_index v ON v.file_id=f.id LEFT JOIN photo_previews p ON p.file_id=f.id AND p.state='ready' AND ("+PREVIEW_CANDIDATE+") WHERE f.state='complete' AND s.status IN ('submitted','partial') AND f.mime LIKE 'image/%' AND (p.file_id IS NOT NULL OR (f.mime IN ("+PREVIEW_TYPES_SQL+") AND f.size BETWEEN 1 AND "+ORIGINAL_AI_BYTES+")) AND COALESCE(m.trashed,0)=0 AND (v.file_id IS NULL OR (v.state='failed' AND (v.version<? OR v.updated<?)) OR (v.state='processing' AND v.updated<?)) ORDER BY f.id LIMIT 5",INDEX_VERSION,retryBefore,staleBefore);
  let processed=0;
  for(const f of files){
    if(!eligibleImage(f))continue;
    const claimedAt=now();
    const claim=await run(env,"INSERT INTO memory_visual_index(file_id,version,state,updated) VALUES(?,?,'processing',?) ON CONFLICT(file_id) DO UPDATE SET version=excluded.version,state='processing',updated=excluded.updated WHERE (memory_visual_index.state='failed' AND (memory_visual_index.version<excluded.version OR memory_visual_index.updated<?)) OR (memory_visual_index.state='processing' AND memory_visual_index.updated<?)",f.id,INDEX_VERSION,claimedAt,retryBefore,staleBefore);
    if(!claim.meta.changes)continue;
    let locked=false,settled=false,stage='read_image';
    try{
      const object=await env.MEDIA.get(f.object_key);
      if(!object||object.size!==f.size)throw Error('Image input unavailable');
      const bytes=new Uint8Array(await new Response(object.body).arrayBuffer());
      const active=await first(env,"SELECT f.state,COALESCE(m.trashed,0) AS trashed FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=?",f.id);
      if(!active||active.state!=='complete'||active.trashed)throw Error('Memory unavailable');
      stage='usage_lock';
      const lock=await run(env,"UPDATE memory_ai_usage SET in_flight=1,attempts=attempts+1 WHERE day=? AND in_flight=0 AND uncertain=0 AND neurons<?",day,maxDailyNeurons);
      if(!lock.meta.changes){await run(env,"DELETE FROM memory_visual_index WHERE file_id=? AND state='processing' AND updated=?",f.id,claimedAt);break;}
      locked=true;
      stage='provider';
      const result=await describeImage(env,bytes,async neurons=>{
        stage='usage_receipt';
        await run(env,"UPDATE memory_ai_usage SET neurons=neurons+?,uncertain=uncertain+?,in_flight=0 WHERE day=?",neurons??0,neurons===null?1:0,day);
        settled=true;stage='response_format';
      });
      stage='save_description';
      await run(env,"UPDATE memory_visual_index SET description=?,tags_json=?,state='complete',updated=? WHERE file_id=? AND state='processing' AND updated=?",result.description,JSON.stringify(result.tags),now(),f.id,claimedAt);processed++;
    }catch{
      await run(env,"INSERT INTO memory_ai_failures(version,stage,count) VALUES(?,?,1) ON CONFLICT(version,stage) DO UPDATE SET count=count+1",INDEX_VERSION,stage);
      if(locked&&!settled){await run(env,"UPDATE memory_ai_usage SET uncertain=uncertain+1,in_flight=0 WHERE day=?",day);await run(env,"DELETE FROM memory_visual_index WHERE file_id=? AND state='processing' AND updated=?",f.id,claimedAt);break;}
      await run(env,"UPDATE memory_visual_index SET state='failed',updated=? WHERE file_id=? AND state='processing' AND updated=?",now(),f.id,claimedAt);
    }
  }
  return {processed};
}
async function permanentlyDelete(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req);
  requireThat(typeof data.file_id==='string'&&data.confirmation==='DELETE','invalid_request');
  const f=await first(env,"SELECT f.*,COALESCE(m.trashed,0) AS trashed,s.status AS submission_status FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=?",data.file_id);
  requireThat(f,'not_found',404);
  if(f.state==='deleted')return json({ok:true});
  requireThat(f.trashed&&['complete','deleting'].includes(f.state)&&['submitted','partial'].includes(f.submission_status),'not_in_trash',409);
  if(f.state==='complete'){
    const claimed=await run(env,"UPDATE files SET state='deleting' WHERE id=? AND state='complete' AND EXISTS(SELECT 1 FROM family_memory_details WHERE file_id=? AND trashed=1) AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND status IN ('submitted','partial')) AND NOT EXISTS(SELECT 1 FROM photo_previews WHERE file_id=? AND state<>'ready') AND NOT EXISTS(SELECT 1 FROM memorial_display_assets WHERE file_id=? AND state<>'ready')",f.id,f.id,f.submission_id,f.id,f.id);
    requireThat(claimed.meta.changes>0,'try_again',409);
  }
  // Only an explicitly requested deletion enters this state. Retrying is idempotent.
  const derivatives=await all(env,"SELECT object_key FROM photo_previews WHERE file_id=? UNION ALL SELECT object_key FROM memorial_display_assets WHERE file_id=? UNION ALL SELECT object_key FROM memorial_viewer_assets WHERE file_id=? UNION ALL SELECT object_key FROM memorial_thumbnail_assets WHERE file_id=?",f.id,f.id,f.id,f.id);
  for(const asset of derivatives)await env.MEDIA.delete(asset.object_key);
  await env.MEDIA.delete(f.object_key);
  await env.DB.batch([
    db(env,'DELETE FROM photo_previews WHERE file_id=?',f.id),
    db(env,'DELETE FROM memorial_display_assets WHERE file_id=?',f.id),
    db(env,'DELETE FROM memorial_viewer_assets WHERE file_id=?',f.id),
    db(env,'DELETE FROM memorial_thumbnail_assets WHERE file_id=?',f.id),
    db(env,'DELETE FROM memorial_display_permission WHERE file_id=?',f.id),
    db(env,'DELETE FROM montage_permissions WHERE file_id=?',f.id),
    db(env,'DELETE FROM family_album_covers WHERE file_id=?',f.id),
    db(env,'DELETE FROM family_album_files WHERE file_id=?',f.id),
    db(env,'DELETE FROM memorial_curation WHERE file_id=?',f.id),
    db(env,'DELETE FROM family_public_photos WHERE file_id=?',f.id),
    db(env,'DELETE FROM montage_notes WHERE file_id=?',f.id),
    db(env,'DELETE FROM montage_order WHERE item_id=?','f:'+f.id),
    db(env,'DELETE FROM memory_embeddings WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_search_revisions WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_visual_index WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_photo_text WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_transcript_chunks WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_transcriptions WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_fingerprints WHERE file_id=?',f.id),
    db(env,'DELETE FROM photo_similarity WHERE file_id=?',f.id),
    db(env,'DELETE FROM memorial_photo_permission WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_people WHERE file_id=?',f.id),
    db(env,'DELETE FROM memory_camera_dates WHERE file_id=?',f.id),
    db(env,'DELETE FROM family_date_provenance WHERE file_id=?',f.id),
    db(env,'DELETE FROM file_context WHERE file_id=?',f.id),
    db(env,'DELETE FROM parts WHERE file_id=?',f.id),
    db(env,'DELETE FROM family_memory_details WHERE file_id=?',f.id),
    db(env,'DELETE FROM family_photo_names WHERE file_id=?',f.id),
    db(env,"UPDATE submissions SET reserved=MAX(0,reserved-?) WHERE id=? AND EXISTS(SELECT 1 FROM files WHERE id=? AND state='deleting')",f.size,f.submission_id,f.id),
    db(env,"UPDATE files SET state='deleted',upload_id=NULL WHERE id=? AND state='deleting'",f.id)
  ]);
  return json({ok:true});
}
// Hash only same-size candidates. Never infer duplicates from names or metadata.
async function duplicateReview(req,env,url){
  if(req.method==='GET'){
    const candidates=await all(env,"SELECT f.id,f.name,f.size,f.mime,s.name AS contributor,COALESCE(m.trashed,0) AS trashed,p.digest FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_fingerprints p ON p.file_id=f.id WHERE f.state='complete' AND f.size IN (SELECT size FROM files WHERE state='complete' GROUP BY size HAVING COUNT(*)>1) ORDER BY f.size,f.id");
    const groups=new Map();
    for(const f of candidates){if(!f.digest)continue;const key=f.size+':'+f.digest;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}
    return json({groups:[...groups.values()].filter(g=>g.length>1),pending:candidates.filter(f=>!f.digest).map(f=>({id:f.id,size:f.size}))});
  }
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req);
  requireThat(typeof data.file_id==='string','invalid_request');
  const f=await first(env,"SELECT f.id,f.size,f.object_key FROM files f WHERE f.id=? AND f.state='complete' AND EXISTS(SELECT 1 FROM files other WHERE other.id!=f.id AND other.state='complete' AND other.size=f.size)",data.file_id);
  requireThat(f,'not_found',404);
  if(await first(env,'SELECT digest FROM memory_fingerprints WHERE file_id=?',f.id))return json({ok:true});
  await fingerprintOriginal(env,f);
  return json({ok:true});
}
async function fingerprintOriginal(env,f){
  const object=await env.MEDIA.get(f.object_key);
  requireThat(object&&object.size===f.size,'not_found',404);
  // Workers native streaming SHA-256 avoids buffering large original videos.
  const stream=new crypto.DigestStream('SHA-256');
  await new Response(object.body).body.pipeTo(stream);
  const digest=Array.from(new Uint8Array(await stream.digest),n=>n.toString(16).padStart(2,'0')).join('');
  await run(env,"INSERT OR IGNORE INTO memory_fingerprints(file_id,digest) SELECT ?,? WHERE EXISTS(SELECT 1 FROM files WHERE id=? AND state='complete')",f.id,digest,f.id);
}
async function indexDuplicatePhotos(env){
  await ready(env);
  const photos=await all(env,`SELECT f.id,f.size,f.object_key FROM family_album_files a JOIN files f ON f.id=a.file_id
    WHERE a.album_id=? AND f.state='complete' AND f.mime LIKE 'image/%'
      AND NOT EXISTS(SELECT 1 FROM memory_fingerprints fp WHERE fp.file_id=f.id)
      AND EXISTS(SELECT 1 FROM files other JOIN family_album_files oa ON oa.file_id=other.id AND oa.album_id=a.album_id
        WHERE other.state='complete' AND other.mime LIKE 'image/%' AND other.id<>f.id AND other.size=f.size)
    ORDER BY f.id LIMIT 12`,MEMORIES);
  for(const photo of photos){try{await fingerprintOriginal(env,photo);}catch{/* Retry when the original is available. */}}
}
async function similarityReview(req,env,url){
 if(req.method==='GET'){
  const photos=await all(env,"SELECT f.id,f.name,f.size,s.name AS contributor,p.visual_hash FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN photo_similarity p ON p.file_id=f.id WHERE f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0 ORDER BY f.id");
  return json({photos});
 }
 requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
 const data=await readJson(req);
 requireThat(typeof data.file_id==='string'&&typeof data.visual_hash==='string'&&/^[0-9a-f]{16}$/.test(data.visual_hash),'invalid_request');
 const result=await run(env,"INSERT INTO photo_similarity(file_id,visual_hash) SELECT f.id,? FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0 ON CONFLICT(file_id) DO UPDATE SET visual_hash=excluded.visual_hash",data.visual_hash,data.file_id);
 requireThat(result.meta.changes===1,'not_found',404);return json({ok:true});
}
async function storageStatus(env){
  const totals=await all(env,"SELECT CASE WHEN COALESCE(m.trashed,0)=1 THEN 'trash' WHEN f.mime LIKE 'image/%' THEN 'photos' WHEN f.mime LIKE 'video/%' THEN 'videos' ELSE 'recordings' END AS category,COUNT(*) AS count,COALESCE(SUM(f.size),0) AS bytes FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.state IN ('complete','deleting') GROUP BY 1");
  const reserved=await first(env,'SELECT '+RESERVED_BYTES+' AS bytes');
  const previews=await first(env,"SELECT (SELECT COALESCE(SUM(size),0) FROM photo_previews WHERE state='ready')+(SELECT COALESCE(SUM(size),0) FROM memorial_display_assets WHERE state='ready')+(SELECT COALESCE(SUM(size),0) FROM memorial_viewer_assets WHERE state='ready')+(SELECT COALESCE(SUM(size),0) FROM memorial_thumbnail_assets WHERE state='ready') AS bytes");
  const largest=await all(env,"SELECT f.id,f.name,f.mime,f.size,f.state,COALESCE(m.trashed,0) AS trashed,s.name AS contributor FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.state IN ('complete','deleting') ORDER BY f.size DESC,f.id LIMIT 50");
  const trash=await all(env,"SELECT f.id,f.name,f.mime,f.size,f.state,1 AS trashed,s.name AS contributor FROM files f JOIN submissions s ON s.id=f.submission_id JOIN family_memory_details m ON m.file_id=f.id WHERE f.state IN ('complete','deleting') AND m.trashed=1 ORDER BY f.size DESC,f.id");
  const used=totals.reduce((sum,row)=>sum+row.bytes,previews.bytes);
  return json({totals,used,previewBytes:previews.bytes,reserved:reserved.bytes,budget:CAP,estimatedMonthlyStorage:Math.max(0,used/1e9-10)*0.015,largest,trash});
}
const EDIT_EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
async function editablePhoto(env,id){
  return first(env,"SELECT f.*,s.status AS submission_status,COALESCE(m.trashed,0) AS trashed FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0 AND s.status IN ('submitted','partial')",id);
}
function validEditHeader(bytes,mime){
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255,png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v),webp=String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
  return mime==='image/jpeg'?jpeg:mime==='image/png'?png:mime==='image/webp'&&webp;
}
function editedCopyStatements(env,parent,file,key,mime,bytes,transfer=false){
  const id=parent.id;
  const name=parent.name.replace(/\.[^.]+$/,'')+' (edited).'+EDIT_EXT[mime];
  const activeTransfer=transfer?" AND EXISTS(SELECT 1 FROM photo_edit_transfers WHERE id=? AND state='finalizing')":"";
  const liveGallery=`COALESCE((SELECT json_extract(v.content,'$.gallery') FROM memorial_live l
    JOIN memorial_versions v ON v.id=l.version_id WHERE l.id=1 AND json_extract(v.content,'$.mode')<>'gathering'),'[]')`;
  const publicSource=COLLECTION_ALLOWED.replace('json_each(?)','json_each('+liveGallery+')');
  return [
      db(env,"INSERT INTO files(id,submission_id,name,mime,size,object_key,state) SELECT ?,?,?,?,?,?,'complete' WHERE EXISTS(SELECT 1 FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND COALESCE(m.trashed,0)=0 AND s.status IN ('submitted','partial'))"+activeTransfer,file,parent.submission_id,name,mime,bytes,key,id,...(transfer?[file]:[])),
      db(env,'INSERT OR IGNORE INTO family_album_files(album_id,file_id) VALUES(?,?)',MEMORIES,file),
      db(env,'INSERT INTO photo_edits(file_id,original_id,created) VALUES(?,?,?)',file,id,now()),
      db(env,`INSERT INTO family_public_photos(file_id) SELECT ?`+COLLECTION_FROM+
        " WHERE af.album_id=? AND f.id=? AND "+COLLECTION_CANDIDATE+
        " AND COALESCE(h.hidden,0)=0 AND "+publicSource,
        file,MEMORIES,id,MEMORIES,MEMORIES,ARTWORK),
      db(env,`INSERT INTO memorial_curation(album_id,file_id,pin) SELECT album_id,?,pin FROM memorial_curation
        WHERE album_id=? AND file_id=? AND pin IS NOT NULL AND EXISTS(SELECT 1 FROM family_public_photos WHERE file_id=?)`,
        file,MEMORIES,id,file),
      db(env,`INSERT INTO montage_order(album_id,item_id,position) SELECT album_id,?,position FROM montage_order
        WHERE album_id=? AND item_id=? AND EXISTS(SELECT 1 FROM family_public_photos WHERE file_id=?)`,
        'f:'+file,MEMORIES,'f:'+id,file),
      db(env,'INSERT INTO family_photo_names(file_id,display_name) SELECT ?,display_name FROM family_photo_names WHERE file_id=?',file,id),
      db(env,"INSERT INTO file_context(file_id,approximate_date,location,occasion,description) SELECT ?,COALESCE(c.approximate_date,''),COALESCE(m.location,c.location,''),COALESCE(m.occasion,c.occasion,''),COALESCE(m.description,c.description,'') FROM files f LEFT JOIN file_context c ON c.file_id=f.id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=?",file,id),
      db(env,"INSERT INTO family_memory_details(file_id,approximate_date) SELECT ?,approximate_date FROM family_memory_details WHERE file_id=? AND approximate_date IS NOT NULL",file,id),
      db(env,"INSERT INTO family_date_provenance(file_id,source) SELECT ?,source FROM family_date_provenance WHERE file_id=?",file,id),
      db(env,"INSERT INTO memory_camera_dates(file_id,capture_date,source) SELECT ?,capture_date,source FROM memory_camera_dates WHERE file_id=?",file,id),
      db(env,"INSERT INTO memory_people(file_id,contributed) SELECT ?,COALESCE(family_override,contributed,'') FROM memory_people WHERE file_id=?",file,id)
  ];
}
async function photoEdit(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const parent=await editablePhoto(env,url.searchParams.get('original'));
  requireThat(parent,'not_found',404);
  const mime=req.headers.get('Content-Type');
  requireThat(Object.hasOwn(EDIT_EXT,mime),'unsupported');
  // Older clients can finish requests made before the chunked editor was deployed.
  const bytes=await bounded(req,32*1024*1024);
  requireThat(bytes.length>12&&validEditHeader(bytes,mime),'unsupported');
  const file=crypto.randomUUID(),key='memories/'+parent.submission_id+'/'+file;
  const reserved=await run(env,"UPDATE submissions SET reserved=reserved+? WHERE id=? AND "+RESERVED_BYTES+"+?<=?",bytes.length,parent.submission_id,bytes.length,CAP);
  requireThat(reserved.meta.changes===1,'storage_full',503);
  try{
    await env.MEDIA.put(key,bytes,{httpMetadata:{contentType:mime}});
    await env.DB.batch(editedCopyStatements(env,parent,file,key,mime,bytes.length));
  }catch(e){try{await env.MEDIA.delete(key);}catch{}await run(env,'UPDATE submissions SET reserved=MAX(0,reserved-?) WHERE id=?',bytes.length,parent.submission_id);throw e;}
  return photoEditReceipt(env,file,parent.id,false);
}
async function photoEditTransfer(req,env,url){
  requireThat(['POST','PUT'].includes(req.method)&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const id=url.searchParams.get('edit'),action=url.searchParams.get('action');
  requireThat(typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),'invalid_request');
  const saved=await first(env,"SELECT original_id FROM photo_edits JOIN files f ON f.id=photo_edits.file_id WHERE file_id=? AND f.state='complete'",id);
  if(saved)return photoEditReceipt(env,id,saved.original_id);
  if(req.method==='POST'&&action==='start'){
    const data=await readJson(req);
    requireThat(Object.hasOwn(EDIT_EXT,data.mime)&&Number.isSafeInteger(data.size)&&data.size>12&&data.size<=MAX_FILE,'invalid_request');
    const parent=await editablePhoto(env,data.original_id);
    requireThat(parent,'not_found',404);
    await run(env,"INSERT INTO photo_edit_transfers(id,original_id,object_key,size,mime,state,updated) SELECT ?,f.id,?,?,?,'pending',? FROM files f WHERE f.id=? AND NOT EXISTS(SELECT 1 FROM files WHERE id=?) AND "+RESERVED_BYTES+"+?<=? ON CONFLICT(id) DO NOTHING",id,'edited-copies/'+crypto.randomUUID(),data.size,data.mime,now(),parent.id,id,data.size,CAP);
    const transfer=await first(env,"SELECT * FROM photo_edit_transfers WHERE id=?",id);
    requireThat(transfer,'storage_full',503);
    requireThat(transfer.original_id===parent.id&&transfer.size===data.size&&transfer.mime===data.mime&&transfer.state!=='cleaning','edit_conflict',409);
    const parts=await all(env,'SELECT number FROM photo_edit_transfer_parts WHERE edit_id=? ORDER BY number',id);
    return json({id,...uploadSizing(transfer.size),received:parts.map(p=>p.number)});
  }
  const transfer=await first(env,"SELECT * FROM photo_edit_transfers WHERE id=? AND state<>'cleaning'",id);
  requireThat(transfer,'not_found',404);
  if(req.method==='PUT'&&action==='part'){
    const part=Number(url.searchParams.get('part')),{parts:total,partSize}=uploadSizing(transfer.size);
    requireThat(Number.isInteger(part)&&part>=1&&part<=total&&transfer.state==='pending','invalid_part',409);
    const bytes=await bounded(req,partSize);
    requireThat(bytes.length===Math.min(transfer.size-(part-1)*partSize,partSize),'invalid_size');
    if(part===1)requireThat(validEditHeader(bytes,transfer.mime),'unsupported');
    const fresh=await run(env,"UPDATE photo_edit_transfers SET updated=? WHERE id=? AND state='pending'",now(),id);
    requireThat(fresh.meta.changes===1,'try_again',409);
    let upload=transfer.upload_id;
    if(!upload){
      const created=await env.MEDIA.createMultipartUpload(transfer.object_key,{httpMetadata:{contentType:transfer.mime}});
      const claimed=await run(env,"UPDATE photo_edit_transfers SET upload_id=? WHERE id=? AND state='pending' AND upload_id IS NULL",created.uploadId,id);
      if(claimed.meta.changes===1)upload=created.uploadId;
      else{await created.abort();upload=(await first(env,"SELECT upload_id FROM photo_edit_transfers WHERE id=? AND state='pending'",id))?.upload_id;}
      requireThat(upload,'try_again',409);
    }
    const received=await env.MEDIA.resumeMultipartUpload(transfer.object_key,upload).uploadPart(part,bytes);
    await run(env,"INSERT INTO photo_edit_transfer_parts(edit_id,number,etag) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM photo_edit_transfers WHERE id=? AND state='pending') ON CONFLICT(edit_id,number) DO UPDATE SET etag=excluded.etag",id,part,received.etag,id);
    return json({ok:true});
  }
  requireThat(req.method==='POST'&&action==='finish','invalid_request');
  const parts=await all(env,"SELECT number AS partNumber,etag FROM photo_edit_transfer_parts WHERE edit_id=? ORDER BY number",id);
  requireThat(transfer.upload_id&&parts.length===uploadSizing(transfer.size).parts&&parts.every((p,i)=>p.partNumber===i+1),'incomplete',409);
  const parent=await editablePhoto(env,transfer.original_id);
  requireThat(parent,'not_found',404);
  const claimed=await run(env,"UPDATE photo_edit_transfers SET state='finalizing',updated=? WHERE id=? AND state IN ('pending','finalizing')",now(),id);
  requireThat(claimed.meta.changes===1,'try_again',409);
  let object=await env.MEDIA.head(transfer.object_key);
  if(!object){
    try{object=await env.MEDIA.resumeMultipartUpload(transfer.object_key,transfer.upload_id).complete(parts);}
    catch(e){object=await env.MEDIA.head(transfer.object_key);if(!object)throw e;}
  }
  requireThat(object.size===transfer.size,'invalid_size',409);
  const statements=editedCopyStatements(env,parent,id,transfer.object_key,transfer.mime,transfer.size,true);
  // The reservation moves to the original contribution in the same transaction
  // that creates the visible linked edit. The original object is never written.
  try{
    await env.DB.batch([
      ...statements,
      db(env,'UPDATE submissions SET reserved=reserved+? WHERE id=?',transfer.size,parent.submission_id),
      db(env,'DELETE FROM photo_edit_transfer_parts WHERE edit_id=?',id),
      db(env,'DELETE FROM photo_edit_transfers WHERE id=?',id)
    ]);
  }catch(error){
    const completed=await first(env,'SELECT original_id FROM photo_edits WHERE file_id=?',id);
    if(completed?.original_id!==parent.id)throw error;
  }
  return photoEditReceipt(env,id,parent.id);
}
async function photoEditReceipt(env,id,original,complete=true){
  const publicCopy=await first(env,'SELECT file_id FROM family_public_photos WHERE file_id=?',id);
  return json({ok:true,id,original_id:original,...(complete?{complete}:{}),...(publicCopy?{public_copy:true}:{})});
}

async function preparePublicEditedPreviews(env){
  await ready(env);
  const photos=await all(env,`SELECT f.id,pp.object_key,pp.size FROM family_public_photos fp
    JOIN photo_edits e ON e.file_id=fp.file_id JOIN files f ON f.id=e.file_id
    JOIN photo_previews pp ON pp.file_id=f.id AND pp.state='ready'
    LEFT JOIN family_memory_details m ON m.file_id=f.id
    WHERE f.state='complete' AND COALESCE(m.trashed,0)=0
      AND NOT EXISTS(SELECT 1 FROM memorial_display_assets d WHERE d.file_id=f.id)
    ORDER BY e.created LIMIT 12`);
  for(const photo of photos){
    try{
      const object=await env.MEDIA.get(photo.object_key);
      if(object?.size!==photo.size)continue;
      const safe=stripJpegMetadata(new Uint8Array(await new Response(object.body).arrayBuffer()));
      if(safe)await savePreparedJpeg(env,photo.id,safe,'memorial_display_assets');
    }catch{/* A later scheduled pass can retry a missing public display copy. */}
  }
}

async function photoVersions(env,url){
  const id=url.searchParams.get('file');
  const current=await first(env,"SELECT id FROM files WHERE id=? AND state='complete' AND mime LIKE 'image/%'",id);
  requireThat(current,'not_found',404);
  const versions=await all(env,"WITH RECURSIVE ancestors(id) AS (SELECT ? UNION SELECT e.original_id FROM photo_edits e JOIN ancestors a ON e.file_id=a.id), root(id) AS (SELECT a.id FROM ancestors a WHERE NOT EXISTS(SELECT 1 FROM photo_edits e WHERE e.file_id=a.id)), tree(id) AS (SELECT id FROM root UNION SELECT e.file_id FROM photo_edits e JOIN tree t ON e.original_id=t.id) SELECT f.id,f.name,f.state,COALESCE(m.trashed,0) AS trashed,e.original_id,e.created FROM tree JOIN files f ON f.id=tree.id LEFT JOIN photo_edits e ON e.file_id=f.id LEFT JOIN family_memory_details m ON m.file_id=f.id ORDER BY e.created,f.id",id);
  return json({versions});
}
async function cleanEditTransfers(env){
  const stale=await all(env,"SELECT * FROM photo_edit_transfers WHERE state='cleaning' OR updated<? ORDER BY updated LIMIT 10",now()-MAX_AGE);
  for(const edit of stale){
    try{
      const claim=await run(env,"UPDATE photo_edit_transfers SET state='cleaning' WHERE id=? AND (state='cleaning' OR updated<?)",edit.id,now()-MAX_AGE);
      if(!claim.meta.changes)continue;
      if(edit.upload_id){
        try{await env.MEDIA.resumeMultipartUpload(edit.object_key,edit.upload_id).abort();}
        catch(e){if(!/NoSuchUpload|10024|not found|does not exist/i.test(String(e.message)))throw e;}
      }
      await env.MEDIA.delete(edit.object_key);
      await env.DB.batch([
        db(env,'DELETE FROM photo_edit_transfer_parts WHERE edit_id=?',edit.id),
        db(env,"DELETE FROM photo_edit_transfers WHERE id=? AND state='cleaning'",edit.id)
      ]);
    }catch{/* A later sweep will retry this unfinished transfer. */}
  }
}
async function liveMemorial(env){
 const row=await first(env,'SELECT v.content,v.id FROM memorial_live l JOIN memorial_versions v ON v.id=l.version_id WHERE l.id=1');
 return row?{id:row.id,draft:normalizeMemorial(JSON.parse(row.content))}:null;
}
const PUBLIC_PHOTO_SOURCE=" FROM files f JOIN memorial_photo_permission p ON p.file_id=f.id AND p.granted=1 JOIN memorial_display_assets d ON d.file_id=f.id AND d.state='ready' JOIN memorial_display_permission x ON x.file_id=f.id AND x.object_key=d.object_key LEFT JOIN family_memory_details m ON m.file_id=f.id";
const PUBLIC_PHOTO_FILTER=" f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0";
const COLLECTION_FROM=`
 FROM family_album_files af JOIN files f ON f.id=af.file_id
 JOIN submissions s ON s.id=f.submission_id
 LEFT JOIN family_memory_details m ON m.file_id=f.id
 LEFT JOIN memorial_display_assets d ON d.file_id=f.id AND d.state='ready'
 LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
 LEFT JOIN memorial_display_permission x ON x.file_id=f.id AND x.object_key=d.object_key
 LEFT JOIN memorial_contributions c ON c.submission_id=s.id
 LEFT JOIN memorial_curation h ON h.album_id=af.album_id AND h.file_id=f.id
 LEFT JOIN montage_order o ON o.album_id=af.album_id AND o.item_id='f:'||f.id
`;
const COLLECTION_CANDIDATE="f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0 AND (f.mime LIKE 'image/%' OR (af.album_id IN (?,'marco-art') AND f.mime LIKE 'video/%'))";
const COLLECTION_ALLOWED=`(
  ((af.album_id=? OR (af.album_id='marco-art' AND c.kind='memory')) AND ${DEFAULT_PUBLIC_MEMORY})
  OR (p.granted=1 AND x.file_id IS NOT NULL AND (af.album_id=? OR h.listed=1 OR f.id IN (SELECT value FROM json_each(?))))
)`;
const STORY_FROM=` FROM memorial_contributions c JOIN submissions s ON s.id=c.submission_id
  LEFT JOIN files audio ON audio.submission_id=s.id AND audio.state='complete' AND audio.mime LIKE 'audio/%'
    AND NOT EXISTS(SELECT 1 FROM family_memory_details m WHERE m.file_id=audio.id AND m.trashed=1)
  WHERE c.kind='story' AND s.status='submitted' AND s.consent=1 AND (s.story<>'' OR audio.id IS NOT NULL)`;

const VOICE_MEMORY_FROM=` FROM files f JOIN submissions s ON s.id=f.submission_id
  LEFT JOIN memorial_contributions c ON c.submission_id=s.id
  LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
  LEFT JOIN family_memory_details m ON m.file_id=f.id
  LEFT JOIN file_context context ON context.file_id=f.id
  WHERE f.state='complete' AND f.mime LIKE 'audio/%' AND s.status='submitted' AND s.consent=1
    AND COALESCE(m.trashed,0)=0 AND COALESCE(p.granted,1)=1
    AND ((c.kind='memory' AND c.hidden=0) OR (${LEGACY_PUBLIC_SUBMISSION}))`;

function sortHomepageItems(items,legacyOrder){
  return items.sort((a,b)=>(a.pin??Infinity)-(b.pin??Infinity)||
    (a.position??Infinity)-(b.position??Infinity)||
    (legacyOrder.get(a.id)??Infinity)-(legacyOrder.get(b.id)??Infinity)||
    b.created-a.created||(a.root_id||a.id).localeCompare(b.root_id||b.id));
}

function oneTilePerPhoto(items){
  const photos=items.filter(item=>item.root_id);
  const parents=new Map(),digests=new Map(),best=new Map();
  function root(id){
    let current=id;
    while(parents.has(current))current=parents.get(current);
    return current;
  }
  // A verified identical original can link two separate edit histories.
  for(const photo of photos){
    if(!photo.digest)continue;
    const original=digests.get(photo.digest);
    if(!original){digests.set(photo.digest,photo.root_id);continue;}
    const current=root(photo.root_id),other=root(original);
    if(current!==other)parents.set(current,other);
  }
  for(const photo of photos){
    const id=root(photo.root_id),previous=best.get(id);
    const rank=item=>item.hidden||item.revoked?2:item.eligible&&item.ready?1:0;
    if(!previous||rank(photo)>rank(previous)||
       (rank(photo)===rank(previous)&&(photo.edited??photo.created)>(previous.edited??previous.created)))best.set(id,photo);
  }
  const selected=new Set(best.values());
  return items.filter(item=>!item.root_id||selected.has(item));
}

async function memorialCollectionItems(env,draft,album=null,includeViews=false){
  const selections=draft.mode!=='gathering'?draft.gallery:[];
  const rows=await all(env,`WITH RECURSIVE versions(file_id,root_id) AS (
      SELECT f.id,f.id FROM files f WHERE f.mime LIKE 'image/%' AND NOT EXISTS(SELECT 1 FROM photo_edits e WHERE e.file_id=f.id)
      UNION ALL SELECT e.file_id,v.root_id FROM photo_edits e JOIN versions v ON v.file_id=e.original_id
    )
    SELECT f.id,f.name,f.mime,f.size,af.album_id AS album,h.pin,o.position,COALESCE(h.hidden,0) AS hidden,s.created,
      v.root_id,e.created AS edited,fp.digest,p.granted=0 AS revoked,d.object_key,d.size AS display_size,photo_name.display_name,
      COALESCE(m.description,context.description,'') AS description,
      COALESCE(m.approximate_date,context.approximate_date,'') AS approximate_date,
      COALESCE(people.family_override,people.contributed,'') AS people,
      COALESCE(m.location,context.location,'') AS location,
      COALESCE(m.occasion,context.occasion,'') AS occasion,
      d.file_id IS NOT NULL AS ready,${includeViews?'detail.object_key AS detail_key,detail.size AS detail_size,thumb.object_key AS thumb_key,thumb.size AS thumb_size,':''}
      c.kind AS contribution_kind,${DEFAULT_PUBLIC_MEMORY} AS contribution,
      p.granted=1 AND x.file_id IS NOT NULL AS permitted,`+COLLECTION_ALLOWED+" AS eligible"+
    COLLECTION_FROM+` LEFT JOIN versions v ON v.file_id=f.id
    LEFT JOIN photo_edits e ON e.file_id=f.id LEFT JOIN memory_fingerprints fp ON fp.file_id=f.id
    LEFT JOIN file_context context ON context.file_id=f.id
    LEFT JOIN family_photo_names photo_name ON photo_name.file_id=f.id
    LEFT JOIN memory_people people ON people.file_id=f.id
    ${includeViews?"LEFT JOIN memorial_viewer_assets detail ON detail.file_id=f.id AND detail.state='ready' LEFT JOIN memorial_thumbnail_assets thumb ON thumb.file_id=f.id AND thumb.state='ready'":''}
    WHERE af.album_id IN (?,?) AND `+COLLECTION_CANDIDATE+
    " AND (? IS NULL OR af.album_id=?) ORDER BY h.pin IS NULL,h.pin,s.created DESC,f.id",
    MEMORIES,ARTWORK,JSON.stringify(selections),MEMORIES,ARTWORK,MEMORIES,album,album);
  const legacyOrder=new Map(selections.map((id,index)=>[id,index]));
  const memories=sortHomepageItems(oneTilePerPhoto(rows.filter(item=>item.album===MEMORIES)),legacyOrder);
  for(const item of memories){
    if(item.permitted&&legacyOrder.has(item.id)){
      item.legacy=true;
      item.frame=draft.frames?.gallery?.find(frame=>frame.id===item.id);
    }
  }
  return [...memories,...rows.filter(item=>item.album===ARTWORK)];
}

const visibleMemory=item=>item.eligible&&item.ready&&!item.hidden;
async function memorialCollections(env,draft){
  const items=(await memorialCollectionItems(env,draft)).filter(visibleMemory);
  const stories=await all(env,`SELECT s.story,s.name,s.created,audio.id AS audio,
    (SELECT display_name FROM family_photo_names WHERE file_id=audio.id) AS title,
    (SELECT approximate_date FROM file_context WHERE file_id=audio.id) AS recorded`+STORY_FROM+" AND c.hidden=0 ORDER BY s.created DESC,s.id");
  const voiceNotes=await all(env,`SELECT f.id,s.name,s.created,
    (SELECT display_name FROM family_photo_names n WHERE n.file_id=f.id) AS title,
    COALESCE(m.approximate_date,context.approximate_date,'') AS recorded,
    COALESCE(m.description,context.description,'') AS description`+
    VOICE_MEMORY_FROM+" ORDER BY s.created DESC,f.rowid DESC");
  return {memories:items.filter(item=>item.album===MEMORIES),voiceNotes,stories,
    artwork:items.filter(item=>item.album===ARTWORK).map(item=>item.contribution_kind==='memory'?item:{...item,contribution:false,description:'',display_name:''})};
}

async function publicStoryAudio(req,env,id){
  const getAudio=()=>first(env,"SELECT audio.object_key,audio.size,audio.mime"+STORY_FROM+" AND c.hidden=0 AND audio.id=?",id);
  const audio=await getAudio();
  requireThat(audio,'not_found',404);
  return serveStoredMedia(req,env,audio,audio.mime,async()=>(await getAudio())?.object_key===audio.object_key);
}

async function publicVoiceMemory(req,env,id){
  const getAudio=()=>first(env,"SELECT f.object_key,f.size,f.mime"+VOICE_MEMORY_FROM+" AND f.id=?",id);
  const audio=await getAudio();
  requireThat(audio,'not_found',404);
  return serveStoredMedia(req,env,audio,audio.mime,async()=>(await getAudio())?.object_key===audio.object_key);
}

async function revalidatablePhoto(objectKey){
  return {'Cache-Control':'private, no-cache',ETag:'"'+await hash(objectKey)+'"'};
}
function isCurrentPhoto(req,etag){
  return !req.headers.has('Range')&&(req.headers.get('If-None-Match')||'').split(',').some(tag=>tag.trim().replace(/^W\//,'')===etag);
}
const publicMediaSnapshots=new WeakMap();
async function mediaRevision(env){
  const row=await first(env,'SELECT revision FROM memorial_media_revision WHERE id=1');
  return row.revision;
}
async function publicMediaSnapshot(env){
  let revision=await mediaRevision(env);
  for(let attempt=0;attempt<3;attempt++){
    const cached=publicMediaSnapshots.get(env.DB);
    if(cached?.revision===revision)return cached;
    const live=await liveMemorial(env);
    const assets=new Map();
    for(const item of await memorialCollectionItems(env,live?.draft||emptyMemorial(),null,true)){
      if(visibleMemory(item)){
        const copy=(object_key,size)=>object_key?{object_key,size}:null;
        assets.set(item.album+'/'+item.id,{object_key:item.object_key,size:item.display_size,mime:item.mime,
          detail:copy(item.detail_key,item.detail_size),thumb:copy(item.thumb_key,item.thumb_size)});
      }
    }
    const fresh=await mediaRevision(env);
    if(revision===fresh){
      const snapshot={revision,assets};
      publicMediaSnapshots.set(env.DB,snapshot);
      return snapshot;
    }
    revision=fresh;
  }
  throw new Problem('try_again',503);
}
async function publicMemorialMedia(req,env,album,id){
  requireThat([MEMORIES,ARTWORK].includes(album),'not_found',404);
  const key=album+'/'+id;
  const snapshot=await publicMediaSnapshot(env);
  const asset=snapshot.assets.get(key);
  let displayed=asset;
  requireThat(asset,'not_found',404);
  const video=asset.mime.startsWith('video/');
  const authorize=async()=>{
    if(await mediaRevision(env)===snapshot.revision)return true;
    return (await publicMediaSnapshot(env)).assets.get(key)?.object_key===asset.object_key;
  };
  if(new URL(req.url).searchParams.get('poster')==='1'){
    requireThat(video,'not_found',404);
    const poster=await first(env,"SELECT object_key,size FROM photo_previews WHERE file_id=? AND state='ready' AND size<=?",id,MAX_VIDEO_THUMBNAIL_BYTES);
    requireThat(poster,'not_found',404);
    const object=await env.MEDIA.get(poster.object_key);
    requireThat(object?.size===poster.size,'not_found',404);
    const bytes=stripJpegMetadata(new Uint8Array(await new Response(object.body).arrayBuffer()));
    requireThat(bytes&&await authorize(),'not_found',404);
    const headers=await revalidatablePhoto(poster.object_key);
    if(isCurrentPhoto(req,headers.ETag))return response(null,304,headers);
    return response(req.method==='HEAD'?null:bytes,200,{
      ...headers,'Content-Type':'image/jpeg','Content-Length':String(bytes.length)
    });
  }
  const view=new URL(req.url).searchParams.get('view');
  if(!video&&(view==='detail'||view==='thumb')){
    const copy=asset[view];
    requireThat(view!=='detail'||copy,'not_found',404);
    displayed=copy||asset;
  }
  const mime=video?'video/mp4':'image/jpeg';
  const headers=video?{}:await revalidatablePhoto(displayed.object_key);
  if(headers.ETag&&isCurrentPhoto(req,headers.ETag)){
    requireThat(await authorize(),'not_found',404);
    return response(null,304,headers);
  }
  return serveStoredMedia(req,env,displayed,mime,authorize,headers);
}

async function savePublicRendition(req,env,url,family=false){
  requireThat(req.method==='PUT'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const id=url.searchParams.get('file');
  const f=await first(env,`SELECT f.*,s.status,c.kind,${FAMILY_PUBLIC_PHOTO} AS familyPublic,${DEFAULT_PUBLIC_MEMORY} AS eligible,p.granted AS public_permission
    FROM files f JOIN submissions s ON s.id=f.submission_id
    LEFT JOIN memorial_contributions c ON c.submission_id=s.id
    LEFT JOIN memorial_photo_permission p ON p.file_id=f.id
    WHERE f.id=? AND f.state='complete'`,id);
  const video=f?.mime.startsWith('video/');
  const poster=url.searchParams.get('poster')==='1';
  const view=url.searchParams.get('view');
  const detail=view==='detail',thumb=view==='thumb';
  const allowed=family?(f?.eligible||((detail||thumb)&&f?.public_permission===1))
    :f?.kind==='memory'||f?.familyPublic;
  requireThat(f&&(poster?video&&(!family||allowed):allowed&&(video||f.mime.startsWith('image/'))),'not_found',404);
  if(!family){
    await session(req,env,f.submission_id);
    requireThat(['pending','submitted'].includes(f.status),'expired',409);
  }
  if(poster){
    requireThat(req.headers.get('Content-Type')==='image/jpeg','unsupported');
    const current=await first(env,'SELECT state FROM photo_previews WHERE file_id=?',id);
    if(current?.state==='ready')return json({ok:true});
    requireThat(!current,'try_again',409);
    const bytes=stripJpegMetadata(await bounded(req,MAX_VIDEO_THUMBNAIL_BYTES));
    requireThat(bytes,'unsupported');
    return savePreparedJpeg(env,id,bytes,'photo_previews');
  }
  requireThat(!(detail||thumb)||!video,'not_found',404);
  const table=detail?'memorial_viewer_assets':thumb?'memorial_thumbnail_assets':'memorial_display_assets';
  const mime=video?'video/mp4':'image/jpeg';
  requireThat(req.headers.get('Content-Type')===mime,'unsupported');
  const current=await first(env,'SELECT state FROM '+table+' WHERE file_id=?',id);
  if(current?.state==='ready')return json({ok:true});
  requireThat(!current,'try_again',409);
  const body=await bounded(req,video?MAX_PUBLIC_VIDEO_BYTES:detail?MAX_PHOTO_DETAIL_BYTES:thumb?MAX_VIDEO_THUMBNAIL_BYTES:MAX_PREVIEW_BYTES);
  const bytes=video?body:stripJpegMetadata(body);
  requireThat(bytes&&(!video||(bytes.length>32&&String.fromCharCode(...bytes.subarray(4,8))==='ftyp')),'unsupported');
  return savePreparedAsset(env,id,bytes,table,mime,{pending:!family});
}

async function memorialCuration(req,env,url){
  const live=await liveMemorial(env),draft=live?.draft||emptyMemorial();
  if(req.method==='GET'){
    const items=(await memorialCollectionItems(env,draft)).map(({id,name,mime,size,album,pin,hidden,display_name,ready,contribution,permitted,eligible,frame})=>
      ({id,name,mime,size,album,pin,hidden,display_name,ready,contribution,permitted,eligible,frame}));
    const stories=await all(env,"SELECT s.id,s.name,s.story,c.hidden,audio.id AS audio"+STORY_FROM+" ORDER BY s.created DESC,s.id");
    return json({items,stories,youtube:draft.youtube,music:draft.music,live:live?.id||null});
  }
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req);
  if(data.action==='story'){
    requireThat(typeof data.hidden==='boolean','invalid_request');
    const updated=await run(env,"UPDATE memorial_contributions SET hidden=? WHERE kind='story' AND submission_id=?",
      Number(data.hidden),data.id);
    requireThat(updated.meta.changes>0,'not_found',404);
    return json({ok:true});
  }
  if(data.action==='montage'||data.action==='music'){
    requireThat((data.expected_live||null)===(live?.id||null),'revision_conflict',409);
    const candidate={...draft};
    if(data.action==='montage'){
      requireThat(typeof data.youtube==='string'&&youtubeId(data.youtube.trim())!==null,'invalid_request');
      candidate.youtube=data.youtube;
    }else{
      requireThat(Array.isArray(data.music)&&data.music.every(item=>playlistEmbed(item?.url)),'invalid_request');
      candidate.music=data.music;
    }
    let content;
    try{content=normalizeMemorial(candidate);}catch{throw new Problem('invalid_request');}
    return publishMemorialVersion(env,live,content);
  }
  if(data.action==='arrange'){
    const memories=(await memorialCollectionItems(env,draft,MEMORIES)).filter(visibleMemory);
    const {expected,items}=data;
    requireThat(Array.isArray(expected)&&Array.isArray(items)&&expected.length>0&&expected.length===items.length,'invalid_request');
    const known=new Set(expected);
    requireThat(known.size===expected.length&&new Set(items).size===items.length&&items.every(id=>known.has(id)),'invalid_request');
    // New unpinned uploads were never part of the arrangement being edited.
    // Leave them outside the saved positions while checking for other edits.
    const pinned=new Set(memories.filter(item=>item.pin!==null).map(item=>item.id));
    const current=memories.filter(item=>known.has(item.id)).map(item=>item.id);
    requireThat(JSON.stringify(expected)===JSON.stringify(current)&&[...pinned].every(id=>known.has(id)),
      'revision_conflict',409);
    requireThat(items.slice(0,pinned.size).every(id=>pinned.has(id)),'invalid_request');
    await saveAlbumOrder(env,MEMORIES,items.map(id=>'f:'+id),[
      db(env,`UPDATE memorial_curation SET pin=1+(SELECT CAST(key AS INTEGER) FROM json_each(?) WHERE value=file_id)
        WHERE album_id=? AND pin IS NOT NULL AND file_id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(items),MEMORIES,JSON.stringify(items))
    ]);
    return json({ok:true});
  }
  const {album,id,action}=data;
  requireThat([MEMORIES,ARTWORK].includes(album)&&typeof id==='string','invalid_request');
  const target=await first(env,"SELECT h.pin,d.file_id IS NOT NULL AND p.granted=1 AND x.file_id IS NOT NULL AS permitted"+
    COLLECTION_FROM+" WHERE af.album_id=? AND f.id=? AND "+COLLECTION_CANDIDATE,album,id,MEMORIES);
  requireThat(target,'not_found',404);
  if(action==='earlier'||action==='later'){
    requireThat(target.pin!==null,'invalid_request');
    const earlier=action==='earlier';
    // Pick the adjacent pin and swap within one statement.
    await run(env,`WITH pair AS MATERIALIZED (
      SELECT file_id,pin FROM memorial_curation WHERE album_id=? AND (file_id=? OR file_id=(
        SELECT file_id FROM memorial_curation WHERE album_id=? AND pin ${earlier?'<':'>'} (SELECT pin FROM memorial_curation WHERE album_id=? AND file_id=?)
        ORDER BY pin ${earlier?'DESC':'ASC'} LIMIT 1)))
      UPDATE memorial_curation SET pin=(SELECT pin FROM pair WHERE file_id<>memorial_curation.file_id)
      WHERE album_id=? AND file_id IN (SELECT file_id FROM pair) AND (SELECT COUNT(*) FROM pair)=2`,
      album,id,album,album,id,album);
  }else if(action==='pin'){
    await run(env,`INSERT INTO memorial_curation(album_id,file_id,pin) SELECT ?,?,COALESCE(MAX(pin),0)+1 FROM memorial_curation WHERE album_id=?
      ON CONFLICT(album_id,file_id) DO UPDATE SET pin=COALESCE(memorial_curation.pin,excluded.pin)`,album,id,album);
  }else if(action==='unpin'){
    await run(env,'UPDATE memorial_curation SET pin=NULL WHERE album_id=? AND file_id=?',album,id);
  }else if(action==='hide'||action==='restore'||action==='show'){
    requireThat(action!=='show'||target.permitted,'public_permission_required',409);
    await run(env,`INSERT INTO memorial_curation(album_id,file_id,hidden,listed) VALUES(?,?,?,?)
      ON CONFLICT(album_id,file_id) DO UPDATE SET hidden=excluded.hidden,listed=MAX(memorial_curation.listed,excluded.listed)`,
      album,id,Number(action==='hide'),Number(action==='show'));
  }else throw new Problem('invalid_request');
  return json({ok:true});
}

async function allowedMemorialPhotos(env,draft,publicView=false){
  const ids=memorialIds(draft);
  if(!ids.length)return new Set();
  const images=await all(env,"SELECT f.id"+PUBLIC_PHOTO_SOURCE+" WHERE "+PUBLIC_PHOTO_FILTER+" AND f.id IN (SELECT value FROM json_each(?)) AND (?=0 OR NOT EXISTS(SELECT 1 FROM memorial_curation WHERE album_id=? AND file_id=f.id AND hidden=1))",JSON.stringify(ids),Number(publicView),MEMORIES);
  return new Set(images.map(row=>row.id));
}
async function memorialDisplayAsset(req,env,url){
  const id=url.searchParams.get('file'),photo=await editablePhoto(env,id);
  requireThat(photo,'not_found',404);
  const current=await first(env,'SELECT state,object_key,size FROM memorial_display_assets WHERE file_id=?',id);
  if(req.method==='GET'){
    requireThat(current?.state==='ready','not_found',404);
    const object=await env.MEDIA.get(current.object_key);
    requireThat(object?.size===current.size,'not_found',404);
    return response(object.body,200,{'Content-Type':'image/jpeg','Content-Length':String(current.size)});
  }
  requireThat(req.method==='PUT'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  requireThat(req.headers.get('Content-Type')==='image/jpeg','unsupported');
  if(current?.state==='ready')return json({ok:true});
  requireThat(!current,'try_again',409);
  const bytes=stripJpegMetadata(await bounded(req,MAX_PREVIEW_BYTES));
  requireThat(bytes,'unsupported');
  return savePreparedJpeg(env,id,bytes,'memorial_display_assets');
}
async function memorialPublish(req,env,url){
 const live=await liveMemorial(env);
 if(req.method==='GET'){
  const versions=await all(env,'SELECT id,created,content FROM memorial_versions ORDER BY created DESC');
  return json({live:live?.id||null,versions:versions.map(v=>({id:v.id,created:v.created,mode:JSON.parse(v.content).mode,title:JSON.parse(v.content).title}))});
 }
 requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
 const data=await readJson(req);requireThat(data.confirmed===true,'confirmation_required');
 requireThat((data.expected_live||null)===(live?.id||null),'revision_conflict',409);
 let draft;
 if(data.action==='publish'){
  const row=await first(env,'SELECT content,revision FROM memorial_draft WHERE id=1');
  requireThat(row&&row.revision===data.revision,'revision_conflict',409);
  draft=normalizeMemorial(JSON.parse(row.content));
 }else if(data.action==='restore'){
  const row=await first(env,'SELECT content FROM memorial_versions WHERE id=?',data.version_id);
  requireThat(row,'not_found',404);draft=normalizeMemorial(JSON.parse(row.content));
 }else if(data.action==='gathering')draft=emptyMemorial();
 else throw new Problem('invalid_request');
 if(draft.mode!=='gathering'){
  const allowed=await allowedMemorialPhotos(env,draft);
  requireThat(allowed.size===memorialIds(draft).length,'public_permission_required',409);
 }
 return publishMemorialVersion(env,live,draft);
}
async function publishMemorialVersion(env,live,draft){
 const id=crypto.randomUUID();
 // Compare-and-swap publication pointer. A losing concurrent request cannot switch the public site.
 const result=await env.DB.batch([
  db(env,'INSERT INTO memorial_versions(id,content,created) VALUES(?,?,?)',id,JSON.stringify(draft),now()),
  db(env,"INSERT INTO memorial_live(id,version_id) SELECT 1,? WHERE COALESCE((SELECT version_id FROM memorial_live WHERE id=1),'')=? ON CONFLICT(id) DO UPDATE SET version_id=excluded.version_id WHERE memorial_live.version_id=?",id,live?.id||'',live?.id||'')
 ]);
 requireThat(result[1].meta.changes>0,'revision_conflict',409);
 return json({ok:true,live:id,mode:draft.mode});
}
async function publicMemorialPhoto(req,env,id){
  const live=await liveMemorial(env);
  requireThat(live&&live.draft.mode!=='gathering'&&memorialIds(live.draft).includes(id),'not_found',404);
  const query="SELECT d.object_key,d.size"+PUBLIC_PHOTO_SOURCE+" WHERE "+PUBLIC_PHOTO_FILTER+" AND f.id=? AND EXISTS(SELECT 1 FROM memorial_live WHERE version_id=?) AND NOT EXISTS(SELECT 1 FROM memorial_curation WHERE album_id=? AND file_id=f.id AND hidden=1)";
  const f=await first(env,query,id,live.id,MEMORIES);
  requireThat(f,'not_found',404);
  const object=req.method==='HEAD'?await env.MEDIA.head(f.object_key):await env.MEDIA.get(f.object_key);
  requireThat(object?.size===f.size&&await first(env,query,id,live.id,MEMORIES),'not_found',404);
  return response(req.method==='HEAD'?null:object.body,200,{'Content-Type':'image/jpeg','Content-Length':String(f.size)});
}
async function memorialDraft(req,env,url){
  const row=await first(env,'SELECT content,revision,updated FROM memorial_draft WHERE id=1');
  if(req.method==='GET')return json({draft:row?{...emptyMemorial(),...JSON.parse(row.content)}:emptyMemorial(),revision:row?.revision||0,updated:row?.updated||null});
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req,512*1024);
  requireThat(Number.isSafeInteger(data.revision)&&data.revision>=0,'invalid_request');
  let draft;try{draft=normalizeMemorial(data.draft);}catch{throw new Problem('invalid_request');}
  for(const id of new Set(memorialIds(draft))){
    requireThat(await first(env,"SELECT f.id FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0",id),'invalid_photo');
  }
  const result=data.revision===0?await run(env,'INSERT OR IGNORE INTO memorial_draft(id,content,revision,updated) VALUES(1,?,1,?)',JSON.stringify(draft),now()):await run(env,'UPDATE memorial_draft SET content=?,revision=revision+1,updated=? WHERE id=1 AND revision=?',JSON.stringify(draft),now(),data.revision);
  requireThat(result.meta.changes===1,'revision_conflict',409);
  return json({draft,revision:data.revision+1});
}
async function memorialPermission(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req);
  requireThat(typeof data.file_id==='string'&&typeof data.granted==='boolean','invalid_request');
  const evidence=typeof data.evidence==='string'?data.evidence.trim():'';
  requireThat(!data.granted||(data.confirmed===true&&evidence.length>0&&evidence.length<=2000),'permission_required',400);
  const f=await first(env,"SELECT f.id,f.state,f.mime,COALESCE(m.trashed,0) AS trashed FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=?",data.file_id);
  requireThat(f&&f.mime.startsWith('image/')&&(!data.granted||(f.state==='complete'&&!f.trashed)),'not_found',404);
  const changes=[db(env,"INSERT INTO memorial_photo_permission(file_id,granted,evidence,updated) VALUES(?,?,?,?) ON CONFLICT(file_id) DO UPDATE SET granted=excluded.granted,evidence=excluded.evidence,updated=excluded.updated",f.id,data.granted?1:0,data.granted?evidence:'',now())];
  if(data.granted)changes.push(db(env,"INSERT INTO memorial_display_permission(file_id,object_key) SELECT file_id,object_key FROM memorial_display_assets WHERE file_id=? AND state='ready' ON CONFLICT(file_id) DO UPDATE SET object_key=excluded.object_key",f.id));
  else changes.push(db(env,'DELETE FROM memorial_display_permission WHERE file_id=?',f.id));
  await env.DB.batch(changes);
  return json({ok:true,granted:data.granted});
}
async function memorialPhotos(env){
  const photos=await all(env,"SELECT f.id,f.name,s.name AS contributor,COALESCE(p.granted,0) AS public_permission,COALESCE(p.evidence,'') AS permission_evidence,CASE WHEN d.state='ready' THEN 1 ELSE 0 END AS display_ready,CASE WHEN p.granted=1 AND x.object_key=d.object_key THEN 1 ELSE 0 END AS display_authorized FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memorial_photo_permission p ON p.file_id=f.id LEFT JOIN memorial_display_assets d ON d.file_id=f.id LEFT JOIN memorial_display_permission x ON x.file_id=f.id WHERE f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0 ORDER BY s.created DESC,f.id");
  return json({photos});
}
async function peopleSuggestions(env){
  const rows=await all(env,"SELECT DISTINCT COALESCE(p.family_override,p.contributed,'') AS people FROM memory_people p JOIN files f ON f.id=p.file_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.state='complete' AND COALESCE(m.trashed,0)=0");
  const names=new Map();
  for(const row of rows)for(const value of row.people.split(/[,;\n]+/)){
    const name=value.trim().slice(0,150);if(name&&!names.has(name.toLocaleLowerCase()))names.set(name.toLocaleLowerCase(),name);
  }
  return json({names:[...names.values()].sort((a,b)=>a.localeCompare(b))});
}
async function locationSuggestions(env){
  const rows=await all(env,`SELECT trim(COALESCE(m.location,c.location,'')) AS saved_location
    FROM files f JOIN submissions s ON s.id=f.submission_id
    LEFT JOIN file_context c ON c.file_id=f.id
    LEFT JOIN family_memory_details m ON m.file_id=f.id
    WHERE f.state='complete' AND s.status IN ('submitted','partial')
      AND COALESCE(m.trashed,0)=0 AND trim(COALESCE(m.location,c.location,''))<>''
    GROUP BY saved_location ORDER BY count(*) DESC, saved_location COLLATE NOCASE, saved_location`);
  const locations=new Map();
  for(const {saved_location:location} of rows){
    const key=location.toLocaleLowerCase();
    if(!locations.has(key))locations.set(key,location);
  }
  return json({locations:[...locations.values()]});
}
async function photoDateSuggestion(req,env,url){
 requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
 requireThat(productionIndexingEnabled(env),'ai_unavailable',503);
 const data=await readJson(req);
 requireThat(typeof data.file_id==='string'&&typeof data.context==='string'&&data.context.length<=3000,'invalid_request');
 const f=await first(env,"SELECT f.id,f.state,CASE WHEN p.file_id IS NULL THEN f.mime ELSE 'image/jpeg' END AS mime,COALESCE(p.size,f.size) AS size,COALESCE(p.object_key,f.object_key) AS object_key,COALESCE(m.trashed,0) AS trashed FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN photo_previews p ON p.file_id=f.id AND p.state='ready' AND ("+PREVIEW_CANDIDATE+") WHERE f.id=? AND f.mime LIKE 'image/%' AND s.status IN ('submitted','partial')",data.file_id);
 requireThat(eligibleImage(f),'unsupported_photo',400);
 const object=await env.MEDIA.get(f.object_key);requireThat(object&&object.size===f.size,'not_found',404);
 const bytes=new Uint8Array(await new Response(object.body).arrayBuffer());
 const active=await first(env,"SELECT f.state,COALESCE(m.trashed,0) AS trashed FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=?",f.id);
 requireThat(active?.state==='complete'&&!active.trashed,'not_found',404);
 const day=new Date().toISOString().slice(0,10);
 await run(env,"INSERT OR IGNORE INTO memory_ai_usage(day) VALUES(?)",day);
 const lock=await run(env,"UPDATE memory_ai_usage SET in_flight=1,attempts=attempts+1 WHERE day=? AND in_flight=0 AND uncertain=0 AND neurons<?",day,productionBudget(env));
 requireThat(lock.meta.changes,'ai_busy_or_budget',429);
 let settled=false;
 try{
  const result=await suggestPhotoDate(env,bytes,data.context,async neurons=>{
   await run(env,"UPDATE memory_ai_usage SET neurons=neurons+?,uncertain=uncertain+?,in_flight=0 WHERE day=?",neurons??0,neurons===null?1:0,day);settled=true;
  });
  return json(result);
 }catch{
  if(!settled)await run(env,"UPDATE memory_ai_usage SET uncertain=uncertain+1,in_flight=0 WHERE day=?",day);
  throw new Problem('ai_unavailable',503);
 }
}
async function memoryDetails(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req);
  requireThat(typeof data.file_id==='string','not_found',404);
  const file=await first(env,"SELECT mime FROM files WHERE id=? AND state='complete'",data.file_id);
  requireThat(file,'not_found',404);
  if(data.action==='favorite'||data.action==='trash'){
    requireThat(typeof data.value==='boolean','invalid_request');
    const field=data.action==='favorite'?'favorite':'trashed';
    await run(env,'INSERT INTO family_memory_details(file_id,'+field+') VALUES(?,?) ON CONFLICT(file_id) DO UPDATE SET '+field+'=excluded.'+field,data.file_id,data.value?1:0);
  }else if(data.action==='details'){
    requireThat(data.context&&typeof data.context==='object'&&!Array.isArray(data.context),'invalid_request');
    const context=cleanContext(data.context);
    const fields=['approximate_date','location','occasion','description'].filter(field=>Object.hasOwn(data.context,field));
    const changes=[];
    if(Object.hasOwn(data.context,'display_name')){
      const name=cleanMediaName(data.context.display_name,file.mime);
      changes.push(name
        ? db(env,'INSERT INTO family_photo_names(file_id,display_name) VALUES(?,?) ON CONFLICT(file_id) DO UPDATE SET display_name=excluded.display_name',data.file_id,name)
        : db(env,'DELETE FROM family_photo_names WHERE file_id=?',data.file_id));
    }
    if(fields.length)changes.push(db(env,"INSERT INTO family_memory_details(file_id,"+fields.join(',')+") VALUES(?,"+fields.map(()=>'?').join(',')+") ON CONFLICT(file_id) DO UPDATE SET "+fields.map(field=>field+'=excluded.'+field).join(','),data.file_id,...fields.map(field=>context[field])));
    if(Object.hasOwn(data.context,'people'))changes.push(db(env,"INSERT INTO memory_people(file_id,family_override) VALUES(?,?) ON CONFLICT(file_id) DO UPDATE SET family_override=excluded.family_override",data.file_id,context.people));
    if(fields.includes('approximate_date')){
      if(data.date_source==='ai_estimate'){
        requireThat(/^(?:19|20)\d{2}(?:[-–](?:19|20)\d{2})?$/.test(context.approximate_date),'invalid_request');
        changes.push(db(env,"INSERT OR IGNORE INTO family_date_provenance(file_id,source) VALUES(?,'ai_estimate')",data.file_id));
      }else changes.push(db(env,'DELETE FROM family_date_provenance WHERE file_id=?',data.file_id));
    }
    if(fields.some(field=>field!=='approximate_date'))changes.push(db(env,"INSERT INTO memory_search_revisions(file_id,updated) VALUES(?,?) ON CONFLICT(file_id) DO UPDATE SET updated=MAX(memory_search_revisions.updated+1,excluded.updated)",data.file_id,now()));
    if(changes.length)await env.DB.batch(changes);
  }else throw new Problem('invalid_request');
  return json({ok:true});
}
async function montagePermission(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req);
  requireThat(typeof data.file_id==='string'&&typeof data.granted==='boolean','invalid_request');
  const evidence=typeof data.evidence==='string'?data.evidence.trim():'';
  requireThat(!data.granted||(data.confirmed===true&&evidence&&evidence.length<=2000),'invalid_request');
  // The import marker is established by the server. A public contributor who
  // declined tribute cannot be relabeled as a family import in this flow.
  const changed=await run(env,"INSERT INTO montage_permissions(file_id,granted,evidence,updated) SELECT f.id,?,?,? FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND s.status IN ('submitted','partial') AND s.consent=0 AND COALESCE(m.trashed,0)=0 AND "+IMPORTED_SQL+" ON CONFLICT(file_id) DO UPDATE SET granted=excluded.granted,evidence=CASE WHEN excluded.granted=1 THEN excluded.evidence ELSE montage_permissions.evidence END,updated=excluded.updated",data.granted?1:0,evidence,now(),data.file_id);
  requireThat(changed.meta.changes===1,'not_permitted',403);
  return json({ok:true,tribute_permission:data.granted});
}
const MONTAGE='marco-montage';
async function ensureMontage(env){
  await run(env,"INSERT OR IGNORE INTO family_albums(id,parent_id,name,created) VALUES(?,NULL,'Memorial Montage',?)",MONTAGE,now());
}
async function montageMembers(env,id){
  return all(env,"WITH RECURSIVE tree(id) AS (SELECT id FROM family_albums WHERE id=? UNION SELECT a.id FROM family_albums a JOIN tree t ON a.parent_id=t.id) SELECT id FROM tree",id);
}
async function saveAlbumOrder(env,albumId,items,additionalWrites=[]){
  requireThat(Array.isArray(items)&&new Set(items).size===items.length&&items.every(x=>typeof x==='string'),'invalid_request');
  const children=await all(env,'SELECT id FROM family_albums WHERE parent_id=?',albumId);
  const files=await all(env,'SELECT file_id AS id FROM family_album_files WHERE album_id=?',albumId);
  const valid=new Set([...children.map(x=>'a:'+x.id),...files.map(x=>'f:'+x.id)]);
  requireThat(items.every(x=>valid.has(x)),'invalid_request');
  await env.DB.batch([
    db(env,'DELETE FROM montage_order WHERE album_id=?',albumId),
    db(env,'INSERT INTO montage_order(album_id,item_id,position) SELECT ?,value,CAST(key AS INTEGER) FROM json_each(?)',albumId,JSON.stringify(items)),
    ...additionalWrites
  ]);
}
async function montageAction(req,env,url){
  await ensureMontage(env);
  if(req.method==='GET')return json({id:MONTAGE});
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req,512*1024);
  const tree=await montageMembers(env,MONTAGE),ids=new Set(tree.map(x=>x.id));
  requireThat(ids.has(data.album_id),'not_found',404);
  if(data.action==='add'){
    requireThat(await first(env,"SELECT f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND "+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0",data.file_id),'not_permitted',403);
    await run(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) SELECT ?,f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND "+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0",data.album_id,data.file_id);
    return json({ok:true});
  }
  if(data.action==='bulk_add'){
    requireThat(Array.isArray(data.file_ids)&&data.file_ids.length>0&&data.file_ids.length<=50&&data.file_ids.every(x=>typeof x==='string'),'invalid_request');
    const files=[...new Set(data.file_ids)];
    const eligible=await all(env,"SELECT f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id IN ("+files.map(()=>'?').join(',')+") AND f.state='complete' AND "+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0",...files);
    requireThat(eligible.length===files.length,'not_permitted',403);
    await env.DB.batch(files.map(id=>db(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) SELECT ?,f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND "+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0",data.album_id,id)));
    return json({ok:true});
  }
  if(data.action==='notes'){
    requireThat(await first(env,'SELECT file_id FROM family_album_files WHERE album_id=? AND file_id=?',data.album_id,data.file_id),'not_found',404);
    const caption=String(data.caption||'').slice(0,500),note=String(data.note||'').slice(0,4000);
    await run(env,'INSERT INTO montage_notes(album_id,file_id,caption,note) VALUES(?,?,?,?) ON CONFLICT(album_id,file_id) DO UPDATE SET caption=excluded.caption,note=excluded.note',data.album_id,data.file_id,caption,note);
    return json({ok:true});
  }
  if(data.action==='soundtrack'){
    requireThat(typeof data.note==='string'&&data.note.length<=4000,'invalid_request');
    const note=data.note.trim();
    if(note)await run(env,"INSERT INTO montage_soundtrack(album_id,note) VALUES(?,?) ON CONFLICT(album_id) DO UPDATE SET note=excluded.note",data.album_id,note);
    else await run(env,"DELETE FROM montage_soundtrack WHERE album_id=?",data.album_id);
    return json({ok:true});
  }
  if(data.action==='order'){
    await saveAlbumOrder(env,data.album_id,data.items);
    return json({ok:true});
  }
  throw new Problem('invalid_request');
}
async function importOrganize(req,env,url){
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req,512*1024);
  requireThat(typeof data.job_id==='string'&&/^[a-f0-9-]{36}$/.test(data.job_id)&&Array.isArray(data.items)&&data.items.length>0&&data.items.length<=MAX_FILES,'invalid_request');
  for(const item of data.items){
    requireThat(typeof item.file_id==='string'&&Array.isArray(item.path)&&item.path.length>0&&item.path.every(n=>typeof n==='string'&&n.trim()&&n.length<=100&&n!=='.'&&n!=='..'&&!/[\/\\\u0000-\u001f]/.test(n)),'invalid_request');
    requireThat(await first(env,"SELECT f.id FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.id=? AND f.state='complete' AND s.consent=0 AND COALESCE(m.trashed,0)=0",item.file_id),'not_found',404);
  }
  for(const item of data.items){
    let parent=null;
    for(let i=0;i<item.path.length;i++){
      const path=JSON.stringify(item.path.slice(0,i+1)),name=item.path[i],id=crypto.randomUUID();
      await env.DB.batch([
        db(env,"INSERT INTO family_albums(id,parent_id,name,created) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM import_album_paths WHERE job_id=? AND path=?)",id,parent,name,now(),data.job_id,path),
        db(env,"INSERT OR IGNORE INTO import_album_paths(job_id,path,album_id) SELECT ?,?,id FROM family_albums WHERE id=?",data.job_id,path,id)
      ]);
      const mapped=await first(env,'SELECT album_id FROM import_album_paths WHERE job_id=? AND path=?',data.job_id,path);
      requireThat(mapped,'try_again',409);parent=mapped.album_id;
    }
    await run(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) VALUES(?,?)",parent,item.file_id);
  }
  return json({ok:true});
}
async function albums(req,env,url){
  await ensureMontage(env);
  if(req.method==='GET'){
    const contents=url.searchParams.get('contents');
    if(contents!==null){
      requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',contents),'not_found',404);
      const children=await all(env,"SELECT 'a:'||id AS id,name FROM family_albums WHERE parent_id=? ORDER BY created,id",contents);
      const files=await all(env,"SELECT 'f:'||f.id AS id,f.name FROM family_album_files af JOIN files f ON f.id=af.file_id JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE af.album_id=? AND f.state='complete' AND COALESCE(m.trashed,0)=0 ORDER BY s.created DESC,f.id",contents);
      const order=await all(env,'SELECT item_id,position FROM montage_order WHERE album_id=?',contents);
      const positions=new Map(order.map(row=>[row.item_id,row.position]));
      return json({items:[...children,...files].sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity))});
    }
    const albums=await all(env,"SELECT a.id,a.parent_id,a.name,a.created,COALESCE((SELECT c.file_id FROM family_album_covers c JOIN family_album_files af ON af.album_id=c.album_id AND af.file_id=c.file_id JOIN files f ON f.id=c.file_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE c.album_id=a.id AND f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0),(SELECT af.file_id FROM family_album_files af JOIN files f ON f.id=af.file_id JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE af.album_id=a.id AND f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0 ORDER BY s.created DESC,f.id LIMIT 1)) AS cover_id FROM family_albums a ORDER BY a.created,a.id");
    const memberships=await all(env,'SELECT album_id,file_id FROM family_album_files');
    const order=await all(env,'SELECT album_id,item_id,position FROM montage_order ORDER BY position');
    const notes=await all(env,'SELECT album_id,file_id,caption,note FROM montage_notes');
    const soundtrack=await all(env,'SELECT album_id,note FROM montage_soundtrack');
    const montage_items=await all(env,"WITH RECURSIVE tree(id) AS (SELECT id FROM family_albums WHERE id=? UNION SELECT a.id FROM family_albums a JOIN tree t ON a.parent_id=t.id) SELECT af.album_id,f.id,f.name,"+EXPORT_DATE_SQL+" FROM tree JOIN family_album_files af ON af.album_id=tree.id JOIN files f ON f.id=af.file_id JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN file_context c ON c.file_id=f.id WHERE f.state='complete' AND "+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0 ORDER BY s.created,f.id",MONTAGE);
    return json({albums,memberships,order,notes,soundtrack,montage_items,montage_id:MONTAGE});
  }
  requireThat(req.method==='POST'&&req.headers.get('Origin')===url.origin,'unauthorized',403);
  const data=await readJson(req,512*1024);
  if(data.action==='order'){
    requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',data.album_id),'not_found',404);
    requireThat(!(await montageMembers(env,MONTAGE)).some(a=>a.id===data.album_id),'use_montage',409);
    await saveAlbumOrder(env,data.album_id,data.items);
    return json({ok:true});
  }
  if(data.action==='create'){
    const name=String(data.name||'').trim().slice(0,100),parent=data.parent_id||null;
    requireThat(name,'invalid_request');
    if(parent)requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',parent),'not_found',404);
    const id=crypto.randomUUID();
    await run(env,'INSERT INTO family_albums(id,parent_id,name,created) VALUES(?,?,?,?)',id,parent,name,now());
    return json({id});
  }
  if(data.action==='cover'){
    requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',data.album_id),'not_found',404);
    if(data.file_id==null)await run(env,'DELETE FROM family_album_covers WHERE album_id=?',data.album_id);
    else{
      requireThat(await first(env,"SELECT af.file_id FROM family_album_files af JOIN files f ON f.id=af.file_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE af.album_id=? AND af.file_id=? AND f.state='complete' AND f.mime LIKE 'image/%' AND COALESCE(m.trashed,0)=0",data.album_id,data.file_id),'invalid_cover',409);
      await run(env,'INSERT INTO family_album_covers(album_id,file_id) VALUES(?,?) ON CONFLICT(album_id) DO UPDATE SET file_id=excluded.file_id',data.album_id,data.file_id);
    }
    return json({ok:true});
  }
  if(data.action==='remove_album'){
    requireThat(![MONTAGE,MEMORIES,ARTWORK].includes(data.album_id),'protected_album',409);
    const current=await first(env,'SELECT id,parent_id FROM family_albums WHERE id=?',data.album_id);
    requireThat(current,'not_found',404);
    // Preserve child albums by promoting them; only the chosen album's links disappear.
    await env.DB.batch([
      db(env,'UPDATE family_albums SET parent_id=? WHERE parent_id=?',current.parent_id,current.id),
      db(env,'DELETE FROM montage_notes WHERE album_id=?',current.id),
      db(env,'DELETE FROM montage_order WHERE album_id=? OR item_id=?',current.id,'a:'+current.id),
      db(env,'DELETE FROM family_album_covers WHERE album_id=?',current.id),
      db(env,'DELETE FROM family_album_files WHERE album_id=?',current.id),
      db(env,'DELETE FROM import_album_paths WHERE album_id=?',current.id),
      db(env,'DELETE FROM family_albums WHERE id=?',current.id)
    ]);
    return json({ok:true,parent_id:current.parent_id});
  }
  if(data.action==='rename'||data.action==='move'){
    requireThat(![MONTAGE,MEMORIES,ARTWORK].includes(data.album_id),'protected_album',409);
    const current=await first(env,'SELECT id,parent_id,name FROM family_albums WHERE id=?',data.album_id);
    requireThat(current,'not_found',404);
    if(data.action==='rename'){
      const name=typeof data.name==='string'?data.name.trim().slice(0,100):'';
      requireThat(name,'invalid_request');
      await run(env,'UPDATE family_albums SET name=? WHERE id=?',name,current.id);
    }else{
      const parent=data.parent_id||null;
      const montageTree=new Set((await montageMembers(env,MONTAGE)).map(a=>a.id));requireThat(montageTree.has(current.id)===montageTree.has(parent),'invalid_parent',409);
      if(parent)requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',parent),'not_found',404);
      // Check and update in a single SQL statement to prevent cycles even under concurrent moves.
      const result=await run(env,"WITH RECURSIVE descendants(id) AS (SELECT id FROM family_albums WHERE id=? UNION SELECT a.id FROM family_albums a JOIN descendants d ON a.parent_id=d.id) UPDATE family_albums SET parent_id=? WHERE id=? AND (? IS NULL OR NOT EXISTS(SELECT 1 FROM descendants WHERE id=?))",current.id,parent,current.id,parent,parent);
      requireThat(result.meta.changes===1,'invalid_parent',409);
    }
    return json({ok:true});
  }
  if(data.action==='bulk_add'){
    requireThat(data.album_id!==MEMORIES,'protected_album',409);
    requireThat(!(await montageMembers(env,MONTAGE)).some(a=>a.id===data.album_id),'use_montage',409);
    requireThat(Array.isArray(data.file_ids)&&data.file_ids.length>0&&data.file_ids.length<=50&&data.file_ids.every(id=>typeof id==='string'),'invalid_request');
    requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',data.album_id),'not_found',404);
    const ids=[...new Set(data.file_ids)];
    const valid=await all(env,"SELECT f.id FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_people p ON p.file_id=f.id WHERE f.state='complete' AND COALESCE(m.trashed,0)=0 AND f.id IN ("+ids.map(()=>'?').join(',')+")",...ids);
    requireThat(valid.length===ids.length,'not_found',404);
    await env.DB.batch(ids.map(id=>db(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) SELECT ?,f.id FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_people p ON p.file_id=f.id WHERE f.id=? AND f.state='complete' AND COALESCE(m.trashed,0)=0",data.album_id,id)));
    return json({ok:true});
  }
  if(data.action==='add'||data.action==='remove'){
    requireThat(data.album_id!==MEMORIES,'protected_album',409);
    if(data.action==='add')requireThat(!(await montageMembers(env,MONTAGE)).some(a=>a.id===data.album_id),'use_montage',409);
    requireThat(await first(env,'SELECT id FROM family_albums WHERE id=?',data.album_id),'not_found',404);
    requireThat(await first(env,"SELECT id FROM files WHERE id=? AND state='complete'",data.file_id),'not_found',404);
    await run(env,data.action==='add'?'INSERT OR IGNORE INTO family_album_files(album_id,file_id) VALUES(?,?)':'DELETE FROM family_album_files WHERE album_id=? AND file_id=?',data.album_id,data.file_id);
    return json({ok:true});
  }
  throw new Problem('invalid_request');
}
async function montageExport(env,url){
  await ensureMontage(env);
  const root=url.searchParams.get('id')||MONTAGE;requireThat((await montageMembers(env,MONTAGE)).some(a=>a.id===root),'not_found',404);
  const folders=await all(env,"WITH RECURSIVE tree(id,parent_id,name) AS (SELECT id,parent_id,name FROM family_albums WHERE id=? UNION ALL SELECT a.id,a.parent_id,a.name FROM family_albums a JOIN tree t ON a.parent_id=t.id) SELECT * FROM tree",root);
  const files=await all(env,"WITH RECURSIVE tree(id) AS (SELECT id FROM family_albums WHERE id=? UNION SELECT a.id FROM family_albums a JOIN tree t ON a.parent_id=t.id) SELECT af.album_id,f.id,f.name,f.mime,f.size,f.object_key,s.created,s.name AS contributor,"+EXPORT_DATE_SQL+",COALESCE(m.description,c.description,'') AS description FROM tree JOIN family_album_files af ON af.album_id=tree.id JOIN files f ON f.id=af.file_id JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN file_context c ON c.file_id=f.id WHERE f.state='complete' AND "+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0 ORDER BY s.created,f.id",root);
  const children=Map.groupBy(folders,folder=>folder.parent_id);
  const originals=Map.groupBy(files,file=>file.album_id);
  const order=Map.groupBy(await all(env,'SELECT album_id,item_id,position FROM montage_order'),row=>row.album_id);
  function* walk(id,chapter=[]){
    const items=[...(children.get(id)||[]).map(a=>({key:'a:'+a.id,folder:a})),...(originals.get(id)||[]).map(f=>({key:'f:'+f.id,file:f}))];
    const positions=new Map((order.get(id)||[]).map(o=>[o.item_id,o.position]));
    items.sort((a,b)=>(positions.get(a.key)??1e9)-(positions.get(b.key)??1e9));
    for(const item of items)if(item.folder)yield* walk(item.folder.id,[...chapter,item.folder.name]);else yield {...item.file,chapter};
  }
  const notes=new Map((await all(env,'SELECT album_id,file_id,caption,note FROM montage_notes')).map(row=>[row.album_id+':'+row.file_id,row]));
  const soundtrack=await all(env,'SELECT album_id,note FROM montage_soundtrack');
  const folderById=new Map(folders.map(folder=>[folder.id,folder]));
  const soundtrackPlan=soundtrack.filter(row=>folderById.has(row.album_id)).map(row=>{
    const chapter=[];
    for(let folder=folderById.get(row.album_id);folder&&folder.id!==root;folder=folderById.get(folder.parent_id))chapter.unshift(folder.name);
    return {chapter,note:row.note};
  });
  const sequence=[...walk(root)].map((f,i)=>{
    const note=notes.get(f.album_id+':'+f.id);
    return {...f,caption:note?.caption||'',editing_note:note?.note||'',path:String(i+1).padStart(4,'0')+'_'+safeSegment(f.name)};
  });
  async function* entries(){
    yield textEntry('README.txt','Montage materials for external editing. Original media is unchanged. Only tribute-permitted memories are included. See sequence.json for chapter names, captions and notes, and soundtrack.json for music planning.');
    yield textEntry('soundtrack.json',JSON.stringify(soundtrackPlan,null,2));
    yield textEntry('sequence.json',JSON.stringify(sequence.map(({object_key,...f})=>f),null,2));
    for(const f of sequence)yield {name:'originals/'+f.path,size:f.size,time:f.created,open:async()=>{const object=await env.MEDIA.get(f.object_key);if(!object||object.size!==f.size)throw Error('Original unavailable');return object.body;}};
  }
  return response(zipStream(entries()),200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="marco-montage.zip"'});
}
async function albumExport(env,url){
  const id=url.searchParams.get('id'),scope=(await montageMembers(env,MONTAGE)).some(a=>a.id===id)?'tribute':url.searchParams.get('scope')||'all';
  requireThat(['all','tribute'].includes(scope),'invalid_request');
  const folders=await all(env,"WITH RECURSIVE tree(id,parent_id,name,depth) AS (SELECT id,parent_id,name,0 FROM family_albums WHERE id=? UNION ALL SELECT a.id,a.parent_id,a.name,t.depth+1 FROM family_albums a JOIN tree t ON a.parent_id=t.id) SELECT * FROM tree ORDER BY depth,name,id",id);
  requireThat(folders.length,'not_found',404);
  const paths=new Map();
  for(const a of folders)paths.set(a.id,(a.depth?paths.get(a.parent_id)+'/':'')+safeSegment(a.name)+'_'+a.id.slice(0,8));
  const rows=await all(env,"WITH RECURSIVE tree(id) AS (SELECT id FROM family_albums WHERE id=? UNION SELECT a.id FROM family_albums a JOIN tree t ON a.parent_id=t.id) SELECT af.album_id,f.id,f.name,f.mime,f.size,f.object_key,s.name AS contributor,CASE WHEN ?='all' OR s.consent=1 THEN s.story ELSE '' END AS story,s.created,s.consent,"+TRIBUTE_SQL+" AS tribute_permission,"+EXPORT_DATE_SQL+",COALESCE(m.location,c.location,'') AS location,COALESCE(p.family_override,p.contributed,'') AS people,COALESCE(m.occasion,c.occasion,'') AS occasion,COALESCE(m.description,c.description,'') AS description FROM tree JOIN family_album_files af ON af.album_id=tree.id JOIN files f ON f.id=af.file_id JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN file_context c ON c.file_id=f.id LEFT JOIN memory_people p ON p.file_id=f.id WHERE f.state='complete' AND COALESCE(m.trashed,0)=0 AND (?='all' OR "+TRIBUTE_SQL+") ORDER BY af.album_id,s.created,f.id",id,scope,scope);
  const originals=Map.groupBy(rows,file=>file.album_id);
  const children=Map.groupBy(folders,folder=>folder.parent_id);
  const storedOrder=Map.groupBy(await all(env,'SELECT album_id,item_id,position FROM montage_order ORDER BY position'),row=>row.album_id);
  async function* entries(){
    yield textEntry('README.txt','Private Marco Forever album export. Original files are unchanged. Copies in multiple exported folders reflect album memberships. Tribute permission is not permission for public web publishing.');
    for(const a of folders){
      const dir=paths.get(a.id),files=originals.get(a.id)||[];
      const positions=new Map((storedOrder.get(a.id)||[]).map(row=>[row.item_id,row.position]));
      files.sort((left,right)=>(positions.get('f:'+left.id)??Infinity)-(positions.get('f:'+right.id)??Infinity));
      const entries=[...(children.get(a.id)||[]).map(folder=>'a:'+folder.id),...files.map(file=>'f:'+file.id)];
      entries.sort((left,right)=>(positions.get(left)??Infinity)-(positions.get(right)??Infinity));
      yield textEntry(dir+'/album.json',JSON.stringify({name:a.name,order:entries,files:files.map(({object_key,...f})=>({...f,archivePath:'originals/'+f.id+'_'+safeSegment(f.name)}))},null,2));
      for(const f of files)yield {name:dir+'/originals/'+f.id+'_'+safeSegment(f.name),size:f.size,time:f.created,open:async()=>{const object=await env.MEDIA.get(f.object_key);if(!object||object.size!==f.size)throw Error('Original unavailable');return object.body;}};
    }
  }
  return response(zipStream(entries()),200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="marco-album-'+id+'.zip"'});
}
async function archiveStructure(env){
  const albums=await all(env,"SELECT a.id,a.name,a.parent_id,a.created,c.file_id AS cover_file_id FROM family_albums a LEFT JOIN family_album_covers c ON c.album_id=a.id ORDER BY a.created,a.id");
  const memberships=await all(env,"SELECT af.album_id,af.file_id FROM family_album_files af JOIN files f ON f.id=af.file_id WHERE f.state='complete' ORDER BY af.album_id,af.file_id");
  const order=await all(env,"SELECT album_id,item_id,position FROM montage_order ORDER BY album_id,position");
  const notes=await all(env,"SELECT album_id,file_id,caption,note FROM montage_notes ORDER BY album_id,file_id");
  const soundtrack=await all(env,"SELECT album_id,note FROM montage_soundtrack ORDER BY album_id");
  const permissions=await all(env,"SELECT p.file_id,p.granted,p.evidence,p.updated,CASE WHEN p.granted=1 AND x.object_key=d.object_key THEN 1 ELSE 0 END AS display_authorized FROM memorial_photo_permission p JOIN files f ON f.id=p.file_id AND f.state='complete' LEFT JOIN memorial_display_assets d ON d.file_id=p.file_id AND d.state='ready' LEFT JOIN memorial_display_permission x ON x.file_id=p.file_id ORDER BY p.file_id");
  const assets=await all(env,"SELECT d.file_id,d.size,d.object_key,CASE WHEN f.mime LIKE 'video/%' THEN 'mp4' ELSE 'jpg' END AS extension FROM memorial_display_assets d JOIN files f ON f.id=d.file_id AND f.state='complete' WHERE d.state='ready' ORDER BY d.file_id");
  const curation=await all(env,"SELECT album_id,file_id,hidden,listed,pin FROM memorial_curation WHERE EXISTS(SELECT 1 FROM family_album_files a WHERE a.album_id=memorial_curation.album_id AND a.file_id=memorial_curation.file_id)");
  const contributions=await all(env,"SELECT c.submission_id,c.kind,c.hidden FROM memorial_contributions c JOIN submissions s ON s.id=c.submission_id WHERE s.status IN ('submitted','partial')");
  const versions=await all(env,"SELECT id,created,content FROM memorial_versions ORDER BY created,id");
  const draft=await first(env,"SELECT content,revision,updated FROM memorial_draft WHERE id=1");
  const live=await first(env,"SELECT version_id FROM memorial_live WHERE id=1");
  return {assets,manifest:{
    version:1,archive:'Marco Forever',exported_at:new Date().toISOString(),
    albums,memberships,order,montage:{notes,soundtrack},public_photo_permissions:permissions,
    display_assets:assets.map(({file_id,size,extension})=>({file_id,size,archivePath:'display/'+file_id+'.'+extension})),
    memorial:{curation,contributions,draft:draft?{revision:draft.revision,updated:draft.updated,content:JSON.parse(draft.content)}:null,
      versions:versions.map(row=>({id:row.id,created:row.created,content:JSON.parse(row.content)})),
      live_version:live?.version_id||null}
  }};
}
async function familyExport(env,url){
  const scope=url.searchParams.get('scope')||'all';
  requireThat(['all','tribute'].includes(scope),'invalid_request');
  // Snapshot the visible contribution IDs, then read only completed originals.
  const rows=await all(env,"SELECT id,name,story,consent,lang,status,created,(EXISTS(SELECT 1 FROM family_import_sources i WHERE i.submission_id=submissions.id) OR EXISTS(SELECT 1 FROM import_batches b WHERE b.submission_id=submissions.id)) AS family_import FROM submissions WHERE (status IN ('submitted','partial') OR EXISTS(SELECT 1 FROM files WHERE submission_id=submissions.id AND state='complete')) AND (?='all' OR consent=1 OR EXISTS(SELECT 1 FROM files f JOIN montage_permissions mp ON mp.file_id=f.id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.submission_id=submissions.id AND f.state='complete' AND mp.granted=1 AND COALESCE(m.trashed,0)=0)) ORDER BY created,id",scope);
  const structure=scope==='all'?await archiveStructure(env):null;
  async function* entries(){
    yield textEntry('README.txt','Marco Forever private collection\nScope: '+scope+'\nOriginals are unchanged. Each contribution folder contains its written memory and recorded permission. Keep private-only memories out of any shared tribute.\n'+(structure?'archive.json records album relationships, photo permissions and memorial versions. Any previous live version is reference information.\n':''));
    if(structure){
      yield textEntry('archive.json',JSON.stringify(structure.manifest,null,2));
      for(const asset of structure.assets)yield {name:'display/'+asset.file_id+'.'+asset.extension,size:asset.size,open:async()=>{
        const object=await env.MEDIA.get(asset.object_key);
        if(object?.size!==asset.size)throw Error('Display asset unavailable');
        return object.body;
      }};
    }
    for(const s of rows){
      const dir=new Date(s.created).toISOString().slice(0,10)+'_'+safeSegment(s.name||'Anonymous')+'_'+s.id;
      const files=await all(env,"SELECT f.id,f.name,f.mime,f.size,f.object_key,CASE WHEN ?='all' THEN (SELECT display_name FROM family_photo_names WHERE file_id=f.id) ELSE NULL END AS display_name,"+TRIBUTE_SQL+" AS tribute_permission,CASE WHEN ?='all' THEN mp.evidence ELSE NULL END AS montage_permission_evidence,COALESCE(mp.granted,0) AS montage_permission_granted,"+EXPORT_DATE_SQL+",COALESCE(m.location,c.location,'') AS location,COALESCE(p.family_override,p.contributed,'') AS people,COALESCE(m.occasion,c.occasion,'') AS occasion,COALESCE(m.description,c.description,'') AS description,COALESCE(m.trashed,0) AS trashed,COALESCE(m.favorite,0) AS favorite,CASE WHEN ?='all' THEN json_object('approximate_date',c.approximate_date,'location',c.location,'people',p.contributed,'occasion',c.occasion,'description',c.description) ELSE NULL END AS contribution_context,CASE WHEN ?='all' THEN json_object('approximate_date',m.approximate_date,'location',m.location,'people',p.family_override,'occasion',m.occasion,'description',m.description) ELSE NULL END AS family_context FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN montage_permissions mp ON mp.file_id=f.id LEFT JOIN file_context c ON c.file_id=f.id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_people p ON p.file_id=f.id WHERE f.submission_id=? AND f.state='complete' AND (?='all' OR ("+TRIBUTE_SQL+" AND COALESCE(m.trashed,0)=0)) ORDER BY f.id",scope,scope,scope,scope,s.id,scope);
      const story=scope==='all'||s.consent?s.story:'';
      const manifest={...s,story,files:files.map(({object_key,contribution_context,family_context,...f})=>({...f,...(structure?{contribution_context:JSON.parse(contribution_context),family_context:JSON.parse(family_context)}:{}),archivePath:'originals/'+f.id+'_'+safeSegment(f.name)}))};
      yield textEntry(dir+'/memory.json',JSON.stringify(manifest,null,2),s.created);
      if(story)yield textEntry(dir+'/story.txt',story,s.created);
      if(structure){
        const recognized=await all(env,"SELECT o.file_id,o.version,o.text,o.confidence,o.updated FROM memory_photo_text o JOIN files f ON f.id=o.file_id WHERE f.submission_id=? AND f.state='complete' ORDER BY o.file_id",s.id);
        if(recognized.length)yield textEntry(dir+'/photo-text.json',JSON.stringify(recognized,null,2));
        const transcripts=await all(env,"SELECT t.file_id,t.state,c.number,c.seconds,c.text FROM memory_transcriptions t JOIN files f ON f.id=t.file_id LEFT JOIN memory_transcript_chunks c ON c.file_id=t.file_id WHERE f.submission_id=? AND f.state='complete' ORDER BY t.file_id,c.number",s.id);
        if(transcripts.length)yield textEntry(dir+'/transcripts.json',JSON.stringify(transcripts,null,2));
      }
      for(const f of files)yield {name:dir+'/originals/'+f.id+'_'+safeSegment(f.name),size:f.size,time:s.created,open:async()=>{const object=await env.MEDIA.get(f.object_key);if(!object||object.size!==f.size)throw Error('Original unavailable');return object.body;}};
    }
  }
  return response(zipStream(entries()),200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="marco-'+scope+'-'+new Date().toISOString().slice(0,10)+'.zip"'});
}
function mediaRange(header,size){
  const parts=header?.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if(!parts||(!parts[1]&&!parts[2]))return null;
  const [,start,end]=parts;
  if(!start){
    const length=Math.min(Number(end),size);
    return length>0?{offset:size-length,length}:false;
  }
  const offset=Number(start),last=end?Math.min(Number(end),size-1):size-1;
  return offset<size&&offset<=last?{offset,length:last-offset+1}:false;
}
async function media(req,env,url){
  const id=url.pathname.split('/').pop();
  const f=await first(env,"SELECT * FROM files WHERE id=? AND state='complete'",id);
  requireThat(f,'not_found',404);
  const download=url.searchParams.get('download')==='1';
  const onlyPreview=url.searchParams.get('only')==='1';
  if(!download&&url.searchParams.get('preview')==='1'&&
    ((f.mime.startsWith('image/')&&(onlyPreview||needsCompatiblePreview(f)))||(onlyPreview&&f.mime.startsWith('video/')))){
    // A memorial rendition is a fallback for this exact version's family tile.
    // Original downloads and full-size requests still follow their own path.
    const useDisplay=onlyPreview&&url.searchParams.get('thumbnail')==='1'&&f.mime.startsWith('image/');
    const previews=await all(env,`SELECT object_key,size,0 AS priority FROM photo_previews WHERE file_id=? AND state='ready'
      UNION ALL SELECT object_key,size,1 FROM memorial_display_assets WHERE file_id=? AND state='ready' AND ?=1
      ORDER BY priority`,f.id,f.id,Number(useDisplay));
    const head=req.method==='HEAD';
    for(const preview of previews){
      const image=head?await env.MEDIA.head(preview.object_key):await env.MEDIA.get(preview.object_key);
      if(image?.size===preview.size)return response(head?null:image.body,200,{'Content-Type':'image/jpeg','Content-Length':String(preview.size)});
    }
    if(onlyPreview)return response(null,404);
  }
  const safe=encodeURIComponent(f.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
  return serveStoredMedia(req,env,f,download?'application/octet-stream':f.mime,null,
    {'Content-Disposition':(download?'attachment':'inline')+"; filename*=UTF-8''"+safe});
}
async function serveStoredMedia(req,env,f,mime,authorize,extraHeaders={}){
  const head=req.method==='HEAD';
  const range=head||req.headers.has('If-Range')?null:mediaRange(req.headers.get('Range'),f.size);
  if(range===false)return response(null,416,{'Content-Range':'bytes */'+f.size,'Accept-Ranges':'bytes'});
  const object=head?await env.MEDIA.head(f.object_key):await env.MEDIA.get(f.object_key,range?{range}:undefined);
  requireThat(object?.size===f.size&&(!authorize||await authorize()),'not_found',404);
  const headers={'Content-Type':mime,'Accept-Ranges':'bytes','Content-Length':String(range?range.length:object.size),...extraHeaders};
  if(range)headers['Content-Range']='bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+object.size;
  return response(head?null:object.body,range?206:200,headers);
}
async function cleanup(env){
  await ready(env);
  await env.DB.batch([
    db(env,'DELETE FROM community_song_admission WHERE created<?',now()-86400000),
    db(env,'DELETE FROM community_song_writes WHERE expires<?',now())
  ]);
  await cleanEditTransfers(env);
  await run(env,'DELETE FROM admission WHERE created<?',now()-86400000);
  const old=await all(env,"SELECT id FROM submissions WHERE status='pending' AND updated<? LIMIT 20",now()-MAX_AGE);
  for(const s of old){
    const claimed=await run(env,"UPDATE submissions SET status='cleaning' WHERE id=? AND status='pending' AND updated<?",s.id,now()-MAX_AGE);
    if(!claimed.meta.changes)continue;
  }
  const cleaning=await all(env,"SELECT id FROM submissions WHERE status='cleaning' LIMIT 20");
  for(const s of cleaning){
    const files=await all(env,"SELECT * FROM files WHERE submission_id=? AND state='pending'",s.id);
    for(const f of files){
      try{
        const object=await env.MEDIA.head(f.object_key);
        if(object?.size===f.size){await run(env,"UPDATE files SET state='complete' WHERE id=?",f.id);continue;}
        if(object)await env.MEDIA.delete(f.object_key);
        if(f.upload_id){try{await env.MEDIA.resumeMultipartUpload(f.object_key,f.upload_id).abort();}catch(e){if(!/NoSuchUpload|10024|not found|does not exist/i.test(String(e.message)))throw e;}}
        await env.DB.batch([db(env,'DELETE FROM parts WHERE file_id=?',f.id),db(env,"UPDATE files SET state='abandoned' WHERE id=?",f.id)]);
      }catch{continue;}
    }
    await env.DB.batch([
      db(env,"UPDATE submissions SET status='partial',reserved=(SELECT COALESCE(SUM(size),0) FROM files WHERE submission_id=? AND state='complete'),updated=? WHERE id=? AND NOT EXISTS(SELECT 1 FROM files WHERE submission_id=? AND state='pending')",s.id,now(),s.id,s.id),
      db(env,"INSERT OR IGNORE INTO family_album_files(album_id,file_id) SELECT ?,f.id FROM files f JOIN submissions s ON s.id=f.submission_id WHERE s.id=? AND s.status='partial' AND f.state='complete' AND (f.mime LIKE 'image/%' OR f.mime LIKE 'video/%')",MEMORIES,s.id)
    ]);
  }
}
export default {
  async fetch(req,env,ctx,editor){
    const url=new URL(req.url),p=url.pathname;
    if(url.protocol==='http:'&&['marcoforever.com','www.marcoforever.com','album.marcoarango1986.workers.dev'].includes(url.hostname)){url.protocol='https:';return new Response(null,{status:308,headers:{Location:url.href,'Cache-Control':'no-store'}});}
    try{
      if(editor&&['GET','HEAD'].includes(req.method)){
        const head=req.method==='HEAD';
        if(p===editorAsset)return response(head?null:editor.source,200,{
          'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable'
        });
        if(p==='/vendor/FILEROBOT-LICENSE.txt')return response(head?null:editor.license,200,{'Content-Type':'text/plain; charset=utf-8'});
      }
      const family=p==='/family/add'||p==='/family/upload-folders'||p==='/api/family/upload-config'||p==='/family'||p==='/family/'||p==='/family.html'||p==='/family.js'||p==='/family-language.js'||p==='/family-location-suggestions.js'||p==='/family-style.css'||p==='/family-dates.js'||p==='/family-search.js'||p==='/family-photo-previews.js'||p==='/family-ocr.js'||p==='/family-transcription.js'||p==='/audio-chunks.js'||p.startsWith('/vendor/transcription/')||p.startsWith('/vendor/ocr/')||p==='/vendor/heic-to.js'||p==='/family-similarity.js'||p==='/family-photo-editor.js'||p==='/family-photo-tools.js'||p==='/family-photo-editor.html'||p==='/family-import.html'||p==='/family-import.js'||p==='/vendor/filerobot-image-editor.min.js'||p==='/family-memorial.html'||p==='/family-memorial.js'||p.startsWith('/api/family');
      if(family&&!await authorizeFamily(req,env))return denied();
      if(p==='/api/community-songs/tracks'&&req.method==='GET'){
        const playlist=communityPlaylistId(env);
        requireThat(playlist,'not_found',404);
        try{return json({playlist,tracks:await communityPlaylistTracks(env,playlist)});}
        catch{return json({error:'youtube_unavailable'},503);}
      }
      if(p.startsWith('/memorial-photo/')&&['GET','HEAD'].includes(req.method)){await ready(env);return await publicMemorialPhoto(req,env,p.split('/').pop());}
      if(['GET','HEAD'].includes(req.method)){
        if(p==='/contribute'||p==='/contribute/'||p==='/index.html')
          return response(null,302,{Location:'/'+url.search+(p.startsWith('/contribute')?'#contribute':'')});
        const storyAudio=p.match(/^\/memorial-story-audio\/([a-f0-9-]{36})$/);
        if(storyAudio){await ready(env);return await publicStoryAudio(req,env,storyAudio[1]);}
        const voiceMemory=p.match(/^\/memorial-voice-note\/([a-f0-9-]{36})$/);
        if(voiceMemory){await ready(env);return await publicVoiceMemory(req,env,voiceMemory[1]);}
        const display=p.match(/^\/memorial-media\/([^/]+)\/([^/]+)$/);
        if(display){await ready(env);return await publicMemorialMedia(req,env,display[1],display[2]);}
        if(p==='/family-import.html')return response(null,302,{Location:'/family/add'+url.search});
        if(p==='/family/add'||p==='/add-artwork'){
          const template=await env.ASSETS.fetch(new Request(new URL('/index.html',url.origin),{method:req.method}));
          const headers={'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':security['Content-Security-Policy']
            .replace("script-src 'self'","script-src 'self' 'wasm-unsafe-eval'")};
          return response(req.method==='HEAD'||!template.ok?null:renderUploadPage(await template.text(),{artwork:p==='/add-artwork'}),template.status,headers);
        }
        if(p==='/'){
          const template=await env.ASSETS.fetch(new Request(new URL('/index.html',url.origin),{method:req.method}));
          const headers={'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':security['Content-Security-Policy']
            .replace("frame-src 'none'","frame-src https://www.youtube-nocookie.com https://open.spotify.com")
            .replace("img-src 'self' blob: data:","img-src 'self' blob: data: https://images.gofundme.com/MsYlc8FggUpfHfLJDCTPWDWl8g0=/")
            .replace("script-src 'self'","script-src 'self' 'wasm-unsafe-eval'")};
          if(req.method==='HEAD'||!template.ok)return response(null,template.status,headers);
          const html=await template.text();
          let draft=emptyMemorial(),allowed=new Set(),content={};
          try{
            await ready(env);
            const live=await liveMemorial(env);
            if(live){
              draft=live.draft;
              if(draft.mode!=='gathering'){
                allowed=await allowedMemorialPhotos(env,draft,true);
              }else draft={...emptyMemorial(),youtube:draft.youtube,music:draft.music};
            }
            content=await memorialCollections(env,draft);
          }catch(error){
            if(databaseDailyLimit(error))content={databaseUnavailable:true};
          }
          return response(renderMemorial(html,draft,allowed,{...content,communityPlaylist:communityPlaylistId(env)}),200,headers);
        }
      }
      if((p==='/api/config'||p==='/api/family/upload-config')&&req.method==='GET')return json({enabled:configured(env),verification:'first-party',maxFile:MAX_FILE,maxTotal:MAX_SESSION,maxFiles:MAX_FILES,storageBudgetBytes:CAP,manifestBatchSize:MAX_FILES,mediaContext:true,peopleContext:true,serverPhotoProcessing:Boolean(env.IMAGES)});
      if(p.startsWith('/api/')){
        if(!family){
          requireThat(configured(env),'not_ready',503);
          requireThat(req.headers.get('Origin')===url.origin,'unauthorized',403);
        }
        if(p==='/api/family'&&req.method==='GET'){
          // Existing archives only need a read. Bootstrap a fresh database on
          // demand without tying every cold family visit to the migration batch.
          try{return await familyList(env,url);}
          catch(error){
            if(!/no such table/i.test(String(error?.message)))throw error;
            await ready(env);
            return await familyList(env,url);
          }
        }
        await ready(env);
        if(p==='/api/ticket'&&req.method==='POST')return await ticket(req,env);
        if(req.method==='POST'&&(p==='/api/community-songs/search'||p==='/api/community-songs/add'))return await communitySongs(req,env,p.endsWith('/search')?'search':'add');
        if(p==='/api/start'&&req.method==='POST')return await start(req,env);
        if(p==='/api/part'&&req.method==='PUT')return await uploadPart(req,env,url);
        if(p==='/api/complete-file'&&req.method==='POST')return await completeFile(req,env,url);
        if(p==='/api/public-rendition')return await savePublicRendition(req,env,url);
        if(p==='/api/family/public-rendition')return await savePublicRendition(req,env,url,true);
        if(p==='/api/family/memorial-curation')return await memorialCuration(req,env,url);
        if(p==='/api/finish'&&req.method==='POST')return await finish(req,env,ctx);
        if(p==='/api/family/semantic-search')return await semanticSearch(req,env,url);

        if(p==='/api/family/index-status'&&req.method==='GET')return json({enabled:productionIndexingEnabled(env),providerConnected:typeof env.AI?.run==='function',automaticProcessing:productionIndexingEnabled(env),productionDailyBudget:productionBudget(env),acceptancePassed:env.MEMORY_AI_ACCEPTANCE_PASSED==='true'});
        if(p==='/api/family/import-organize')return await importOrganize(req,env,url);
        if(p==='/api/family/import'&&req.method==='POST'){requireThat(req.headers.get('Origin')===url.origin,'unauthorized',403);return await start(req,env,true);}
        if(p==='/api/family/delete')return await permanentlyDelete(req,env,url);
        if(p==='/api/family/similarity')return await similarityReview(req,env,url);
        if(p==='/api/family/duplicates')return await duplicateReview(req,env,url);
        if(p==='/api/family/storage'&&req.method==='GET')return await storageStatus(env);
        if(p==='/api/family/video-capture-evidence')return await recordVideoCaptureEvidence(req,env,url);
        if(p==='/api/family/transcript')return await transcripts(req,env,url);
        if(p==='/api/family/photo-text')return await photoText(req,env,url);
        if(p==='/api/family/photo-preview')return await photoPreview(req,env,url);
        if(p==='/api/family/photo-versions'&&req.method==='GET')return await photoVersions(env,url);
        if(p==='/api/family/photo-edit-transfer')return await photoEditTransfer(req,env,url);
        if(p==='/api/family/photo-edit')return await photoEdit(req,env,url);
        if(p==='/api/family/memorial-publish')return await memorialPublish(req,env,url);
        if(p==='/api/family/memorial-display-asset')return await memorialDisplayAsset(req,env,url);
        if(p==='/api/family/memorial-permission')return await memorialPermission(req,env,url);
        if(p==='/api/family/memorial')return await memorialDraft(req,env,url);
        if(p==='/api/family/memorial-photos'&&req.method==='GET')return await memorialPhotos(env);
        if(p==='/api/family/people'&&req.method==='GET')return await peopleSuggestions(env);
        if(p==='/api/family/locations'&&req.method==='GET')return await locationSuggestions(env);
        if(p==='/api/family/photo-date')return await photoDateSuggestion(req,env,url);
        if(p==='/api/family/details')return await memoryDetails(req,env,url);
        if(p==='/api/family/album-export'&&req.method==='GET')return await albumExport(env,url);
        if(p==='/api/family/montage-export'&&req.method==='GET')return await montageExport(env,url);
        if(p==='/api/family/montage-permission')return await montagePermission(req,env,url);
        if(p==='/api/family/montage')return await montageAction(req,env,url);
        if(p==='/api/family/albums')return await albums(req,env,url);
        if(p==='/api/family/export'&&req.method==='GET')return await familyExport(env,url);
        if(p.startsWith('/api/family/media/')&&['GET','HEAD'].includes(req.method))return await media(req,env,url);
        return json({error:'not_found'},404);
      }
      if(!['GET','HEAD'].includes(req.method))return response('Method not allowed',405);
      const publicVendor={'/display-image-decoder.js':'/vendor/heic-to.js','/display-video-codecs.mjs':'/vendor/transcription/mediabunny.mjs'};
      const familyPages={'/family':'/family.html','/family/':'/family.html','/family/upload-folders':'/family-import.html'};
      const path=publicVendor[p]||familyPages[p]||p;
      const asset=await env.ASSETS.fetch(new Request(new URL(path,url.origin),{method:req.method}));
      const headers=new Headers(asset.headers);for(const [k,v] of Object.entries(security))headers.set(k,v);
      if(path==='/family.html'||path==='/family-memorial.html'||path==='/family-photo-editor.html'||path==='/family-import.html')headers.set('Content-Security-Policy',security['Content-Security-Policy'].replace("script-src 'self'","script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:"));
      // Only the fingerprinted, open-source editor code is reusable in the browser.
      if(path==='/vendor/filerobot-image-editor.min.js'&&asset.ok&&/^[a-f0-9]{64}$/.test(url.searchParams.get('v')||''))headers.set('Cache-Control','private, max-age=86400, immutable');
      if(path==='/vendor/ocr/worker.min.js')headers.set('Content-Security-Policy',security['Content-Security-Policy'].replace("script-src 'self'","script-src 'self' 'wasm-unsafe-eval'"));
      if(path==='/family-photo-editor.html')headers.set('Content-Security-Policy',headers.get('Content-Security-Policy')
        .replace("script-src 'self'","script-src 'self' blob:")
        .replace("style-src 'self'","style-src 'self' 'unsafe-inline'"));
      return new Response(asset.body,{status:asset.status,headers});
    }catch(e){
      if(databaseDailyLimit(e)){
        const seconds=Math.ceil((86400000-Date.now()%86400000)/1000);
        return response(JSON.stringify({error:'database_daily_limit'}),503,{
          'Content-Type':'application/json; charset=utf-8','Retry-After':String(seconds)
        });
      }
      return e instanceof Problem?json({error:e.code},e.status):json({error:'try_again'},500);
    }
  },
  async scheduled(controller,env,ctx){if(env.IMAGES)ctx.waitUntil(processPublicPhotos(env));if(controller.cron==='0 4 * * *')ctx.waitUntil(cleanup(env));ctx.waitUntil(recoverPhotoPreviews(env));ctx.waitUntil(recoverPhotoPreviews(env,'memorial_display_assets'));ctx.waitUntil(recoverPhotoPreviews(env,'memorial_viewer_assets'));ctx.waitUntil(recoverPhotoPreviews(env,'memorial_thumbnail_assets'));ctx.waitUntil(indexCameraDates(env));ctx.waitUntil(indexDuplicatePhotos(env));ctx.waitUntil(preparePublicEditedPreviews(env));ctx.waitUntil((async()=>{await scheduledVisualIndex(env);await indexSemanticCaptions(env);})());}
};
