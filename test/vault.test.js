import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deriveKey, encrypt, encryptJson, randomBytes } from '../app/crypto.js';
import { Telegram } from '../app/telegram.js';
import { Vault, MAX_BYTES } from '../app/vault.js';
import { saveConfig, loadConfig } from '../app/store.js';
import { encodeSetup, decodeSetup, qrModules } from '../app/qr.js';
import { fakeTelegram } from './fake-telegram.js';

const PASSWORD = 'correct horse';
const vaultOn = (fake, password) =>
  new Vault(new Telegram('TOKEN', '-100', 'https://fake', (...a) => fake.fetch(...a)), password);
async function fresh() {
  const fake = fakeTelegram();
  const vault = vaultOn(fake);
  await vault.create();
  return { fake, vault };
}
const text = (s) => new TextEncoder().encode(s);
const names = (vault, parent = null) => vault.list(parent).map((i) => i.name);
const files = (fake) => [...fake.messages.values()].map((m) => m.name).filter((n) => n !== 'index.json');

test('second device reads files and notes without any password', async () => {
  const { fake, vault } = await fresh();
  const id = await vault.addFile({ name: 'card.jpg', mime: 'image/jpeg', bytes: text('PHOTO'), thumb: text('SMALL') }, null);
  await vault.saveNote({ name: 'n', body: 'hello' }, null);
  const other = vaultOn(fake);
  await other.open();
  assert.deepEqual(await other.readFile(id), text('PHOTO'));
  assert.deepEqual(await other.readThumb(id), text('SMALL'));
  assert.equal(other.search('hello').length, 1);
  assert.deepEqual(files(fake), ['card.jpg', 'thumb-card.jpg.jpg']);
});

async function legacyChannel(password) {
  const fake = fakeTelegram();
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 1000);
  const items = { f: { id: 'f', type: 'file', name: 'old.jpg', parent: null, fileId: 'f1', messageId: 1, updatedAt: 1 } };
  const body = await encryptJson(key, { items, old: [] });
  const bytes = new Uint8Array(25 + body.length);
  bytes.set([77, 68, 82, 86, 1]);
  bytes.set(salt, 5);
  new DataView(bytes.buffer).setUint32(21, 1000);
  bytes.set(body, 25);
  const tg = new Telegram('TOKEN', '-100', 'https://fake', (...a) => fake.fetch(...a));
  await tg.sendDocument(await encrypt(key, text('OLD-PHOTO')), 'x.bin');
  const index = await tg.sendDocument(bytes, 'index.bin');
  await tg.pin(index.messageId);
  return fake;
}

test('data of the encrypted version is converted and old files still open', async () => {
  const fake = await legacyChannel(PASSWORD);
  const count = fake.messages.size;
  await assert.rejects(vaultOn(fake, 'wrong').open(), /رمز/);
  assert.equal(fake.messages.size, count);
  await vaultOn(fake, PASSWORD).open();
  const other = vaultOn(fake); // no password needed any more
  await other.open();
  assert.deepEqual(await other.readFile('f'), text('OLD-PHOTO'));
  await other.addFolder('a', null);
  assert.deepEqual(await other.readFile('f'), text('OLD-PHOTO'));
});

test('two devices do not erase each other', async () => {
  const { fake, vault } = await fresh();
  const other = vaultOn(fake);
  await other.open();
  await vault.addFolder('a', null);
  await other.addFolder('b', null);
  await vault.open();
  assert.deepEqual(names(vault), ['a', 'b']);
});

test('starring and moving keep dates, so a note edit is not copied', async () => {
  const { vault } = await fresh();
  const folder = await vault.addFolder('d', null);
  const { id, updatedAt } = await vault.saveNote({ name: 'n', body: 'x' }, null);
  await vault.star(id, true);
  await vault.move([id], folder);
  assert.equal(vault.index.items[id].starred, true);
  assert.equal((await vault.saveNote({ id, base: updatedAt, name: 'n', body: 'y' }, folder)).copied, false);
});

test('the channel keeps one list message, and old copies are removed', async () => {
  const { fake, vault } = await fresh();
  const [listId] = fake.pins;
  await vault.tg.sendDocument(text('{}'), 'index.json'); // a copy left by the previous version
  const [, leftover] = fake.messages.keys();
  const bytes = JSON.stringify({ ...vault.index, old: [leftover] });
  await vault.tg.replaceDocument(listId, text(bytes), 'index.json');
  for (let i = 0; i < 5; i++) await vault.addFolder(`d${i}`, null);
  assert.deepEqual([...fake.messages.keys()], [listId]);
  assert.deepEqual([...fake.pins], [listId]);
});

test('a save by another device between read and write is detected', async () => {
  const { fake, vault } = await fresh();
  const other = vaultOn(fake);
  await other.open();
  const stale = other.at;
  await vault.addFolder('a', null);
  assert.equal(await other.save({ ...other.index, items: {} }, stale), false);
  await other.open();
  assert.deepEqual(names(other), ['a']);
});

test('a stale note edit becomes a copy', async () => {
  const { fake, vault } = await fresh();
  const { id, updatedAt } = await vault.saveNote({ name: 'n', body: 'start' }, null);
  const other = vaultOn(fake);
  await other.open();
  await vault.saveNote({ id, base: updatedAt, name: 'n', body: 'from phone' }, null);
  assert.equal((await other.saveNote({ id, base: updatedAt, name: 'n', body: 'from laptop' }, null)).copied, true);
  assert.deepEqual(other.list(null).map((i) => i.body).sort(), ['from laptop', 'from phone']);
});

test('move works and a folder cannot go inside itself', async () => {
  const { vault } = await fresh();
  const a = await vault.addFolder('a', null);
  const b = await vault.addFolder('b', a);
  const c = await vault.addFolder('c', null);
  await assert.rejects(vault.move([a], b));
  await assert.rejects(vault.move([a], a));
  await vault.move([c], b);
  assert.deepEqual(names(vault, b), ['c']);
  await vault.move([c, b], null);
  assert.deepEqual(names(vault), ['a', 'b', 'c']);
});

test('deleting many items removes files and previews', async () => {
  const { fake, vault } = await fresh();
  const folder = await vault.addFolder('f', null);
  await vault.addFile({ name: 'a', mime: '', bytes: text('a'), thumb: text('t') }, folder);
  const b = await vault.addFile({ name: 'b', mime: '', bytes: text('b') }, null);
  for (let i = 0; i < 4; i++) await vault.rename(folder, `f${i}`);
  assert.equal(await vault.remove([folder, b]), 0);
  assert.deepEqual(names(vault), []);
  assert.equal(fake.messages.size, 1); // only the list
  assert.equal(fake.pins.size, 1);
});

test('failed reads and foreign pins never overwrite; errors hide the token', async () => {
  const { fake, vault } = await fresh();
  const pins = [...fake.pins];
  fake.broken = 'getChat';
  await assert.rejects(vaultOn(fake).create());
  await assert.rejects(vault.addFolder('x', null), (e) => !e.message.includes('TOKEN'));
  assert.deepEqual([...fake.pins], pins);
  fake.broken = null;
  fake.messages.set(999, { name: 'holiday.jpg', bytes: text('x') });
  fake.pins.add(999);
  const count = fake.messages.size;
  await assert.rejects(vault.addFolder('x', null));
  assert.equal(fake.messages.size, count);
});

test('a failed save leaves no orphan file; too big files are refused', async () => {
  const { fake, vault } = await fresh();
  fake.broken = 'editMessageMedia';
  await assert.rejects(vault.addFile({ name: 'a', mime: '', bytes: text('a'), thumb: text('t') }, null));
  assert.deepEqual(files(fake), []);
  await assert.rejects(vault.addFile({ name: 'big', mime: '', bytes: new Uint8Array(MAX_BYTES + 1) }, null));
});

test('app password can be changed', async () => {
  const data = new Map();
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  await saveConfig('first-password', { token: 't', chatId: 'c' });
  await assert.rejects(loadConfig('nope'));
  await saveConfig('second-password', await loadConfig('first-password'));
  await assert.rejects(loadConfig('first-password'));
  assert.deepEqual(await loadConfig('second-password'), { token: 't', chatId: 'c' });
  assert.ok(!data.get('ganje').includes('"t"'));
});

test('QR code round trip', () => {
  const jsQR = new Function('self', `${readFileSync(new URL('../app/jsqr.js', import.meta.url), 'utf8')}; return self.jsQR;`)({});
  const setup = { token: '123456:AAF-abc_DEF', chatId: '-1001234567890' };
  const { size, isDark } = qrModules(encodeSetup(setup));
  const cell = 4, side = (size + 8) * cell;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const mx = Math.floor(x / cell) - 4, my = Math.floor(y / cell) - 4;
    if (mx >= 0 && my >= 0 && mx < size && my < size && isDark(mx, my)) pixels.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
  }
  assert.deepEqual(decodeSetup(jsQR(pixels, side, side).data), setup);
  assert.equal(decodeSetup('https://example.com'), null);
});

test('a photo with the same content is found, also one saved without a fingerprint', async () => {
  const fake = fakeTelegram();
  const vault = vaultOn(fake);
  await vault.create();
  const bytes = new Uint8Array([1, 2, 3]);
  const id = await vault.addFile({ name: 'a.jpg', mime: 'image/jpeg', bytes }, null);
  assert.equal((await vault.findDuplicate(bytes)).id, id);
  assert.equal(await vault.findDuplicate(new Uint8Array([3, 2, 1])), null); // same size, other content
  await vault.update((items) => { delete items[id].hash; }); // as saved by an older version
  const seen = [];
  assert.equal((await vaultOn(fake).findDuplicate(bytes, (n, total) => seen.push([n, total]))).id, id);
  await vault.open();
  assert.ok(vault.index.items[id].hash);
  assert.deepEqual(seen, [[1, 1]]);
});
