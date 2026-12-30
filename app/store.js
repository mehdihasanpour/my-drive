// The bot token on this device, locked with the app password.
import { ITERATIONS, randomBytes, deriveKey, encryptJson, decryptJson, toB64, fromB64 } from './crypto.js';

const KEY = 'ganje';

export const hasConfig = () => localStorage.getItem(KEY) !== null;
export const forgetConfig = () => { localStorage.removeItem(KEY); clearDraft(); };

// Unsaved note text, kept so a lock or a closed app does not lose it.
const DRAFT = 'ganje-draft';
export const saveDraft = (draft) => localStorage.setItem(DRAFT, JSON.stringify(draft));
export const loadDraft = () => JSON.parse(localStorage.getItem(DRAFT));
export const clearDraft = () => localStorage.removeItem(DRAFT);

export async function saveConfig(password, config) {
  const salt = randomBytes(16);
  const data = await encryptJson(await deriveKey(password, salt), config);
  localStorage.setItem(KEY, JSON.stringify({ salt: toB64(salt), iterations: ITERATIONS, data: toB64(data) }));
}

// Throws when the password is wrong.
export async function loadConfig(password) {
  const { salt, iterations, data } = JSON.parse(localStorage.getItem(KEY));
  return decryptJson(await deriveKey(password, fromB64(salt), iterations), fromB64(data));
}
