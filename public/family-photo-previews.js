import {decode, decodeImageElement, encodePreview} from './image-preview.js';
export {encodePreview} from './image-preview.js';
import {MAX_VIDEO_THUMBNAIL_BYTES, needsCompatiblePreview, photoUrl} from './photo-preview-policy.js';

const service = '/api/family/photo-preview';
let backfillRunning = false;
const preparing = new Map();
const thumbnailAttempts = new Set();
const THUMBNAIL_EDGE = 480;
const MAX_BUFFERED_VIDEO = 64 * 1024 * 1024;

function putPhotoPreview(id, image, compact, {repair = false, signal} = {}) {
  return fetch(service + '?file=' + encodeURIComponent(id) +
    (compact ? '&kind=thumbnail' : '') + (repair ? '&repair=1' : ''), {
    method: 'PUT', headers: {'Content-Type': 'image/jpeg'}, body: image, signal
  });
}

// The editor already has the encoded pixels. Prepare from that exact file
// rather than fetching its full-size copy over the network after navigation.
export async function prepareEditedPhotoPreview(blob) {
  const compact = !needsCompatiblePreview({mime: blob.type, size: blob.size});
  const image = await encodePreview(blob, compact);
  return async (id, publicCopy = false) => {
    async function persist(write) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await write(AbortSignal.timeout(4000));
          if (response.ok || (response.status < 500 && response.status !== 429)) return;
        } catch { /* A temporary connection failure can be retried. */ }
      }
    }
    const writes = [persist(signal => putPhotoPreview(id, image, compact, {signal}))];
    if (publicCopy) writes.push(persist(signal => fetch('/api/family/public-rendition?file=' + encodeURIComponent(id), {
      method:'PUT', headers:{'Content-Type':'image/jpeg'}, body:image, signal
    })));
    await Promise.all(writes);
  };
}

const originalUrl = id => '/api/family/media/' + encodeURIComponent(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function readImage(url, timeout = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {credentials: 'same-origin', signal: controller.signal});
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
      await response.body?.cancel();
      throw Object.assign(Error('Photograph unavailable'), {status: response.status});
    }
    return await response.blob();
  } finally {
    clearTimeout(timer);
  }
}

// Editing accepts only the exact stored version. If the original HEIC/HEIF
// needs a decoder, wrap its native pixels in a lossless, same-size PNG.
export async function originalPhotoForEditing(id) {
  const original = await readImage(originalUrl(id), 60000);
  const {image, width, height, converted, release} = await decode(original);
  try {
    if (!width || !height) throw Error('Original dimensions unavailable');
    if (!converted) return {file: original, width, height};
    const canvas = document.createElement('canvas');
    try {
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(image, 0, 0, width, height);
      const file = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!file) throw Error('Full-resolution conversion unavailable');
      return {file, width, height};
    } finally {
      canvas.width = canvas.height = 1;
    }
  } finally {
    release();
  }
}

function prepare(id, repair = false) {
  if (preparing.has(id)) return preparing.get(id);
  const result = (async () => {
    const original = await readImage(originalUrl(id));
    const compact = !needsCompatiblePreview({mime: original.type, size: original.size});
    const image = await encodePreview(original, compact);
    // A storage failure must never hide the preview already decoded on this device.
    const saved = putPhotoPreview(id, image, compact, {repair}).catch(() => {});
    if (!compact && !repair) await saved;
    return image;
  })().finally(() => preparing.delete(id));
  preparing.set(id, result);
  return result;
}

const verifiedOriginals = new WeakSet();

export async function fullPhoto(id, {originalFirst = false, timeout} = {}) {
  const original = originalUrl(id);
  const paths = originalFirst ? [original, photoUrl(id)] : [photoUrl(id), original];
  let undecoded;
  for (const url of paths) {
    try {
      const blob = await readImage(url, timeout);
      undecoded = blob;
      const local = URL.createObjectURL(blob);
      try {
        const probe = new Image();
        probe.src = local;
        await decodeImageElement(probe);
        if (url === original) verifiedOriginals.add(blob);
        return blob;
      } finally { URL.revokeObjectURL(local); }
    } catch (error) {
      if (error.status === 401 || error.status === 403) throw error;
    }
  }
  if (undecoded) return encodePreview(undecoded);
  throw Error('Photograph unavailable');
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

// Load previews through the signed-in page. Native lazy images on some mobile
// browsers can stall while hidden or fail to reuse the page's credentials.
const previewJobs = new WeakMap();
const waiting = new Map();
const recentImages = new Map();
const displayedImages = new Map();
const cachedImages = new Map();
const CACHE_BYTES = 8 * 1024 * 1024;
let cacheSize = 0;
let inFlight = 0;
let fullInFlight = 0;

export function foregroundPhotoRequestsPending() {
  return Boolean(inFlight || fullInFlight);
}

let previewFrame;
function schedulePreviews(){
  if(previewFrame!==undefined)return;
  previewFrame=requestAnimationFrame(()=>{
    previewFrame=undefined;
    pumpPreviews();
  });
}

if (typeof document !== 'undefined') {
  window.addEventListener('scroll',schedulePreviews,{capture:true,passive:true});
  window.addEventListener('resize',schedulePreviews);
  window.visualViewport?.addEventListener('resize',schedulePreviews);
  document.addEventListener('toggle',schedulePreviews,true);
  const observer = new MutationObserver(() => {
    for (const [image, url] of displayedImages) {
      if (!image.isConnected) {
        URL.revokeObjectURL(url);
        displayedImages.delete(image);
      }
    }
    schedulePreviews();
  });
  observer.observe(document.documentElement,{childList:true,subtree:true});
}

function pumpPreviews() {
  if(inFlight>=4)return;
  const viewport=window.visualViewport;
  const top=viewport?.offsetTop||0,bottom=top+(viewport?.height||window.innerHeight);
  const candidates=[];
  for(const [image,job] of waiting){
    if(!image.isConnected||previewJobs.get(image)!==job){
      waiting.delete(image);
      continue;
    }
    const own=image.getBoundingClientRect();
    const bounds=own.height?own:(image.parentElement?.getBoundingClientRect()||own);
    if(!bounds.height||bounds.bottom<top-96||bounds.top>bottom+96)continue;
    const distance=Math.max(0,top-bounds.bottom,bounds.top-bottom);
    candidates.push({job,distance});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  for(const {job} of candidates.slice(0,4-inFlight)){
    waiting.delete(job.image);
    inFlight++;
    void deliverPreview(job).finally(()=>{
      inFlight--;
      schedulePreviews();
    });
  }
}

function storeImage(url, image) {
  if (image.size > CACHE_BYTES || cachedImages.has(url)) return;
  while (cacheSize + image.size > CACHE_BYTES && cachedImages.size) {
    const [oldest, previous] = cachedImages.entries().next().value;
    cachedImages.delete(oldest);
    cacheSize -= previous.size;
  }
  cachedImages.set(url, image);
  cacheSize += image.size;
}

function readPreview(job) {
  const {url, id, thumbnail, full} = job;
  const cached = cachedImages.get(url);
  if (cached) {
    cachedImages.delete(url);
    cachedImages.set(url, cached);
    return cached;
  }
  if (recentImages.has(url)) return recentImages.get(url);
  const task = (async () => {
    if (full) return fullPhoto(id, {originalFirst:true});
    try {
      return await readImage(url);
    } catch (error) {
      if (thumbnail && error.status === 404) return prepare(id, true);
      throw error;
    }
  })().finally(() => recentImages.delete(url));
  recentImages.set(url, task);
  return task;
}

const thumbnailUrl = id => photoUrl(id) + '&only=1&thumbnail=1';

async function displayImage(image, blob, current, resolution) {
  if (!current()) return false;
  const local = URL.createObjectURL(blob);
  const previous = displayedImages.get(image);
  try {
    const decoded = new Image();
    decoded.src = local;
    await decodeImageElement(decoded);
    if (!current()) return false;
    image.loading = 'eager';
    image.src = local;
    if (previous) URL.revokeObjectURL(previous);
    displayedImages.set(image, local);
    image.dataset.photoResolution = resolution;
    image.dataset.originalReady = resolution === 'full' && verifiedOriginals.has(blob) ? '1' : '';
    image.dispatchEvent(new Event('preview-loaded'));
    return true;
  } finally {
    if (displayedImages.get(image) !== local) URL.revokeObjectURL(local);
  }
}

async function deliverPreview(job) {
  const {image, url} = job;
  const current = () => image.isConnected && previewJobs.get(image) === job;
  let decodeFailed = false;
  let upgrading = false;
  let thumbnailPaint;
  let thumbnailShown = false;
  const fallback = job.full && current() ? (async () => {
    try {
      const key = thumbnailUrl(job.id);
      const blob = cachedImages.get(key) || await readImage(key);
      if (upgrading || !current()) return;
      thumbnailPaint = displayImage(image, blob, current, 'thumbnail');
      thumbnailShown = await thumbnailPaint;
      if (thumbnailShown) storeImage(key, blob);
    } catch { /* Full-size delivery is independent of the compact preview. */ }
  })() : null;

  for (let attempt = 0; attempt < 3 && current(); attempt++) {
    try {
      const blob = await (job.thumbnail && decodeFailed ? prepare(job.id, true) : readPreview(job));
      upgrading = true;
      await thumbnailPaint?.catch(() => {});
      try {
        if (await displayImage(image, blob, current, job.full ? 'full' : 'thumbnail')) storeImage(url, blob);
        return;
      } catch (error) {
        decodeFailed = true;
        throw error;
      }
    } catch (error) {
      const invalid = cachedImages.get(url);
      if (invalid) {
        cachedImages.delete(url);
        cacheSize -= invalid.size;
      }
      if ([401, 403, 404].includes(error.status) || attempt === 2) break;
      await pause(300 * (attempt + 1));
    }
  }
  await fallback;
  if (current()) image.dispatchEvent(new Event(thumbnailShown ? 'original-unavailable' : 'preview-unavailable'));
}

export function previewImage(image, id, {onlyPrepared = false, ready = false, thumbnail = false} = {}) {
  image.dataset.previewFile = id;
  image.dataset.onlyPrepared = onlyPrepared ? '1' : '';
  image.dataset.thumbnail = thumbnail ? '1' : '';
  const job = {
    id, image, thumbnail, full: !onlyPrepared && !thumbnail,
    url: (thumbnail ? thumbnailUrl(id) : photoUrl(id) + (onlyPrepared ? '&only=1' : '')) +
      (ready ? '&ready=1' : '')
  };
  previewJobs.set(image, job);
  if (job.full && image.loading !== 'lazy') {
    queueMicrotask(() => {
      if (!image.isConnected || previewJobs.get(image) !== job) return;
      fullInFlight++;
      void deliverPreview(job).finally(() => { fullInFlight--; });
    });
  } else {
    waiting.set(image,job);
    schedulePreviews();
  }
}

if (typeof document !== 'undefined') document.addEventListener('photo-preview-ready', ({detail: id}) => {
  for (const image of document.querySelectorAll('img[data-preview-file]')) {
    if (image.dataset.previewFile === id && image.dataset.onlyPrepared === '1') {
      previewImage(image, id, {onlyPrepared: true, ready: true});
    }
  }
});

// Run once per visible archive visit. One image at a time avoids competing with
// uploads or exhausting device memory. Paging advances even if a file cannot decode.
export async function prepareArchivePreviews(canRun = () => document.visibilityState === 'visible') {
  if (backfillRunning || !canRun()) return;
  backfillRunning = true;
  try {
    for (const [kind, create] of [['photo', file => prepare(file.id)], ['video', prepareVideo]]) {
      let cursor = '';
      while (canRun()) {
        const response = await fetch(service + '?kind=' + kind + '&after=' + encodeURIComponent(cursor));
        if (!response.ok) break;
        const {files} = await response.json();
        if (!files.length) break;
        for (const file of files) {
          if (!canRun()) return;
          try { await create(file); } catch { /* A later visit may use a browser that can decode it. */ }
          cursor = file.id;
        }
      }
    }
  } catch { /* Preview preparation must never interrupt archive use. */ }
  finally { backfillRunning = false; }
}
