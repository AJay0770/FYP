const { getPublicUrl } = require('./s3');

/**
 * Shared checks for browser uploads (presigned PUTs) and for the URLs that are
 * later saved against site updates, media assets and chat messages.
 *
 * Why the Content-Type must match the extension: the type is signed into the
 * presigned URL and storage serves the object back with it. "photo.jpg"
 * uploaded as text/html would be served as a web page from the storage origin
 * - a stored-XSS vector. So each extension maps to the only types it may claim.
 *
 * Why saved URLs must point at our own bucket: the browser renders them as
 * <img src>/<video src>/<a href>. Accepting any string would let a caller store
 * "javascript:..." links or hotlink arbitrary third-party content into a project.
 */
const EXT_MIME = {
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  png: ['image/png'],
  gif: ['image/gif'],
  webp: ['image/webp'],
  mp4: ['video/mp4'],
  mov: ['video/quicktime'],
  pdf: ['application/pdf'],
  doc: ['application/msword'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xls: ['application/vnd.ms-excel'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  txt: ['text/plain'],
};
const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
const VIDEO_EXTS = ['mp4', 'mov'];
const FILE_NAME_MAX = 100;

const extOf = (name) => {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
};

/**
 * Validates a presign request. Returns { error } or { fileName, contentType }
 * where fileName is safe to embed in a storage key.
 */
function checkPresign(body, { allowed, maxBytes, maxLabel }) {
  const { fileName, contentType, fileSize } = body || {};
  if (typeof fileName !== 'string' || !fileName.trim() || typeof contentType !== 'string' || !contentType.trim()) {
    return { error: 'fileName and contentType are required' };
  }
  const ext = extOf(fileName);
  if (!ext || !allowed.includes(ext)) {
    return { error: `Unsupported file type: .${ext || 'unknown'}` };
  }
  // Ignore parameters such as "; charset=utf-8" when comparing.
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (!(EXT_MIME[ext] || []).includes(type)) {
    return { error: `contentType ${type} does not match a .${ext} file` };
  }
  // A size is required so the limit can't be skipped by leaving it out.
  // (A presigned PUT can't enforce the size by itself; the browser reports it.)
  const size = Number(fileSize);
  if (fileSize === undefined || fileSize === null || typeof fileSize === 'boolean' || !Number.isFinite(size) || size <= 0) {
    return { error: 'fileSize (in bytes) is required and must be greater than 0' };
  }
  if (size > maxBytes) {
    return { error: `File exceeds maximum size of ${maxLabel}` };
  }
  // Keep only the base name, in a conservative character set: no path
  // separators, no control characters, nothing that needs escaping in a URL.
  const base = fileName.split(/[\\/]/).pop();
  const stem = base.slice(0, base.length - ext.length - 1).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, FILE_NAME_MAX) || 'file';
  return { fileName: `${stem}.${ext}`, contentType: type };
}

// Everything getPublicUrl() can produce starts with this.
const storagePrefix = () => getPublicUrl('');

/** True when `url` is an object in our own bucket, as returned by a presign. */
function isStoredObjectUrl(url) {
  if (typeof url !== 'string' || url.length > 1000) return false;
  const prefix = storagePrefix();
  if (!prefix || !url.startsWith(prefix) || url.length === prefix.length) return false;
  // No traversal or query tricks in the key part.
  const key = url.slice(prefix.length);
  return !/[\s?#]|\.\.|\/\//.test(key);
}

/** IMAGE, VIDEO or null, judged by the URL's extension. */
function mediaKindOf(url) {
  const ext = extOf(String(url).split('?')[0]);
  if (IMAGE_EXTS.includes(ext)) return 'IMAGE';
  if (VIDEO_EXTS.includes(ext)) return 'VIDEO';
  return null;
}

module.exports = { checkPresign, isStoredObjectUrl, mediaKindOf, IMAGE_EXTS, VIDEO_EXTS };
