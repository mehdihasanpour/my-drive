import { deriveKey, exportKey, importKey, decrypt, decryptJson } from './crypto.js';

export const MAX_BYTES = 20 * 1024 * 1024; // Bot API cannot download bigger files
export const INDEX_NAME = 'index.json';
const LEGACY_NAME = 'index.bin'; // encrypted list of the first version

const enc = new TextEncoder();

// SHA-256 of the content: equal files give equal text, whatever their names are.
const fingerprint = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

const isPhoto = (item) => item.type === 'file' && item.mime?.startsWith('image/');

export class Vault {
  // legacyPassword is needed only to convert data of the first version.
  constructor(tg, legacyPassword) {
    Object.assign(this, { tg, legacyPassword, queue: Promise.resolve() });
  }

  async exists() {
    return (await this.tg.getPinned()) !== null;
  }

  // Only for an empty channel. It never replaces an existing list.
  async create() {
    if (await this.exists()) throw new Error('کانال از قبل پیام سنجاق‌شده دارد.');
    await this.save({ app: 'ganje', v: 2, rev: 1, items: {}, old: [] }, null);
  }

  async open() {
    const pinned = await this.tg.getPinned();
    const name = pinned?.document?.file_name;
    if (name !== INDEX_NAME && name !== LEGACY_NAME) {
      throw new Error('پیام سنجاق‌شده‌ی کانال، فهرست این برنامه نیست. چیزی تغییر نکرد.');
    }
    const bytes = await this.tg.download(pinned.document.file_id);
    const at = { messageId: pinned.message_id, version: pinned.document.file_unique_id };
    if (name === LEGACY_NAME) return this.convert(bytes, at);
    const index = JSON.parse(new TextDecoder().decode(bytes));
    if (index.app !== 'ganje' || index.v !== 2) throw new Error('این فهرست با نسخه‌ی تازه‌تری ساخته شده است.');
    // Never continue from a list older than the one this device has already seen.
    if (this.at?.messageId === at.messageId && (index.rev ?? 0) < (this.index.rev ?? 0)) {
      throw new Error('Telegram نسخه‌ی قدیمی فهرست را برگرداند. کمی بعد دوباره تلاش کن.');
    }
    this.oldKey = index.oldKey ? await importKey(index.oldKey) : null;
    Object.assign(this, { index, at });
  }

  // Turns the encrypted list into a plain one. Old files stay as they are and keep their key.
  async convert(bytes, at) {
    // Layout: "MDRV" + version (5) + salt (16) + iterations (4) + locked list.
    const salt = bytes.slice(5, 21);
    const iterations = new DataView(bytes.buffer, bytes.byteOffset).getUint32(21);
    const key = await deriveKey(this.legacyPassword ?? '', salt, iterations, true);
    const old = await decryptJson(key, bytes.subarray(25)).catch(() => {
      throw new Error('داده‌های این کانال با رمز قبلی قفل است. یک بار با همان رمز عبور قبلی وارد شو؛ بعد می‌توانی عوضش کنی.');
    });
    for (const item of Object.values(old.items)) if (item.type === 'file') item.locked = true;
    const index = { app: 'ganje', v: 2, rev: 1, items: old.items, old: old.old, oldKey: await exportKey(key) };
    if (!(await this.save(index, at))) return this.open();
    this.oldKey = await importKey(index.oldKey);
  }

  // The list lives in one pinned message, and each save replaces the file inside it.
  // `previous` is what was read before; returns false if another device saved since.
  async save(index, previous) {
    const bytes = enc.encode(JSON.stringify(index));
    if (bytes.length > MAX_BYTES) throw new Error('فهرست بیش از حد بزرگ شده است.');
    const now = await this.tg.getPinned();
    const same = previous
      ? now?.message_id === previous.messageId && now.document.file_unique_id === previous.version
      : now === null;
    if (!same) return false;
    let at;
    if (previous) {
      at = { messageId: previous.messageId, ...(await this.tg.replaceDocument(previous.messageId, bytes, INDEX_NAME)) };
    } else {
      at = await this.tg.sendDocument(bytes, INDEX_NAME);
      await this.tg.pin(at.messageId);
    }
    Object.assign(this, { index, at });
    return true;
  }

  // Every change starts from the newest list, one change at a time.
  update(change) {
    const run = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await this.open();
        const index = structuredClone(this.index);
        const result = change(index.items);
        // Old list copies left by the previous version are cleaned up here.
        const leftovers = index.old ?? [];
        index.old = [];
        index.rev = (index.rev ?? 0) + 1;
        if (!(await this.save(index, this.at))) continue;
        for (const id of leftovers) await this.tg.deleteMessage(id).catch(() => {});
        return result;
      }
      throw new Error('دستگاه دیگری هم‌زمان ذخیره می‌کند. دوباره تلاش کن.');
    };
    const next = this.queue.then(run);
    this.queue = next.catch(() => {});
    return next;
  }

  list(parent = null) {
    return Object.values(this.index.items)
      .filter((i) => i.parent === parent)
      .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  }

  search(text) {
    const q = text.toLocaleLowerCase();
    return Object.values(this.index.items).filter((i) => `${i.name}\n${i.body ?? ''}`.toLocaleLowerCase().includes(q));
  }

  // True when `id` is `ancestor` itself or is somewhere inside it.
  isInside(id, ancestor, items = this.index.items) {
    for (let at = id; at; at = items[at]?.parent) if (at === ancestor) return true;
    return false;
  }

  add(item) {
    const id = crypto.randomUUID();
    return this.update((items) => {
      if (item.parent && !items[item.parent]) throw new Error('این پوشه پاک شده است.');
      items[id] = { ...item, id, updatedAt: Date.now() };
      return id;
    });
  }

  addFolder(name, parent) { return this.add({ type: 'folder', name, parent }); }

  // Returns the saved photo with the same content as `bytes`, or null.
  // Older photos have no fingerprint yet, so each one is downloaded once to make it.
  async findDuplicate(bytes, onProgress = () => {}) {
    await this.open(); // another device may have added it
    const missing = Object.values(this.index.items).filter((i) => isPhoto(i) && !i.hash);
    let made = {};
    const keep = async () => {
      const batch = made;
      made = {};
      if (Object.keys(batch).length) await this.update((items) => {
        for (const [id, hash] of Object.entries(batch)) if (items[id]) items[id].hash = hash;
      });
    };
    for (const [n, { id }] of missing.entries()) {
      onProgress(n + 1, missing.length);
      // A photo that cannot be read now is tried again on the next upload.
      const content = await this.readFile(id).catch(() => null);
      if (content) made[id] = await fingerprint(content);
      // Saved in steps, so closing the app does not lose the work.
      if (Object.keys(made).length >= 20) await keep();
    }
    await keep();
    const hash = await fingerprint(bytes);
    return Object.values(this.index.items).find((i) => isPhoto(i) && i.hash === hash) ?? null;
  }

  async addFile({ name, mime, bytes, thumb }, parent) {
    if (bytes.length > MAX_BYTES) throw new Error(`«${name}» بزرگ‌تر از ۲۰ مگابایت است.`);
    const { version, ...sent } = await this.tg.sendDocument(bytes, name);
    let small = null;
    try {
      // A missing preview must not stop the upload.
      if (thumb) small = await this.tg.sendDocument(thumb, `thumb-${name}.jpg`).then(({ fileId, messageId }) => ({ fileId, messageId }), () => null);
      return await this.add({ type: 'file', name, mime, parent, size: bytes.length, hash: await fingerprint(bytes), ...sent, ...(small && { thumb: small }) });
    } catch (e) {
      // Delete the upload only if the newest list surely does not point to it.
      const unused = await this.open()
        .then(() => !Object.values(this.index.items).some((i) => i.messageId === sent.messageId), () => false);
      if (unused) for (const m of [sent, small]) if (m) await this.tg.deleteMessage(m.messageId).catch(() => {});
      throw e;
    }
  }

  async readFile(id) {
    const item = this.index.items[id];
    const bytes = await this.tg.download(item.fileId);
    return item.locked ? decrypt(this.oldKey, bytes) : bytes;
  }

  readThumb(id) {
    return this.tg.download(this.index.items[id].thumb.fileId);
  }

  // `base` is the updatedAt seen when editing began. If the note changed since then
  // on another device, the edit is saved as a second note so no text is lost.
  async saveNote({ id, name, body, base }, parent) {
    if (!id) {
      const newId = await this.add({ type: 'note', name, body, parent });
      return { id: newId, updatedAt: this.index.items[newId].updatedAt, copied: false };
    }
    return this.update((items) => {
      const old = items[id];
      if (!old) throw new Error('این یادداشت روی دستگاه دیگری پاک شده است.');
      const updatedAt = Math.max(Date.now(), old.updatedAt + 1);
      if (old.updatedAt === base) {
        Object.assign(old, { name, body, updatedAt });
        return { id, updatedAt, copied: false };
      }
      const copyId = crypto.randomUUID();
      items[copyId] = { ...old, id: copyId, name: `${name} (نسخه‌ی دوم)`, body, updatedAt };
      return { id: copyId, updatedAt, copied: true };
    });
  }

  rename(id, name) {
    return this.update((items) => {
      const item = items[id];
      if (!item) return;
      item.name = name;
      // A file keeps the date it was added. A note's date also guards against lost edits.
      if (item.type === 'note') item.updatedAt = Date.now();
    });
  }

  star(id, on) {
    return this.update((items) => {
      if (items[id]) items[id].starred = on;
    });
  }

  move(ids, parent) {
    return this.update((items) => {
      if (parent && !items[parent]) throw new Error('پوشه‌ی مقصد پاک شده است.');
      for (const id of ids) {
        if (parent && this.isInside(parent, id, items)) throw new Error('پوشه را نمی‌شود داخل خودش برد.');
        if (items[id]) items[id].parent = parent;
      }
    });
  }

  // Removes items (and what is inside folders), then deletes the channel messages.
  async remove(ids) {
    const messages = await this.update((items) => {
      const gone = [];
      const drop = (itemId) => {
        const item = items[itemId];
        if (!item) return;
        for (const child of Object.values(items)) if (child.parent === itemId) drop(child.id);
        if (item.messageId) gone.push(item.messageId);
        if (item.thumb) gone.push(item.thumb.messageId);
        delete items[itemId];
      };
      ids.forEach(drop);
      return gone;
    });
    let left = 0;
    for (const messageId of messages) await this.tg.deleteMessage(messageId).catch(() => left++);
    return left;
  }
}
