
const CACHE_NAME = 'sjahm-ilmi-pwa-v31';
const PRECACHE_ASSETS = [
  './',
  './search/',
  './api/global-search-index.json'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME && !k.includes('transformers') && !k.includes('onnx')).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const isStaticTranscriptJson = (url.pathname.includes('/api/jamiat-tube/transcripts') || url.pathname.includes('/api/jamiat-tube/search-index') || url.pathname.endsWith('/api/jamiat-tube/authorized-audio-catalog.json') || url.pathname.endsWith('/api/jamiat-tube/spoken-segments-index.json') || url.pathname.endsWith('/api/jamiat-tube/audio-origin.json')) && url.pathname.endsWith('.json');
  const isPrivateApi = url.pathname.includes('/api/jamiat-tube/') && !isStaticTranscriptJson;

  // Network-first with seamless offline scholarly fallback cache
  event.respondWith(
    fetch(event.request)
      .then(networkRes => {
        if (!isPrivateApi && networkRes && networkRes.status === 200 && (url.pathname.includes('/search') || url.pathname.includes('/ilmi-muawin') || url.pathname.endsWith('.json') || url.pathname.endsWith('.ttf') || url.pathname.endsWith('.woff2') || url.pathname.endsWith('.css'))) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(event.request).then(cached => cached || caches.match('./search/')))
  );
});
