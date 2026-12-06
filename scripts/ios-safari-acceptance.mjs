import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {connect} from 'node:net';
import {startIsolatedPortal} from './isolated-portal.mjs';

const devices=JSON.parse(execFileSync('xcrun',['simctl','list','devices','available','-j'],{encoding:'utf8'})).devices;
const runtimes=Object.entries(devices).filter(([runtime])=>runtime.includes('.iOS-')).sort(([a],[b])=>b.localeCompare(a,undefined,{numeric:true}));
const phones=runtimes.flatMap(([,list])=>list.filter(device=>device.isAvailable&&device.name.startsWith('iPhone')));
const phone=phones.find(device=>device.name==='iPhone 17')??phones[0];
assert.ok(phone,'No bootable iPhone simulator is installed.');
const portal=await startIsolatedPortal();
const driverPort=4445;
let driver,driverHost,session;
async function localListener(host){
  return new Promise(resolve=>{
    const socket=connect({host,port:driverPort});
    socket.once('connect',()=>{socket.destroy();resolve(true);});
    socket.once('error',()=>resolve(false));
    socket.setTimeout(1000,()=>{socket.destroy();resolve(false);});
  });
}
async function command(path,method='GET',payload){
  const host=driverHost==='::1'?'[::1]':driverHost;
  const response=await fetch('http://'+host+':'+driverPort+path,{
    method,headers:{'Content-Type':'application/json'},
    body:payload===undefined?undefined:JSON.stringify(payload),signal:AbortSignal.timeout(90000)
  });
  const result=await response.json();
  if(!response.ok||result.value?.error)throw Error(result.value?.message||'Safari WebDriver HTTP '+response.status);
  return result.value;
}
try{
  if(phone.state!=='Booted')execFileSync('xcrun',['simctl','boot',phone.udid],{timeout:120000});
  execFileSync('xcrun',['simctl','bootstatus',phone.udid,'-b'],{timeout:180000});
  console.log('Booted '+phone.name+' Simulator.');
  execFileSync('open',['-a','Simulator'],{timeout:15000});
  execFileSync('xcrun',['simctl','launch',phone.udid,'com.apple.mobilesafari'],{timeout:30000});
  driver=spawn('/usr/bin/safaridriver',['-p',String(driverPort),'--diagnose'],{stdio:['ignore','inherit','inherit']});
  let driverError;
  driver.once('error',error=>{driverError=error;});
  for(let attempt=0;attempt<30&&!driverHost;attempt++){
    if(driverError)throw driverError;
    if(driver.exitCode!==null)throw Error('Safari WebDriver exited with code '+driver.exitCode+'.');
    for(const host of ['127.0.0.1','::1'])if(await localListener(host)){driverHost=host;break;}
    if(!driverHost)await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.ok(driverHost,'Safari WebDriver did not bind a loopback port.');
  const result=await command('/session','POST',{capabilities:{firstMatch:[{}],alwaysMatch:{
    browserName:'Safari',platformName:'iOS','safari:useSimulator':true,'safari:deviceUDID':phone.udid
  }}});
  session='/session/'+result.sessionId;
  await command(session+'/timeouts','POST',{script:60000,pageLoad:60000});
  await command(session+'/url','POST',{url:portal.origin});
  const tested=await command(session+'/execute/async','POST',{
    args:[portal.auth.Authorization],
    script:`
      const authorization=arguments[0],done=arguments[arguments.length-1];
      (async()=>{
        const wait=async(predicate)=>{
          for(let i=0;i<180;i++){if(predicate())return;await new Promise(r=>setTimeout(r,250));}
          throw new Error('Expected Safari application state timed out');
        };
        const request=async(path,auth=false)=>fetch(path,{headers:auth?{Authorization:authorization}:{}});
        if(!/iPhone/.test(navigator.userAgent))throw new Error('Safari is not running on iPhone');
        if((await request('/api/family')).status!==401)throw new Error('Anonymous access was not rejected');
        const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;
        const painter=canvas.getContext('2d');painter.fillStyle='#295272';painter.fillRect(0,0,96,64);
        const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        const file=new File([photo],'simulator-photo.png',{type:'image/png'});
        const transfer=new DataTransfer();transfer.items.add(file);
        const input=document.querySelector('#photos');
        input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
        await wait(()=>document.querySelectorAll('#files li').length===1);
        document.querySelector('.file-context input').value='Summer 2015';
        document.querySelector('.file-context input').dispatchEvent(new Event('input',{bubbles:true}));
        document.querySelector('#es').click();
        if(document.querySelector('.file-context input').value!=='Summer 2015')throw new Error('Spanish toggle lost context');
        document.querySelector('#en').click();
        await wait(()=>!document.querySelector('#submit').disabled);
        document.querySelector('#submit').click();
        await wait(()=>!document.querySelector('#thankYou').hidden);
        const response=await request('/api/family',true);
        if(response.status!==200)throw new Error('Family authentication failed');
        const archive=await response.json();
        const saved=archive.submissions.flatMap(record=>record.files).find(item=>item.name===file.name);
        if(!saved||saved.context.approximate_date!=='Summer 2015')throw new Error('Uploaded metadata was not preserved');
        const original=await request('/api/family/media/'+encodeURIComponent(saved.id)+'?download=1',true);
        if(!original.ok)throw new Error('Original could not be downloaded');
        const expected=new Uint8Array(await file.arrayBuffer()),actual=new Uint8Array(await original.arrayBuffer());
        if(expected.length!==actual.length||!expected.every((byte,index)=>byte===actual[index]))throw new Error('Original bytes differ');
        done({ok:true});
      })().catch(error=>done({error:String(error.message)}));
    `
  });
  assert.ok(tested?.ok,tested?.error);
  console.log('PASS: Safari on the '+phone.name+' Simulator submitted a photo, preserved bilingual context, enforced family sign-in and downloaded the unchanged original.');
}finally{
  if(session)await command(session,'DELETE').catch(()=>{});
  driver?.kill('SIGTERM');
  await portal.stop();
}
