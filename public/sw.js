/* Minimal service worker: lets the browser offer "Install app". It does not cache anything and does not touch
   requests (there is no respondWith), so every page and script always comes fresh from the server after a deploy. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* the browser handles the request as usual */ });
