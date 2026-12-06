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
console.log('Read-only verification complete. No private content or identifiers retrieved.');
