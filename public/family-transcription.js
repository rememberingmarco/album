import {AUDIO_RATE,AUDIO_SECONDS,addAudioBuffer,monoWav} from './audio-chunks.js';

const endpoint='/api/family/transcript';
let running=false;
const attempted=new Set();

async function transcribeFile(item){
  const {Input,UrlSource,ALL_FORMATS,AudioBufferSink}=await import('/vendor/transcription/mediabunny.mjs');
  const original=new URL('/api/family/media/'+encodeURIComponent(item.id),location.origin);
  const input=new Input({formats:ALL_FORMATS,source:new UrlSource(original)});
  const api=endpoint+'?file='+encodeURIComponent(item.id);
  try{
    if(['video/mp4','video/quicktime'].includes(item.mime)){
      try{
        const metadata=await input.getMetadataTags();
        const date=metadata.raw?.['com.apple.quicktime.creationdate'];
        if(typeof date==='string')await fetch('/api/family/video-capture-evidence?file='+encodeURIComponent(item.id),{
          method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({date})
        });
      }catch{/* Ignore absent or unreadable QuickTime capture metadata. */}
    }
    const track=await input.getPrimaryAudioTrack();
    if(!track)return (await fetch(api+'&action=no-audio',{method:'POST'})).ok;
    if(!await track.canDecode())return false;
    const start=Math.max(0,await track.getFirstTimestamp());
    const end=await track.computeDuration();
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return false;
    const total=Math.ceil((end-start)/AUDIO_SECONDS);
    const sink=new AudioBufferSink(track);
    for(let part=item.next;part<total;part++){
      if(document.visibilityState!=='visible')return false;
      const from=start+part*AUDIO_SECONDS,to=Math.min(end,from+AUDIO_SECONDS);
      const samples=new Float32Array(Math.min(AUDIO_RATE*AUDIO_SECONDS,Math.max(1,Math.ceil((to-from)*AUDIO_RATE))));
      for await(const {buffer,timestamp} of sink.buffers(Math.max(start,from-1),to)){
        addAudioBuffer(samples,from,buffer,timestamp);
      }
      const response=await fetch(api+'&action=chunk&part='+part,{method:'PUT',headers:{'Content-Type':'audio/wav'},body:monoWav(samples)});
      if(response.status===429||response.status===503)return 'deferred';
      if(!response.ok)return false;
    }
    return (await fetch(api+'&action=finish&parts='+total,{method:'POST'})).ok;
  }finally{input.dispose();}
}

async function scan(){
  let cursor='';
  while(document.visibilityState==='visible'){
    const response=await fetch(endpoint+'?after='+encodeURIComponent(cursor));
    if(!response.ok)return;
    const {files}=await response.json();
    if(!files.length)return;
    for(const item of files){
      cursor=item.id;
      if(document.visibilityState!=='visible')return;
      if(attempted.has(item.id))continue;
      try{
        const result=await transcribeFile(item);
        if(result==='deferred')return;
        if(!result)attempted.add(item.id);
      }catch{attempted.add(item.id);}
    }
  }
}

export async function scanArchiveTranscripts(){
  if(running||document.visibilityState!=='visible')return;
  running=true;
  try{
    if(navigator.locks)await navigator.locks.request('marco-private-transcription',{ifAvailable:true},lock=>lock?scan():undefined);
    else await scan();
  }catch{/* Playback and originals remain available when transcription is deferred. */}
  finally{running=false;}
}
