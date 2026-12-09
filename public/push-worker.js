self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let notificationId;
  try {
    notificationId = event.data?.json()?.notificationId;
  } catch {
    /* Show a generic Relay alert. */
  }
  const id = /^[0-9a-f-]{36}$/i.test(notificationId || '') ? notificationId : '';
  event.waitUntil(
    self.registration.showNotification('Relay', {
      body: 'A conversation was assigned to you.',
      icon: new URL('./relay-icon-192.png', self.registration.scope).href,
      data: { notificationId: id },
      ...(id ? { tag: id } : {}),
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data?.notificationId;
  const url = new URL('./', self.registration.scope);
  if (id) url.searchParams.set('notification', id);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window' });
      const existing = windows.find((client) => client.url.startsWith(self.registration.scope));
      if (existing) {
        await existing.focus();
        if (id) existing.postMessage({ type: 'relay-assignment', notificationId: id });
      } else await self.clients.openWindow(url.href);
    })(),
  );
});
