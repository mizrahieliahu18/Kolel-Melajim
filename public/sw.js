// Never cache API responses, login sessions, salary, attendance, or location.
const CACHE='puntual-offline-1';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.add('/offline.html')).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('puntual-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||event.request.mode!=='navigate')return;
 event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>caches.match('/offline.html')));
});

self.addEventListener('push',event=>{event.waitUntil((async()=>{let n;try{n=event.data.json()}catch{n={title:'Kolel Melajim',body:'Tienes un nuevo aviso.'}}let current;try{const r=await fetch('/api/me',{cache:'no-store'});if(r.ok)current=(await r.json()).user.id}catch{}const matching=current===n.user;await self.registration.showNotification(matching?n.title:'Kolel Melajim',{body:matching?n.body:'Tienes un nuevo aviso. Inicia sesión para consultarlo.',icon:'/icon-192.png?v=logo2',badge:'/icon-192.png?v=logo2',tag:'notice-'+n.id,data:{url:'/'}})})())});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const windows=await clients.matchAll({type:'window',includeUncontrolled:true});const w=windows.find(c=>new URL(c.url).origin===self.location.origin);if(w){await w.focus();w.postMessage({type:'OPEN_NOTICES'})}else await clients.openWindow('/?avisos=1')})())});
