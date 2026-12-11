import {encodePhotoDetail,encodePreview} from './image-preview.js';

const videoLimit=32*1024*1024;
export function displayKind(file){
  if(file.type.startsWith('image/'))return 'image';
  if(file.type.startsWith('video/'))return 'video';
  if(file.type.startsWith('audio/'))return '';
  if(/\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i.test(file.name))return 'image';
  if(/\.(mp4|mov|webm|m4v|mpg|avi|3gp)$/i.test(file.name))return 'video';
  return '';
}

export async function voiceNoteUploadType(file){
  if(file.type.startsWith('audio/'))return file.type;
  const kind=displayKind(file);
  if(!kind&&/\.(m4a|caf|opus|ogg|wav|mp3|aac|flac)$/i.test(file.name))return '';
  if(kind!=='video')throw Error('voiceNoteNeedsAudio');
  const webm=file.type==='video/webm'||/\.webm$/i.test(file.name);
  const mp4=['video/mp4','video/quicktime'].includes(file.type)||/\.(mp4|m4a|m4v|mov)$/i.test(file.name);
  if(!webm&&!mp4)throw Error('voiceNoteNeedsAudio');
  const {Input,BlobSource,ALL_FORMATS}=await import('/display-video-codecs.mjs');
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  try{
    if(await input.getPrimaryVideoTrack()||!await input.getPrimaryAudioTrack())throw Error('voiceNoteNeedsAudio');
    return webm?'audio/webm':'audio/mp4';
  }catch{throw Error('voiceNoteNeedsAudio');}
  finally{input.dispose();}
}

async function videoRendition(file, size = file.size){
  const {Input,BlobSource,UrlSource,ALL_FORMATS,Output,Mp4OutputFormat,BufferTarget,Conversion}=await import('/display-video-codecs.mjs');
  const input=new Input({source:typeof file==='string'?new UrlSource(file):new BlobSource(file),formats:ALL_FORMATS});
  try{
    const duration=await input.computeDuration();
    if(!Number.isFinite(duration)||duration<=0)throw Error('Invalid video duration');
    async function convert(compress){
      const target=new BufferTarget();
      const output=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target});
      const maxBitrate=Math.floor(0.75*videoLimit*8/duration-96000);
      if(compress&&maxBitrate<64000)throw Error('Display copy exceeds the available size');
      const conversion=await Conversion.init({input,output,tracks:'primary',tags:{},showWarnings:false,
        video:compress?{codec:'avc',width:720,bitrate:Math.min(2000000,maxBitrate)}:{codec:'avc'},
        audio:compress?{codec:'aac',bitrate:96000}:{codec:'aac'}});
      const video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack();
      if(!video||!conversion.isValid||!conversion.utilizedTracks.includes(video)||
         (audio&&!conversion.utilizedTracks.includes(audio)))throw Error('Video conversion unavailable');
      await conversion.execute();
      return target.buffer?.byteLength<=videoLimit?new Blob([target.buffer],{type:'video/mp4'}):null;
    }
    const blob=(size<videoLimit?await convert(false):null)||await convert(true);
    if(!blob?.size)throw Error('Display copy exceeds the available size');
    return blob;
  }finally{input.dispose();}
}

export async function makeRendition(file,kind=displayKind(file)){
  if(kind==='image')return encodePreview(file,true,'/display-image-decoder.js');
  if(kind==='video')return videoRendition(file);
  return null;
}

export const retryVideoRendition=(url,size)=>videoRendition(new URL(url,location.origin).href,size);

export async function savePhotoDetail(file,url,headers={},signal){
  const detail=await encodePhotoDetail(file,'/display-image-decoder.js');
  const response=await fetch(url+'&view=detail',{
    method:'PUT',headers:{...headers,'Content-Type':detail.type},body:detail,signal
  });
  if(!response.ok)throw Error('Larger photo unavailable');
}
