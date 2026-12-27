'use strict';
// Rende l'app utilizzabile anche senza rete. Cambiare VERSIONE a ogni aggiornamento dei file.
const VERSIONE = 'watchlist-v1.10.0';
const FILE = ['./', './index.html', './design.css', './style.css', './app.js', './fonti.js', './sync.js', './uso.js', './manifest.webmanifest', './icona.svg', './novita.json'];

self.addEventListener('install', e => {
  // cache: 'reload' = file presi dal sito, mai da una copia vecchia del browser.
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    // Solo le vecchie copie di questa app: sullo stesso sito vivono anche altre app della Centrale.
    .then(chiavi => Promise.all(chiavi.filter(k => k.startsWith('watchlist-') && k !== VERSIONE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Solo i file dell'app: prima la rete (versione aggiornata, controllata col sito: niente pezzi vecchi
// mescolati ai nuovi), se manca la rete la copia salvata.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' })
      .then(r => {
        if (r.ok) { const copia = r.clone(); caches.open(VERSIONE).then(c => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
