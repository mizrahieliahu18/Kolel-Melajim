import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
import {toHebrew,period,holiday,absenceEstimate,monthDays,monthOrder,leap} from './hebrew.mjs';
const fmt=new Intl.DateTimeFormat('en-u-ca-hebrew',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const map={Nisan:1,Iyar:2,Sivan:3,Tamuz:4,Tammuz:4,Av:5,Elul:6,Tishri:7,Tishrei:7,Heshvan:8,Cheshvan:8,Kislev:9,Tevet:10,Shevat:11,Adar:12,'Adar I':12,'Adar II':13};
let dateChecks=0;
for(let d=new Date('2000-01-01T12:00:00Z');d<new Date('2100-01-01T12:00:00Z');d.setUTCDate(d.getUTCDate()+1)){const h=toHebrew(d.toISOString().slice(0,10)),p=Object.fromEntries(fmt.formatToParts(d).map(a=>[a.type,a.value]));assert.equal(h.year,+p.year);assert.equal(h.day,+p.day);assert.equal(h.month,map[p.month]);dateChecks++}
assert.equal(period('H5787-07').start,'2026-09-12');assert.equal(period('H5787-07').length,30);assert.equal(period('H5787-10').length,29);
assert.equal(leap(5787),true);assert.equal(monthDays(5787,12),30);assert.equal(monthDays(5787,13),29);assert.equal(monthOrder(5788).includes(13),false);
assert.equal(holiday(toHebrew('2026-09-21')),'Yom Kipur');assert.equal(holiday(toHebrew('2026-09-28'),'chol'),'Jol Hamoed Sucot');assert.equal(holiday(toHebrew('2026-09-28'),'yomtov'),'');
assert.equal(holiday({year:5787,month:13,day:14},'chol_purim'),'Purim');assert.equal(holiday({year:5787,month:12,day:14},'chol_purim'),'');assert.equal(holiday({year:5787,month:13,day:15},'chol_purim'),'');assert.equal(holiday({year:5787,month:9,day:25},'chol_purim'),'');
assert.equal(absenceEstimate(1200000,2).netCents,1120000);assert.equal(absenceEstimate(1000000,3).discountCents,100000);
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)});
const env={DB:{prepare:sql=>wrap(sql),batch:async ss=>{db.exec('BEGIN');try{const a=[];for(const s of ss)a.push(await s.run());db.exec('COMMIT');return a}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'c'.repeat(64),SETUP_SECRET:'d'.repeat(64),ADMIN_TOTP_SECRET:base32(crypto.getRandomValues(new Uint8Array(20)))};
const origin='https://test.example',RealDate=Date;
function freeze(day,time='14:00:00'){const instant=RealDate.parse(day+'T'+time+'Z');globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[instant]))}static now(){return instant}}}
let checks=0;
async function request(path,data,cookie='',status=200,ip='192.0.2.5'){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json','CF-Connecting-IP':ip},body:data===undefined?undefined:JSON.stringify(data)}),env);assert.equal(r.status,status,path+' '+r.status);checks++;return r}
async function call(...args){return (await request(...args)).json()}
async function login(user,admin=false){const r=await request('login',{username:user,password:'examplePassword123!',...(admin?{code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))}:{})});return r.headers.get('set-cookie').split(';')[0]}
try{
 freeze('2026-09-12');
 await call('bootstrap',{secret:env.SETUP_SECRET,password:'examplePassword123!'});
 const admin=await login('admin',true);
 await call('branding',{name:'Kolel Melajim · EJEMPLO FICTICIO'},admin);
 await call('network',{},admin);await call('geofence',{lat:19.4,lon:-99.1,accuracy:4,radius:80},admin);
 await call('staff',{name:'Ejemplo A',username:'examplea',password:'examplePassword123!',entry:'09:00',grace:5,weekdays:'0,1,2,3,4,5,6'},admin);
 await call('staff',{name:'Ejemplo B',username:'exampleb',password:'examplePassword123!',entry:'09:00',grace:5,weekdays:'0,1,2,3,4,5,6'},admin);
 await call('staff',{name:'Ejemplo C',username:'examplec',password:'examplePassword123!',entry:'09:00',grace:5,start_day:'2026-09-27'},admin);
 const list=await call('staff',undefined,admin),a=list.staff[0].id,b=list.staff[1].id,c=list.staff[2].id;
 assert.equal(list.staff[2].weekdays,'0,1,2,3,4,5');
 await call('pay-rate',{id:c,period:'H5787-07',amount_cents:1200000},admin);
 const ec=await login('examplec');let cm=await call('me',undefined,ec);assert.equal(cm.todayEx.status,'Aún no inicia');assert.equal(cm.payment.coveredDays,15);assert.equal(cm.payment.netCents,600000);await call('checkin',{},ec,409);
 await call('paid-days',{id:c,start_day:'2026-10-05',end_day:'2026-10-05',kind:'Vacaciones'},admin);
 const ex=await call('paid-days',undefined,admin);await call('paid-days/remove',{id:ex.days[0].id},ec,403);await call('paid-days/remove',{id:ex.days[0].id},admin);
 
 await call('schedules',{id:a,weekday:3,start_day:'2026-09-16',end_day:'2026-09-16',entry:'08:00',grace:5},admin);
 await call('schedules',{id:a,weekday:6,start_day:'2026-09-16',entry:'08:00',grace:0},admin,400);
 await call('schedules',{id:a,weekday:3,start_day:'2026-09-12',entry:'08:00',grace:0},admin,400);
 await call('pay-rate',{id:a,period:'H5787-07',amount_cents:1200000},admin);
 await call('pay-rate',{id:b,period:'H5787-07',amount_cents:900000},admin);
 await call('calendar-policy',{period:'H5787-07',holiday_mode:'chol_purim',unverified_absence:0,pay_rule:'day1'},admin,400);
 await call('paid-days',{id:a,start_day:'2026-09-14',end_day:'2026-09-15',kind:'Vacaciones',note:'Privada'},admin);
 await call('paid-days',{id:'',start_day:'2026-09-22',end_day:'2026-09-22',kind:'Festivo'},admin);
 let ea=await login('examplea');
 await call('pay-rate',undefined,ea,403);await call('paid-days',undefined,ea,403);await call('pay-rate',{id:a,period:'H5787-07',amount_cents:0},ea,403);
 let me=await call('me',undefined,ea);assert.equal(me.todayEx.status,'Shabat');assert.equal(me.payment.baseCents,1200000);assert.equal(me.payment.netCents,1200000);assert.equal(me.period.id,'H5787-07');assert.equal(me.payment.dailyCents,40000);assert.equal(me.payment.payDate,'2026-10-11'); // verified below against period boundaries
 await call('checkin',{},ea,409);
 freeze('2026-09-14');ea=await login('examplea');me=await call('me',undefined,ea);assert.equal(me.todayEx.status,'Vacaciones');assert.equal(me.rows.find(r=>r.day==='2026-09-13').status,'Festivo');assert.equal(me.payment.absences,0);await call('checkin',{},ea,409);
 freeze('2026-09-16','13:50:00');ea=await login('examplea');assert.equal((await call('me',undefined,ea)).todaySchedule.entry,'08:00');assert.equal((await call('checkin',{reason:'x'},ea)).status,'Puntual');
 freeze('2026-09-17','15:20:00');ea=await login('examplea');assert.equal((await call('me',undefined,ea)).todaySchedule.entry,'09:00');assert.equal((await call('checkin',{reason:'x'},ea)).status,'Retardo');
 freeze('2026-09-18');ea=await login('examplea');const t=await call('checkin',{reason:'x'},ea,200,'192.0.2.8');await call('location-check',{token:t.token,unavailable:true,reason:'x'},ea,403,'192.0.2.8');
 freeze('2026-09-20');ea=await login('examplea');const owed=await call('checkin',{reason:'x'},ea,428,'192.0.2.8');assert.equal(owed.unverified_day,'2026-09-18');assert.equal((await call('me',undefined,ea)).pendingUnverified,'2026-09-18');assert.equal((await call('incidents',{day:'2026-09-18',reason:'Sin señal'},ea)).automatic,true);await call('checkin',{reason:'x'},ea,200,'192.0.2.8'); // se corta la conexión antes de responder al desafío
 freeze('2026-09-23');ea=await login('examplea');me=await call('me',undefined,ea);assert.equal(me.rows.find(r=>r.day==='2026-09-22').status,'Festivo');assert.equal(me.rows.find(r=>r.day==='2026-09-18').status,'No verificado');assert.equal(me.rows.find(r=>r.day==='2026-09-20').status,'No verificado');assert.equal(me.rows.find(r=>r.day==='2026-09-20').proof,'Verificación de ubicación iniciada, pendiente de completar');assert.equal(me.summary.unverified,2);assert.equal(me.summary.late,1);assert.equal(me.payment.absences,me.summary.absent);assert.equal(me.payment.netCents,1200000-me.summary.absent*40000);
 freeze('2026-10-11');const closing=await login('admin',true);const provisional=await call('report?period=H5787-07',undefined,closing);assert.equal(provisional.data[0].payment.pendingClose,true);assert.equal(provisional.data[0].rows.at(-1).status,'Pendiente');
 await call('close',{period:'H5787-07'},closing,409);
 const next=period('H5787-07').nextPayDate;freeze(next);
 const admin2=await login('admin',true);const data=await call('report?period=H5787-07',undefined,admin2);
 const d=data.data.find(x=>x.user.id===a);assert.equal(d.rows.length,30);assert.equal(d.summary.paid+d.summary.punctual+d.summary.late+d.summary.absent+d.summary.unverified,30);assert.equal(d.payment.netCents,1200000-d.summary.absent*40000);
 assert.equal(d.rows.find(r=>r.day==='2026-09-28').status,'Festivo');assert.equal(d.rows.find(r=>r.day==='2026-09-21').status,'Festivo');assert.equal(d.rows.find(r=>r.day==='2026-09-14').status,'Vacaciones');
 assert.equal(data.data.find(x=>x.user.id===b).payment.baseCents,900000);
 const dc=data.data.find(x=>x.user.id===c);assert.equal(dc.payment.coveredDays,15);assert.equal(dc.payment.proportionalCents,600000);assert.equal(dc.payment.netCents,600000-dc.summary.absent*40000);assert.equal(d.payment.pendingClose,false);

 const old=await call('paid-days',undefined,admin2);await call('paid-days/remove',{id:old.days[0].id},admin2,409);
 
 await call('pay-rate',{id:a,period:'H5787-07',amount_cents:500},admin2,400);await call('paid-days',{id:a,start_day:'2026-09-15',end_day:'2026-09-15',kind:'Vacaciones'},admin2,400);
 await call('pay-rate',{id:a,period:toHebrew(next).id,amount_cents:1500000},admin2);
 assert.equal((await call('report?period=H5787-07',undefined,admin2)).data.find(x=>x.user.id===a).payment.baseCents,1200000);
 ea=await login('examplea');
 await call('incidents',{day:'2026-10-05',reason:'No pude registrar por falta de conexión'},ea);
 await call('incidents',{day:'2026-10-05',reason:'Duplicada'},ea,409);
 await call('incidents/review',{id:a,day:'2026-10-05',status:'Aceptada'},ea,403);
 await call('close',{period:'H5787-07'},admin2,409);
 await call('incidents/review',{id:a,day:'2026-10-05',status:'Aceptada',note:'Justificada al cierre'},admin2);
 const resolved=(await call('report?period=H5787-07',undefined,admin2)).data.find(x=>x.user.id===a);assert.equal(resolved.rows.find(r=>r.day==='2026-10-05').status,'Sin registro');assert.equal(resolved.rows.find(r=>r.day==='2026-09-16').entry,'08:00');assert.equal(resolved.payment.absences,d.payment.absences-1);assert.equal(resolved.payment.netCents,d.payment.netCents+40000);
 await call('incidents/review',{id:a,day:'2026-09-17',status:'Aceptada'},admin2);
 await call('close',{period:'H5787-07'},ea,403);await call('close',{period:'H5787-07'},admin2);await call('close',{period:'H5787-07'},admin2,409);
 const closed=await call('report?period=H5787-07',undefined,admin2);assert.ok(closed.closedAt);assert.equal(closed.data[0].payment.netCents,resolved.payment.netCents);assert.equal(closed.data[0].payment.closed,true);
 await call('incidents',{day:'2026-10-06',reason:'No pude registrar por falta de conexión'},ea,409);
 const closedMe=await call('me?period=H5787-07',undefined,ea);assert.equal(closedMe.payment.netCents,resolved.payment.netCents);assert.ok(closedMe.closedAt);
  const res=await request('export?period=H5787-07',undefined,admin2);writeFileSync('test-hebrew-pay.xlsx',new Uint8Array(await res.arrayBuffer()));
 freeze(period('H5787-10').start);const admin3=await login('admin',true); const teb=await call('report?period=H5787-10',undefined,admin3);assert.equal(teb.data[0].payment.coveredDays,30);assert.equal(teb.data[0].payment.payDate,period('H5787-10').nextPayDate);
 freeze('2026-12-20');const admin4=await login('admin',true);
 await call('staff',{name:'Empleado existente',username:'existing',password:'examplePassword123!',entry:'09:00',grace:0,start_day:'2026-01-01'},admin4);
 const existing=(await call('staff',undefined,admin4)).staff.find(x=>x.username==='existing');assert.equal(existing.tracking_start,'2026-12-20');
 await call('pay-rate',{id:existing.id,period:'H5787-10',amount_cents:1200000},admin4);
 const existingReport=(await call('report?period=H5787-10',undefined,admin4)).data.find(x=>x.user.id===existing.id);assert.ok(existingReport.summary.unknown>0);assert.equal(existingReport.payment.absences,0);assert.equal(existingReport.payment.netCents,1200000);assert.equal(existingReport.payment.trackingIncomplete,true);
 const frozenAgain=await call('report?period=H5787-07',undefined,admin4);assert.deepEqual(frozenAgain.data,closed.data);assert.equal(frozenAgain.closedAt,closed.closedAt);
 const originalClose=db.prepare("SELECT * FROM period_closures WHERE period='H5787-07'").get();
 db.prepare("UPDATE period_closures SET snapshot='{}' WHERE period='H5787-07'").run();await call('report?period=H5787-07',undefined,admin4,500);
 db.prepare("UPDATE period_closures SET snapshot=? WHERE period='H5787-07'").run(originalClose.snapshot);
 db.prepare("DELETE FROM period_closures WHERE period='H5787-07'").run();await call('report?period=H5787-07',undefined,admin4,500);
 db.prepare('INSERT INTO period_closures VALUES(?,?,?,?,?,?)').run(originalClose.period,originalClose.closed_at,originalClose.snapshot,originalClose.integrity,originalClose.start_day,originalClose.end_day);
 assert.equal((await call('report?period=H5787-07',undefined,admin4)).closedAt,closed.closedAt);
 const currentRules=await call('calendar-policy',undefined,admin4);
 await call('calendar-policy',{period:currentRules.next.id,holiday_mode:'yomtov',pay_rule:'day1',divisor:29,weekdays:'1,2,3,4,5'},admin4);
 assert.equal((await call('calendar-policy',undefined,admin4)).policy.divisor,30);
 assert.equal((await call('calendar-policy',undefined,admin4)).nextPolicy.divisor,29);
 assert.deepEqual((await call('report?period=H5787-07',undefined,admin4)).data,closed.data);
 await call('schedules',{id:existing.id,weekdays:[1,2,3,4,5],start_day:'2026-12-21',end_day:'2027-12-31',entry:'08:30',grace:5},admin4);
 const batch=(await call('schedules',undefined,admin4));assert.equal(batch.schedules.filter(x=>x.user_id===existing.id).length,5);assert.ok(batch.months.length>=36);assert.equal(batch.years.length,3);
 await call('schedules',{id:existing.id,weekdays:[1,6],start_day:'2026-12-21',entry:'08:30',grace:5},admin4,400);
 assert.equal((await call('schedules',undefined,admin4)).schedules.filter(x=>x.user_id===existing.id).length,5);
 const allPeople=(await call('staff',undefined,admin4)).staff;
 const groupIds=allPeople.slice(0,2).map(x=>x.id);
 await call('schedules',{ids:groupIds,weekdays:[1,2],start_day:'2026-12-22',end_day:'2027-02-01',entry:'07:45',grace:3},admin4);
 const groupSchedules=(await call('schedules',undefined,admin4)).schedules;
 for(const id of groupIds)assert.equal(groupSchedules.filter(x=>x.user_id===id&&x.start_day==='2026-12-22'&&x.entry==='07:45').length,2);
 const countBefore=groupSchedules.length;
 await call('schedules',{ids:[groupIds[0],'missing'],weekdays:[1,2],start_day:'2026-12-23',entry:'08:00',grace:0},admin4,400);
 assert.equal((await call('schedules',undefined,admin4)).schedules.length,countBefore);
 await call('schedules',{ids:[],weekdays:[1],start_day:'2026-12-23',entry:'08:00',grace:0},admin4,400);
 freeze(currentRules.next.start);const nextAdmin=await login('admin',true);
 const nextReport=await call('report?period='+currentRules.next.id,undefined,nextAdmin);
 assert.equal(nextReport.data.find(x=>x.user.id===existing.id).payment.divisor,29);
 assert.equal(nextReport.data.find(x=>x.user.id===existing.id).payment.payDate,currentRules.next.nextPayDate);
  console.log(checks+' comprobaciones HTTP de calendario y pagos, '+dateChecks+' fechas cotejadas; '+JSON.stringify(d.payment));
}finally{globalThis.Date=RealDate}
