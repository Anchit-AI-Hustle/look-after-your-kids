// Lets the SOS screen open without a connection. It never stores anything from /api.
const SHELL = 'shell-v1';
self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/icon.svg'])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (u.pathname.startsWith('/room/')) return; // that page has its own rules about the microphone, so it is never kept
  if (e.request.mode === 'navigate') {
    // A weak signal can hang for a minute. After 3 seconds open what we have, because this may be an emergency.
    const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put('/', copy)); } return r; });
    const kept = () => caches.match('/').then((r) => r || net);
    e.respondWith(Promise.race([net.then((r) => (r.status >= 500 ? kept() : r)), new Promise((ok) => setTimeout(ok, 3000)).then(kept)]).catch(kept));
  } else if (u.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); } return r; })));
  }
});

// A phone alert. The message is always empty, so a locked screen or a push service learns nothing.
self.addEventListener('push', (e) => e.waitUntil(self.registration.showNotification('Look After Your Kids', { body: 'Something needs you now. Tap to open.', tag: 'urgent', renotify: true, requireInteraction: true, icon: '/icon-192.png', badge: '/icon-192.png', vibrate: [400, 150, 400, 150, 400] })));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
    const open = all.find((c) => !new URL(c.url).pathname.startsWith('/room/')); // never navigate the listening phone away
    if (!open) return self.clients.openWindow('/notifications');
    await open.focus(); return open.navigate('/notifications');
  }));
});
