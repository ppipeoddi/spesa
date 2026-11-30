// Tiene l'app sul telefono per aprirla senza rete.
// IMPORTANTE: a ogni modifica dei file pubblicati aumenta il numero di VERSIONE.
const VERSIONE = 'spesa-v4';
const FILE = ['./', './index.html', './styles.css', './app.js', './motore.js', './backend.js', './catalogo.js', './spese.js', './pagina-spese.js', './config.js',
  './manifest.webmanifest', './vendor/supabase-2.120.0.js', './fonts/manrope-latin-wght-normal.woff2',
  './fonts/manrope-latin-ext-wght-normal.woff2', './icons/apple-touch-icon.png', './icons/icona-192.png', './icons/icona-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSIONE)
    .then((c) => c.addAll(FILE.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // cancello solo le MIE cache: su github.io le cache sono condivise tra i tuoi siti
  e.waitUntil(caches.keys()
    .then((nomi) => Promise.all(nomi.filter((n) => n.startsWith('spesa-v') && n !== VERSIONE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // le richieste a Supabase non passano mai dalla cache
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSIONE)
    .then((c) => c.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }))
    .then((trovato) => trovato || fetch(e.request)));
});
