import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createECDH,randomBytes} from 'node:crypto';
import webpush from 'web-push';
import {ensureNotifications,noticeStatements,deliverNotice,validSubscription} from './notifications.mjs';
const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);CREATE TABLE staff(id TEXT PRIMARY KEY, role TEXT, active INTEGER); INSERT INTO staff VALUES('one','employee',1),('archived','employee',0),('admin','admin',1)");
const wrap=(sql,args=[])=>({bind:(...v)=>wrap(sql,v),run:async()=>db.prepare(sql).run(...args),first:async()=>db.prepare(sql).get(...args),all:async()=>({results:db.prepare(sql).all(...args)})});
const keys=webpush.generateVAPIDKeys(),e={DB:{prepare:sql=>wrap(sql),batch:async entries=>{db.exec('BEGIN');try{for(const x of entries)await x.run();db.exec('COMMIT')}catch(err){db.exec('ROLLBACK');throw err}}},VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey};
await ensureNotifications(e);const n=await noticeStatements(e,'admin','Aviso','Texto institucional de prueba');await e.DB.batch(n.statements);assert.equal(db.prepare('SELECT COUNT(*) n FROM notice_recipients').get().n,1);
const receiver=createECDH('prime256v1');receiver.generateKeys();const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test-only',keys:{p256dh:receiver.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
assert.ok(validSubscription(sub));assert.ok(!validSubscription({...sub,endpoint:'https://fcm.googleapis.com.evil.example/send'}));assert.ok(!validSubscription({...sub,endpoint:'https://127.0.0.1/send'}));
db.prepare('INSERT INTO push_subscriptions VALUES(?,?,?,?)').run(sub.endpoint,'one',JSON.stringify(sub),new Date().toISOString());
const original=globalThis.fetch;let sent=0;try{globalThis.fetch=async(url,request)=>{sent++;assert.equal(url,sub.endpoint);assert.match(request.headers.Authorization,/^vapid /);assert.ok(Buffer.isBuffer(request.body));assert.ok(!request.body.includes(Buffer.from('Texto institucional')));return new Response('',{status:201})};await deliverNotice(e,n.id);assert.equal(sent,1);db.prepare('INSERT INTO settings VALUES(?,?)').run('notification-prefs:one',JSON.stringify({general:false}));await deliverNotice(e,n.id);assert.equal(sent,1);db.prepare('DELETE FROM settings WHERE key=?').run('notification-prefs:one');globalThis.fetch=async()=>new Response('',{status:410});await deliverNotice(e,n.id);assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n,0)}finally{globalThis.fetch=original}
console.log('Notificaciones: destinatarios activos, rechazo de endpoints ajenos, cifrado Web Push y baja de suscripciones vencidas comprobados.');
