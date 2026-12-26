// Guarda la app en el celu para que funcione sin internet.
// Si cambiás cualquier archivo, subí el número de versión.
const VERSION = 'renga-v7';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/app.js', 'js/arrange.js', 'js/wav.js', 'js/samples.js', 'js/paint.js', 'js/editor.js', 'js/rhythm.js', 'js/sound.js', 'js/transport.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  const fresh = (f) => new Request(f, { cache: 'reload' });
  const recordings = fetch(fresh('samples/index.json')).then((r) => r.json())
    .then((index) => ['index.json', ...Object.values(index).flat()].map((f) => 'samples/' + f));
  e.waitUntil(Promise.all([caches.open(VERSION), recordings])
    .then(([c, samples]) => c.addAll([...FILES, ...samples].map(fresh)))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('renga-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
