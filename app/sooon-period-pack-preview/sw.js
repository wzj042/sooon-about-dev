const cacheName = 'ps-preview-v7';
const assets = ['index.html', 'pack.js', 'fflate-0.8.2.js', 'manifest.json',
    'icon-32.png', 'icon-64.png', 'icon-192.png', 'icon-512.png', 'icon.svg']
    .map(path => new URL(path, self.registration.scope).href);

self.addEventListener('install', event => {
    event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => key.startsWith('ps-preview-') && key !== cacheName)
        .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    url.search = '';
    if (url.href === self.registration.scope) url.pathname += 'index.html';
    if (event.request.method !== 'GET' || !assets.includes(url.href)) return;
    event.respondWith(fetch(event.request).catch(async () => {
        const cache = await caches.open(cacheName);
        return cache.match(url.href);
    }));
});
