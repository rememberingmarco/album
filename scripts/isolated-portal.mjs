import {randomUUID} from 'node:crypto';
import {cpSync,existsSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

export async function startIsolatedPortal(port=8787,prepare){
  const root=process.cwd(),temp=mkdtempSync(join(tmpdir(),'marco-qa-'));
  const origin='http://127.0.0.1:'+port,password=randomUUID();
  let server;
  const stop=async()=>{
    if(server&&server.exitCode===null&&server.signalCode===null){
      await new Promise(resolve=>{
        let settled=false;
        const done=()=>{if(settled)return;settled=true;clearTimeout(forceKill);clearTimeout(deadline);resolve();};
        const forceKill=setTimeout(()=>{if(server.exitCode===null&&server.signalCode===null)server.kill('SIGKILL');},5000);
        const deadline=setTimeout(done,10000);
        forceKill.unref();deadline.unref();
        server.once('close',done);
        server.kill('SIGTERM');
      });
    }
    rmSync(temp,{recursive:true,force:true});
  };
  try{
    cpSync(join(root,'src'),join(temp,'src'),{recursive:true});
    cpSync(join(root,'public'),join(temp,'public'),{recursive:true});
    symlinkSync(join(root,'node_modules'),join(temp,'node_modules'),'dir');
    const fallback=existsSync(join(temp,'src/editor-vendor.generated.js'))?'src/edge.js':'src/worker.js';
    const main=prepare?.({temp,password})||fallback;
    writeFileSync(join(temp,'wrangler.jsonc'),JSON.stringify({
      name:'marco-isolated-qa',main,compatibility_date:'2026-12-01',
      assets:{directory:'./public',binding:'ASSETS',run_worker_first:true,html_handling:'none'},
      vars:{FAMILY_PASSWORD:password,TURNSTILE_SECRET:'synthetic-local-config'},
      d1_databases:[{binding:'DB',database_name:'marco-qa',database_id:'00000000-0000-4000-8000-000000000001'}],
      r2_buckets:[{binding:'MEDIA',bucket_name:'marco-qa'}]
    }));
    const env={...process.env,WRANGLER_SEND_METRICS:'false',CI:'true'};
    delete env.CLOUDFLARE_API_TOKEN;
    delete env.CLOUDFLARE_ACCOUNT_ID;
    delete env.FAMILY_QA_PASSWORD;
    const config=join(temp,'wrangler.jsonc');
    server=spawn(resolve(root,'node_modules/.bin/wrangler'),['dev','--local','--ip','127.0.0.1','--port',String(port),'--config',config,'--persist-to',join(temp,'state')],{cwd:temp,env,stdio:['ignore','pipe','pipe']});
    let output='',launchError;
    server.on('error',error=>{launchError=error;});
    for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-12000);});
    for(let attempt=0;attempt<80;attempt++){
      if(launchError)throw launchError;
      if(server.exitCode!==null)break;
      try{
        const response=await fetch(origin+'/api/config',{signal:AbortSignal.timeout(1500)});
        if(response.ok&&(await response.json()).enabled){
          return {origin,password,temp,stop,auth:{Authorization:'Basic '+Buffer.from('family:'+password).toString('base64')}};
        }
      }catch{}
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    throw Error('The isolated Worker failed to start.\n'+output.replaceAll(password,'[synthetic password]'));
  }catch(error){
    await stop();
    throw error;
  }
}
