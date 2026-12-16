// Never cache API responses, login sessions, salary, attendance, or location.
const CACHE='puntual-offline-1';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.add('/offline.html')).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('puntual-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||event.request.mode!=='navigate')return;
 event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>caches.match('/offline.html')));
});
