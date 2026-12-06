export const MAX_VIDEO_THUMBNAIL_BYTES = 256 * 1024;
export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
export const ORIGINAL_AI_BYTES = 8 * 1024 * 1024;
export const DIRECT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function needsCompatiblePreview({ mime, size }) {
  return mime.startsWith('image/') && size > 0 &&
    (!DIRECT_IMAGE_TYPES.includes(mime) || size > ORIGINAL_AI_BYTES);
}

export function photoUrl(id) {
  return '/api/family/media/' + encodeURIComponent(id) + '?preview=1';
}
