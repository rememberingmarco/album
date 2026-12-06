import assert from 'node:assert/strict';
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Dedicated Cloudflare authorization is missing.');
const zone='fbd22d8d7bbc9512078b2daf79db800f',host='marcoforever.com',worker='album';
const original='album.marcoarango1986.workers.dev';
const base='https://api.cloudflare.com/client/v4/accounts/'+account;
async function api(path,method='GET',body){
  const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const result=await r.json();
  if(!r.ok||!result.success)throw Error(method+' '+path+' failed: HTTP '+r.status+'; '+(result.errors||[]).map(e=>String(e.code)+' '+String(e.message).replace(/0x[0-9A-Za-z_-]{15,}/g,'[redacted]')).join('; '));
  return result.result;
}
const widgets=await api('/challenges/widgets?per_page=100');
const matches=widgets.filter(w=>w.name==='Remembering Marco upload protection');
assert.equal(matches.length,1,'Expected exactly one existing upload protection widget.');
const widget=await api('/challenges/widgets/'+matches[0].sitekey);
assert.ok(widget.domains.includes(original),'Original upload hostname missing; refusing to modify unrelated widget.');
if(!widget.domains.includes(host)){
  const updated=await api('/challenges/widgets/'+widget.sitekey,'PUT',{name:widget.name,mode:widget.mode,domains:[...new Set([...widget.domains,host])],clearance_level:widget.clearance_level||'no_clearance'});
  assert.ok(updated.domains.includes(host)&&updated.domains.includes(original));
}
console.log('Turnstile allows both the existing and new portal hostnames.');
const current=await api('/workers/domains?hostname='+host);
const existing=current.find(d=>d.hostname===host);
if(existing){
  assert.equal(existing.service,worker,'Hostname belongs to another Worker; refusing to replace it.');
  assert.equal(existing.zone_id,zone,'Unexpected zone; refusing to change it.');
  assert.notEqual(existing.enabled,false,'Custom domain is disabled.');
  console.log('Existing custom domain retained.');
}else{
  const attach=()=>api('/workers/domains','PUT',{hostname:host,service:worker,zone_id:zone,enabled:true,previews_enabled:false});
  let attached;
  try{attached=await attach();}catch(e){
    if(!e.message.includes('100117'))throw e;
    // Only remove the exact, previously reviewed IONOS parking records at the apex.
    // Never modify mail, verification records, subdomains or unrecognized targets.
    const dnsBase='https://api.cloudflare.com/client/v4/zones/'+zone+'/dns_records';
    async function dns(path,method='GET'){
      const r=await fetch(dnsBase+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
      const j=await r.json();
      if(!r.ok||!j.success)throw Error('DNS authorization required or request rejected: HTTP '+r.status+'; codes '+(j.errors||[]).map(e=>e.code).join(','));
      return j.result;
    }
    const records=await dns('?name='+encodeURIComponent(host)+'&per_page=100');
    const conflicts=records.filter(r=>r.name===host&&['A','AAAA','CNAME'].includes(r.type));
    const known={A:'74.208.236.71',AAAA:'2607:f1c0:100f:f000::200'};
    if(!conflicts.length||conflicts.some(r=>known[r.type]!==r.content||r.proxiable===false))throw Error('Unexpected DNS conflict; no records removed.');
    console.log('Confirmed only the reviewed default IONOS apex parking records conflict.');
    for(const record of conflicts){
      await dns('/'+record.id,'DELETE');console.log('Removed reviewed '+record.type+' parking record at '+host);
    }
    attached=await attach();
  }
  assert.equal(attached.hostname,host);assert.equal(attached.service,worker);assert.equal(attached.zone_id,zone);
  console.log('Cloudflare accepted the custom domain attachment.');
}
async function check(host){
  const origin='https://'+host;
  const home=await fetch(origin,{redirect:'manual',signal:AbortSignal.timeout(10000)});
  assert.equal(home.status,200);assert.match(await home.text(),/Marco Arango/);
  const cfg=await fetch(origin+'/api/config',{signal:AbortSignal.timeout(10000)});
  assert.equal(cfg.status,200);
  const config=await cfg.json();assert.equal(config.enabled,true);assert.equal(config.mediaContext,true);assert.equal(config.siteKey,widget.sitekey);
  const family=await fetch(origin+'/family',{redirect:'manual',signal:AbortSignal.timeout(10000)});
  assert.equal(family.status,401);
  const invalid=await fetch(origin+'/api/start',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({name:'',story:'Synthetic security check',files:[],challenge:'invalid-custom-domain-test'}),signal:AbortSignal.timeout(10000)});
  assert.equal(invalid.status,403);
}
await check(original);
console.log('Original portal still passes live checks.');
let error;
for(let i=0;i<6;i++){
  try{await check(host);error=null;break;}catch(e){error=e;console.log('Custom domain HTTPS or propagation not yet verified (attempt '+(i+1)+').');if(i<5)await new Promise(r=>setTimeout(r,5000));}
}
if(error)throw Error('Custom domain attachment accepted, but HTTPS and live portal checks are not yet confirmed: '+error.message);
console.log('Verified https://'+host+' and https://'+host+'/family; upload security and anonymous archive denial passed.');
