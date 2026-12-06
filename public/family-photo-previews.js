import {MAX_PREVIEW_BYTES, photoUrl} from './photo-preview-policy.js';

const service = '/api/family/photo-preview';
let backfillRunning = false;
const preparing = new Map();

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

export function previewImage(image, id, {onlyPrepared = false} = {}) {
  image.dataset.previewFile = id;
  image.src = photoUrl(id) + (onlyPrepared ? '&only=1' : '');
}

if (typeof document !== 'undefined') document.addEventListener('photo-preview-ready', ({detail: id}) => {
  for (const image of document.querySelectorAll('img[data-preview-file]')) {
    if (image.dataset.previewFile === id) {
      image.hidden = false;
      image.src = photoUrl(id) + '&ready=1';
    }
  }
});

// Run once per visible archive visit. One image at a time avoids competing with
// uploads or exhausting device memory. Paging advances even if a file cannot decode.
export async function prepareArchivePreviews() {
  if (backfillRunning || document.visibilityState !== 'visible') return;
  backfillRunning = true;
  try {
    let cursor = '';
    while (document.visibilityState === 'visible') {
      const response = await fetch(service + '?after=' + encodeURIComponent(cursor));
      if (!response.ok) return;
      const {files} = await response.json();
      if (!files.length) return;
      for (const file of files) {
        if (document.visibilityState !== 'visible') return;
        try { await prepare(file); } catch { /* Keep the original available and try on a future visit. */ }
        cursor = file.id;
      }
    }
  } catch { /* Preview preparation must never interrupt archive use. */ }
  finally { backfillRunning = false; }
}
