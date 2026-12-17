import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
import {toHebrew,period} from './hebrew.mjs';
import {expandPaidDays} from './paid-repeat.mjs';
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)});
const env={DB:{prepare:sql=>wrap(sql),batch:async ss=>{db.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'x'.repeat(64),SETUP_SECRET:'z'.repeat(64),ADMIN_TOTP_SECRET:base32(new TextEncoder().encode('12345678901234567890'))};
const RealDate=Date,origin='https://test.example';let count=0;
const freeze=day=>{const ms=RealDate.parse(day+'T18:00:00Z');globalThis.Date=class extends RealDate{constructor(...v){super(...(v.length?v:[ms]))}static now(){return ms}}};
async function request(path,data,cookie='',status=200){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,'Content-Type':'application/json',cookie,'CF-Connecting-IP':'192.0.2.4'},body:data===undefined?undefined:JSON.stringify(data)}),env);const j=await r.json();assert.equal(r.status,status,path+' '+JSON.stringify(j));count++;return {r,j}}
const call=async(...args)=>(await request(...args)).j;
async function login(username){const result=await request('login',{username,password:'Password123!',...(username==='admin'?{code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))}:{})});return result.r.headers.get('set-cookie').split(';')[0]}
try{
 freeze('2026-12-17');await call('bootstrap',{secret:env.SETUP_SECRET,password:'Password123!'});let admin=await login('admin');
 const users=[];for(const username of ['alpha','beta','gamma']){await call('staff',{name:username,username,password:'Password123!',entry:'09:00',grace:10,weekdays:'0,1,2,3,4,5',start_day:'2026-12-01'},admin);const cookie=await login(username),me=await call('me',undefined,cookie);users.push({cookie,id:me.user.id});await call('pay-rate',{id:me.user.id,period:me.period.id,amount_cents:1200000},admin)}
 freeze('2026-12-18');admin=await login('admin');const p=period(toHebrew('2026-12-17').id);
 const report=async id=>(await call('report?period='+p.id,undefined,admin)).data.find(u=>u.user.id===id).payment;
 const before=await report(users[0].id);assert.equal(before.discountCents,40000);
 await call('incidents',{day:'2026-12-17',reason:'Consulta médica programada.'},users[0].cookie);
 const held=await report(users[0].id);assert.equal(held.discountCents,0);assert.equal(held.pendingIncidents,1);
 const incoming=(await call('notifications',undefined,admin)).notices.find(n=>n.title==='Incidencia pendiente');assert.ok(incoming.body.includes('alpha'));assert.equal(incoming.read_at,null);
 assert.ok(!(await call('notifications',undefined,users[1].cookie)).notices.some(n=>n.id===incoming.id));
 await call('incidents/review',{id:users[0].id,day:'2026-12-17',status:'Rechazada'},admin);assert.equal((await report(users[0].id)).discountCents,40000);
 await call('incidents',{day:'2026-12-17',reason:'Permiso autorizado previamente.'},users[1].cookie);await call('incidents/review',{id:users[1].id,day:'2026-12-17',status:'Aceptada'},admin);assert.equal((await report(users[1].id)).discountCents,0);
 await call('incidents',{day:'2026-12-17',reason:'Pendiente de comprobante médico.'},users[2].cookie);
 await call('paid-days',{id:users[0].id,start_day:'2026-12-16',end_day:'2026-12-16',kind:'Vacaciones',repeat:'annual',note:'Solo visible para administración.'},admin);
 let configured=(await call('paid-days',undefined,admin)).days.find(d=>d.repeat==='annual');assert.ok(configured);assert.equal(configured.note,'Solo visible para administración.');
 const metadata=()=>db.prepare("SELECT key,value FROM settings WHERE key LIKE 'paid-repeat:%'").all();
 const annualBefore=expandPaidDays([],metadata(),{start:'2027-01-01',end:'2029-01-01'}).filter(x=>x.id===configured.id);assert.ok(annualBefore.length);
 await call('paid-days/edit',{record_id:configured.id,id:users[0].id,start_day:'2026-12-22',end_day:'2026-12-23',kind:'Vacaciones',repeat:'annual',note:'Fechas corregidas.'},admin);
 assert.ok(expandPaidDays([],metadata(),{start:'2026-12-16',end:'2026-12-16'}).some(x=>x.id===configured.id));
 const afterEdit=expandPaidDays([],metadata(),{start:'2027-01-01',end:'2029-01-01'}).filter(x=>x.id===configured.id);assert.ok(afterEdit.length);assert.notEqual(afterEdit[0].start_day,annualBefore[0].start_day);
 await call('paid-days/remove',{id:configured.id},admin);assert.ok(!(await call('paid-days',undefined,admin)).days.some(x=>x.id===configured.id));assert.ok(!expandPaidDays([],metadata(),{start:'2027-01-01',end:'2029-01-01'}).some(x=>x.id===configured.id));assert.ok(expandPaidDays([],metadata(),{start:'2026-12-16',end:'2026-12-16'}).some(x=>x.id===configured.id));
 await call('paid-days',{id:users[0].id,start_day:'2026-12-24',end_day:'2026-12-24',kind:'Vacaciones',repeat:'once'},admin);assert.ok(!expandPaidDays([],metadata(),{start:'2027-01-01',end:'2029-01-01'}).some(x=>x.repeat==='once'));
 freeze(p.nextPayDate);admin=await login('admin');await call('close',{period:p.id},admin,409);
 console.log(count+' comprobaciones HTTP: incidencia privada al administrador, pendiente sin descuento, aceptación/rechazo, cierre bloqueado y vacaciones anuales editables sin alterar el pasado.');
}finally{globalThis.Date=RealDate}
