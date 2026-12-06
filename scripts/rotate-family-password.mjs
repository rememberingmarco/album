import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const nextPassword=process.env.FAMILY_QA_NEXT_PASSWORD;
if(!nextPassword){
  console.log('Family password rotation is waiting for the replacement repository secret.');
  process.exit(0);
}
const previousPassword=process.env.FAMILY_QA_PASSWORD;
const account=process.env.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN;
if(!previousPassword||!/^[ -~]{10,}$/.test(nextPassword)||nextPassword===previousPassword){
  throw Error('A distinct replacement of at least 10 printable ASCII characters and the current family password are required.');
}
if(!/^[a-f0-9]{32}$/.test(account||'')||!token)throw Error('Cloudflare authorization is missing.');

const origin='https://marcoforever.com';
const secretName='FAMILY_PASSWORD_HASH';
const provider='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/album';
const legacyName='FAMILY_PASSWORD';
const authValue=password=>Buffer.from('family:'+password,'utf8').toString('base64');
async function status(password){
  const headers=password?{Authorization:'Basic '+authValue(password)}:{};
  const response=await fetch(origin+'/family',{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  await response.body?.cancel();
  return response.status;
}
async function providerCall(method,body,path='/secrets'){
  const response=await fetch(provider+path,{
    method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)
  });
  const result=await response.json();
  if(!response.ok||result.success!==true){
    const codes=(result.errors||[]).map(error=>error.code).filter(Number.isInteger);
    throw Error('Cloudflare '+path+' '+method+' failed with HTTP '+response.status+' ('+codes.join(',')+').');
  }
  return result.result;
}
async function install(password,replaceLegacy){
  const hash=createHash('sha256').update(Buffer.from(authValue(password),'base64').toString('latin1'),'utf8').digest('hex');
  const secret={name:secretName,type:'secret_text',text:hash};
  if(replaceLegacy)return providerCall('PATCH',{secrets:{[secretName]:secret,[legacyName]:null}},'/secrets-bulk');
  return providerCall('PUT',secret);
}
async function accessMatches(accepted,rejected){
  return await status(accepted)===200&&await status(rejected)===401&&await status()===401;
}
async function verify(accepted,rejected){
  for(let attempt=0;attempt<10;attempt++){
    try{if(await accessMatches(accepted,rejected))return true;}catch{}
    await delay(2500);
  }
  return false;
}

if(await accessMatches(nextPassword,previousPassword)){
  console.log('PASS: production already accepts the replacement password and denies the previous password and anonymous access.');
  process.exit(0);
}
if(!await accessMatches(previousPassword,nextPassword))throw Error('Production authentication preflight failed. The live secret was not changed.');
const list=await providerCall('GET');
const hashed=list.find(binding=>binding.name===secretName);
const legacy=list.find(binding=>binding.name===legacyName);
if((!hashed&&!legacy)||[hashed,legacy].some(binding=>binding&&binding.type!=='secret_text')){
  const settings=await providerCall('GET',undefined,'/settings');
  const types=Object.fromEntries((settings?.bindings||[])
    .filter(binding=>[secretName,legacyName].includes(binding.name))
    .map(binding=>[binding.name,binding.type]));
  throw Error('The Cloudflare credential bindings could not be confirmed. Binding types: '+JSON.stringify(types)+'. Live access was not changed.');
}
console.log(legacy?'Cloudflare legacy credential binding found. Replacing it with a hash.':'Cloudflare hash credential binding found.');
try{
  await install(nextPassword,Boolean(legacy));
  if(!await verify(nextPassword,previousPassword))throw Error('The replacement did not pass live verification.');
}catch(error){
  console.error(error.message);
  if(await accessMatches(previousPassword,nextPassword).catch(()=>false)){
    throw Error('Password rotation failed. The previous password still works.');
  }
  await install(previousPassword,Boolean(legacy));
  if(!await verify(previousPassword,nextPassword))throw Error('Password rotation failed and restoring the previous password could not be verified.');
  throw Error('Password rotation failed. The previous password was restored and verified.');
}
console.log('PASS: production accepts the replacement password and denies both the previous password and anonymous access.');
