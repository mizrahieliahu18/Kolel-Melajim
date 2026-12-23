import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
const q=(sql,args=[])=>({bind:(...p)=>q(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)});
let lock=Promise.resolve();const env={DB:{prepare:sql=>q(sql),batch:ss=>{const f=lock.then(async()=>{db.exec('BEGIN');try{const a=[];for(const s of ss)a.push(await s.run());db.exec('COMMIT');return a}catch(e){db.exec('ROLLBACK');throw e}});lock=f.catch(()=>{});return f}},CODE_SECRET:'a'.repeat(64),SETUP_SECRET:'b'.repeat(64),ADMIN_TOTP_SECRET:base32(new TextEncoder().encode('12345678901234567890'))};
const origin='https://test.example',pass='FicticioSeguridad123!',RealDate=Date;let tests=0;
const freeze=instant=>{const time=RealDate.parse(instant);globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[time]))}static now(){return time}}};
async function req(path,data,cookie='',ip='192.0.2.5',headers={}){return worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json','CF-Connecting-IP':ip,...headers},body:data===undefined?undefined:JSON.stringify(data)}),env)}
async function check(path,data,cookie='',status=200,ip='192.0.2.5',headers={}){const r=await req(path,data,cookie,ip,headers);assert.equal(r.status,status,path+': '+await r.clone().text());tests++;return r}
const login=async(name,admin=false)=>{const r=await check('login',{username:name,password:pass,...(admin?{code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))}:{})});return r.headers.get('set-cookie').split(';')[0]};
try{
 freeze('2026-09-15T14:00:00Z');await check('bootstrap',{secret:env.SETUP_SECRET,password:pass});let admin=await login('admin',true);
 await check('network',{},admin);await check('geofence',{lat:19.4,lon:-99.1,accuracy:4,radius:80},admin);
 for(const username of ['auditoria-a','auditoria-b'])await check('staff',{name:username,username,password:pass,entry:'09:00',grace:0},admin);
 const a=await login('auditoria-a'),b=await login('auditoria-b');
 const ma=await(await check('me',undefined,a)).json(),mb=await(await check('me',undefined,b)).json();
 assert.notEqual(ma.user.id,mb.user.id);
 const cross=await(await check('me?id='+mb.user.id,undefined,a)).json();assert.equal(cross.user.id,ma.user.id);assert.ok(!JSON.stringify(cross).includes(mb.user.id));
 await check('pay-rate',{id:ma.user.id,period:ma.period.id,amount_cents:1000000},admin);
 await check('pay-rate',{id:mb.user.id,period:ma.period.id,amount_cents:1000000},admin);
 // Header spoof on an unauthorized network does not give Wi-Fi proof; only the edge-set header is used.
 const pending=await(await check('checkin',{at:'00:00',day:'2020-01-01',user_id:mb.user.id},a,200,'192.0.2.8',{'X-Forwarded-For':'192.0.2.5'})).json();
 assert.equal(pending.location_required,true);
 await check('location-check',{token:pending.token,lat:19.4,lon:-99.1,accuracy:5},b,403,'192.0.2.8');
 // Requests from another origin cannot issue or consume a location challenge.
 await check('location-check',{token:pending.token,lat:19.4,lon:-99.1,accuracy:5},a,403,'192.0.2.8',{origin:'https://otro.example'});
 freeze('2026-09-16T05:59:30Z');const atMidnight=await(await check('checkin',{reason:'x'},a,200,'192.0.2.8')).json();
 freeze('2026-09-16T06:00:10Z');await check('location-check',{token:atMidnight.token,lat:19.4,lon:-99.1,accuracy:5},a,403,'192.0.2.8');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance').get().n,0);
 // Concurrent duplicate submissions: exactly one signed record and one audit event.
 for(const day of ['2026-09-15'])await req('incidents',{day,reason:'Corte de señal'},a);
 const attempts=await Promise.all([req('checkin',{at:'00:00',user_id:mb.user.id},a),req('checkin',{at:'01:00'},a)]);
 assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);tests+=2;
 const record=db.prepare('SELECT * FROM attendance').get();assert.equal(record.user_id,ma.user.id);assert.equal(record.day,'2026-09-16');assert.equal(record.at,'00:00:10');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit WHERE action='Llegada acreditada'").get().n,1);
 // Tamper with original record and require failure until restored.
 db.prepare("UPDATE attendance SET status='Retardo'").run();await check('me',undefined,a,409);db.prepare('UPDATE attendance SET status=?').run(record.status);
 // Closure cannot be triggered by an employee, and the database blocks late inserts for closed dates.
 freeze('2026-10-12T16:00:00Z');admin=await login('admin',true);const a2=await login('auditoria-a');
 await check('close',{period:ma.period.id},a2,403);await check('close',{period:ma.period.id},admin);
 assert.throws(()=>db.prepare('INSERT INTO attendance VALUES(?,?,?,?,?,?)').run(mb.user.id,'2026-09-16','00:01:00','Conexión autorizada','Puntual','fake'),/Periodo cerrado/);tests++;
 assert.throws(()=>db.prepare('INSERT INTO verification_failures VALUES(?,?,?,?)').run(mb.user.id,'2026-09-16','00:01:00','fake'),/Periodo cerrado/);tests++;
 // Closed report and identity isolation.
 await check('incidents',{day:'2026-09-17',reason:'Prueba de intento de alterar cierre'},a2,409);
 const frozen=await(await check('report?period='+ma.period.id,undefined,admin)).json();assert.ok(frozen.closedAt);
 const own=await(await check('me?period='+ma.period.id+'&id='+mb.user.id,undefined,a2)).json();assert.equal(own.user.id,ma.user.id);assert.ok(!JSON.stringify(own).includes(mb.user.id));
 console.log(tests+' comprobaciones de auditoría adicionales: aislamiento, origen, desafío al cambiar de día, duplicado concurrente, firma, cierre y restricciones SQL.');
}finally{globalThis.Date=RealDate;db.close()}
