// Réseau d'abord (les mises à jour arrivent tout de suite), cache en secours hors connexion.
const CACHE = 'internat-checklist-v3';
const ASSETS = ['./', './index.html', './styles.css', './core.js', './app.js', './programme.json', './programme-data.js', './manifest.json', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png', './Programme-concours-internat-residanat-Decembre-2026-VF.pdf'];
const FONTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('internat-checklist') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function store(request, response) {
  if (response.ok || response.type === 'opaque') (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (FONTS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => store(req, r))));
  } else if (url.origin === location.origin) {
    const network = fetch(req).then((r) => store(req, r));
    const slow = new Promise((resolve) => setTimeout(resolve, 3000)).then(() => caches.match(req));
    e.respondWith(Promise.race([network, slow.then((hit) => hit || network)])
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
    e.waitUntil(network.catch(() => {}));
  }
});
