import { API_BASE, FILE_BASE } from './config.js';
import { Telegram } from './telegram.js';
import { Vault, MAX_BYTES } from './vault.js';
import { hasConfig, saveConfig, loadConfig, forgetConfig, saveDraft, loadDraft, clearDraft } from './store.js';
import { encodeSetup, drawQr, readQr, scanQr } from './qr.js';
import { makeThumb, thumbUrl, clearThumbs } from './thumbs.js';
import { SORTS, currentSort, setSort } from './sort.js';
import { openGallery } from './gallery.js';
import { $, h, icon, toast, progress, sheet, ask, jumpTo } from './ui.js';

const LOCK_AFTER_MS = 5 * 60 * 1000;
let vault = null;
let folder = null;
let selected = null; // a Set of ids while selecting, otherwise null

for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));

// Runs one action, shows progress, and blocks double taps.
let busy = false;
async function run(label, action) {
  if (busy) return false;
  busy = true;
  document.body.classList.add('busy');
  toast(label, { sticky: true });
  try {
    toast((await action()) || '');
    return true;
  } catch (e) {
    toast(e.message, { error: true });
    return false;
  } finally {
    busy = false;
    progress(null);
    document.body.classList.remove('busy');
  }
}

function show(screen) {
  for (const id of ['setup', 'unlock', 'drive']) $(id).hidden = id !== screen;
}

const newVault = ({ token, chatId }, password) => new Vault(new Telegram(token, chatId, API_BASE, undefined, FILE_BASE), password);

$('setupForm').onsubmit = (event) => {
  event.preventDefault();
  const form = event.target;
  const { token, chatId, password } = Object.fromEntries(new FormData(form));
  run('در حال اتصال…', async () => {
    const config = { token: token.trim(), chatId: chatId.trim() };
    const candidate = newVault(config, password);
    if (await candidate.exists()) await candidate.open();
    else if (await ask({ title: 'گنجه‌ی تازه', text: 'در این کانال فهرستی نیست. ساخته شود؟', confirm: 'بساز' })) await candidate.create();
    else return;
    await saveConfig(password, config);
    form.reset();
    enter(candidate);
  });
};

$('unlockForm').onsubmit = (event) => {
  event.preventDefault();
  const form = event.target;
  const password = form.elements.password.value;
  run('در حال باز کردن…', async () => {
    const candidate = newVault(await loadConfig(password), password);
    await candidate.open();
    form.reset();
    enter(candidate);
  });
};

const SCANNED = 'کد خوانده شد. حالا یک رمز عبور برای این دستگاه بگذار.';
function useSetup(setup) {
  $('scanner').close();
  $('setupForm').elements.token.value = setup.token;
  $('setupForm').elements.chatId.value = setup.chatId;
  toast(SCANNED);
}

let scanning; // stops the camera
$('scanStart').onclick = async () => {
  scanning?.abort();
  const { signal } = (scanning = new AbortController());
  $('scanError').textContent = '';
  $('scanVideo').hidden = false;
  $('scanner').showModal();
  try {
    const setup = await scanQr($('scanVideo'), signal);
    if (setup) useSetup(setup);
  } catch {
    if (signal.aborted) return;
    $('scanVideo').hidden = true;
    $('scanError').textContent = 'دوربین باز نشد. اجازه‌ی دوربین را بده، یا یک عکس از کد انتخاب کن.';
  }
};
$('scanner').onclose = () => scanning?.abort();
$('scanClose').onclick = () => $('scanner').close();
// The camera must not stay on in the background.
document.addEventListener('visibilitychange', () => { if (document.hidden && $('scanner').open) $('scanner').close(); });

// Fallback: read the code from a saved image.
$('scan').onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  $('scanner').close(); // messages are hidden behind an open dialog
  run('در حال خواندن کد…', async () => {
    const setup = await readQr(file);
    if (!setup) throw new Error('کد خوانده نشد. عکس روشن و صاف انتخاب کن.');
    useSetup(setup);
    return SCANNED;
  });
};

function enter(opened) {
  vault = opened;
  folder = null;
  selected = null;
  show('drive');
  render();
  restoreDraft();
  window.onShared();
}

function lock() {
  vault = null;
  selected = null;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('content').replaceChildren();
  $('noteForm').reset();
  $('search').value = '';
  show('unlock');
}

$('forget').onclick = async () => {
  if (!(await ask({ title: 'حذف تنظیمات این دستگاه', text: 'توکن از این دستگاه پاک می‌شود. فایل‌های کانال می‌مانند.', confirm: 'حذف', danger: true }))) return;
  forgetConfig();
  await clearThumbs();
  show('setup');
};

// ---------- list ----------

const thumbWatcher = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting || !vault?.index.items[target.dataset.id]?.thumb) continue;
    thumbWatcher.unobserve(target);
    thumbUrl(vault, target.dataset.id)
      .then((url) => target.replaceChildren(h('img', { src: url, alt: '' })))
      .catch(() => {}); // the icon stays
  }
});

const kind = (item) => (item.type === 'file' && item.mime?.startsWith('image/') ? 'image' : item.type);
const num = (n) => n.toLocaleString('fa-IR', { maximumFractionDigits: 1 });
const size = (n) => (n > 1048576 ? `${num(n / 1048576)} مگابایت` : `${num(Math.max(1, Math.round(n / 1024)))} کیلوبایت`);
const day = (ms) => new Date(ms).toLocaleDateString('fa-IR', { month: 'long', day: 'numeric' });

function card(item) {
  const art = h('div', { className: 'art' }, icon(kind(item)));
  if (item.thumb) { art.dataset.id = item.id; thumbWatcher.observe(art); }
  if (item.type === 'note') art.replaceChildren(h('p', { dir: 'auto', textContent: item.body || 'بدون متن' }));
  const detail = item.type === 'file' ? size(item.size) : item.type === 'note' ? day(item.updatedAt) : `${num(vault.list(item.id).length)} مورد`;
  const open = h('button', { className: 'open', type: 'button' }, art,
    h('span', { className: 'meta' }, h('strong', { textContent: item.name, dir: 'auto' }), h('small', { textContent: detail })));
  open.onclick = () => (selected ? toggle(item.id) : openItem(item));
  // A long press (or right click) starts selecting.
  open.oncontextmenu = (event) => {
    event.preventDefault();
    selected ??= new Set();
    toggle(item.id);
  };
  const corner = selected
    ? h('span', { className: 'tick' }, selected.has(item.id) ? icon('check') : null)
    : h('button', { className: 'more', type: 'button', ariaLabel: `گزینه‌های ${item.name}` }, icon('more'));
  if (!selected) corner.onclick = () => itemMenu(item);
  const star = item.starred ? h('span', { className: 'star', title: 'نشان‌دار' }, icon('star')) : null;
  const li = h('li', { className: `card ${item.type}s-card ${item.type}${selected?.has(item.id) ? ' on' : ''}` }, open, star, corner);
  li.dataset.id = item.id;
  return li;
}

function section(title, items, layout = items[0] && `${items[0].type}s`) {
  if (!items.length) return null;
  return h('section', {}, h('h2', { textContent: title }), h('ul', { className: `grid ${layout}` }, ...items.map(card)));
}

// The starred section mixes types, so folders there get their own compact row.
function starredSections(items) {
  return [
    section('نشان‌دارها', items.filter((i) => i.type === 'folder'), 'folders'),
    section(items.some((i) => i.type === 'folder') ? '' : 'نشان‌دارها', items.filter((i) => i.type !== 'folder'), 'files'),
  ];
}

function sortBar() {
  const button = h('button', { type: 'button', id: 'sort' }, icon('sort'), h('span', { textContent: SORTS[currentSort()].label }));
  button.onclick = async () => {
    const choice = await sheet('مرتب‌سازی', Object.entries(SORTS).map(([value, { label }]) =>
      ({ value, label, iconName: value === currentSort() ? 'check' : 'sort' })));
    if (choice) { setSort(choice); render(); }
  };
  return h('div', { className: 'sortbar' }, button);
}

function crumbs() {
  const trail = [];
  for (let id = folder; id; id = vault.index.items[id].parent) trail.unshift(vault.index.items[id]);
  return [{ id: null, name: 'خانه' }, ...trail].map((f) => {
    const b = h('button', { type: 'button', textContent: f.name });
    b.onclick = () => go(f.id);
    return b;
  });
}

function render() {
  if (!vault) return;
  if (folder && !vault.index.items[folder]) folder = null;
  if (selected) for (const id of selected) if (!vault.index.items[id]) selected.delete(id);
  const query = $('search').value.trim();
  const sort = SORTS[currentSort()].compare;
  // Home shows starred items from every folder at the top.
  const starred = !query && !folder ? Object.values(vault.index.items).filter((i) => i.starred).sort(sort) : [];
  const items = (query ? vault.search(query) : vault.list(folder)).filter((i) => !starred.includes(i));
  // Inside a folder or a search, starred items simply come first.
  items.sort((a, b) => !!b.starred - !!a.starred || sort(a, b));
  const total = items.length + starred.length;
  thumbWatcher.disconnect();
  $('title').textContent = folder ? vault.index.items[folder].name : 'گنجه';
  $('up').hidden = !folder;
  $('crumbs').replaceChildren(...(folder && !query ? crumbs() : []));
  $('content').replaceChildren(...[
    total > 1 && sortBar(),
    ...starredSections(starred),
    section('پوشه‌ها', items.filter((i) => i.type === 'folder')),
    section('فایل‌ها', items.filter((i) => i.type === 'file')),
    section('یادداشت‌ها', items.filter((i) => i.type === 'note')),
  ].filter(Boolean));
  if (!total) {
    $('content').append(h('div', { className: 'empty' }, icon(query ? 'search' : 'folder'),
      h('p', { textContent: query ? 'چیزی پیدا نشد.' : 'اینجا خالی است. با دکمه‌ی + اضافه کن.' })));
  }
  $('selection').hidden = !selected;
  $('add').hidden = !!selected;
  if (selected) {
    $('count').textContent = `${num(selected.size)} انتخاب‌شده`;
    $('moveSelected').disabled = $('deleteSelected').disabled = !selected.size;
  }
}

function go(id) {
  folder = id;
  $('search').value = '';
  render();
  scrollTo(0, 0);
}

function toggle(id) {
  selected.has(id) ? selected.delete(id) : selected.add(id);
  render();
}

function stopSelecting() {
  selected = null;
  render();
}

// ---------- actions ----------

async function itemMenu(item) {
  const choice = await sheet(item.name, [
    item.type === 'file' && { label: 'دانلود', value: 'download', iconName: 'download' },
    { label: 'جابه‌جایی', value: 'move', iconName: 'move' },
    { label: item.starred ? 'برداشتن نشان' : 'نشان‌دار کردن', value: 'star', iconName: 'star' },
    { label: 'تغییر نام', value: 'rename', iconName: 'edit' },
    { label: 'انتخاب چند مورد', value: 'select', iconName: 'select' },
    { label: 'پاک کردن', value: 'delete', iconName: 'trash', danger: true },
  ].filter(Boolean));
  if (choice === 'move') moveItems([item.id]);
  if (choice === 'star') run('در حال ذخیره…', async () => { await vault.star(item.id, !item.starred); render(); });
  if (choice === 'delete') deleteItems([item.id]);
  if (choice === 'select') { selected = new Set([item.id]); render(); }
  if (choice === 'download') run('در حال دانلود…', async () => saveFile(item.name, item.mime, await vault.readFile(item.id)));
  if (choice === 'rename') {
    const answer = await ask({ title: 'تغییر نام', fields: [{ name: 'name', label: 'نام تازه', value: item.name }] });
    if (answer?.name.trim()) run('در حال ذخیره…', async () => { await vault.rename(item.id, answer.name.trim()); render(); });
  }
}

// Asks for a folder. Folders in `skip` (and what is inside them) are left out.
// Resolves with { id } or null.
async function pickFolder(title, skip = []) {
  const targets = [{ label: 'خانه', value: 'root', iconName: 'folder' }];
  const walk = (parent, depth) => {
    for (const f of vault.list(parent)) {
      if (f.type !== 'folder' || skip.includes(f.id)) continue;
      targets.push({ label: f.name, value: f.id, iconName: 'folder', depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 1);
  const choice = await sheet(title, targets);
  return choice && { id: choice === 'root' ? null : choice };
}

async function moveItems(ids) {
  if (!vault) return;
  // A folder cannot be moved into itself.
  const target = await pickFolder('انتقال به…', ids);
  if (!target) return;
  run('در حال جابه‌جایی…', async () => {
    await vault.move(ids, target.id);
    selected = null;
    render();
    return 'جابه‌جا شد.';
  });
}

async function deleteItems(ids) {
  const what = ids.length === 1 ? `«${vault.index.items[ids[0]].name}»` : `${ids.length} مورد`;
  if (!(await ask({ title: 'پاک کردن', text: `${what} برای همیشه پاک شود؟ محتوای پوشه‌ها هم پاک می‌شود.`, confirm: 'پاک کن', danger: true }))) return;
  run('در حال پاک کردن…', async () => {
    const left = await vault.remove(ids);
    selected = null;
    render();
    if (left) throw new Error(`از فهرست پاک شد، ولی ${left} پیام در کانال ماند.`);
    return 'پاک شد.';
  });
}

// The Android app cannot download from the page, so it saves through the app itself.
function saveFile(name, mime, bytes) {
  if (window.AndroidApp) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    window.AndroidApp.saveFile(name, mime || '', btoa(binary));
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Photos in the order they are on screen.
const photosOnScreen = () => [...$('content').querySelectorAll('li.file[data-id]')]
  .map((li) => li.dataset.id)
  .filter((id) => kind(vault.index.items[id]) === 'image');

function openItem(item) {
  if (item.type === 'folder') return go(item.id);
  if (item.type === 'note') {
    editNote(item);
    return startFind($('search').value.trim());
  }
  if (kind(item) === 'image') return openGallery({ ids: photosOnScreen(), id: item.id, vault, save: saveFile });
  run('در حال دانلود…', async () => {
    const current = vault;
    const bytes = await current.readFile(item.id);
    if (vault === current) saveFile(item.name, item.mime, bytes); // not if locked meanwhile
  });
}

// Steps through the places of the searched word inside the open note.
let found = { query: '', n: 0 };
function showMatch(n) {
  const match = jumpTo($('noteForm').elements.body, found.query, n);
  found.n = match?.n ?? 0;
  $('findCount').textContent = match ? `${num(match.n + 1)} از ${num(match.total)}` : 'پیدا نشد';
  return match;
}
function startFind(query) {
  found = { query, n: 0 };
  $('find').hidden = false; // shown first, so the text box already has its final height
  if (!showMatch(0)) $('find').hidden = true; // the word is only in the title
}
for (const [id, step] of [['findPrev', -1], ['findNext', 1]]) {
  $(id).onpointerdown = (event) => event.preventDefault(); // keeps the phone keyboard as it is
  $(id).onclick = () => showMatch(found.n + step);
}

let editing = null;
function editNote(item, draft) {
  editing = draft ?? { id: item?.id, base: item?.updatedAt, parent: folder };
  const form = $('noteForm');
  form.elements.name.value = draft?.name ?? item?.name ?? '';
  form.elements.body.value = draft?.body ?? item?.body ?? '';
  $('noteError').textContent = '';
  $('find').hidden = true;
  $('note').showModal();
}

$('noteForm').oninput = () => {
  const { name, body } = Object.fromEntries(new FormData($('noteForm')));
  saveDraft({ ...editing, name, body });
};

function restoreDraft() {
  const draft = loadDraft();
  if (!draft) return;
  // The note or its folder may be gone by now; then it is saved as a new note.
  if (draft.id && !vault.index.items[draft.id]) delete draft.id;
  if (draft.parent && !vault.index.items[draft.parent]) draft.parent = null;
  editNote(null, draft);
  toast('متن ذخیره‌نشده برگشت.');
}

// The dialog closes only after the note is saved, so text is not lost on errors.
$('noteForm').onsubmit = async (event) => {
  event.preventDefault();
  const { name, body } = Object.fromEntries(new FormData(event.target));
  $('noteError').textContent = '';
  const ok = await run('در حال ذخیره…', async () => {
    try {
      const saved = await vault.saveNote({ id: editing.id, base: editing.base, name, body }, editing.parent);
      clearDraft();
      render();
      return saved.copied ? 'روی دستگاه دیگری تغییر کرده بود. متن تو «نسخه‌ی دوم» شد.' : 'ذخیره شد.';
    } catch (e) {
      $('noteError').textContent = e.message;
      throw e;
    }
  });
  if (ok) $('note').close();
};

async function closeNote() {
  if (loadDraft() && !(await ask({ title: 'بستن یادداشت', text: 'تغییرهای ذخیره‌نشده پاک می‌شوند.', confirm: 'ببند', danger: true }))) return;
  clearDraft();
  $('note').close();
}
$('noteClose').onclick = closeNote;
$('note').oncancel = (event) => { event.preventDefault(); closeNote(); };

function uploadFiles(files, parent) {
  return run('در حال آپلود…', async () => {
    if (!vault) throw new Error('برنامه قفل شده است. باز کن و دوباره فایل را انتخاب کن.');
    const skipped = [];
    for (const [i, file] of files.entries()) {
      const uploading = `در حال آپلود ${num(i + 1)} از ${num(files.length)}…`;
      toast(uploading, { sticky: true });
      progress(i / files.length);
      if (file.size > MAX_BYTES) throw new Error(`«${file.name}» بزرگ‌تر از ۲۰ مگابایت است.`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (file.type.startsWith('image/')) {
        const same = await vault.findDuplicate(bytes, (n, total) => toast(`بررسی عکس‌های قبلی: ${num(n)} از ${num(total)}…`, { sticky: true }));
        if (same) {
          const where = vault.index.items[same.parent]?.name ?? 'خانه';
          skipped.push(`«${file.name}» از قبل آپلود شده است (پوشه‌ی ${where}، با نام «${same.name}»).`);
          continue;
        }
        toast(uploading, { sticky: true });
      }
      await vault.addFile({ name: file.name, mime: file.type, bytes, thumb: await makeThumb(file) }, parent);
      render();
    }
    if (!skipped.length) return 'آپلود شد.';
    render();
    const done = files.length - skipped.length;
    const message = skipped.length === 1 ? skipped[0] : `${num(skipped.length)} عکس از قبل آپلود شده بود.`;
    throw new Error(done ? `${message} ${num(done)} فایل دیگر آپلود شد.` : message);
  });
}

// Asks for a name and keeps the old extension. Returns the renamed file or null.
async function renamed(file, title, suggestion, text = '') {
  const answer = await ask({ title, text, fields: [{ name: 'name', label: 'نام', value: suggestion }], confirm: 'ذخیره' });
  if (!answer) return null;
  const ext = file.name.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? '';
  const name = answer.name.trim() || suggestion;
  return new File([file], name.toLowerCase().endsWith(ext.toLowerCase()) ? name : name + ext, { type: file.type });
}

$('files').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) await uploadFiles(files, folder);
};

// Files or text sent from another Android app with "Share".
let sharing = false;
window.onShared = async () => {
  const app = window.AndroidApp;
  if (!app?.sharedList || sharing) return;
  const list = JSON.parse(app.sharedList());
  const text = app.sharedText();
  if (!list.length && !text) return;
  if (!vault) return toast('برای افزودن، اول وارد شو.');
  // Wait until the current work or dialog is finished.
  if (busy || document.querySelector('dialog[open]')) return void setTimeout(window.onShared, 500);
  sharing = true;
  try {
    if (!list.length) {
      app.clearShared();
      editNote(null, { parent: folder, name: text.split('\n')[0].slice(0, 40), body: text });
      $('noteForm').oninput();
      return;
    }
    const target = await pickFolder(list.length === 1 ? `ذخیره‌ی «${list[0].name}» در…` : `ذخیره‌ی ${num(list.length)} فایل در…`);
    if (!target) return app.clearShared();
    const files = [];
    for (const [i, { name, type }] of list.entries()) {
      const response = await fetch(`shared/${i}`);
      if (!response.ok) throw new Error(`«${name}» خوانده نشد.`);
      files.push(new File([await response.blob()], name, { type }));
    }
    if (files.length === 1) files[0] = await renamed(files[0], 'اسم این فایل', files[0].name.replace(/\.[A-Za-z0-9]{1,8}$/, ''));
    app.clearShared();
    if (files[0]) await uploadFiles(files, target.id);
  } catch (e) {
    app.clearShared();
    toast(e.message, { error: true });
  } finally {
    sharing = false;
  }
};

$('add').onclick = async () => {
  const choice = await sheet('افزودن', [
    { label: 'انتخاب فایل', value: 'files', iconName: 'upload' },
    { label: 'یادداشت تازه', value: 'note', iconName: 'note' },
    { label: 'پوشه‌ی تازه', value: 'folder', iconName: 'folder' },
  ]);
  if (choice === 'files') $(choice).click();
  if (choice === 'note') editNote(null);
  if (choice === 'folder') {
    const answer = await ask({ title: 'پوشه‌ی تازه', fields: [{ name: 'name', label: 'نام پوشه' }], confirm: 'بساز' });
    const parent = folder;
    if (answer?.name.trim()) run('در حال ساخت…', async () => { await vault.addFolder(answer.name.trim(), parent); render(); });
  }
};

$('menu').onclick = async () => {
  const choice = await sheet('تنظیمات', [
    { label: 'انتخاب چند مورد', value: 'select', iconName: 'select' },
    { label: 'تازه‌سازی', value: 'refresh', iconName: 'refresh' },
    { label: 'افزودن دستگاه دیگر (کد QR)', value: 'qr', iconName: 'qr' },
    { label: 'تغییر رمز عبور', value: 'password', iconName: 'key' },
    { label: 'قفل کردن', value: 'lock', iconName: 'lock' },
  ]);
  if (choice === 'select') { selected = new Set(); render(); }
  if (choice === 'refresh') run('در حال دریافت…', async () => { await vault.open(); render(); });
  if (choice === 'qr') showQr();
  if (choice === 'password') changePassword();
  if (choice === 'lock') lock();
};

// The code holds the bot token, so it needs the password and hides itself.
let qrTimer;
async function showQr() {
  const answer = await ask({ title: 'افزودن دستگاه دیگر', fields: [{ name: 'password', label: 'رمز عبور', type: 'password' }], confirm: 'نمایش کد' });
  if (!answer) return;
  run('…', async () => {
    drawQr($('qrCanvas'), encodeSetup(await loadConfig(answer.password)));
    $('qr').showModal();
    qrTimer = setTimeout(() => $('qr').close(), 60_000);
  });
}
$('qr').onclose = () => { clearTimeout(qrTimer); $('qrCanvas').width = 0; };
$('qrClose').onclick = () => $('qr').close();

async function changePassword() {
  const answer = await ask({
    title: 'تغییر رمز عبور',
    text: 'فقط رمز همین دستگاه عوض می‌شود.',
    fields: [
      { name: 'old', label: 'رمز فعلی', type: 'password' },
      { name: 'password', label: 'رمز تازه (حداقل ۶ نویسه)', type: 'password', minLength: 6 },
      { name: 'again', label: 'تکرار رمز تازه', type: 'password' },
    ],
    confirm: 'تغییر رمز',
  });
  if (!answer) return;
  run('در حال تغییر رمز…', async () => {
    if (answer.password !== answer.again) throw new Error('دو رمز تازه یکسان نیستند.');
    await saveConfig(answer.password, await loadConfig(answer.old));
    return 'رمز عبور عوض شد.';
  });
}

$('up').onclick = () => go(vault.index.items[folder]?.parent ?? null);
$('search').oninput = render;
$('selectCancel').onclick = stopSelecting;
$('selectAll').onclick = () => {
  for (const li of $('content').querySelectorAll('li[data-id]')) selected.add(li.dataset.id);
  render();
};
$('moveSelected').onclick = () => moveItems([...selected]);
$('deleteSelected').onclick = () => deleteItems([...selected]);

// Called by the Android back button. Returns false when there is nothing to close.
window.goBack = () => {
  const open = [...document.querySelectorAll('dialog[open]')];
  if ($('ask').open) $('ask').close();
  else if ($('note').open) closeNote();
  else if (open.length) open.at(-1).close();
  else if (vault && selected) stopSelecting();
  else if (vault && $('search').value) { $('search').value = ''; render(); }
  else if (vault && folder) $('up').click();
  else return false;
  return true;
};

// Lock after 5 minutes in the background.
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (vault && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) lock();
});

if (!window.AndroidApp && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
show(hasConfig() ? 'unlock' : 'setup');
