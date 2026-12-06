import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token);
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/@cf/openai/whisper-large-v3-turbo';
const folder=mkdtempSync(join(tmpdir(),'marco-speech-'));
try{
  for(const [language,line,expected] of [
    ['en-us','Our family remembers the music and the long summer afternoons.',/family|music/i],
    ['es','Toda la familia recuerda la música y las tardes del verano.',/familia|música|verano/i]
  ]){
    const audio=join(folder,'speech.wav');
    execFileSync('espeak-ng',['-v',language,'-s','145','-w',audio,line]);
    const response=await fetch(endpoint,{
      method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({audio:readFileSync(audio).toString('base64'),task:'transcribe',vad_filter:true,condition_on_previous_text:false})
    });
    const data=await response.json();
    assert.ok(response.ok&&data.success===true,'Synthetic speech inference failed with HTTP '+response.status+'; codes '+(data.errors||[]).map(row=>row.code).join(','));
    const detected=data.result?.text||'';
    assert.ok(expected.test(detected),'Synthetic speech keywords were not transcribed for '+language);
    const neurons=data.result?.usage?.neurons;
    console.log('Synthetic speech verified for '+language+'; usage receipt: '+(Number.isFinite(neurons)?neurons:'unreported'));
  }
}finally{rmSync(folder,{recursive:true,force:true});}
