/* Service worker: lets the app show message notifications (works with the screen locked on Android,
   and on iPhone when the app is added to the Home Screen). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './UserHome.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { c.focus(); if ('navigate' in c) { try { c.navigate(url); } catch (_) {} } return; } }
    return self.clients.openWindow(url);
  }));
});
