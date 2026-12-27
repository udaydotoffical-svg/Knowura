// Keep only the standalone review page offline. Chat and API responses stay network-only.
const cacheName = 'kw-offline-v1';
self.addEventListener('install', event => event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.add(new Request('/offline.html', { cache: 'reload' }));
    await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function share(request) {
    const id = crypto.randomUUID();
    const inbox = await caches.open('kw-inbox');
    const form = await request.formData();
    const files = form.getAll('files');
    if (files.length > 5 || files.reduce((n, f) => n + f.size, 0) > 40000000) {
        return new Response('Choose up to five files totaling under 40 MB.', { status: 413 });
    }
    for (const key of await inbox.keys()) {
        const entry = await inbox.match(key);
        if (entry && Date.now() - Number(entry.headers.get('saved')) > 600000) await inbox.delete(key);
    }
    await inbox.put('/share/' + id, new Response(form, { headers: { saved: String(Date.now()) } }));
    return Response.redirect(new URL('/?shared=' + id, self.location.origin), 303);
}
self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (request.method === 'POST' && url.pathname === '/share') event.respondWith(share(request));
    else if (request.mode === 'navigate' && ['/', '/offline', '/offline.html'].includes(url.pathname)) {
        event.respondWith(fetch(request).catch(async () => (await caches.open(cacheName)).match('/offline.html')));
    }
});
