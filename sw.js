// sw.js - Service Worker do Simulado ETEC e IF

const CACHE_NAME = 'simulado-v11';
const ASSETS = [
  './',
  './index.html',
  './estilo.css',
  './texto.js',
  './simulado.js',
  './app.js',
  './manifest.webmanifest',
  './dados/provas.json',
  './icone-32.png',
  './icone-64.png',
  './icone-180.png',
  './icone-192.png',
  './icone-512.png',
  './icone-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request);
      })
  );
});
