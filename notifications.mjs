import {sederLink} from './seders.mjs';
import {providerCall,remainingBudget} from './institution.mjs';
import webpush from 'web-push';
const ready=new WeakMap();
export const notificationDefaults={general:true,vacations:true,incidents:true,reminders:true,deadline:true,pras:true,custom:true};
export async function notificationPreferences(e,user){const row=await e.DB.prepare('SELECT value FROM settings WHERE key=?').bind('notification-prefs:'+user).first();const stored=row?JSON.parse(row.value):{};return {...notificationDefaults,...stored,deadline:stored.deadline??stored.reminders??notificationDefaults.deadline}}
export async function ensureNotifications(e){if(!ready.has(e.DB)){const promise=e.DB.batch([
 e.DB.prepare('CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL)'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS notice_recipients(notice_id TEXT NOT NULL REFERENCES notices(id), user_id TEXT NOT NULL REFERENCES staff(id), read_at TEXT, PRIMARY KEY(notice_id,user_id))'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS notice_dismissals(user_id TEXT NOT NULL REFERENCES staff(id), notice_id TEXT NOT NULL REFERENCES notices(id), dismissed_at TEXT NOT NULL, PRIMARY KEY(user_id,notice_id))'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS push_subscriptions(endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES staff(id), subscription TEXT NOT NULL, created_at TEXT NOT NULL)'),
 e.DB.prepare('CREATE TABLE IF NOT EXISTS push_queue(notice_id TEXT NOT NULL, endpoint TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(notice_id,endpoint))')]);ready.set(e.DB,promise);promise.catch(()=>ready.delete(e.DB))}await ready.get(e.DB)}
export function validSubscription(s){try{const u=new URL(s.endpoint);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&(u.hostname==='fcm.googleapis.com'||u.hostname==='updates.push.services.mozilla.com'||u.hostname.endsWith('.push.apple.com')||u.hostname==='web.push.apple.com')&&s.endpoint.length<2048&&/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh)&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth)}catch{return false}}
export async function noticeStatements(e,actor,title,body,target=null,audience='employee',category='general',fixedId=null){await ensureNotifications(e);const people=target?[]:null;for(const id of target?[target].flat():[])people.push((await sederLink(e,id))?.account||id);const to=people&&JSON.stringify(people);const id=fixedId||crypto.randomUUID(),at=new Date().toISOString();return {id,statements:[e.DB.prepare('INSERT OR IGNORE INTO notices VALUES(?,?,?,?,?)').bind(id,title,body,at,actor),e.DB.prepare("INSERT OR IGNORE INTO notice_recipients(notice_id,user_id) SELECT ?,id FROM staff WHERE role=? AND active=1 AND NOT EXISTS(SELECT 1 FROM settings WHERE key='seder-link:'||staff.id AND json_extract(value,'$.primary')=0) AND (? IS NULL OR id IN (SELECT value FROM json_each(?)))").bind(id,audience,to,to),...(category==='general'?[]:[e.DB.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING').bind('notice-category:'+id,category)])]}}
export async function sendDevicePush(e,subscription,payload){
 if(!e.VAPID_PUBLIC_KEY||!e.VAPID_PRIVATE_KEY)return {accepted:false,code:'configuration'};
 if(!validSubscription(subscription))return {accepted:false,code:'subscription'};
 try{const request=webpush.generateRequestDetails(subscription,JSON.stringify(payload),{TTL:payload.test?300:86400,urgency:'high',vapidDetails:{subject:e.PUSH_CONTACT||'mailto:soporte@example.invalid',publicKey:e.VAPID_PUBLIC_KEY,privateKey:e.VAPID_PRIVATE_KEY}});
 if(remainingBudget()<2)return {accepted:false,code:'deferred'};providerCall();
 const response=await fetch(request.endpoint,{method:'POST',headers:request.headers,body:request.body,redirect:'manual',signal:AbortSignal.timeout(10000)});
 return {accepted:response.ok,status:response.status,code:response.ok?'accepted':[404,410].includes(response.status)?'expired':[401,403].includes(response.status)?'authorization':'provider'};
 }catch(error){console.error('Fallo de transporte push:',error?.name||'Error');return {accepted:false,code:'transport'}}
}
const pushRows='SELECT p.endpoint,p.subscription,p.user_id,n.id,n.title,n.body,(SELECT value FROM settings WHERE key=\'notice-category:\'||n.id) category,(SELECT value FROM settings WHERE key=\'notification-prefs:\'||p.user_id) prefs';
const allows=(prefs,category)=>{const saved=prefs?JSON.parse(prefs):{};return ({...notificationDefaults,...saved,deadline:saved.deadline??saved.reminders??notificationDefaults.deadline})[category]!==false};
// Sends what fits in this run and returns the rows that must be retried by the next scheduled run.
async function sendRows(e,rows){
 const later=[],expired=[];let next=0;
 await Promise.all(Array.from({length:Math.min(6,rows.length)},async()=>{while(next<rows.length){const s=rows[next++],category=s.category||'general';
  try{if(!allows(s.prefs,category))continue;const subscription=JSON.parse(s.subscription);if(!validSubscription(subscription))continue;
   if(remainingBudget()<4){later.push(s);continue}
   const result=await sendDevicePush(e,subscription,{id:s.id,title:s.title,body:s.body,user:s.user_id,category,...(['reminders','deadline'].includes(category)?{day:s.id.slice(-10),tapToCheckin:true}:{})});
   if(result.code==='expired')expired.push(s.endpoint);else if(!result.accepted){console.error('Entrega push no aceptada:',result.code,result.status||0);if(['deferred','transport','provider'].includes(result.code))later.push(s)}
  }catch{console.error('Entrega push pendiente; aviso conservado en la app')}
 }}));
 if(expired.length)await e.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint IN (SELECT value FROM json_each(?))').bind(JSON.stringify(expired)).run();
 return later;
}
export async function deliverNotice(e,id){
 if(!e.VAPID_PUBLIC_KEY||!e.VAPID_PRIVATE_KEY)return;await ensureNotifications(e);
 const {results}=await e.DB.prepare(pushRows+' FROM notices n JOIN notice_recipients r ON r.notice_id=n.id JOIN push_subscriptions p ON p.user_id=r.user_id JOIN staff s ON s.id=p.user_id WHERE n.id=? AND s.active=1').bind(id).all();
 const later=await sendRows(e,results);
 if(later.length)await e.DB.prepare('INSERT OR IGNORE INTO push_queue SELECT ?,value,1 FROM json_each(?)').bind(id,JSON.stringify(later.map(x=>x.endpoint))).run();
}
export async function drainPushQueue(e){
 if(!e.VAPID_PUBLIC_KEY||!e.VAPID_PRIVATE_KEY||remainingBudget()<10)return;await ensureNotifications(e);
 const queued=(await e.DB.prepare('SELECT notice_id,endpoint,attempts FROM push_queue ORDER BY attempts LIMIT 35').all()).results;if(!queued.length)return;
 const keys=JSON.stringify(queued.map(x=>[x.notice_id,x.endpoint]));
 const {results}=await e.DB.prepare(pushRows+" FROM json_each(?) k JOIN notices n ON n.id=json_extract(k.value,'$[0]') JOIN push_subscriptions p ON p.endpoint=json_extract(k.value,'$[1]') JOIN staff s ON s.id=p.user_id WHERE s.active=1 AND EXISTS(SELECT 1 FROM notice_recipients r WHERE r.notice_id=n.id AND r.user_id=p.user_id)").bind(keys).all();
 // Count the attempt before sending: an interrupted run must not repeat a delivered notice forever.
 await e.DB.prepare("UPDATE push_queue SET attempts=attempts+1 WHERE (notice_id,endpoint) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))").bind(keys).run();
 const later=new Set((await sendRows(e,results)).map(x=>x.id+'|'+x.endpoint)),done=queued.filter(x=>!later.has(x.notice_id+'|'+x.endpoint)||x.attempts>=5);
 if(done.length)await e.DB.prepare("DELETE FROM push_queue WHERE (notice_id,endpoint) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))").bind(JSON.stringify(done.map(x=>[x.notice_id,x.endpoint]))).run();
}

// Personal reminders use short-lived delivery markers, never the institutional inbox.
const remindersReady=new WeakMap();
export async function ensurePersonalReminders(e){if(!remindersReady.has(e.DB)){const pending=e.DB.batch([
 e.DB.prepare('CREATE TABLE IF NOT EXISTS reminder_dispatches(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),category TEXT NOT NULL,day TEXT NOT NULL,attempts INTEGER NOT NULL,last_attempt INTEGER NOT NULL,delivered INTEGER NOT NULL DEFAULT 0)'),
 e.DB.prepare('CREATE INDEX IF NOT EXISTS reminder_dispatch_day ON reminder_dispatches(day)')
]);remindersReady.set(e.DB,pending);pending.catch(()=>remindersReady.delete(e.DB))}await remindersReady.get(e.DB)}
// Claims, sends and confirms a whole group with three queries, whatever its size.
export async function deliverPersonalReminders(e,items){
 const capacity=remainingBudget()-4,chosen=[];let calls=0;
 for(const item of items){if(item.preferences[item.notice.category]===false)continue;const devices=item.subscriptions.flatMap(x=>{try{const parsed=JSON.parse(x.subscription);return validSubscription(parsed)?[{endpoint:x.endpoint,parsed}]:[]}catch{return []}});if(!devices.length)continue;if(calls+devices.length>capacity)break;calls+=devices.length;chosen.push({notice:item.notice,devices})}
 if(!chosen.length)return 0;
 const now=Date.now(),claimed=new Set((await e.DB.prepare("INSERT INTO reminder_dispatches SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),1,?,0 FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET attempts=attempts+1,last_attempt=excluded.last_attempt WHERE delivered=0 AND attempts<3 AND last_attempt<=? RETURNING id").bind(now,JSON.stringify(chosen.map(x=>[x.notice.id,x.notice.user,x.notice.category,x.notice.day])),now-60000).all()).results.map(x=>x.id));
 const jobs=chosen.filter(x=>claimed.has(x.notice.id)).flatMap(x=>x.devices.map(device=>({notice:x.notice,device}))),accepted=new Set(),expired=[];let next=0;
 await Promise.all(Array.from({length:Math.min(6,jobs.length)},async()=>{while(next<jobs.length){const {notice,device}=jobs[next++],result=await sendDevicePush(e,device.parsed,notice);if(result.accepted)accepted.add(notice.id);else if(result.code==='expired')expired.push(device.endpoint)}}));
 if(accepted.size)await e.DB.prepare('UPDATE reminder_dispatches SET delivered=1 WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...accepted])).run();
 if(expired.length)await e.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint IN (SELECT value FROM json_each(?))').bind(JSON.stringify(expired)).run();
 return chosen.length;
}
