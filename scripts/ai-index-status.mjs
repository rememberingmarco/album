import assert from 'node:assert/strict';
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token);
const base='https://api.cloudflare.com/client/v4/accounts/'+account;
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
async function api(path,method='GET',body){
 const res=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const data=await res.json();
 if(!res.ok||!data.success)throw Error('Read-only verification failed: HTTP '+res.status+'; codes '+(data.errors||[]).map(e=>e.code).join(','));
 return data.result;
}
const databases=await api('/d1/database?name=remembering-marco-archive');
const db=databases.find(x=>x.name==='remembering-marco-archive');assert.ok(db?.uuid);
async function read(sql){const rows=await api('/d1/database/'+db.uuid+'/query','POST',{sql});return rows[0].results;}
const heartbeatTable=await read("SELECT COUNT(*) AS present FROM sqlite_master WHERE type='table' AND name='memory_ai_heartbeat'");
if(heartbeatTable[0].present)console.log('Scheduled indexing heartbeat: '+JSON.stringify(await read("SELECT started,finished,status,enabled,processed FROM memory_ai_heartbeat WHERE id=1")));
else console.log('Scheduled indexing heartbeat: schema not initialized yet');
const failureTable=await read("SELECT COUNT(*) AS present FROM sqlite_master WHERE type='table' AND name='memory_ai_failures'");
if(failureTable[0].present)console.log('Aggregate failure stages: '+JSON.stringify(await read("SELECT version,stage,count FROM memory_ai_failures ORDER BY version,stage")));
const embeddingTable=await read("SELECT COUNT(*) AS present FROM sqlite_master WHERE type='table' AND name='memory_embeddings'");
if(embeddingTable[0].present){
 const semantic=await read(`WITH active AS (
   SELECT f.id,MAX(COALESCE(v.updated,0),COALESCE(o.updated,0),COALESCE(r.updated,0),COALESCE(t.updated,0)) AS revision
   FROM files f JOIN submissions s ON s.id=f.submission_id
   LEFT JOIN family_memory_details m ON m.file_id=f.id
   LEFT JOIN file_context c ON c.file_id=f.id
   LEFT JOIN memory_visual_index v ON v.file_id=f.id AND v.state='complete'
   LEFT JOIN memory_photo_text o ON o.file_id=f.id
   LEFT JOIN memory_search_revisions r ON r.file_id=f.id
   LEFT JOIN memory_transcriptions t ON t.file_id=f.id
   WHERE f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0
     AND (f.mime LIKE 'image/%' OR t.next_chunk>0)
     AND (LENGTH(COALESCE(v.description,''))>0 OR LENGTH(COALESCE(o.text,''))>0 OR t.next_chunk>0
       OR LENGTH(COALESCE(m.location,c.location,'')||COALESCE(m.occasion,c.occasion,'')||COALESCE(m.description,c.description,''))>0)
 ) SELECT COUNT(*) AS eligible,
   COUNT(CASE WHEN e.version=2 AND e.caption_updated=active.revision THEN 1 END) AS current_embeddings
   FROM active LEFT JOIN memory_embeddings e ON e.file_id=active.id`);
 console.log('Aggregate semantic coverage: '+JSON.stringify(semantic[0]));
 console.log('Aggregate semantic usage: '+JSON.stringify(await read("SELECT day,calls,reported_neurons,missing_receipts FROM memory_embedding_usage ORDER BY day DESC LIMIT 3")));
}
const inventory=await read(`SELECT COUNT(*) AS eligible,
 COUNT(CASE WHEN v.state='complete' AND LENGTH(v.description)>0 THEN 1 END) AS described,
 COUNT(CASE WHEN v.state='complete' AND json_array_length(v.tags_json)>0 THEN 1 END) AS tagged,
 COUNT(CASE WHEN v.state='failed' THEN 1 END) AS failed,
 COUNT(CASE WHEN v.state='processing' THEN 1 END) AS processing,
 COUNT(CASE WHEN v.file_id IS NULL THEN 1 END) AS pending
 FROM files f JOIN submissions s ON s.id=f.submission_id
 LEFT JOIN family_memory_details m ON m.file_id=f.id
 LEFT JOIN memory_visual_index v ON v.file_id=f.id
 LEFT JOIN photo_previews p ON p.file_id=f.id AND p.state='ready'
 WHERE f.state='complete' AND s.status IN ('submitted','partial') AND COALESCE(m.trashed,0)=0
 AND (p.file_id IS NOT NULL OR (f.mime IN ('image/jpeg','image/png','image/webp') AND f.size BETWEEN 1 AND 8388608))`);
const usage=await read("SELECT day,neurons,attempts,uncertain,in_flight FROM memory_ai_usage ORDER BY day DESC LIMIT 3");
console.log('Aggregate eligible inventory: '+JSON.stringify(inventory[0]));
console.log('Aggregate usage receipts: '+JSON.stringify(usage));
assert.ok(inventory[0]);
if(inventory[0].eligible>0&&!(inventory[0].described>0))throw Error('No completed eligible description yet; inspect scheduled inference.');
if(usage.some(x=>x.uncertain||x.in_flight))console.log('Usage uncertainty or active request requires follow-up.');
const expanded=await read("SELECT COUNT(*) AS present FROM sqlite_master WHERE type='table' AND name IN ('memory_photo_text','memory_transcriptions','memorial_display_assets','photo_edit_transfers')");
if(expanded[0].present===4){
 const coverage=await read("SELECT (SELECT COUNT(*) FROM memory_photo_text) AS photos_checked,(SELECT COUNT(*) FROM memory_photo_text WHERE LENGTH(text)>0) AS photos_with_text,(SELECT COUNT(*) FROM memory_transcriptions WHERE state='complete') AS completed_transcripts,(SELECT COUNT(*) FROM memory_transcript_chunks) AS transcript_chunks,(SELECT COUNT(*) FROM memory_embeddings WHERE version=2) AS expanded_embeddings");
 const storage=await read("SELECT (SELECT COALESCE(SUM(size),0) FROM files WHERE state IN ('complete','deleting')) AS originals_bytes,(SELECT COALESCE(SUM(size),0) FROM photo_previews WHERE state='ready') AS compatibility_bytes,(SELECT COALESCE(SUM(size),0) FROM memorial_display_assets WHERE state='ready') AS memorial_derivative_bytes,(SELECT COALESCE(SUM(reserved),0) FROM submissions)+(SELECT COALESCE(SUM(size),0) FROM photo_previews)+(SELECT COALESCE(SUM(size),0) FROM memorial_display_assets)+(SELECT COALESCE(SUM(size),0) FROM photo_edit_transfers) AS reserved_bytes");
 const speech=await read("SELECT day,calls,audio_seconds,reported_neurons,missing_receipts FROM memory_transcript_usage ORDER BY day DESC LIMIT 3");
 console.log('Aggregate OCR, transcript and expanded embedding coverage: '+JSON.stringify(coverage[0]));
 console.log('Aggregate archive storage: '+JSON.stringify(storage[0]));
 console.log('Aggregate speech recognition usage: '+JSON.stringify(speech));
 const disposition=await read(`SELECT
   COUNT(*) AS completed,
   COUNT(CASE WHEN COALESCE(m.trashed,0)=1 THEN 1 END) AS in_trash,
   COUNT(CASE WHEN COALESCE(m.trashed,0)=0 AND f.mime LIKE 'image/%' AND p.file_id IS NULL
     AND (f.mime NOT IN ('image/jpeg','image/png','image/webp') OR f.size>8388608) THEN 1 END) AS active_photos_needing_previews
   FROM files f JOIN submissions s ON s.id=f.submission_id
   LEFT JOIN family_memory_details m ON m.file_id=f.id
   LEFT JOIN photo_previews p ON p.file_id=f.id AND p.state='ready'
   WHERE f.state='complete' AND s.status IN ('submitted','partial')`);
 console.log('Aggregate original disposition: '+JSON.stringify(disposition[0]));
}
try{
 const metrics=await api('/r2/metrics');
 const classes={standard:metrics.standard||{},infrequentAccess:metrics.infrequentAccess||{}};
 const result=Object.fromEntries(Object.entries(classes).map(([name,value])=>[name,Object.fromEntries(['published','uploaded'].map(state=>[state,Object.fromEntries(['payloadSize','metadataSize','objects'].filter(key=>typeof value[state]?.[key]==='number').map(key=>[key,value[state][key]]))]))]));
 console.log('Observed R2 account snapshot; not billed GB-month: '+JSON.stringify(result));
}catch(error){console.log('R2 provider snapshot unavailable. '+error.message);}
try{
 const end=new Date(),start=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),1));
 const query=`query ArchiveR2Operations($accountTag: string!, $startDate: Time, $endDate: Time) {
   viewer { accounts(filter: {accountTag: $accountTag}) {
     r2OperationsAdaptiveGroups(limit: 1000, filter: {datetime_geq: $startDate,datetime_leq: $endDate}) {
       sum { requests } dimensions { actionType }
     }
   } }
 }`;
 const response=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers,body:JSON.stringify({
   query,variables:{accountTag:account,startDate:start.toISOString(),endDate:end.toISOString()}
 })});
 const data=await response.json();
 const operations=data.data?.viewer?.accounts?.[0]?.r2OperationsAdaptiveGroups;
 if(!response.ok||data.errors?.length||!Array.isArray(operations))throw Error('HTTP '+response.status+(data.errors?.length?' with analytics query errors':''));
 console.log('R2 account operation estimates, month to date UTC: '+JSON.stringify(operations.map(row=>({action:row.dimensions.actionType,requests:row.sum.requests}))));
}catch(error){console.log('R2 operation analytics unavailable. '+error.message);}
console.log('Read-only verification complete. No private content or identifiers retrieved.');
