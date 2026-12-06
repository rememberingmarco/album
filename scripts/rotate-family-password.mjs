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
async function status(password,path='/family'){
  const headers=password?{Authorization:'Basic '+authValue(password)}:{};
  const response=await fetch(origin+path,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  await response.body?.cancel();
  return response.status;
}
async function providerCall(method,body,path='/secrets'){
  const form=body instanceof FormData;
  const headers={Authorization:'Bearer '+token,...(form?{}:{'Content-Type':'application/json'})};
  const response=await fetch(provider+path,{
    method,headers,body:form?body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)
  });
  const result=await response.json();
  if(!response.ok||result.success!==true){
    const codes=(result.errors||[]).map(error=>error.code).filter(Number.isInteger);
    throw Error('Cloudflare '+path+' '+method+' failed with HTTP '+response.status+' ('+codes.join(',')+').');
  }
  return result.result;
}
function verifier(password){
  return createHash('sha256').update(Buffer.from(authValue(password),'base64').toString('latin1'),'utf8').digest('hex');
}
async function install(password,replaceLegacy,settings){
  const text=verifier(password);
  if(settings){
    const bindings=settings.bindings.map(binding=>binding.name===secretName
      ? {name:secretName,type:'plain_text',text}
      : {name:binding.name,type:'inherit'});
    const form=new FormData();
    form.set('settings',JSON.stringify({bindings}));
    return providerCall('PATCH',form,'/settings');
  }
  const secret={name:secretName,type:'secret_text',text};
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

async function verifyArchive(){
  if(await status(nextPassword,'/api/family')!==200||await status(previousPassword,'/api/family')!==401||await status(undefined,'/api/family')!==401){
    throw Error('The private archive API did not confirm the credential switch.');
  }
  const config=await fetch(origin+'/api/config',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!config.ok||(await config.json()).enabled!==true)throw Error('The public contribution flow did not report ready.');
  console.log('PASS: private archive authorization and public contribution readiness verified.');
}

if(await accessMatches(nextPassword,previousPassword)){
  await verifyArchive();
  console.log('PASS: production already accepts the replacement password and denies the previous password and anonymous access.');
  process.exit(0);
}
if(!await accessMatches(previousPassword,nextPassword))throw Error('Production authentication preflight failed. The live secret was not changed.');
const list=await providerCall('GET');
const hashed=list.find(binding=>binding.name===secretName);
const legacy=list.find(binding=>binding.name===legacyName);
let settings;
if(!hashed&&!legacy){
  settings=await providerCall('GET',undefined,'/settings');
  const binding=settings?.bindings?.find(binding=>binding.name===secretName);
  if(binding?.type!=='plain_text'||binding.text!==verifier(previousPassword)||settings.bindings.some(binding=>binding.name===legacyName)){
    throw Error('The existing Cloudflare hash could not be matched to the current password. Live access was not changed.');
  }
}else if([hashed,legacy].some(binding=>binding&&binding.type!=='secret_text')){
  throw Error('The Cloudflare credential binding type was unexpected. Live access was not changed.');
}
console.log(settings?'Cloudflare verifier variable confirmed.':legacy?'Cloudflare legacy credential binding found. Replacing it with a hash.':'Cloudflare hash credential binding found.');
try{
  await install(nextPassword,Boolean(legacy),settings);
  if(!await verify(nextPassword,previousPassword))throw Error('The replacement did not pass live verification.');
}catch(error){
  console.error(error.message);
  if(await accessMatches(previousPassword,nextPassword).catch(()=>false)){
    throw Error('Password rotation failed. The previous password still works.');
  }
  await install(previousPassword,Boolean(legacy),settings);
  if(!await verify(previousPassword,nextPassword))throw Error('Password rotation failed and restoring the previous password could not be verified.');
  throw Error('Password rotation failed. The previous password was restored and verified.');
}
await verifyArchive();
console.log('PASS: production accepts the replacement password and denies both the previous password and anonymous access.');
