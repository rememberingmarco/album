import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CAP, RESERVED_BYTES} from '../src/storage-budget.js';
import {MAX_VIDEO_THUMBNAIL_BYTES} from '../public/photo-preview-policy.js';

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
assert.match(account || '', /^[a-f0-9]{32}$/);
assert.ok(token, 'Cloudflare authorization is required');
const base = 'https://api.cloudflare.com/client/v4/accounts/' + account;
const headers = {Authorization: 'Bearer ' + token};

async function api(path, init = {}) {
  const response = await fetch(base + path, {...init, headers: {...headers, ...init.headers}, signal: AbortSignal.timeout(60000)});
  assert.ok(response.ok, 'Cloudflare storage request failed with HTTP ' + response.status);
  return response;
}

async function json(path, init) {
  const result = await (await api(path, init)).json();
  assert.ok(result.success, 'Cloudflare did not confirm the storage request');
  return result.result;
}

const database = (await json('/d1/database?name=remembering-marco-archive'))
  .find(item => item.name === 'remembering-marco-archive');
assert.ok(database, 'Production archive database unavailable');
async function sql(statement, params = []) {
  const [result] = await json('/d1/database/' + database.uuid + '/query', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sql: statement, params})
  });
  assert.ok(result.success, 'Archive query failed');
  return result;
}
const objectPath = key => '/r2/buckets/remembering-marco-media/objects/' + key.split('/').map(encodeURIComponent).join('/');
const eligible = `FROM files f JOIN submissions s ON s.id=f.submission_id
  LEFT JOIN family_memory_details m ON m.file_id=f.id
  LEFT JOIN memorial_display_assets d ON d.file_id=f.id AND d.state='ready'
  WHERE f.state='complete' AND s.status IN ('submitted','partial')
  AND COALESCE(m.trashed,0)=0 AND f.mime LIKE 'video/%'
  AND COALESCE(s.name,'') NOT LIKE 'AUTOMATED QA %'`;
// A small one-time backfill using the same private preview records as the browser.
const {results: videos} = await sql(`SELECT f.id,COALESCE(d.object_key,f.object_key) AS object_key,COALESCE(d.size,f.size) AS size ${eligible}
  AND COALESCE(d.size,f.size) BETWEEN 1 AND ?
  AND NOT EXISTS (SELECT 1 FROM photo_previews p WHERE p.file_id=f.id)
  ORDER BY d.file_id IS NULL,s.created DESC LIMIT 12`, [64 * 1024 * 1024]);

const temp = await mkdtemp(join(tmpdir(), 'marco-video-thumbnails-'));
let saved = 0;
try {
  for (const video of videos) {
    const original = join(temp, 'original');
    const output = join(temp, 'thumbnail.jpg');
    const response = await api(objectPath(video.object_key));
    const source = Buffer.from(await response.arrayBuffer());
    assert.equal(source.length, video.size, 'Video size did not match the archive');
    await writeFile(original, source, {mode: 0o600});
    let bytes;
    for (const second of ['1', '0']) {
      await rm(output, {force: true});
      try {
        execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-ss', second, '-i', original,
          '-map', '0:v:0', '-frames:v', '1', '-an', '-map_metadata', '-1',
          '-vf', "scale='min(480,iw)':'min(480,ih)':force_original_aspect_ratio=decrease",
          '-q:v', '5', output], {stdio: 'ignore', timeout: 20000});
        bytes = await readFile(output);
        if (bytes.length > 12 && bytes.length <= MAX_VIDEO_THUMBNAIL_BYTES) break;
        bytes = undefined;
      } catch {}
    }
    if (!bytes) continue;
    const key = 'prepared-photos/' + randomUUID();
    const claim = await sql(`INSERT INTO photo_previews (file_id,object_key,size,created,state)
      SELECT f.id,?,?,?,'writing' ${eligible} AND f.id=? AND ${RESERVED_BYTES}+?<=?
      ON CONFLICT(file_id) DO NOTHING`, [key, bytes.length, Date.now(), video.id, bytes.length, CAP]);
    if (claim.meta.changes !== 1) continue;
    await api(objectPath(key), {method: 'PUT', headers: {'Content-Type': 'image/jpeg'}, body: bytes});
    const stored = await api(objectPath(key));
    assert.ok(Buffer.from(await stored.arrayBuffer()).equals(bytes), 'Stored thumbnail did not match');
    const ready = await sql("UPDATE photo_previews SET state='ready' WHERE file_id=? AND object_key=? AND state='writing'", [video.id, key]);
    assert.equal(ready.meta.changes, 1, 'Thumbnail was not marked ready');
    const anonymous = await fetch('https://marcoforever.com/api/family/media/' + encodeURIComponent(video.id) + '?preview=1&only=1', {redirect: 'manual'});
    assert.equal(anonymous.status, 401, 'Thumbnail must require family sign-in');
    await anonymous.body?.cancel();
    saved++;
  }
} finally {
  await rm(temp, {recursive: true, force: true});
}
const {results: [totals]} = await sql(`SELECT COUNT(*) AS videos,SUM(CASE WHEN EXISTS
  (SELECT 1 FROM photo_previews p WHERE p.file_id=f.id AND p.state='ready') THEN 1 ELSE 0 END) AS ready ${eligible}`);
console.log(JSON.stringify({saved,activeVideos: totals.videos,ready: totals.ready ?? 0}));
assert.ok(saved || totals.ready > 0, 'No existing video thumbnail was made ready');
