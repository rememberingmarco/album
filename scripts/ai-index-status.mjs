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
 console.log('Aggregate semantic coverage: '+JSON.stringify(await read("SELECT COUNT(*) AS eligible,SUM(CASE WHEN e.file_id IS NOT NULL AND e.caption_updated=v.updated THEN 1 ELSE 0 END) AS indexed FROM memory_visual_index v JOIN files f ON f.id=v.file_id LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_embeddings e ON e.file_id=f.id WHERE v.state='complete' AND LENGTH(v.description)>0 AND f.state='complete' AND COALESCE(m.trashed,0)=0")));
 console.log('Aggregate semantic usage: '+JSON.stringify(await read("SELECT day,calls,reported_neurons,missing_receipts FROM memory_embedding_usage ORDER BY day DESC LIMIT 3")));
}
const inventory=await read("SELECT COUNT(*) AS eligible, SUM(CASE WHEN v.state='complete' AND LENGTH(v.description)>0 THEN 1 ELSE 0 END) AS described, SUM(CASE WHEN v.state='failed' THEN 1 ELSE 0 END) AS failed, SUM(CASE WHEN v.state='processing' THEN 1 ELSE 0 END) AS processing, SUM(CASE WHEN v.file_id IS NULL THEN 1 ELSE 0 END) AS pending FROM files f LEFT JOIN family_memory_details m ON m.file_id=f.id LEFT JOIN memory_visual_index v ON v.file_id=f.id WHERE f.state='complete' AND f.mime IN ('image/jpeg','image/png','image/webp') AND f.size BETWEEN 1 AND 8388608 AND COALESCE(m.trashed,0)=0");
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
