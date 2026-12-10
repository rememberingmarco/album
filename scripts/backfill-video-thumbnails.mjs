import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {videoPoster} from './video-poster-frame.mjs';
import {CAP, RESERVED_BYTES} from '../src/storage-budget.js';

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
let after='', saved=0, deferred=0;
for(;;){
  const {results:videos}=await sql(`SELECT f.id,d.object_key AS display_key,f.object_key AS original_key
    ${eligible} AND f.id>? AND f.size>0 AND NOT EXISTS (SELECT 1 FROM photo_previews p WHERE p.file_id=f.id)
    ORDER BY f.id LIMIT 12`,[after]);
  if(!videos.length)break;
  for(const video of videos){
    after=video.id;
    let bytes;
    for(const key of new Set([video.display_key,video.original_key].filter(Boolean))){
      bytes=await videoPoster((method,range,signal)=>fetch(base+objectPath(key),{
        method,headers:{...headers,...(range?{Range:range}:{})},signal,redirect:'error'
      }));
      if(bytes)break;
    }
    if(!bytes){deferred++;continue;}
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
}
const {results: [totals]} = await sql(`SELECT COUNT(*) AS videos,SUM(CASE WHEN EXISTS
  (SELECT 1 FROM photo_previews p WHERE p.file_id=f.id AND p.state='ready') THEN 1 ELSE 0 END) AS ready ${eligible}`);
console.log(JSON.stringify({saved,deferred,activeVideos: totals.videos,ready: totals.ready ?? 0}));
assert.equal(deferred,0,'Some accepted videos could not be sampled');
