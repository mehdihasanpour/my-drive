// Full screen photo viewer: swipe, arrow buttons or arrow keys move between photos.
// The page is right-to-left, so the next photo is on the left.
import { $ } from './ui.js';

const KEEP = 5; // photos kept in memory
let state = null;

export function openGallery({ ids, id, vault, save }) {
  state = { ids, at: ids.indexOf(id), vault, save, cache: new Map(), token: 0 };
  $('preview').showModal();
  show();
}

function load(id) {
  const { cache, vault } = state;
  if (!cache.has(id)) {
    const bytes = vault.readFile(id);
    bytes.catch(() => cache.delete(id)); // try again next time
    cache.set(id, bytes);
    if (cache.size > KEEP) cache.delete(cache.keys().next().value);
  }
  return cache.get(id);
}

function setImage(bytes, type) {
  const img = $('previewImage');
  if (img.src) URL.revokeObjectURL(img.src);
  if (bytes) img.src = URL.createObjectURL(new Blob([bytes], { type }));
  else img.removeAttribute('src');
}

async function show() {
  const current = state;
  const token = ++current.token;
  const id = current.ids[current.at];
  const item = current.vault.index.items[id];
  $('previewName').textContent = item.name;
  $('previewCount').textContent = `${(current.at + 1).toLocaleString('fa-IR')} از ${current.ids.length.toLocaleString('fa-IR')}`;
  $('previewNext').disabled = current.at === current.ids.length - 1;
  $('previewPrev').disabled = current.at === 0;
  $('previewSave').disabled = true;
  $('previewStatus').textContent = 'در حال دریافت…';
  setImage(null);
  try {
    const bytes = await load(id);
    if (state !== current || token !== current.token) return; // moved on meanwhile
    setImage(bytes, item.mime);
    $('previewStatus').textContent = '';
    $('previewSave').disabled = false;
    $('previewSave').onclick = () => current.save(item.name, item.mime, bytes);
    const next = current.ids[current.at + 1];
    if (next) load(next).catch(() => {});
  } catch (e) {
    if (state === current && token === current.token) $('previewStatus').textContent = e.message;
  }
}

function step(by) {
  if (!state || !state.ids[state.at + by]) return;
  state.at += by;
  show();
}

$('previewNext').onclick = () => step(1);
$('previewPrev').onclick = () => step(-1);
$('previewClose').onclick = () => $('preview').close();
$('preview').onkeydown = (e) => {
  if (e.key === 'ArrowLeft') step(1);
  if (e.key === 'ArrowRight') step(-1);
};
$('preview').onclose = () => {
  state = null;
  setImage(null);
  $('previewSave').onclick = null;
};

let start = null;
const stage = $('stage');
stage.onpointerdown = (e) => { start = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; };
stage.onpointercancel = () => { start = null; };
stage.onpointerup = (e) => {
  if (!start || !e.isPrimary) return;
  const dx = e.clientX - start.x, dy = e.clientY - start.y;
  start = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) step(dx > 0 ? 1 : -1);
};
