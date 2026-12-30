// Used for two things only: locking the saved token with the app password,
// and opening data written by the first (encrypted) version.
export const ITERATIONS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
export const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function deriveKey(password, salt, iterations = ITERATIONS, extractable = false) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base, { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
}

export const exportKey = async (key) => toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
export const importKey = (text) => crypto.subtle.importKey('raw', fromB64(text), 'AES-GCM', false, ['decrypt']);

// Output is iv (12 bytes) + locked data.
export async function encrypt(key, bytes) {
  const iv = randomBytes(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(12 + data.length);
  out.set(iv);
  out.set(data, 12);
  return out;
}

export async function decrypt(key, bytes) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12)));
  } catch {
    throw new Error('رمز عبور نادرست است.');
  }
}

export const encryptJson = (key, value) => encrypt(key, enc.encode(JSON.stringify(value)));
export const decryptJson = async (key, bytes) => JSON.parse(dec.decode(await decrypt(key, bytes)));
