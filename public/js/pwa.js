/* Registers the install-only service worker. Skipped inside the packaged Android app. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', function () {
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return;
    navigator.serviceWorker.register('/sw.js').catch(function () { /* install just stays unavailable */ });
  });
})();
