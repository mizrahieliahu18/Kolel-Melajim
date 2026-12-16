// Generates an EXAMPLE using actual application handlers; no real employees, data or network.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)});
const env={DB:{prepare:sql=>wrap(sql),batch:async stmts=>{db.exec('BEGIN');try{const a=[];for(const s of stmts)a.push(await s.run());db.exec('COMMIT');return a}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'d'.repeat(64),SETUP_SECRET:'f'.repeat(64),ADMIN_TOTP_SECRET:base32(crypto.getRandomValues(new Uint8Array(20)))};
const origin='https://example.invalid',RealDate=Date;
function freeze(day,time='14:00:00'){const instant=RealDate.parse(day+'T'+time+'Z');globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[instant]))}static now(){return instant}}}
async function call(path,data,cookie='',ip='192.0.2.5',status=200){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json','CF-Connecting-IP':ip},body:data===undefined?undefined:JSON.stringify(data)}),env);assert.equal(r.status,status,path+' '+r.status);return r}
async function login(user,pass,admin=false){const r=await call('login',{username:user,password:pass,...(admin?{code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))}:{})});return r.headers.get('set-cookie').split(';')[0]}
const names=Array.from({length:9},(_,i)=>'Empleado '+String(i+1).padStart(2,'0'));
try{
 freeze('2026-11-01');
 await call('bootstrap',{secret:env.SETUP_SECRET,password:'demoAdmin123!'});
 const admin=await login('admin','demoAdmin123!',true);
 await call('branding',{name:'Kolel Melajim · EJEMPLO FICTICIO'},admin);
 await call('network',{},admin);
 await call('geofence',{lat:19.4,lon:-99.1,accuracy:4,radius:80},admin);
 for(let i=0;i<names.length;i++)await call('staff',{name:names[i],username:'demo'+(i+1),password:'demoEmployee123!',entry:'09:00',grace:5,weekdays:'1,2,3,4,5'},admin);
 let punctual=0,late=0,unverified=0;
 for(let day=1;day<=30;day++){
  const ds='2026-11-'+String(day).padStart(2,'0'),wd=new RealDate(ds+'T12:00:00Z').getUTCDay();if(wd===0||wd===6)continue;
  for(let i=0;i<names.length;i++){
   const n=(day*7+i*11)%23;if(n===0)continue;
   const isLate=n<4,time=isLate?'15:18:00':'14:55:00';freeze(ds,time);
   const cookie=await login('demo'+(i+1),'demoEmployee123!');
   if(n===4){const r=await call('checkin',{},cookie,'192.0.2.8');const {token}=await r.json();await call('location-check',{token,unavailable:true},cookie,'192.0.2.8',403);unverified++;continue}
   if(n===5){const r=await call('checkin',{},cookie,'192.0.2.8');const {token}=await r.json();await call('location-check',{token,lat:19.4001,lon:-99.1001,accuracy:6},cookie,'192.0.2.8')}
   else await call('checkin',{},cookie);
   if(isLate)late++;else punctual++;
  }
 }
 freeze('2026-12-01');
 const admin2=await login('admin','demoAdmin123!',true);
 const report=await (await call('report?month=2026-11',undefined,admin2)).json();
 assert.equal(report.data.length,9);
 assert.equal(report.data.reduce((s,x)=>s+x.summary.punctual,0),punctual);
 assert.equal(report.data.reduce((s,x)=>s+x.summary.late,0),late);
 assert.equal(report.data.reduce((s,x)=>s+x.summary.unverified,0),unverified);
 const res=await call('export?month=2026-11',undefined,admin2);
 writeFileSync('demo-civil-noviembre-2026.xlsx',new Uint8Array(await res.arrayBuffer()));
 console.log('Ejemplo ficticio: 9 empleados, '+report.data.reduce((s,x)=>s+x.rows.length,0)+' días-persona.');
}finally{globalThis.Date=RealDate}
