import webpush from 'web-push';
const ready=new WeakMap();
export const notificationDefaults={general:true,vacations:true,incidents:true,reminders:true,deadline:true};
export async function notificationPreferences(e,user){const row=await e.DB.prepare('SELECT value FROM settings WHERE key=?').bind('notification-prefs:'+user).first();const stored=row?JSON.parse(row.value):{};return {...notificationDefaults,...stored,deadline:stored.deadline??stored.reminders??notificationDefaults.deadline}}
export async function ensureNotifications(e){if(!ready.has(e.DB)){const promise=e.DB.batch([
 e.DB.prepare('CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL)'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS notice_recipients(notice_id TEXT NOT NULL REFERENCES notices(id), user_id TEXT NOT NULL REFERENCES staff(id), read_at TEXT, PRIMARY KEY(notice_id,user_id))'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS notice_dismissals(user_id TEXT NOT NULL REFERENCES staff(id), notice_id TEXT NOT NULL REFERENCES notices(id), dismissed_at TEXT NOT NULL, PRIMARY KEY(user_id,notice_id))'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS push_subscriptions(endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES staff(id), subscription TEXT NOT NULL, created_at TEXT NOT NULL)')]);ready.set(e.DB,promise);promise.catch(()=>ready.delete(e.DB))}await ready.get(e.DB)}
export function validSubscription(s){try{const u=new URL(s.endpoint);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&(u.hostname==='fcm.googleapis.com'||u.hostname==='updates.push.services.mozilla.com'||u.hostname.endsWith('.push.apple.com')||u.hostname==='web.push.apple.com')&&s.endpoint.length<2048&&/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh)&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth)}catch{return false}}
export async function noticeStatements(e,actor,title,body,target=null,audience='employee',category='general',fixedId=null){await ensureNotifications(e);const id=fixedId||crypto.randomUUID(),at=new Date().toISOString();return {id,statements:[e.DB.prepare('INSERT OR IGNORE INTO notices VALUES(?,?,?,?,?)').bind(id,title,body,at,actor),e.DB.prepare("INSERT OR IGNORE INTO notice_recipients(notice_id,user_id) SELECT ?,id FROM staff WHERE role=? AND active=1 AND (? IS NULL OR id=?)").bind(id,audience,target,target),e.DB.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind('notice-category:'+id,category)]}}
export async function sendDevicePush(e,subscription,payload){
 if(!e.VAPID_PUBLIC_KEY||!e.VAPID_PRIVATE_KEY)return {accepted:false,code:'configuration'};
 if(!validSubscription(subscription))return {accepted:false,code:'subscription'};
 try{const request=webpush.generateRequestDetails(subscription,JSON.stringify(payload),{TTL:payload.test?300:86400,urgency:'high',vapidDetails:{subject:'https://puntual-institucion.kolelmelajim.workers.dev',publicKey:e.VAPID_PUBLIC_KEY,privateKey:e.VAPID_PRIVATE_KEY}});
 const response=await fetch(request.endpoint,{method:'POST',headers:request.headers,body:request.body,redirect:'manual',signal:AbortSignal.timeout(10000)});
 return {accepted:response.ok,status:response.status,code:response.ok?'accepted':[404,410].includes(response.status)?'expired':[401,403].includes(response.status)?'authorization':'provider'};
 }catch(error){console.error('Fallo de transporte push:',error?.name||'Error');return {accepted:false,code:'transport'}}
}
export async function deliverNotice(e,id){
 if(!e.VAPID_PUBLIC_KEY||!e.VAPID_PRIVATE_KEY)return;
 const n=await e.DB.prepare('SELECT * FROM notices WHERE id=?').bind(id).first();if(!n)return;const category=(await e.DB.prepare('SELECT value FROM settings WHERE key=?').bind('notice-category:'+id).first())?.value||'general';
 const {results}=await e.DB.prepare('SELECT p.* FROM push_subscriptions p JOIN notice_recipients r ON r.user_id=p.user_id JOIN staff s ON s.id=p.user_id WHERE r.notice_id=? AND s.active=1').bind(id).all();
 for(const s of results){try{if((await notificationPreferences(e,s.user_id))[category]===false)continue;const subscription=JSON.parse(s.subscription);if(!validSubscription(subscription))continue;const result=await sendDevicePush(e,subscription,{id,title:n.title,body:n.body,user:s.user_id,category,...(['reminders','deadline'].includes(category)?{day:id.slice(-10),tapToCheckin:true}:{})});if(result.code==='expired')await e.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(s.endpoint).run();else if(!result.accepted)console.error('Entrega push no aceptada:',result.code,result.status||0)}catch{console.error('Entrega push pendiente; aviso conservado en la app')}}
}
