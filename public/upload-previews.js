import {encodePreview} from './image-preview.js';
import {videoThumbnail} from './video-thumbnail.js';

export function selectedFilePreviews() {
  const entries = new Map();
  const queue = new Map();
  let working = 0;
  const observer = new IntersectionObserver(items => {
    for (const item of items) {
      if (!item.isIntersecting) continue;
      observer.unobserve(item.target);
      const preview = queue.get(item.target);
      queue.delete(item.target);
      if (preview && item.target.isConnected) load(preview.image, preview.entry);
    }
  }, {rootMargin:'200px'});

  function pump() {
    for (const entry of entries.values()) {
      if (working >= 2) return;
      if (!entry.start) continue;
      working++;
      const start = entry.start;
      entry.start = null;
      start().finally(() => { working--; pump(); });
    }
  }

  function load(image, entry) {
    if (!entry.promise) {
      entry.promise = new Promise(resolve => {
        entry.start = async () => {
          try {
            const blob = entry.kind === 'image'
              ? await encodePreview(entry.file, true, '/display-image-decoder.js')
              : await videoThumbnail(entry.file);
            if (entries.get(entry.file) === entry) entry.url = URL.createObjectURL(blob);
          } catch { /* The file remains available to share without a local preview. */ }
          resolve(entry.url);
        };
      });
      pump();
    }
    entry.promise.then(url => {
      if (!url || !image.isConnected || entries.get(entry.file) !== entry) return;
      image.onload = () => { image.hidden = false; };
      image.src = url;
    });
  }

  return {
    reset(files) {
      observer.disconnect();
      queue.clear();
      const selected = new Set(files);
      for (const [file, entry] of entries) {
        if (selected.has(file)) continue;
        if (entry.url) URL.revokeObjectURL(entry.url);
        entries.delete(file);
      }
    },
    watch(image, file, kind) {
      let entry = entries.get(file);
      if (!entry) {
        entry = {file, kind};
        entries.set(file, entry);
      }
      // Observe the visible wrapper while the image itself is hidden.
      queue.set(image.parentElement, {image, entry});
      observer.observe(image.parentElement);
    }
  };
}
