export const AUDIO_RATE=16000;
export const AUDIO_SECONDS=20;
export const MAX_AUDIO_CHUNK=44+AUDIO_RATE*AUDIO_SECONDS*2;

export function monoWav(samples){
  const buffer=new ArrayBuffer(44+samples.length*2);
  const view=new DataView(buffer);
  const tag=(offset,text)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));};
  tag(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,AUDIO_RATE,true);view.setUint32(28,AUDIO_RATE*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);tag(36,'data');
  view.setUint32(40,samples.length*2,true);
  for(let n=0;n<samples.length;n++)view.setInt16(44+n*2,Math.round(Math.max(-1,Math.min(1,samples[n]))*32767),true);
  return new Uint8Array(buffer);
}

export function validMonoWav(bytes){
  if(bytes.length<=44||bytes.length>MAX_AUDIO_CHUNK||bytes.length%2)return false;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  return view.getUint32(0)===0x52494646&&view.getUint32(8)===0x57415645&&
    view.getUint32(12)===0x666d7420&&view.getUint32(16,true)===16&&
    view.getUint16(20,true)===1&&view.getUint16(22,true)===1&&
    view.getUint32(24,true)===AUDIO_RATE&&view.getUint16(34,true)===16&&
    view.getUint32(36)===0x64617461&&view.getUint32(40,true)===bytes.length-44;
}

export function addAudioBuffer(samples,start,buffer,timestamp){
  const begin=Math.max(0,Math.ceil((timestamp-start)*AUDIO_RATE));
  const end=Math.min(samples.length,Math.ceil((timestamp+buffer.duration-start)*AUDIO_RATE));
  const channels=Array.from({length:buffer.numberOfChannels},(_,ch)=>buffer.getChannelData(ch));
  for(let at=begin;at<end;at++){
    const position=(start+at/AUDIO_RATE-timestamp)*buffer.sampleRate;
    const base=Math.max(0,Math.floor(position)),next=Math.min(buffer.length-1,base+1);
    const weight=Math.max(0,position-base);
    let sum=0;
    for(const channel of channels)sum+=(channel[base]??0)*(1-weight)+(channel[next]??0)*weight;
    samples[at]=sum/channels.length;
  }
}
