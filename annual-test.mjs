import {DatabaseSync,backup} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,statSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
import {monthOrder,period,yearLength} from './hebrew.mjs';
const temp=mkdtempSync(join(tmpdir(),'puntual-audit-')),RealDate=Date;
let db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
let qcount=0,requests=0,sqlTotal=0,maxQueries=0,byRoute={},maxDailyRequests=0,dailyRequests=0,dayKey='',assertions=0;
const wrap=(sql,args=[])=>({read:/^\s*SELECT/i.test(sql),bind:(...p)=>wrap(sql,p),first:async()=>{qcount++;return db.prepare(sql).get(...args)||null},all:async()=>{qcount++;return {results:db.prepare(sql).all(...args)}},run:async()=>{qcount++;return db.prepare(sql).run(...args)}});
const env={DB:{prepare:sql=>wrap(sql),batch:async ss=>{db.exec('BEGIN');try{const a=[];for(const s of ss)a.push(await (s.read?s.all():s.run()));db.exec('COMMIT');return a}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'f'.repeat(64),SETUP_SECRET:'e'.repeat(64),GOOGLE_CLIENT_ID:'',ADMIN_TOTP_SECRET:base32(crypto.getRandomValues(new Uint8Array(20)))};
const origin='https://test.example',password='PruebaFicticia123!';
let simulatedDay='';
function freeze(day,time='14:00:00'){simulatedDay=day;const instant=RealDate.parse(day+'T'+time+'Z');globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[instant]))}static now(){return instant}}}
function eq(a,b,msg){assert.equal(a,b,msg);assertions++}
async function request(path,data,cookie='',status=200,ip='192.0.2.5'){
 qcount=0;const start=performance.now(),cpu=process.cpuUsage();const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json','CF-Connecting-IP':ip},body:data===undefined?undefined:JSON.stringify(data)}),env);const name=path.split('?')[0],metrics=byRoute[name]??={n:0,maxSQL:0,ms:[],cpuMs:[]};const elapsed=process.cpuUsage(cpu);metrics.n++;metrics.maxSQL=Math.max(metrics.maxSQL,qcount);metrics.ms.push(performance.now()-start);metrics.cpuMs.push((elapsed.user+elapsed.system)/1000);requests++;sqlTotal+=qcount;maxQueries=Math.max(maxQueries,qcount);if(dayKey!==simulatedDay){maxDailyRequests=Math.max(maxDailyRequests,dailyRequests);dayKey=simulatedDay;dailyRequests=0}dailyRequests++;
 eq(r.status,status,path+' '+simulatedDay);assert.ok(qcount<=50,'D1 <=50 SQL statements per invocation: '+path+' '+qcount);return r
}
async function call(...a){return (await request(...a)).json()}
// Unverified days must be explained before the next arrival.
async function settle(cookie,today){for(let i=0;i<7;i++){const day=(await call('me',undefined,cookie)).pendingUnverified;if(!day||day>=today)return;await call('incidents',{day,reason:'Justificativo simulado'},cookie)}}
async function login(username,isAdmin=false){const r=await request('login',{username,password,...(isAdmin?{code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))}:{})});return r.headers.get('set-cookie').split(';')[0]}
const periods=monthOrder(5787).map(m=>period('H5787-'+String(m).padStart(2,'0'))),first=periods[0].start,last=periods.at(-1).end;
const people=[],expected={},saved={},allCounts={},exports=[];
const getwd=d=>new RealDate(d+'T12:00Z').getUTCDay();
function expectedHoliday(p,i){const m=Number(p.id.slice(-2)),d=i+1;return (m===7&&([1,2,10].includes(d)||(d>=15&&d<=23)))||(m===1&&d>=15&&d<=22)||(m===3&&[6,7].includes(d))||(m===13&&d===14)}
try{
 freeze(first);
 await call('bootstrap',{secret:env.SETUP_SECRET,password});
 let admin=await login('admin',true);await call('unverified-rule',{deduct:true},admin);await call('branding',{name:'Kolel Melajim · SIMULACIÓN FICTICIA'},admin);
 await call('network',{},admin);await call('geofence',{lat:19.4,lon:-99.1,accuracy:5,radius:80},admin);
 for(let n=0;n<10;n++){const username='sim'+String(n).padStart(2,'0');const start=n===9?periods[0].days[15]:first;await call('staff',{name:'Empleado ficticio '+String(n+1).padStart(2,'0'),username,password,entry:'09:00',grace:5,start_day:start},admin);people.push({username,start,rate:900000+n*125000,n,cookie:'',loginDate:0})}
 const staff=(await call('staff',undefined,admin)).staff;for(const person of people){person.id=staff.find(x=>x.username===person.username).id;await call('pay-rate',{id:person.id,period:periods[0].id,amount_cents:person.rate},admin)}
 // General paid vacation, individual vacation, and temporary/permanent schedules.
 const general=new Set(periods[2].days.slice(7,11)),individual=new Set(periods[4].days.slice(9,13));
 await call('paid-days',{id:'',start_day:[...general][0],end_day:[...general].at(-1),kind:'Vacaciones'},admin);
 await call('paid-days',{id:people[0].id,start_day:[...individual][0],end_day:[...individual].at(-1),kind:'Vacaciones'},admin);
 await call('schedules',{id:people[1].id,weekday:5,start_day:periods[0].days[1],entry:'08:15',grace:0},admin);
 await call('schedules',{id:people[1].id,weekday:5,start_day:periods[3].start,end_day:periods[3].end,entry:'10:00',grace:3},admin);
 await call('pay-rate',{id:people[2].id,period:periods[6].id,amount_cents:people[2].rate+150000},admin);
 let index=0;
 const refresh=async(person,day)=>{const date=RealDate.parse(day+'T12:00Z');if(!person.cookie||date-person.loginDate>=6*86400000){person.cookie=await login(person.username);person.loginDate=date}return person.cookie};
 mkdirSync('annual-evidence',{recursive:true});
 for(const [pi,p] of periods.entries()){
  expected[p.id]=new Map(people.map(x=>[x.id,[]]));
  for(const [di,day] of p.days.entries()){
   index++;
   for(const person of people){
    if(day<person.start)continue;
    const wd=getwd(day),entry=person.n===1&&wd===5&&day>=periods[0].days[1]?(pi===3?'10:00':'08:15'):'09:00';
    let status,proof='',accepted=false,incident='';
    if(wd===6)status='Shabat';else if(expectedHoliday(p,di))status='Festivo';else if(general.has(day)||(person.n===0&&individual.has(day)))status='Vacaciones';
    else{
     const k=(index*11+person.n*7)%43;const cookie=await (async()=>{freeze(day);return refresh(person,day)})();
     if(k===0||k===1||k===2){status='Sin registro';if(k===0){await call('incidents',{day,reason:'Incidencia simulada por interrupción de conexión'},cookie);accepted=true;incident='Aceptada'}else if(k===1){await call('incidents',{day,reason:'Incidencia simulada pendiente de revisión'},cookie);incident='Rechazada'}}
     else if(k===3||k===4){await settle(cookie,day);const t=await call('checkin',{},cookie,200,'192.0.2.8');eq(t.location_required,true);if(k===4)await call('location-check',{token:t.token,unavailable:true},cookie,403,'192.0.2.8');status='No verificado'}
     else{
      const late=k>=5&&k<=10;freeze(day,late?'17:00:00':'13:55:00');status=late?'Retardo':'Puntual';
      await settle(cookie,day);let result;const reason=late?'Demora simulada':undefined;if(k%4===0){const t=await call('checkin',{reason},cookie,200,'192.0.2.8');result=await call('location-check',{reason,token:t.token,lat:19.40001,lon:-99.10001,accuracy:5,at:'00:00'},cookie,200,'192.0.2.8');proof='Ubicación puntual'}else{result=await call('checkin',{at:'00:00',reason},cookie);proof='Conexión autorizada'}
      eq(result.status,status,day+' '+person.username);eq(result.proof,proof);assert.notEqual(result.at,'00:00');if(k===11){await call('checkin',{},cookie,409)}
     }
    }
    expected[p.id].get(person.id).push({day,status,entry,accepted,incident});allCounts[status]=(allCounts[status]||0)+1;
    if((index+person.n)%15===0&&day>=person.start){freeze(day,'18:00:00');const c=await refresh(person,day);const m=await call('me',undefined,c);eq(m.user.id,person.id);eq(m.today,day);assert.ok(!JSON.stringify(m).includes(password));}
   }
  }
  freeze(p.nextPayDate,'16:00:00');admin=await login('admin',true);
  let d=await call('report?period='+p.id,undefined,admin);
  if(d.data.some(x=>x.rows.some(r=>r.status==='Sin registro'&&r.incident?.status==='Pendiente')))await call('close',{period:p.id},admin,409);
  for(const person of people){const rows=expected[p.id].get(person.id);for(const r of rows.filter(x=>x.incident&&x.status==='Sin registro'))await call('incidents/review',{id:person.id,day:r.day,status:r.incident,note:'Resolución ficticia al cierre'},admin)}
  d=await call('report?period='+p.id,undefined,admin);eq(d.data.length,10);
  let total=0;
  for(const person of people){
   const data=d.data.find(x=>x.user.id===person.id),rows=expected[p.id].get(person.id);eq(data.rows.length,rows.length);
   for(const [j,r] of rows.entries()){eq(data.rows[j].day,r.day);eq(data.rows[j].status,r.status);eq(data.rows[j].entry,r.entry);if(['No verificado','Retardo'].includes(r.status))assert.ok(['','Aceptada','Pendiente'].includes(data.rows[j].incident?.status||''));else eq(data.rows[j].incident?.status||'',r.incident)}
   const absence=rows.filter((r,j)=>r.status==='Sin registro'&&!r.accepted||r.status==='No verificado'&&r.day>='2026-12-24'&&data.rows[j].incident?.status!=='Aceptada').length,rate=person.rate+(person.n===2&&pi>=6?150000:0),units=person.start<=p.start?30:rows.length,base=Math.round(rate*units/30),discount=Math.min(base,Math.round(rate*absence/30));
   eq(data.payment.coveredDays,units);eq(data.payment.absences,absence);eq(data.payment.netCents,base-discount);eq(data.payment.payDate,p.length===30?p.end:p.nextPayDate);eq(data.payment.pendingClose,false);
   const punctual=rows.filter(r=>r.status==='Puntual').length,denom=rows.filter(r=>['Puntual','Retardo','Sin registro','No verificado'].includes(r.status)).length;eq(data.summary.percent,denom?Math.round(punctual*100/denom):null);total+=data.payment.netCents;
  }
  await call('close',{period:p.id},admin);
  const frozen=await call('report?period='+p.id,undefined,admin);assert.ok(frozen.closedAt);eq(frozen.data.reduce((n,x)=>n+x.payment.netCents,0),total);saved[p.id]=JSON.stringify(frozen.data);
  const x=await request('export?period='+p.id,undefined,admin);const bytes=new Uint8Array(await x.arrayBuffer());writeFileSync('annual-evidence/'+p.id+'.xlsx',bytes);exports.push({period:p.id,bytes:bytes.length,rows:frozen.data.reduce((n,x)=>n+x.rows.length,0),net:total});
  console.log(p.label+' cerrado: '+exports.at(-1).rows+' jornadas, '+requests+' solicitudes acumuladas');
 }
 assert.equal(index,yearLength(5787));freeze(periods.at(-1).nextPayDate,'17:00:00');admin=await login('admin',true);
 const frozenBefore=await call('report?period='+periods[0].id,undefined,admin);eq(JSON.stringify(frozenBefore.data),saved[periods[0].id]);
 await call('branding',{name:'Nombre nuevo de prueba'},admin);
 // SQLite backup and restore including all staff, records, closures and signed data.
 const file=join(temp,'backup.sqlite');await backup(db,file);const backupBytes=statSync(file).size;
 const restored=new DatabaseSync(file);assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length,0);db.close();db=restored;
 // Restoration procedure invalidates sessions and outstanding challenges, preserves credentials and reports.
 db.exec('DELETE FROM sessions; DELETE FROM location_challenges; DELETE FROM passkey_challenges;');
 await call('report?period='+periods[0].id,undefined,admin,401);
 freeze(periods.at(-1).nextPayDate,'17:01:00');admin=await login('admin',true);
 for(const p of periods){const data=await call('report?period='+p.id,undefined,admin);eq(JSON.stringify(data.data),saved[p.id]);}
 const original=env.CODE_SECRET;env.CODE_SECRET='z'.repeat(64);const weak=await request('report?period='+periods[0].id,undefined,admin,401);env.CODE_SECRET=original;
 maxDailyRequests=Math.max(maxDailyRequests,dailyRequests);
 const stats=Object.fromEntries(Object.entries(byRoute).map(([k,v])=>{const a=v.ms.sort((a,b)=>a-b),c=v.cpuMs.sort((a,b)=>a-b);return [k,{n:v.n,maxSQL:v.maxSQL,p95_ms:+a[Math.floor((a.length-1)*.95)].toFixed(2),p95_local_cpu_ms:+c[Math.floor((c.length-1)*.95)].toFixed(2)}]}));
 const evidence={year:5787,first,last,days:index,people:10,months:periods.length,counts:allCounts,jornadas:Object.values(allCounts).reduce((a,b)=>a+b,0),requests,assertions,sqlTotal,maxQueries,maxDailyRequests,backupBytes,exported:exports,stats,notes:'Carga local secuencial y sintética; CPU de proceso Node no equivale a CPU facturable de Workers. Datos ficticios. No se despliega.'};
 writeFileSync('annual-evidence/resultado.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
}finally{globalThis.Date=RealDate;db.close();rmSync(temp,{recursive:true,force:true})}
