// Garde l'appli utilisable hors ligne : réseau d'abord (les mises à jour arrivent tout de suite), cache si hors ligne.
// Les appels à l'API de la BnF et de Google Books ne passent pas par ici (autre origine).
const CACHE = 'mangas-v1';
const COVERS = 'covers-v1';
const SHELL = ['./', 'index.html', 'app.js', 'parse.js', 'merge.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== COVERS).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Couvertures (BnF et vignettes Google Books) : gardées ici dès qu'elles ont été chargées, une couverture ne change pas.
// Sans ça, le navigateur ne garde pas celles de la BnF (redemandées à chaque ouverture, et la BnF bloque souvent ces
// rafales : une couverture affichée disparaissait à la réouverture) et ne garde celles de Google qu'une journée.
// Elles s'affichent ainsi tout de suite, même hors connexion.
// shortcut: réponse « opaque » (autre site, statut illisible) : une erreur temporaire resterait en cache ;
// pas de nettoyage automatique (quelques centaines d'images au plus).
const isCover = (url) => (url.hostname === 'catalogue.bnf.fr' && url.pathname === '/couverture')
  || (url.hostname === 'books.google.com' && url.pathname === '/books/content');
async function cover(request) {
  const cache = await caches.open(COVERS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const r = await fetch(request); // site bloqué ou hors connexion : erreur → l'image passe à l'adresse suivante, rien n'est gardé
  if (r.ok || r.type === 'opaque') cache.put(request, r.clone());
  return r;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (isCover(url)) return e.respondWith(cover(e.request));
  if (url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((cache) =>
    // no-cache : redemande toujours au serveur s'il y a du nouveau (GitHub Pages autorise 10 min de cache,
    // pendant lesquelles le téléphone gardait l'ancienne version, voire un mélange ancien/nouveau)
    fetch(e.request.url, { cache: 'no-cache' })
      .then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; })
      .catch(() => cache.match(e.request, { ignoreSearch: true }))));
});
