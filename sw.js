'use strict';
// Rende l'app utilizzabile anche senza rete. Cambiare VERSIONE a ogni aggiornamento dei file.
const VERSIONE = 'watchlist-v1.9.0';
const FILE = ['./', './index.html', './design.css', './style.css', './app.js', './fonti.js', './sync.js', './uso.js', './manifest.webmanifest', './icona.svg', './novita.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    // Solo le vecchie copie di questa app: sullo stesso sito vivono anche altre app della Centrale.
    .then(chiavi => Promise.all(chiavi.filter(k => k.startsWith('watchlist-') && k !== VERSIONE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Solo i file dell'app: prima la rete (versione aggiornata), se manca la rete la copia salvata.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r.ok) { const copia = r.clone(); caches.open(VERSIONE).then(c => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
