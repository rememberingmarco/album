import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {iosSubmission} from './ios-browser-fixture.mjs';
import {startIsolatedPortal} from './isolated-portal.mjs';

const devices=JSON.parse(execFileSync('xcrun',['simctl','list','devices','available','-j'],{encoding:'utf8'})).devices;
const runtimes=Object.entries(devices).filter(([runtime])=>runtime.includes('.iOS-')).sort(([a],[b])=>b.localeCompare(a,undefined,{numeric:true}));
const iphones=list=>list.filter(device=>device.isAvailable&&device.name.startsWith('iPhone'));
const stable=runtimes.filter(([runtime])=>runtime.includes('.iOS-18-')).flatMap(([,list])=>iphones(list));
const phones=runtimes.flatMap(([,list])=>iphones(list));
const phone=stable[0]??phones[0];
assert.ok(phone,'No bootable iPhone simulator is installed.');

const portal=await startIsolatedPortal(8787,({temp,password})=>{
  const authorization='Basic '+Buffer.from('family:'+password).toString('base64');
  const page=join(temp,'public/index.html');
  const html=readFileSync(page,'utf8');
  writeFileSync(page,html.replace('</body>','<script type="module" src="/synthetic-ios-qa.js"></script></body>'));
  writeFileSync(join(temp,'public/synthetic-ios-qa.js'),`
    const authorization=${JSON.stringify(authorization)};
    async function run(){${iosSubmission}}
    let result;
    try{await run();result={ok:true};}catch(error){result={error:String(error?.message||error)};}
    await fetch('/__qa/result',{method:'POST',body:JSON.stringify(result)});
  `);
  writeFileSync(join(temp,'src/ios-fixture.js'),`
    import original from './worker.js';
    export default {
      async fetch(request,env,ctx){
        if(new URL(request.url).pathname!=='/__qa/result')return original.fetch(request,env,ctx);
        if(request.method==='POST'){
          await env.MEDIA.put('synthetic-ios-qa-result',await request.text());
          return new Response(null,{status:204});
        }
        const result=await env.MEDIA.get('synthetic-ios-qa-result');
        return result?new Response(result.body):new Response(null,{status:404});
      }
    };
  `);
  return 'src/ios-fixture.js';
});

try{
  if(phone.state!=='Booted')execFileSync('xcrun',['simctl','boot',phone.udid],{timeout:90000,killSignal:'SIGKILL'});
  console.log('Waiting for '+phone.name+' Simulator to finish booting.');
  execFileSync('xcrun',['simctl','bootstatus',phone.udid,'-b'],{timeout:150000,killSignal:'SIGKILL',stdio:'inherit'});
  console.log('Booted '+phone.name+' Simulator.');
  for(let attempt=0;attempt<3;attempt++){
    try{
      execFileSync('xcrun',['simctl','openurl',phone.udid,portal.origin],{timeout:35000,killSignal:'SIGKILL'});
      break;
    }catch(error){
      if(attempt===2)throw error;
      await delay(3000);
    }
  }
  let result;
  for(let i=0;i<120&&!result;i++){
    const response=await fetch(portal.origin+'/__qa/result',{signal:AbortSignal.timeout(4000)});
    if(response.ok)result=await response.json();
    else await delay(750);
  }
  assert.ok(result,'Safari did not return the isolated browser test result.');
  assert.ok(result.ok,result.error);
  console.log('PASS: Safari on the '+phone.name+' Simulator submitted a photo, preserved bilingual context, enforced family sign-in and downloaded the unchanged original.');
}finally{
  await portal.stop();
}
