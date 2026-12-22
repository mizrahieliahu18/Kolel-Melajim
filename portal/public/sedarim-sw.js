// Each institutional path has its own service worker and push subscription.
// The launcher registration intentionally does not cache or intercept data.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
