/* Service worker: lets the browser offer "Install app" and shows phone alerts (web push).
   It does not cache anything and does not touch requests (there is no respondWith), so every page and script
   always comes fresh from the server after a deploy. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* the browser handles the request as usual */ });

// An alert from the server: { title, body, url, tag }
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'CCPC', {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: d.tag || undefined,
    data: { url: d.url || '/' },
  }));
});

// Tapping the alert: bring the open app forward and go to the right place, or open it.
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var target = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.location.origin) === 0 && 'focus' in c) {
        return c.focus().then(function (w) { if (w && 'navigate' in w) { try { return w.navigate(target); } catch (_) { /* stay where it is */ } } });
      }
    }
    return self.clients.openWindow(target);
  }));
});
