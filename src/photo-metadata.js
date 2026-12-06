import {createReader} from 'exifreader/core';
import {avif,heic,png,webp} from 'exifreader/formats';
import {DateTimeOriginal} from 'exifreader/tags/exif';
import {cameraDate,validCameraStamp} from './camera-date.js';

const metadataReader=createReader({formats:[avif,heic,png,webp],tags:[DateTimeOriginal]});

export async function originalPhotoEvidence(bytes,mime){
  if(mime==='image/jpeg')return cameraDate(bytes);
  try{
    const header=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
    const tags=await metadataReader.load(header);
    return validCameraStamp(tags.exif?.DateTimeOriginal?.description);
  }catch{return '';}
}

export function quickTimeCaptureEvidence(raw){
  if(typeof raw!=='string'||!Number.isFinite(Date.parse(raw)))return '';
  const match=raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/);
  return match?validCameraStamp(match[1]+':'+match[2]+':'+match[3]+' '+match[4]):'';
}
