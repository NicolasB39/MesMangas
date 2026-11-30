// Garde l'appli utilisable hors ligne : réseau d'abord (les mises à jour arrivent tout de suite), cache si hors ligne.
// Les appels à la BnF ne passent pas par ici (autre origine).
const CACHE = 'mangas-v1';
const SHELL = ['./', 'index.html', 'app.js', 'parse.js', 'merge.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((cache) =>
    // no-cache : redemande toujours au serveur s'il y a du nouveau (GitHub Pages autorise 10 min de cache,
    // pendant lesquelles le téléphone gardait l'ancienne version, voire un mélange ancien/nouveau)
    fetch(e.request.url, { cache: 'no-cache' })
      .then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; })
      .catch(() => cache.match(e.request, { ignoreSearch: true }))));
});
