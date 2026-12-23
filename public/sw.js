// Never cache API responses, login sessions, salary, attendance, or location.
const BASE=self.registration.scope?new URL(self.registration.scope).pathname:'/';
const CACHE='puntual-offline-3:'+BASE;
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.add(BASE+'offline.html')).catch(()=>{}).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==self.location.origin||!u.pathname.startsWith(BASE)||u.pathname.startsWith(BASE+'api/')||event.request.mode!=='navigate')return;
 event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>caches.open(CACHE).then(c=>c.match(BASE+'offline.html'))));
});

// Several institutions can share one installed app; only touch the windows that belong to this one.
const workspaceOf=path=>path.match(/^\/i\/[a-z0-9-]+\//)?.[0]||(path==='/app/'?'/app/':'/');
const ownWindow=c=>{const url=new URL(c.url);return url.origin===self.location.origin&&workspaceOf(url.pathname)===BASE};
function prasDestination(period){return '/?pras=1'+(/^H5[0-9]{3}-(0[1-9]|1[0-3])$/.test(period||'')?'&period='+encodeURIComponent(period):'')}
async function currentAccount(){try{const response=await fetch(BASE+'api/me',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(5000)});return response.ok?await response.json():null}catch{return null}}
// A notification tap hands off a short-lived, single-use intent through this worker.
const checkinIntents=new Map();
function queueCheckinIntent(intent){for(const [key,value] of checkinIntents)if(value.expiresAt<Date.now())checkinIntents.delete(key);const ticket=crypto.randomUUID();checkinIntents.set(ticket,{...intent,expiresAt:Date.now()+120000});return ticket}
async function openDestination(url,intent=null){
 const destination=new URL(BASE+url.replace(/^\//,''),self.location.origin),ticket=intent?queueCheckinIntent(intent):'';if(ticket)destination.searchParams.set('registro_aviso',ticket);
 const target=destination.pathname+destination.search,windows=await clients.matchAll({type:'window',includeUncontrolled:true}),windowClient=windows.find(ownWindow);
 const message={type:destination.searchParams.has('registro')?'OPEN_CHECKIN':destination.searchParams.has('pras')?'OPEN_PRAS':destination.searchParams.size===0?'OPEN_HOME':'OPEN_NOTICES',period:destination.searchParams.get('period'),seder:destination.searchParams.get('seder')||'',askLateReason:destination.searchParams.has('demora'),...(ticket?{ticket}:{})};
 if(windowClient){await windowClient.focus();windowClient.postMessage(message)}else{const opened=await clients.openWindow(target);if(opened&&ticket)opened.postMessage(message)}
}
self.addEventListener('message',event=>{
 if(event.data?.type!=='CLAIM_CHECKIN_INTENT'||typeof event.data.ticket!=='string'||!event.source?.postMessage)return;
 let origin;try{origin=new URL(event.source.url).origin}catch{return}if(origin!==self.location.origin||!new URL(event.source.url).pathname.startsWith(BASE))return;
 const ticket=event.data.ticket,intent=checkinIntents.get(ticket);checkinIntents.delete(ticket);
 event.source.postMessage(intent&&intent.expiresAt>=Date.now()?{type:'NOTIFICATION_CHECKIN_INTENT',ticket,intent}:{type:'CHECKIN_INTENT_UNAVAILABLE',ticket});
});

// The phone already prints the app's name: the title says what to do and the picture says what it is about.
const notificationIcon=BASE+'aviso-general.png',badge=BASE+'aviso-marca.png';
const pictures={reminders:'aviso-llegada.png',deadline:'aviso-limite.png',pras:'aviso-pras.png',done:'aviso-listo.png'},pictureFor=category=>pictures[category]?BASE+pictures[category]:notificationIcon;
const withPlace=(body,me)=>BASE!=='/'&&me?.institutionName?body+'\n'+me.institutionName:body;
self.addEventListener('push',event=>{event.waitUntil((async()=>{
 let n={};try{n=event.data.json()||{}}catch{}
 if(n.test===true){await self.registration.showNotification('Prueba de notificaciones',{body:'Así te llegarán los avisos en este teléfono.',icon:pictureFor('done'),badge,tag:BASE+'push-test',data:{url:'/'}});const windows=await clients.matchAll({type:'window',includeUncontrolled:true});windows.filter(ownWindow).forEach(client=>client.postMessage({type:'PUSH_TEST_RECEIVED',id:n.id}));return}
 const me=await currentAccount(),matching=me?.user?.id===n.user,url=['reminders','deadline'].includes(n.category)?'/?registro=1':n.category==='pras'?prasDestination(n.period):n.category==='custom'&&n.inbox===false?'/':'/?avisos=1';
 const actions=matching&&!n.seder&&['reminders','deadline'].includes(n.category)&&typeof Notification!=='undefined'&&Notification.maxActions>0?[{action:'checkin',title:'Registrar llegada'}]:[];
 await self.registration.showNotification(matching?n.title:'Tienes un aviso nuevo',{body:matching?withPlace(n.body,me):'Abre la app e inicia sesión para verlo.',icon:matching?pictureFor(n.category):notificationIcon,badge,lang:'es-MX',vibrate:n.category==='deadline'?[120,70,120,70,120]:[90,60,90],timestamp:Date.now(),renotify:true,tag:BASE+(['reminders','deadline'].includes(n.category)?'llegada-'+n.user+'-'+(n.seder||'')+'-'+n.day:'notice-'+n.id),actions,data:{url,seder:n.seder,id:n.id,user:n.user,day:n.day,period:n.period,inbox:n.inbox,category:n.category,tapToCheckin:matching&&n.tapToCheckin===true}});
})())});
// The browser may replace a push address by itself; keep the same account linked without asking again.
self.addEventListener('pushsubscriptionchange',event=>event.waitUntil((async()=>{
 const key=event.oldSubscription?.options?.applicationServerKey||event.newSubscription?.options?.applicationServerKey,subscription=event.newSubscription||(key?await self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key}):null);if(!subscription)return;
 await fetch(BASE+'api/push/subscribe',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:subscription.toJSON()})});
})().catch(()=>{})));
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{
 const data=event.notification.data||{},url=['reminders','deadline'].includes(data.category)?'/?registro=1':data.category==='pras'?prasDestination(data.period):data.category==='custom'&&data.inbox===false?'/':'/?avisos=1';
 if(/^[a-f0-9]{32}$/.test(data.seder||'')&&['reminders','deadline','pras'].includes(data.category)){await openDestination(url+'&seder='+data.seder);return}
 if(event.action==='checkin'&&['reminders','deadline'].includes(data.category)){
  const me=await currentAccount();if(!me||me.user.id!==data.user||me.today!==data.day){await openDestination('/?registro=1');return}
  if(me.todayRecord){await self.registration.showNotification('Llegada ya registrada',{body:'Tu llegada de hoy ya quedó registrada a las '+me.todayRecord.at+'.',icon:pictureFor('done'),badge,tag:BASE+'checkin-result',data:{url:'/?registro=1',category:'reminders'}});return}
  try{
   const response=await fetch(BASE+'api/checkin',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'}),result=await response.json();
   if((response.ok&&result.location_required)||result.reason_required){await openDestination('/?registro=1',{id:data.id||'checkin:'+data.user+':'+data.day,user:data.user,day:data.day});return}
   if(response.ok){await self.registration.showNotification('Llegada registrada',{body:'Hora: '+result.at+' · '+result.status+(result.status==='Retardo'?'. Abre la app para explicar el motivo.':''),icon:pictureFor('done'),badge,tag:BASE+'checkin-result',data:{url:'/?registro=1',category:'reminders',user:me.user.id,day:me.today}});if(result.status==='Retardo')await openDestination('/?registro=1&demora=1');return}
   await self.registration.showNotification('No se registró la llegada',{body:result.error||'Abre la app para completar la verificación.',icon:pictureFor('deadline'),badge,tag:BASE+'checkin-result',data:{url:'/?registro=1',category:'reminders'}});return;
  }catch{await self.registration.showNotification('Sin conexión',{body:'No se confirmó tu llegada. Abre la app y vuelve a intentarlo.',icon:pictureFor('deadline'),badge,tag:BASE+'checkin-result',data:{url:'/?registro=1',category:'reminders'}});return}
 }
 if(data.tapToCheckin===true&&['reminders','deadline'].includes(data.category)){await openDestination('/?registro=1',{id:data.id,user:data.user,day:data.day});return}
 await openDestination(url);
})())});
