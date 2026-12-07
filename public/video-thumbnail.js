import {MAX_VIDEO_THUMBNAIL_BYTES} from './photo-preview-policy.js';

const THUMBNAIL_EDGE = 480;

export async function videoThumbnail(source) {
  if (typeof source === 'string') return frameAt(source);
  const url = URL.createObjectURL(source);
  try { return await frameAt(url); }
  finally { URL.revokeObjectURL(url); }
}

async function frameAt(url) {
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  function waitForFrame() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 15000);
      function finish(ok) {
        clearTimeout(timer);
        video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
        if (ok) resolve();
        else reject(Error('Could not read a video frame'));
      }
      function ready() {
        if (!video.seeking && video.readyState >= 2 && video.videoWidth) finish(true);
      }
      video.onloadedmetadata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.min(1, video.duration / 3);
        }
      };
      video.onseeked = video.onloadeddata = ready;
      video.onerror = () => finish(false);
      video.src = url;
    });
  }

  try {
    await waitForFrame();
    const scale = Math.min(1, THUMBNAIL_EDGE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext('2d', {alpha: false}).drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!image?.size || image.size > MAX_VIDEO_THUMBNAIL_BYTES) throw Error('Could not save a video frame');
    return image;
  } finally {
    video.removeAttribute('src');
    video.load();
    canvas.width = canvas.height = 1;
  }
}

