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
    const timed=(url,options,milliseconds)=>Promise.race([fetch(url,options),new Promise((_,reject)=>setTimeout(()=>reject(new Error('request timeout')),milliseconds))]);
    const report=async value=>timed('/__qa/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)},8000);
    const stage=async value=>timed('/__qa/stage',{method:'POST',body:String(value)},3000).catch(()=>{});
    window.addEventListener('error',event=>{stage('JavaScript error: '+(event.message||'unknown')+' at '+(event.filename||'')+':'+(event.lineno||''));});
    window.addEventListener('unhandledrejection',event=>{stage('Unhandled rejection: '+String(event.reason?.message||event.reason||'unknown'));});
    await stage('Synthetic Safari module executed');
    let result;
    try{await run();result={ok:true};}catch(error){result={error:String(error?.message||error)};}
    try{await report(result);}catch(error){await stage('Result post failed: '+String(error?.message||error));}
  `);
  writeFileSync(join(temp,'src/ios-fixture.js'),`
    import original from './worker.js';
    export default {
      async fetch(request,env,ctx){
        const path=new URL(request.url).pathname;
        if(path==='/synthetic-ios-qa.js'){
          await env.MEDIA.put('synthetic-ios-qa-stage','Safari requested the test module');
        }
        if(path==='/__qa/stage'){
          if(request.method==='POST'){
            await env.MEDIA.put('synthetic-ios-qa-stage',await request.text());
            return new Response(null,{status:204});
          }
          const marker=await env.MEDIA.get('synthetic-ios-qa-stage');
          return marker?new Response(marker.body):new Response(null,{status:404});
        }
        if(path!=='/__qa/result')return original.fetch(request,env,ctx);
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
  execFileSync('xcrun',['simctl','bootstatus',phone.udid,'-b'],{timeout:300000,killSignal:'SIGKILL',stdio:'inherit'});
  console.log('Booted '+phone.name+' Simulator.');
  try{
    execFileSync('open',['-a','Simulator','--args','-CurrentDeviceUDID',phone.udid],{timeout:30000,killSignal:'SIGKILL',stdio:'ignore'});
    console.log('Opened the Simulator application.');
  }catch(error){console.log('Simulator application launch returned: '+error.message);}
  try{
    execFileSync('xcrun',['simctl','launch',phone.udid,'com.apple.mobilesafari'],{timeout:60000,killSignal:'SIGKILL',stdio:'inherit'});
    console.log('Launched Safari in the iPhone Simulator.');
  }catch(error){console.log('Safari launch returned: '+error.message);}
  let openUrlError;
  for(let attempt=0;attempt<2;attempt++){
    try{
      execFileSync('xcrun',['simctl','openurl',phone.udid,portal.origin],{timeout:90000,killSignal:'SIGKILL'});
      openUrlError=null;
      break;
    }catch(error){
      openUrlError=error;
      if(attempt===1)console.log('Safari URL handoff did not return cleanly; checking whether the page still loaded.');
      if(attempt===1)break;
      await delay(3000);
    }
  }
  if(!openUrlError)console.log('Simulator accepted the Safari URL.');
  const deadline=Date.now()+105000;
  let result,timedOut=0;
  while(Date.now()<deadline&&!result){
    try{
      const response=await fetch(portal.origin+'/__qa/result',{signal:AbortSignal.timeout(6000)});
      if(response.ok)result=await response.json();
    }catch(error){
      if(error.name!=='TimeoutError')throw error;
      timedOut++;
    }
    if(!result)await delay(750);
  }
  if(!result){
    const marker=await fetch(portal.origin+'/__qa/stage',{signal:AbortSignal.timeout(5000)}).catch(()=>null);
    const stage=marker?.ok?await marker.text():'The test module was never requested';
    throw Error('Safari did not return the test result. '+stage+'. Local poll timeouts: '+timedOut+'. URL handoff: '+(openUrlError?.message||'completed'));
  }
  assert.ok(result.ok,result.error);
  console.log('PASS: Safari on the '+phone.name+' Simulator submitted a photo, preserved bilingual context, enforced family sign-in and downloaded the unchanged original.');
}finally{
  await portal.stop();
}
