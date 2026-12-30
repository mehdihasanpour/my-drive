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

// Looks for a setup code in one picture or video frame, shrunk to at most `max` pixels.
function findSetup(source, width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return decodeSetup(globalThis.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data);
}

// Reads a QR code from an image file, trying a few sizes. jsQR comes from jsqr.js.
export async function readQr(file) {
  const bitmap = await createImageBitmap(file);
  for (const max of [1000, 600, 1600]) {
    const setup = findSetup(bitmap, bitmap.width, bitmap.height, max);
    if (setup) return setup;
  }
  return null;
}

// Shows the back camera in `video` and checks frames until a code is found.
// Resolves with null when `signal` aborts. Throws when the camera cannot open.
export async function scanQr(video, signal) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
  try {
    if (signal.aborted) return null;
    video.srcObject = stream;
    await video.play();
    while (!signal.aborted) {
      const setup = video.videoWidth && findSetup(video, video.videoWidth, video.videoHeight, 1000);
      if (setup) return setup;
      await new Promise((r) => setTimeout(r, 150));
    }
    return null;
  } finally {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  }
}
