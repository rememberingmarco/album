import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {CAP, RESERVED_BYTES} from '../src/storage-budget.js';
import {DIRECT_IMAGE_TYPES, MAX_PREVIEW_BYTES, MAX_VIDEO_THUMBNAIL_BYTES, ORIGINAL_AI_BYTES, needsCompatiblePreview} from '../public/photo-preview-policy.js';

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
assert.match(account || '', /^[a-f0-9]{32}$/);
assert.ok(token, 'Cloudflare authorization is required');
const base = 'https://api.cloudflare.com/client/v4/accounts/' + account;
const auth = {Authorization: 'Bearer ' + token};

async function request(path, options = {}) {
  const response = await fetch(base + path, {
    ...options, headers:{...auth,...options.headers}, signal:AbortSignal.timeout(30000)
  });
  assert.ok(response.ok, 'Cloudflare request failed: HTTP ' + response.status);
  return response;
}
async function json(path, options) {
  const result = await (await request(path, options)).json();
  assert.ok(result.success, 'Cloudflare API operation failed');
  return result.result;
}

const databases = await json('/d1/database?name=remembering-marco-archive');
const database = databases.find(item => item.name === 'remembering-marco-archive');
assert.ok(database, 'Production archive database unavailable');
async function sql(statement, params = []) {
  const [result] = await json('/d1/database/' + database.uuid + '/query', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({sql:statement, params})
  });
  assert.ok(result.success, 'Archive query failed');
  return result;
}

const media = key => '/r2/buckets/remembering-marco-media/objects/' +
  key.split('/').map(encodeURIComponent).join('/');
const eligible = `FROM files f JOIN submissions s ON s.id=f.submission_id
  LEFT JOIN family_memory_details m ON m.file_id=f.id
  WHERE f.state='complete' AND s.status IN ('submitted','partial')
    AND COALESCE(m.trashed,0)=0 AND f.mime IN (?,?,?) AND f.size>0
    AND (f.size<=? OR EXISTS (SELECT 1 FROM photo_edits e WHERE e.file_id=f.id))
    AND NOT EXISTS (SELECT 1 FROM photo_previews p WHERE p.file_id=f.id)`;
const formatArgs = [...DIRECT_IMAGE_TYPES, ORIGINAL_AI_BYTES];

function preview(original, compact) {
  const limit = compact ? MAX_VIDEO_THUMBNAIL_BYTES : MAX_PREVIEW_BYTES;
  for (const edge of compact ? [480, 320, 240] : [2048, 1536, 1024]) {
    const bytes = execFileSync('ffmpeg', [
      '-nostdin','-v','error','-xerror','-i','pipe:0','-map','0:v:0','-frames:v','1','-an',
      '-map_metadata','-1','-vf',`scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease`,
      '-c:v','mjpeg','-q:v',compact?'5':'3','-f','image2pipe','pipe:1'
    ], {input:original, timeout:15000, stdio:['pipe','pipe','ignore']});
    if (bytes.length > 12 && bytes.length <= limit) return bytes;
  }
  throw Error('A photo preview could not be encoded');
}

let after = '', created = 0, totalBytes = 0, deferred = 0;
for (;;) {
  const {results} = await sql(`SELECT f.id,f.object_key,f.size,f.mime ${eligible}
    AND f.id>? ORDER BY f.id LIMIT 20`, [...formatArgs, after]);
  if (!results.length) break;
  for (const photo of results) {
    after = photo.id;
    let bytes;
    try {
      const original = Buffer.from(await (await request(media(photo.object_key))).arrayBuffer());
      assert.equal(original.length, photo.size);
      bytes = preview(original, !needsCompatiblePreview(photo));
    } catch {
      deferred++;
      continue;
    }
    const key = 'prepared-photos/' + randomUUID();
    const claim = await sql(`INSERT INTO photo_previews (file_id,object_key,size,created,state)
      SELECT f.id,?,?,?,'writing' ${eligible} AND f.id=? AND ${RESERVED_BYTES}+?<=?
      ON CONFLICT(file_id) DO NOTHING`, [key, bytes.length, Date.now(), ...formatArgs, photo.id, bytes.length, CAP]);
    if (claim.meta.changes !== 1) continue;
    await request(media(key), {method:'PUT', headers:{'Content-Type':'image/jpeg'}, body:bytes});
    const stored = Buffer.from(await (await request(media(key))).arrayBuffer());
    assert.ok(stored.equals(bytes), 'Stored preview failed round-trip verification');
    const ready = await sql("UPDATE photo_previews SET state='ready' WHERE file_id=? AND object_key=? AND state='writing'", [photo.id,key]);
    assert.equal(ready.meta.changes, 1, 'Preview reservation changed unexpectedly');
    created++;
    totalBytes += bytes.length;
  }
}
const {results:[left]} = await sql(`SELECT COUNT(*) AS photos ${eligible}`, formatArgs);
console.log(JSON.stringify({created,totalBytes,deferred,eligibleStillMissing:left.photos}));
