// Small previews: made on upload, downloaded when visible, kept on the device.
const CACHE = 'ganje-thumbs';
const SIDE = 240;
const urls = new Map();

// Returns JPEG bytes, or null when the browser cannot read this image type.
export async function makeThumb(file) {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.72));
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

// At most 3 previews download at the same time.
let active = 0;
const waiting = [];
async function limited(task) {
  if (active >= 3) await new Promise((r) => waiting.push(r));
  else active++;
  try { return await task(); } finally { waiting.length ? waiting.shift()() : active--; }
}

export async function thumbUrl(vault, id) {
  const { fileId } = vault.index.items[id].thumb;
  if (urls.has(fileId)) return urls.get(fileId);
  const key = `https://thumb.invalid/${fileId}`;
  const cache = await globalThis.caches?.open(CACHE).catch(() => null);
  let blob = await (await cache?.match(key))?.blob();
  if (!blob) {
    blob = new Blob([await limited(() => vault.readThumb(id))], { type: 'image/jpeg' });
    await cache?.put(key, new Response(blob)).catch(() => {});
  }
  const url = URL.createObjectURL(blob);
  urls.set(fileId, url);
  return url;
}

export async function clearThumbs() {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  await globalThis.caches?.delete(CACHE);
}
