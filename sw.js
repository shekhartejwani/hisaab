// Lets Hisaab be installed and open without internet.
// The newest copy is used when it arrives within 2.5 seconds, otherwise the last saved one.
// Only the page's own files are saved here. The lending records are never touched by this file.
const CACHE = 'hisaab-v2', WAIT = 2500;
const SHELL = ['./', 'index.html', 'style.css', 'theme.css', 'app.js', 'install.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('hisaab-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin, font = u.pathname.endsWith('.woff2');
  if (e.request.method !== 'GET' || !(own || font)) return;
  const saved = () => caches.match(e.request).then(c => c || (e.request.mode === 'navigate' ? caches.match('./') : undefined));
  const fresh = () => fetch(e.request, own ? { cache: 'no-cache' } : undefined).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; });
  if (font) { e.respondWith(saved().then(c => c || fresh())); return; }
  const net = fresh();
  e.waitUntil(net.catch(() => {}));
  e.respondWith(Promise.race([net, new Promise((ok, no) => setTimeout(no, WAIT))]).catch(() => saved().then(c => c || net)));
});
