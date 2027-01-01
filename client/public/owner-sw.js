// Owner notifications only. There is no fetch handler, so this never serves pages or affects clients.
self.addEventListener('install', () => self.skipWaiting());

const ownerWindows = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
  .filter(client => /^\/(?:owner|staff)(?:\/|$)/.test(new URL(client.url).pathname));

self.addEventListener('push', event => {
  let message = {};
  try { message = event.data.json(); } catch { /* Browsers require a visible notification for every push. */ }
  event.waitUntil(Promise.all([
    self.registration.showNotification(message.title || 'RUHMAYA', {
      body: message.body || 'Open RUHMAYA to read it', tag: message.tag, data: { path: message.path },
      icon: '/_ruhmaya/assets/owner/icon-192.png',
    }),
    ownerWindows().then(clients => clients.forEach(client => client.postMessage({ type: 'ruhmaya:notified' }))),
  ]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const requested = event.notification.data?.path;
  const path = typeof requested === 'string' && requested.startsWith('/owner/') ? requested : '/staff';
  event.waitUntil(ownerWindows().then(async ([client]) => {
    if (!client) return self.clients.openWindow(path);
    await client.focus();
    client.postMessage({ type: 'ruhmaya:open', path });
  }));
});
