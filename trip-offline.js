// Cache only the public itinerary, its two guides and its illustrations in this Pages subdirectory.
const scopeURL = self.registration.scope;
const prefix = 'family-winter-' + new URL(scopeURL).pathname + '-';
const cacheName = prefix + 'v3';
const pageURL = new URL('index.html', scopeURL).href;
const images = [
  'tokyo-arrival', 'hokkaido-winter', 'otaru-canal', 'onsen-retreat',
  'chitose-airport', 'tokyo-stroll', 'tokyo-night'
].map(name => new URL('assets/' + name + '.svg', scopeURL).href);
const pages = [pageURL, ...['packing.html', 'entry.html'].map(path => new URL(path, scopeURL).href)];
const resources = [...pages, ...images];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(resources.map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
                          .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Verify every file before displaying the offline-ready badge.
self.addEventListener('message', event => {
  if (event.data !== 'check-itinerary' || !event.ports[0]) return;
  event.waitUntil((async () => {
    let ready = false;
    try {
      const cache = await caches.open(cacheName);
      const missing = await Promise.all(resources.map(async url => (await cache.match(url)) ? null : url));
      const urls = missing.filter(Boolean);
      if (urls.length) await cache.addAll(urls.map(url => new Request(url, {cache: 'reload'})));
      ready = true;
    } catch (_) { /* A browser may deny storage or evict individual resources. */ }
    event.ports[0].postMessage({ready});
  })());
});

async function itinerary(request, cacheKey) {
  const timer = new AbortController();
  const deadline = setTimeout(() => timer.abort(), 4500);
  try {
    const response = await fetch(request, {cache: 'no-store', signal: timer.signal});
    if (response.ok && !response.redirected && response.headers.get('content-type')?.includes('text/html')) {
      try {
        const cache = await caches.open(cacheName);
        await cache.put(cacheKey, response.clone());
      } catch (_) { /* The current online response remains usable. */ }
      return response;
    }
    if (response.status < 500) return response;
  } catch (_) { /* Try the last successful visit, including when the connection stalls. */ }
  finally { clearTimeout(deadline); }
  const saved = await caches.match(cacheKey, {cacheName});
  if (!saved) return new Response('暂时无法打开行程，请联网后再试。', {
    status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}
  });
  // A new response retains the requested family/view URL rather than a cached query.
  return new Response(saved.body, {headers: {'Content-Type': 'text/html; charset=utf-8'}});
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = '';
  url.hash = '';
  const cacheKey = url.href === scopeURL ? pageURL : url.href;
  if (req.mode === 'navigate' && pages.includes(cacheKey)) {
    event.respondWith(itinerary(req, cacheKey));
  } else if (images.includes(url.href)) {
    event.respondWith((async () => (await caches.match(url.href, {cacheName})) || fetch(req))());
  }
});
