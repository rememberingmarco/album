
import assert from 'node:assert/strict';
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token);
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/@cf/meta/llama-3.2-11b-vision-instruct';
async function invoke(body,agreement=false){
 const res=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':agreement?'application/x-www-form-urlencoded':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();
 console.log('AI acceptance HTTP '+res.status+'; success='+String(data.success)+'; codes='+ (data.errors||[]).map(e=>e.code).join(','));
 if(!res.ok||data.success!==true)throw Error('AI account acceptance failed; check AI permissions and account plan.');
 return data.result;
}
await invoke({prompt:'agree'},true);
console.log('Model license acceptance request succeeded.');
// Synthetic image only: a one-pixel PNG, no archive reads.
const image=Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64'));
const result=await invoke({image,prompt:'Describe this synthetic image in one short sentence.',max_tokens:32,temperature:0.1});
assert.equal(typeof result?.response,'string');assert.ok(result.response.trim());
console.log('Synthetic vision inference returned text.');
if(result.usage)console.log('Reported token usage: '+JSON.stringify(result.usage));
