// Small local server for trying the app. It listens on this computer only.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize } from 'node:path';

const root = fileURLToPath(new URL('./app', import.meta.url));
const port = Number(process.env.PORT) || 8080;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

// Fetches a file from Telegram for the page. The URL holds the token, so it is never logged.
async function relayFile(path, res) {
  if (!/^\/tg-file\/bot[\w:-]+\/[^?#]+$/.test(path) || /\/\.|%2e|%2f|\\/i.test(path)) return res.writeHead(400).end();
  try {
    const reply = await fetch(`https://api.telegram.org/file/${path.slice('/tg-file/'.length)}`);
    res.writeHead(reply.status, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' })
      .end(Buffer.from(await reply.arrayBuffer()));
  } catch {
    res.writeHead(502).end();
  }
}

createServer(async (req, res) => {
  if (req.url.startsWith('/tg-file/')) return relayFile(req.url, res);
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(root, path === '/' ? 'index.html' : path);
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
