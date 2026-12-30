// QR code that carries the bot token and channel id to a second device.
import qrcode from './qrcode.js';

const PREFIX = 'ganje1:';
export const encodeSetup = ({ token, chatId }) => PREFIX + JSON.stringify([token, chatId]);

export function decodeSetup(text) {
  if (!text?.startsWith(PREFIX)) return null;
  try {
    const [token, chatId] = JSON.parse(text.slice(PREFIX.length));
    return token && chatId ? { token, chatId } : null;
  } catch {
    return null;
  }
}

export function qrModules(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  return { size, isDark: (x, y) => qr.isDark(y, x) };
}

export function drawQr(canvas, text) {
  const { size, isDark } = qrModules(text);
  const cell = 8, margin = 4 * cell;
  canvas.width = canvas.height = size * cell + margin * 2;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (isDark(x, y)) ctx.fillRect(margin + x * cell, margin + y * cell, cell, cell);
}

// Reads a QR code from a photo, trying a few sizes. jsQR comes from jsqr.js.
export async function readQr(file) {
  const bitmap = await createImageBitmap(file);
  for (const max of [1000, 600, 1600]) {
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const found = globalThis.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
    const setup = decodeSetup(found?.data);
    if (setup) return setup;
  }
  return null;
}
