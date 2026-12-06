import {MAX_PREVIEW_BYTES, photoUrl} from './photo-preview-policy.js';

const service = '/api/family/photo-preview';
let backfillRunning = false;
const preparing = new Map();
const thumbnailAttempts = new Set();
const THUMBNAIL_EDGE = 480;
const MAX_BUFFERED_VIDEO = 64 * 1024 * 1024;

async function decode(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url)};
  } catch (error) {
    URL.revokeObjectURL(url);
    if (!['image/heic', 'image/heif'].includes(blob.type)) throw error;
    const {heicTo} = await import('/vendor/heic-to.js');
    const image = await heicTo({blob, type: 'bitmap'});
    return {image, width: image.width, height: image.height, release: () => image.close()};
  }
}

export async function encodePreview(blob) {
  const {image, width, height, release} = await decode(blob);
  const canvas = document.createElement('canvas');
  try {
    const context = canvas.getContext('2d', {alpha: false});
    for (const edge of [2048, 1536, 1024]) {
      const scale = Math.min(1, edge / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const preview = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      if (preview?.size && preview.size <= MAX_PREVIEW_BYTES) return preview;
    }
    throw Error('Unable to encode a compatible preview');
  } finally {
    canvas.width = canvas.height = 1;
    release();
  }
}

function prepare(item) {
  if (preparing.has(item.id)) return preparing.get(item.id);
  const result = (async () => {
    const original = await fetch('/api/family/media/' + encodeURIComponent(item.id));
    if (!original.ok) return;
    const image = await encodePreview(await original.blob());
    const saved = await fetch(service + '?file=' + encodeURIComponent(item.id), {
      method: 'PUT', headers: {'Content-Type': 'image/jpeg'}, body: image
    });
    if (saved.ok) document.dispatchEvent(new CustomEvent('photo-preview-ready', {detail: item.id}));
  })().finally(() => preparing.delete(item.id));
  preparing.set(item.id, result);
  return result;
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
    if (!image?.size) throw Error('Could not save a video frame');
    return image;
  } finally {
    video.removeAttribute('src');
    video.load();
    canvas.width = canvas.height = 1;
  }
}

async function prepareVideo(file) {
  if (thumbnailAttempts.has(file.id)) return;
  thumbnailAttempts.add(file.id);
  const url = '/api/family/media/' + encodeURIComponent(file.id);
  let image;
  try {
    image = await frameAt(url);
  } catch (error) {
    // Some embedded browsers need the same signed-in fetch as the inline player.
    if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > MAX_BUFFERED_VIDEO) throw error;
    const original = await fetch(url, {signal: AbortSignal.timeout(30000)});
    if (!original.ok) return;
    const blob = await original.blob();
    if (blob.size !== file.size) return;
    const local = URL.createObjectURL(blob);
    try { image = await frameAt(local); }
    finally { URL.revokeObjectURL(local); }
  }
  const saved = await fetch(service + '?kind=video&file=' + encodeURIComponent(file.id), {
    method: 'PUT', headers: {'Content-Type': 'image/jpeg'}, body: image
  });
  if (saved.ok) document.dispatchEvent(new CustomEvent('photo-preview-ready', {detail: file.id}));
}

export function previewImage(image, id, {onlyPrepared = false} = {}) {
  image.dataset.previewFile = id;
  if (onlyPrepared) image.dataset.onlyPrepared = '1';
  image.src = photoUrl(id) + (onlyPrepared ? '&only=1' : '');
}

if (typeof document !== 'undefined') document.addEventListener('photo-preview-ready', ({detail: id}) => {
  for (const image of document.querySelectorAll('img[data-preview-file]')) {
    if (image.dataset.previewFile === id) {
      image.hidden = false;
      image.src = photoUrl(id) + (image.dataset.onlyPrepared ? '&only=1' : '') + '&ready=1';
    }
  }
});

// Run once per visible archive visit. One image at a time avoids competing with
// uploads or exhausting device memory. Paging advances even if a file cannot decode.
export async function prepareArchivePreviews() {
  if (backfillRunning || document.visibilityState !== 'visible') return;
  backfillRunning = true;
  try {
    for (const [kind, create] of [['video', prepareVideo], ['photo', prepare]]) {
      let cursor = '';
      while (document.visibilityState === 'visible') {
        const response = await fetch(service + '?kind=' + kind + '&after=' + encodeURIComponent(cursor));
        if (!response.ok) break;
        const {files} = await response.json();
        if (!files.length) break;
        for (const file of files) {
          if (document.visibilityState !== 'visible') return;
          try { await create(file); } catch { /* A later visit may use a browser that can decode it. */ }
          cursor = file.id;
        }
      }
    }
  } catch { /* Preview preparation must never interrupt archive use. */ }
  finally { backfillRunning = false; }
}
