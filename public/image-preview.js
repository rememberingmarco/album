import {MAX_PHOTO_DETAIL_BYTES, MAX_PREVIEW_BYTES, MAX_VIDEO_THUMBNAIL_BYTES, PHOTO_DETAIL_EDGES} from './photo-preview-policy.js';

const THUMBNAIL_EDGE = 480;

export async function decodeImageElement(image){
  let timer;
  try{
    return await Promise.race([image.decode(),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Photo decoding timed out')),12000);
    })]);
  }finally{clearTimeout(timer);}
}

export async function decode(blob, decoderPath = '/vendor/heic-to.js') {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await decodeImageElement(image);
    return {image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url)};
  } catch (error) {
    URL.revokeObjectURL(url);
    if (!(['image/heic', 'image/heif'].includes(blob.type) || /\.hei[cf]$/i.test(blob.name||''))) throw error;
    const {heicTo} = await import(decoderPath);
    const image = await heicTo({blob, type: 'bitmap'});
    return {image, width: image.width, height: image.height, converted: true, release: () => image.close()};
  }
}

export function encodePreview(blob, compact = false, decoderPath = '/vendor/heic-to.js') {
  return encodeJpeg(blob,decoderPath,compact?[THUMBNAIL_EDGE,320,240]:[2048,1536,1024],
    compact?0.78:0.86,compact?MAX_VIDEO_THUMBNAIL_BYTES:MAX_PREVIEW_BYTES);
}

export function encodePhotoDetail(blob, decoderPath = '/vendor/heic-to.js') {
  return encodeJpeg(blob,decoderPath,PHOTO_DETAIL_EDGES,0.92,MAX_PHOTO_DETAIL_BYTES);
}

async function encodeJpeg(blob,decoderPath,edges,quality,maxBytes) {
  const {image, width, height, release} = await decode(blob, decoderPath);
  const canvas = document.createElement('canvas');
  try {
    const context = canvas.getContext('2d', {alpha: false});
    for (const edge of edges) {
      const scale = Math.min(1, edge / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const preview = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (preview?.size && preview.size <= maxBytes) return preview;
    }
    throw Error('Unable to encode a compatible preview');
  } finally {
    canvas.width = canvas.height = 1;
    release();
  }
}

