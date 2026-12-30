const CACHE = 'ganje-v4';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'crypto.js', 'telegram.js', 'vault.js', 'store.js', 'qr.js', 'qrcode.js', 'jsqr.js', 'thumbs.js', 'ui.js', 'sort.js', 'gallery.js', 'font-regular.ttf', 'font-bold.ttf', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))));

// Caches only the app's own files. Telegram requests (they hold the token) are never cached.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !SHELL.some((f) => new URL(f, location).pathname === url.pathname)) return;
  e.respondWith(fetch(e.request)
    .then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })
    .catch(() => caches.match(e.request)));
});
