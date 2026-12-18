// Never cache API responses, login sessions, salary, attendance, or location.
const CACHE='puntual-offline-2';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.add('/offline.html')).catch(()=>{}).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('puntual-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||event.request.mode!=='navigate')return;
 event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>caches.match('/offline.html')));
});

async function currentAccount(){try{const response=await fetch('/api/me',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(5000)});return response.ok?await response.json():null}catch{return null}}
async function openDestination(url){const windows=await clients.matchAll({type:'window',includeUncontrolled:true}),windowClient=windows.find(c=>new URL(c.url).origin===self.location.origin);if(windowClient){await windowClient.focus();windowClient.postMessage({type:url.includes('registro')?'OPEN_CHECKIN':'OPEN_NOTICES',askLateReason:new URL(url,self.location.origin).searchParams.has('demora')})}else await clients.openWindow(url)}
const notificationIcon='/icon-192.png?v=logo2';
self.addEventListener('push',event=>{event.waitUntil((async()=>{
 let n={};try{n=event.data.json()||{}}catch{}
 if(n.test===true){await self.registration.showNotification('Prueba de notificaciones',{body:'Kolel Melajim: este teléfono recibió la prueba.',icon:notificationIcon,tag:'push-test',data:{url:'/'}});const windows=await clients.matchAll({type:'window',includeUncontrolled:true});windows.forEach(client=>client.postMessage({type:'PUSH_TEST_RECEIVED',id:n.id}));return}
 const me=await currentAccount(),matching=me?.user?.id===n.user,url=['reminders','deadline'].includes(n.category)?'/?registro=1':'/?avisos=1';
 const actions=matching&&['reminders','deadline'].includes(n.category)&&typeof Notification!=='undefined'&&Notification.maxActions>0?[{action:'checkin',title:'Registrar llegada'}]:[];
 await self.registration.showNotification(matching?n.title:'Kolel Melajim',{body:matching?n.body:'Tienes un nuevo aviso. Inicia sesión para consultarlo.',icon:notificationIcon,badge:notificationIcon,tag:'notice-'+n.id,actions,data:{url,user:n.user,day:n.day,category:n.category}});
})())});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{
 const data=event.notification.data||{},url=['reminders','deadline'].includes(data.category)?'/?registro=1':'/?avisos=1';
 if(event.action==='checkin'&&['reminders','deadline'].includes(data.category)){
  const me=await currentAccount();if(!me||me.user.id!==data.user||me.today!==data.day){await openDestination('/?registro=1');return}
  if(me.todayRecord){await self.registration.showNotification('Llegada ya registrada',{body:'Tu llegada de hoy ya quedó registrada a las '+me.todayRecord.at+'.',icon:notificationIcon,tag:'checkin-result',data:{url:'/?registro=1',category:'reminders'}});return}
  try{
   const response=await fetch('/api/checkin',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'}),result=await response.json();
   if(response.ok&&result.location_required){await openDestination('/?registro=1');return}
   if(response.ok){await self.registration.showNotification('Llegada registrada',{body:'Hora: '+result.at+' · '+result.status+(result.status==='Retardo'?'. Abre la app para explicar el motivo.':''),icon:notificationIcon,tag:'checkin-result',data:{url:'/?registro=1',category:'reminders',user:me.user.id,day:me.today}});if(result.status==='Retardo')await openDestination('/?registro=1&demora=1');return}
   await self.registration.showNotification('No se registró la llegada',{body:result.error||'Abre la app para completar la verificación.',icon:notificationIcon,tag:'checkin-result',data:{url:'/?registro=1',category:'reminders'}});return;
  }catch{await self.registration.showNotification('Sin conexión',{body:'No se confirmó tu llegada. Abre la app y vuelve a intentarlo.',icon:notificationIcon,tag:'checkin-result',data:{url:'/?registro=1',category:'reminders'}});return}
 }
 await openDestination(url);
})())});
