import {verifyGoogle,googleClient} from './google.mjs';
import {sederAPI,sederDirectory,scopedSeder,availableSeders,sederPras,sederGroup} from './seders.mjs';
import {onboardingAPI} from './onboarding.mjs';
import {currentInstitution,institution,validateInstitution,withInstitution,joinReads,institutionDay,activePeriod,anyPeriod,institutionPeriods,nextPeriod,themeCSS,brandDeep} from './institution.mjs';
import {customNoticeAPI,runCustomNotices} from './custom-notices.mjs';
import {prasPolicy,prasReminderMessage,validatePrasPolicy} from './pras-policy.mjs';
import {handlePras,sikumRows,sikumPayment} from './sikum.mjs';
import {expandPaidDays,makePaidVersion,updatePaidVersions} from './paid-repeat.mjs';
import {sendDevicePush,ensurePersonalReminders,deliverPersonalReminders,drainPushQueue,ensureNotifications,validSubscription,noticeStatements,deliverNotice,notificationPreferences,notificationDefaults} from './notifications.mjs';
import {pdfReport} from './pdf-report.mjs';
import {createHmac} from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {xlsx} from './xlsx.mjs';
import {toHebrew,period as hebrewPeriod,periods,holiday,absenceEstimate,validCivil,civil,leap} from './hebrew.mjs';
import {decode32,totp} from './mfa.mjs';
const enc=new TextEncoder();
const localFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const TZ='America/Mexico_City';
const SECURITY={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'geolocation=(self), camera=(), microphone=()','Strict-Transport-Security':'max-age=31536000'};
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...SECURITY,...headers}});
const fail=(message,status=400,field)=>json({error:message,...(field?{field}:{})},status);
const hexTable=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));const hex=b=>Array.from(new Uint8Array(b),v=>hexTable[v]).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0};
function hmac(secret,message){return createHmac('sha256',secret).update(message,'utf8').digest('hex')}
async function password(e,p,salt=random()){const pepper=await hmac(e.CODE_SECRET,'password-v1:'+p);const key=await crypto.subtle.importKey('raw',enc.encode(pepper),'PBKDF2',false,['deriveBits']);return salt+':'+hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256))}
async function verify(e,p,h){return h&&equal(await password(e,p,h.split(':')[0]),h)}
const q=(e,s,...p)=>e.DB.prepare(s).bind(...p);
const one=(e,s,...p)=>q(e,s,...p).first();
const all=async(e,s,...p)=>(await q(e,s,...p).all()).results;
const run=(e,s,...p)=>q(e,s,...p).run();
const cookie=(v,age)=>'__Host-puntual='+v+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
function local(date=new Date()){return institutionDay(date)}
const weekday=d=>new Date(d+'T12:00:00Z').getUTCDay();
const validMonth=m=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(m);
const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
const classify=(user,time)=>min(time)<=min(user.entry)+user.grace?'Puntual':'Retardo';
const setting=async(e,k)=>(await one(e,'SELECT value FROM settings WHERE key=?',k))?.value;
const ip=r=>r.headers.get('CF-Connecting-IP')||'';
// Every phone on one IPv6 Wi-Fi has its own address; only the /64 prefix identifies the network.
export function networkAddress(value){
 if(!value.includes(':'))return value;
 const mapped=value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);if(mapped)return mapped[1];
 const [head,tail]=value.toLowerCase().split('::'),left=head?head.split(':'):[],right=tail?tail.split(':'):[];
 const full=tail===undefined?left:[...left,...Array(Math.max(0,8-left.length-right.length)).fill('0'),...right];
 return full.slice(0,4).map(x=>parseInt(x||'0',16).toString(16)).join(':')+'::/64';
}
const visitor=r=>networkAddress(ip(r));
const normalizeActivation=value=>typeof value==='string'?value.normalize('NFC').trim():'';
const activationMatches=(provided,expected)=>typeof expected==='string'&&expected.length>=32&&equal(normalizeActivation(provided),normalizeActivation(expected));
async function authorizedNetworks(e){const [rows,legacy]=await Promise.all([all(e,"SELECT key,value FROM settings WHERE key>='network:' AND key<'network;'"),setting(e,'network')]);return [...(legacy?[{id:'legacy',name:'Conexión original',hash:legacy}]:[]),...rows.map(x=>({id:x.key.slice(8),...JSON.parse(x.value)}))]}
async function network(e,r){
 const v=ip(r);if(!v)return false;const nets=await authorizedNetworks(e),hash=hmac(e.CODE_SECRET,'network:'+visitor(r));if(nets.some(x=>equal(hash,x.hash)))return true;
 // Networks saved before IPv6 prefixes were supported hold one full address: widen them on first use.
 const exact=v.includes(':')?hmac(e.CODE_SECRET,'network:'+v):'',old=exact&&nets.find(x=>equal(exact,x.hash));if(!old)return false;
 await e.DB.batch([q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING','network:'+hash,JSON.stringify({name:old.name,hash})),q(e,'DELETE FROM settings WHERE key=?',old.id==='legacy'?'network':'network:'+old.id)]);return true;
}

const validPoint=(lat,lon)=>typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
const validAccuracy=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
function distance(a,b,c,d){const rad=x=>x*Math.PI/180;const h=Math.sin(rad(c-a)/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(rad(d-b)/2)**2;return 6371000*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))}
async function geofence(e){const v=await setting(e,'geofence');return v?JSON.parse(v):null}
async function recordFailure(e,user,now,reason){await run(e,"INSERT INTO verification_failures VALUES(?,?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET at=excluded.at,reason=excluded.reason",user,now.day,now.time,reason)}
async function throttle(e,key,limit,window=60){const bucket=Math.floor(Date.now()/1000/window);const result=await one(e,'INSERT INTO attempts(key,bucket,count,updated) VALUES(?,?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END,bucket=excluded.bucket,updated=excluded.updated RETURNING count',key,bucket,Date.now());return result.count<=limit}
async function audit(e,actor,action,target,detail){await run(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),actor,new Date().toISOString(),action,target,detail)}
const sessionToken=r=>r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-puntual=([a-f0-9]{64})(?:;|$)/)?.[1];
const version=async(e,role)=>role==='admin'?await hmac(e.CODE_SECRET,'admin-session:'+e.ADMIN_TOTP_SECRET):'employee-v1';
async function current(e,r){
 const t=sessionToken(r);if(!t)return null;const id=await sha(t),now=Date.now();
 const a=await one(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) AS profile_history,sessions.last_seen,sessions.credential_version FROM sessions JOIN staff ON staff.id=sessions.user_id WHERE sessions.id=? AND expires>? AND active=1",id,now);
 if(!a)return null;
 if(!equal(a.credential_version,await version(e,a.role))||(a.role==='admin'&&now-a.last_seen>30*60000)){await run(e,'DELETE FROM sessions WHERE id=?',id);return null}
 if(now-a.last_seen>60000)await run(e,'UPDATE sessions SET last_seen=? WHERE id=?',now,id);
 return a
}
// Phones the administrator already used: there the password or the fingerprint is enough. Only keyed fingerprints are kept.
const DEVICE_DAYS=180,devicePrint=(e,token)=>hmac(e.CODE_SECRET,'admin-device:'+token),validDevice=token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
async function knownDevices(e){return JSON.parse(await setting(e,'admin-devices')||'[]').filter(x=>x.at>Date.now()-DEVICE_DAYS*86400000)}
const saveDevices=(e,list)=>run(e,"INSERT INTO settings VALUES('admin-devices',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(list.slice(-10)));
async function deviceKnown(e,token){if(!validDevice(token))return false;const print=await devicePrint(e,token),list=await knownDevices(e);if(!list.some(x=>equal(x.id,print)))return false;await saveDevices(e,[...list.filter(x=>x.id!==print),{id:print,at:Date.now()}]);return true}
async function trustDevice(e,only=false){const token=random();await saveDevices(e,[...(only?[]:await knownDevices(e)),{id:await devicePrint(e,token),at:Date.now()}]);return token}
// The Google account the administrator linked.
const linkedGoogle=async e=>googleClient(e)?JSON.parse(await setting(e,'admin-google')||'null'):null;
const saveGoogle=(e,who)=>run(e,"INSERT INTO settings VALUES('admin-google',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(who));
async function startGoogle(e,u,kind='google',user=null,session=null){
 const id=random(),nonce=random();await e.DB.batch([q(e,'DELETE FROM passkey_challenges WHERE expires<=?',Date.now()),q(e,'INSERT INTO passkey_challenges VALUES(?,?,?,?,?,?,?)',id,kind,user,session,nonce,Date.now()+900000,u.origin)]);return json({id,nonce,client:googleClient(e)});
}
async function checkGoogle(e,u,g,kind='google',user=null,session=null){const ch=await consumeChallenge(e,u,g?.id,kind,user,session);return ch?verifyGoogle(g.token,googleClient(e),ch.challenge):null}
async function verifyAdminCode(e,input){
 if(!decode32(e.ADMIN_TOTP_SECRET))return false;
 if(typeof input!=='string'||!/^\d{6}$/.test(input))return false;
 const step=Math.floor(Date.now()/30000),key='mfa-last:'+await hmac(e.CODE_SECRET,'totp:'+e.ADMIN_TOTP_SECRET);
 for(const n of [step,step-1,step+1])if(equal(input,await totp(e.ADMIN_TOTP_SECRET,n))){
  const result=await one(e,"INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(settings.value AS INTEGER)<CAST(excluded.value AS INTEGER) RETURNING value",key,String(n));
  return !!result
 }
 return false
}
function seal(e,r){return hmac(e.CODE_SECRET,'attendance-v1:'+JSON.stringify([r.user_id,r.day,r.at,r.proof,r.status]))}
async function verifiedRows(e,rows,events){
 const map=new Map(rows.map(r=>[r.user_id+'|'+r.day,r]));if(events.length!==rows.length)return false;
 const seen=new Set();
 for(const event of events){let x;try{x=JSON.parse(event.detail)}catch{return false}
  const k=event.target+'|'+x.day, row=map.get(k);if(!row||seen.has(k)||!equal(row.integrity,x.integrity))return false;seen.add(k);
 }
 return rows.every(r=>equal(r.integrity,seal(e,r)));
}
async function bodyJSON(r,limit){
 if((r.headers.get('content-type')||'').toLowerCase().split(';')[0].trim()!=='application/json')return {error:fail('Tipo de contenido no autorizado',415)};
 if(Number(r.headers.get('content-length'))>limit)return {error:fail('Solicitud demasiado grande',413)};
 const reader=r.body?.getReader();if(!reader)return {error:fail('Solicitud inválida')};
 const chunks=[];let size=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();return {error:fail('Solicitud demasiado grande',413)}}chunks.push(value)}const bytes=new Uint8Array(size);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length}const data=JSON.parse(new TextDecoder().decode(bytes));if(!data||typeof data!=='object'||Array.isArray(data))return {error:fail('Solicitud inválida')};return {data}}catch{return {error:fail('Solicitud inválida')}}
}
const person=u=>({id:u.id,name:u.name,username:u.username,role:u.role,entry:u.entry,weekdays:u.weekdays,grace:u.grace,active:u.active,start_day:u.start_day,tracking_start:u.tracking_start});
function days(month){const [y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate();return Array.from({length:n},(_,i)=>month+'-'+String(i+1).padStart(2,'0'))}
const defaultPolicy={holiday_mode:'chol_purim',unverified_absence:0,pay_rule:'firstRC',divisor:30,weekdays:'0,1,2,3,4,5'};
function resolvePeriod(params,today){
 const h=params.get('period'),g=params.get('month');
 if(h){const p=anyPeriod(h);return p&&p.start<=today?p:null}
 if(g){if(!validMonth(g)||g>today.slice(0,7))return null;const ds=days(g);return {id:g,label:g,start:ds[0],end:ds.at(-1),days:ds,length:ds.length,hebrew:false}}
 return activePeriod(today)
}
const periodInfo=p=>({id:p.id,label:p.label,start:p.start,end:p.end,length:p.length,hebrew:p.hebrew,nextPayDate:p.nextPayDate});
const periodOptions=today=>institutionPeriods(today,60).map(periodInfo);
const policyFor=(policies,day)=>({...defaultPolicy,holiday_mode:currentInstitution().holidays,weekdays:currentInstitution().workdays,divisor:currentInstitution().divisor,pay_rule:currentInstitution().calendar==='civil'?'day1':'firstRC',...policies.find(x=>x.effective_day<=day)});
async function policiesFor(e){const rows=await all(e,"SELECT value FROM settings WHERE key>='policy:' AND key<'policy;'");return rows.map(x=>JSON.parse(x.value)).sort((a,b)=>b.effective_day.localeCompare(a.effective_day))}
async function exceptionsFor(e,p,user){const [rows,metadata]=await Promise.all([user?all(e,'SELECT * FROM paid_days WHERE start_day<=? AND end_day>=? AND (user_id IS NULL OR user_id=?)',p.end,p.start,user):all(e,'SELECT * FROM paid_days WHERE start_day<=? AND end_day>=?',p.end,p.start),all(e,"SELECT key,value FROM settings WHERE key>='paid-repeat:' AND key<'paid-repeat;'")]);return expandPaidDays(rows,metadata,p,user)}
function dayException(user,day,exceptions,policies,h=toHebrew(day)){
 user=profileForDay(user,day);
 const policy=policyFor(policies,day);
 if(policy.holiday_mode!=='none'&&weekday(day)===6)return {status:'Shabat',reason:'Día pagado sin registro obligatorio'};
 const named=policy.holiday_mode==='none'?'':holiday(h,policy.holiday_mode);if(named)return {status:'Festivo',reason:named};
 const custom=exceptions.find(x=>(x.user_id===null||x.user_id===user.id)&&day>=x.start_day&&day<=x.end_day);
 if(custom)return {status:custom.kind,reason:custom.kind}; // administrative notes remain private.
 if(!policy.weekdays.split(',').includes(String(weekday(day)))||!user.weekdays.split(',').includes(String(weekday(day))))return {status:'Descanso',reason:'Día no laborable'};
 return null
}
const schedulesFor=(e,user)=>user?all(e,'SELECT * FROM schedules WHERE user_id=? ORDER BY start_day DESC',user):all(e,'SELECT * FROM schedules ORDER BY start_day DESC');
function profileForDay(user,day){const versions=typeof user.profile_history==='string'?JSON.parse(user.profile_history):[];return {...user,...versions.find(v=>v.effective_day<=day)}}
function workSchedule(user,day,schedules){const wd=weekday(day);return {...profileForDay(user,day),...(schedules.find(x=>x.user_id===user.id&&x.weekday===wd&&x.start_day<=day&&(!x.end_day||x.end_day>=day))||{})}}
const incidentFor=(e,p,user)=>user?all(e,'SELECT * FROM incidents WHERE period=? AND user_id=?',p.id,user):all(e,'SELECT * FROM incidents WHERE period=?',p.id);
function annotatedRows(user,rows,failures,p,today,exceptions,policies,schedules,incidents){return report(user,rows,failures,p,today,exceptions,policies).map(r=>{const schedule=workSchedule(user,r.day,schedules),inc=incidents.find(i=>i.user_id===user.id&&i.day===r.day);const incident=inc?{status:inc.status,reason:inc.reason,review_note:inc.review_note}:null;return {...r,entry:schedule.entry,grace:schedule.grace,incident:today>pendingDeadline(p)?settleExpired(incident,r):incident}})}
async function closure(e,p){const [c,marker]=await Promise.all([one(e,'SELECT * FROM period_closures WHERE period=?',p.id),one(e,"SELECT detail FROM audit WHERE action='Cierre mensual' AND target=?",p.id)]);if(!c&&!marker)return null;if(!c||!marker||c.start_day!==anyPeriod(p.id)?.start||c.end_day!==anyPeriod(p.id)?.end||marker.detail!==c.integrity||!equal(c.integrity,await hmac(e.CODE_SECRET,'close-v1:'+JSON.stringify([c.period,c.closed_at,c.snapshot]))))throw Error('Integridad cierre');const snapshot=JSON.parse(c.snapshot);return {closedAt:c.closed_at,data:snapshot.data,brandName:snapshot.brandName}}
function report(user,rows,failures,p,today,exceptions,policies){
 const map=new Map(rows.map(r=>[r.day,r])), failed=new Map(failures.map(r=>[r.day,r]));
 return p.days.filter(day=>day<=today&&day>=user.start_day&&(!user.end_day||day<=user.end_day)).map(day=>{
  const r=map.get(day),f=failed.get(day),h=toHebrew(day),ex=dayException(user,day,exceptions,policies,h);
  if(ex)return {day,hebrew:currentInstitution().calendar==='civil'?new Intl.DateTimeFormat(currentInstitution().locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z')):h.label,at:r?.at||'',status:ex.status,proof:ex.reason,attempt:''};
  if(r)return {day,hebrew:currentInstitution().calendar==='civil'?new Intl.DateTimeFormat(currentInstitution().locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z')):h.label,at:r.at,status:r.status,proof:r.proof,attempt:''};
  if(day<user.tracking_start)return {day,hebrew:currentInstitution().calendar==='civil'?new Intl.DateTimeFormat(currentInstitution().locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z')):h.label,at:'',status:'Sin historial',proof:'Fecha anterior al inicio del registro digital',attempt:''};
  return {day,hebrew:currentInstitution().calendar==='civil'?new Intl.DateTimeFormat(currentInstitution().locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z')):h.label,at:'',status:f?'No verificado':day===today?'Pendiente':'Sin registro',proof:f?.reason||'',attempt:f?.at||''};
 });
}
function summary(rows){const count=s=>rows.filter(r=>r.status===s).length;const punctual=count('Puntual'),late=count('Retardo'),absent=count('Sin registro'),unverified=count('No verificado'),paid=count('Shabat')+count('Festivo')+count('Vacaciones')+count('Descanso');const total=punctual+late+absent+unverified;return {punctual,late,absent,unverified,paid,unknown:count('Sin historial'),percent:total?Math.round(100*punctual/total):null}}
// The administrator chooses once whether unverified days are deducted; each day can still be decided apart.
// Days before this date were worked under the previous rule and are never deducted.
const UNVERIFIED_SINCE='2026-12-24';
const unverifiedRule=day=>day<UNVERIFIED_SINCE?false:currentInstitution().unverified?.find(v=>v.from<=day)?.deduct??null;
// Pending decisions stay open for the first week of the next month; then the unanswered ones settle by themselves.
const addDays=(day,n)=>civil(Math.floor(Date.parse(day+'T12:00:00Z')/86400000)+n);
const PENDING_DAYS=7,PENDING_NOTICE_DAY=5;
const pendingDeadline=p=>addDays(p.end,PENDING_DAYS);
function settleExpired(incident,r){
 if(incident?.status!=='Pendiente')return incident;
 const accepted=r.status==='No verificado'?unverifiedRule(r.day)===false:!['Sin registro','Retardo'].includes(r.status);
 return {...incident,status:accepted?'Aceptada':'Rechazada',review_note:'Cerrado al terminar el plazo',expired:true};
}
const deducted=(r,today,expired=false)=>r.status==='Sin registro'?!r.incident||r.incident.status==='Rechazada':r.status==='No verificado'&&r.day<today&&r.day>=UNVERIFIED_SINCE&&(['Aceptada','Rechazada'].includes(r.incident?.status)?r.incident.status==='Rechazada':unverifiedRule(r.day)??expired);
function payment(user,rows,p,rates,policies,today){
 if(!currentInstitution().modules.payments)return null;
 if(!p.hebrew&&currentInstitution().calendar!=='civil')return null;
 const policy=policyFor(policies,p.start),divisor=policy.divisor;
 const rate=rates.find(r=>r.user_id===user.id&&r.effective_day<=p.start);
 const absent=rows.filter(r=>deducted(r,today,today>pendingDeadline(p))).length;
 const whole=user.start_day<=p.start&&(!user.end_day||user.end_day>=p.end),units=whole?divisor:p.days.filter(day=>day>=user.start_day&&(!user.end_day||day<=user.end_day)).length;
 const base=rate?.amount_cents??null,coveredDays=Math.min(divisor,units),proportional=base===null?null:Math.round(base*coveredDays/divisor),discount=base===null?null:Math.min(proportional,Math.round(base*absent/divisor));
 const result={baseCents:base,coveredDays,partial:coveredDays!==divisor,proportionalCents:proportional,dailyCents:base===null?null:Math.round(base/divisor),discountCents:discount,netCents:base===null?null:proportional-discount};
 const trackingIncomplete=rows.some(r=>r.status==='Sin historial');
 const payDate=!p.hebrew?p.nextPayDate:policy.pay_rule==='day1'?p.nextPayDate:p.length===30?p.end:p.nextPayDate;
 return {...result,pendingIncidents:rows.filter(r=>r.incident?.status==='Pendiente').length,absences:absent,divisor,estimated:true,payDate,pendingClose:today<=p.end,trackingIncomplete,unverifiedPolicy:currentInstitution().unverified?.[0]?.deduct?'Se descuenta salvo decisión del jefe':'No se descuenta salvo decisión del jefe'};
}
async function reportEvents(e,p,user){
 // UTC audit times can belong to the following civil day. Filter by signed workday.
 const events=user?await all(e,"SELECT target,detail FROM audit WHERE action='Llegada acreditada' AND target=? AND at>=? AND at<?",user,p.start,civil(Math.floor(Date.parse(p.end+'T12:00:00Z')/86400000)+2)):await all(e,"SELECT target,detail FROM audit WHERE action='Llegada acreditada' AND at>=? AND at<?",p.start,civil(Math.floor(Date.parse(p.end+'T12:00:00Z')/86400000)+2));
 return events.filter(x=>{try{const d=JSON.parse(x.detail).day;return d>=p.start&&d<=p.end}catch{return true}})
}
const defaultBrand={name:'Kolel Melajim',logo:''};
async function branding(e){const raw=await setting(e,'branding');return {...(raw?JSON.parse(raw):defaultBrand),institution:currentInstitution()}}
function validLogo(value){
 if(value===''||value==='/brand-icon.svg'||value==='/app-icon.svg')return true;
 if(typeof value!=='string'||value.length>280000)return false;
 const m=value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);if(!m)return false;
 try{const b=atob(m[2]);if(b.length>200000)return false;
  if(m[1]==='png')return b.startsWith('\x89PNG\r\n\x1a\n');
  if(m[1]==='jpeg')return b.charCodeAt(0)===255&&b.charCodeAt(1)===216&&b.charCodeAt(2)===255;
  return b.startsWith('RIFF')&&b.slice(8,12)==='WEBP';
 }catch{return false}
}
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const from64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
async function makeChallenge(e,u,kind,options,user=null,session=null){const id=random();await e.DB.batch([q(e,'DELETE FROM passkey_challenges WHERE expires<=?',Date.now()),q(e,'INSERT INTO passkey_challenges VALUES(?,?,?,?,?,?,?)',id,kind,user,session,options.challenge,Date.now()+120000,u.origin)]);return {id,options}}
async function consumeChallenge(e,u,id,kind,user=null,session=null){
 if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return null;
 return one(e,'DELETE FROM passkey_challenges WHERE id=? AND kind=? AND origin=? AND expires>? AND user_id IS ? AND session_id IS ? RETURNING challenge',id,kind,u.origin,Date.now(),user,session)
}
// One fingerprint check for entering and for replacing a forgotten password.
async function checkPasskey(e,u,b){
 const ch=await consumeChallenge(e,u,b.id,'login');if(!ch)return {response:fail('Verificación vencida',401)};
 const response=b.response;
 if(!response||typeof response.id!=='string'||response.id.length>2048)return {response:fail('Credencial inválida',401)};
 const key=await one(e,'SELECT * FROM passkeys WHERE id=?',response.id);
 const user=key?await one(e,"SELECT * FROM staff WHERE id=? AND active=1 AND role IN ('employee','admin')",key.user_id):null;
 if(!user||![passkeyHandle(e,user),user.id].some(x=>response.response?.userHandle===b64url(enc.encode(x))))return {response:fail('Credencial no reconocida',401)};
 let checked;try{checked=await verifyAuthenticationResponse({response,expectedChallenge:ch.challenge,expectedOrigin:u.origin,expectedRPID:u.hostname,requireUserVerification:true,credential:{id:key.id,publicKey:from64(key.public_key),counter:key.counter}})}catch{return {response:fail('No se pudo validar la credencial',401)}}
 if(!checked.verified||!checked.authenticationInfo.userVerified)return {response:fail('No se pudo validar la credencial',401)};
 const updated=await one(e,'UPDATE passkeys SET counter=? WHERE id=? AND counter=? RETURNING id',checked.authenticationInfo.newCounter,key.id,key.counter);
 if(!updated)return {response:fail('Credencial modificada, vuelve a intentar',409)};
 return {user,keyId:key.id};
}
// Institutions share the portal domain, so the administrator's credential needs its own handle in each one.
const passkeyHandle=(e,u)=>u.role==='admin'?'admin:'+hmac(e.CODE_SECRET,'passkey-user').slice(0,40):u.id;
async function createSession(e,a){const t=random(),now=Date.now(),age=a.role==='admin'?14400:604800;
 await e.DB.batch([q(e,'DELETE FROM sessions WHERE expires<=?',now),q(e,'INSERT INTO sessions VALUES(?,?,?,?,?)',await sha(t),a.id,now+age*1000,now,await version(e,a.role))]);
 return json({user:person(a)},200,{'set-cookie':cookie(t,age)})
}
async function awardData(e,p,uid){
 const frozen=await closure(e,p);if(frozen)return new Map(frozen.data.filter(x=>!uid||x.user.id===uid).map(x=>[x.user.id,x.rows]));
 const users=uid?await all(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) profile_history,(SELECT value FROM settings WHERE key='staff-end:'||staff.id) end_day FROM staff WHERE role='employee' AND id=?",uid):await all(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) profile_history,(SELECT value FROM settings WHERE key='staff-end:'||staff.id) end_day FROM staff WHERE role='employee'");
 const recs=uid?await all(e,'SELECT * FROM attendance WHERE user_id=? AND day BETWEEN ? AND ?',uid,p.start,p.end):await all(e,'SELECT * FROM attendance WHERE day BETWEEN ? AND ?',p.start,p.end);
 if(!await verifiedRows(e,recs,await reportEvents(e,p,uid)))throw Error('Integridad de registros no comprobada');
 const failures=uid?await all(e,'SELECT * FROM verification_failures WHERE user_id=? AND day BETWEEN ? AND ?',uid,p.start,p.end):await all(e,'SELECT * FROM verification_failures WHERE day BETWEEN ? AND ?',p.start,p.end),policies=await policiesFor(e),exceptions=await exceptionsFor(e,p,uid),schedules=await schedulesFor(e,uid),incidents=await incidentFor(e,p,uid),today=local().day;
 return new Map(users.map(user=>[user.id,annotatedRows(user,recs.filter(x=>x.user_id===user.id),failures.filter(x=>x.user_id===user.id),p,today,exceptions,policies,schedules,incidents)]));
}

// The employee owes an explanation for an unverified day before the next arrival.
async function unjustifiedDay(e,a,today,policies){
 const from=civil(Math.floor(Date.parse(today+'T12:00:00Z')/86400000)-7),rows=await all(e,'SELECT day FROM verification_failures f WHERE user_id=? AND day>=? AND day<? AND NOT EXISTS(SELECT 1 FROM attendance WHERE user_id=f.user_id AND day=f.day) AND NOT EXISTS(SELECT 1 FROM incidents WHERE user_id=f.user_id AND day=f.day) AND NOT EXISTS(SELECT 1 FROM period_closures WHERE f.day BETWEEN start_day AND end_day) ORDER BY day',a.id,from,today);
 if(!rows.length)return null;const exceptions=await exceptionsFor(e,{start:from,end:today},a.id);policies??=await policiesFor(e);
 return rows.find(x=>x.day>=UNVERIFIED_SINCE&&x.day>=a.start_day&&x.day>=a.tracking_start&&!dayException(a,x.day,exceptions,policies))?.day||null;
}
async function api(r,e,ctx){
 const u=new URL(r.url),p=u.pathname,m=r.method;
 if(!['GET','POST'].includes(m))return fail('Método no autorizado',405);
 if(m!=='GET'&&r.headers.get('origin')!==u.origin)return fail('Origen no autorizado',403);
 if(!e.CODE_SECRET||e.CODE_SECRET.length<32)return fail('Configuración del servidor pendiente',503);
 if(p==='/api/sikum'||p.startsWith('/api/sikum/')){if(!currentInstitution().modules.pras)return fail('Pras no está habilitado en esta institución.',403);const account=await current(e,r);if(!account)return fail('Inicia sesión',401);const a=await scopedSeder(e,account,u.searchParams.get('seder'));if(!a)return fail('Seder no disponible',403);const parsed=m==='POST'?await bodyJSON(r,p==='/api/sikum/submit'?5700000:4096):{data:null};if(parsed.error)return parsed.error;return handlePras(r,e,a,parsed.data,{day:local().day,json,fail,security:SECURITY,throttle,ctx,getAwardData:awardData})}
 const parsed=m==='POST'?await bodyJSON(r,['/api/branding','/api/onboarding'].includes(p)?1100000:p.startsWith('/api/passkey/')?32000:['/api/schedules','/api/custom-notices','/api/seders','/api/notifications'].includes(p)?20000:p==='/api/absences/decide'?40000:4096):{data:null};if(parsed.error)return parsed.error;const b=parsed.data;
 if(p==='/api/version'&&m==='GET')return json({version:e.APP_VERSION||'local'});
 if(p==='/api/enrollment-status'&&m==='GET')return json({available:(await setting(e,'onboarding'))==='{"pending":true}'&&!(await one(e,'SELECT 1 FROM staff LIMIT 1'))});
 if(p==='/api/branding'&&m==='GET')return json({...await branding(e),...(await linkedGoogle(e)?{google:true}:{}),...(e.PORTAL?{switcher:HOME_SLUG}:{})});
 if(p==='/api/setup-info'&&m==='POST'){
  if((await one(e,'SELECT COUNT(*) n FROM staff')).n)return fail('Ya configurado',409);
  if(!await throttle(e,'setup-ip:'+visitor(r),5,300))return fail('Demasiados intentos. Espera cinco minutos.',429);
  if(!activationMatches(b.secret,e.SETUP_SECRET))return fail('Frase de activación incorrecta',403);
  return json({ok:true,google:!!googleClient(e)});
 }
 if(p==='/api/google/start'&&m==='POST'){
  if(!googleClient(e))return fail('La entrada con Google no está disponible.',503);
  if(!await throttle(e,'google-ip:'+await hmac(e.CODE_SECRET,'rate-ip:'+visitor(r)),30,300))return fail('Demasiados intentos. Espera cinco minutos.',429);
  return startGoogle(e,u);
 }
 if(p==='/api/google/login'&&m==='POST'){
  if(!await throttle(e,'google-ip:'+await hmac(e.CODE_SECRET,'rate-ip:'+visitor(r)),30,300))return fail('Demasiados intentos. Espera cinco minutos.',429);
  const who=await checkGoogle(e,u,b.google),linked=await linkedGoogle(e);if(!who)return fail('No se pudo comprobar tu cuenta de Google. Vuelve a intentarlo.',401);
  const admin=linked&&equal(linked.sub,who.sub)?await one(e,"SELECT * FROM staff WHERE username='admin' AND role='admin' AND active=1"):null;
  if(!admin)return fail(who.email+' no es el correo del jefe de esta institución.',403);
  const session=await createSession(e,admin),set=session.headers.get('set-cookie'),sid=await sha(set.match(/=([a-f0-9]{64});/)[1]);
  // Having just proved who they are, they may choose a new password without the old one for ten minutes.
  await run(e,"INSERT INTO settings VALUES('password-pass',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify({sid,until:Date.now()+600000}));
  return json({user:person(admin),device:await deviceKnown(e,b.device)?b.device:await trustDevice(e)},200,{'set-cookie':set});
 }
 if(p==='/api/activate'&&m==='POST'){
  if((await one(e,'SELECT COUNT(*) n FROM staff')).n)return fail('Ya configurado',409);
  if(!await throttle(e,'activate-ip:'+visitor(r),5,300))return fail('Demasiados intentos. Espera cinco minutos.',429);
  if(!activationMatches(b.secret,e.SETUP_SECRET))return fail('No autorizado',403);
  const now=Math.floor(Date.now()/30000),code=String(b.code||''),withApp=b.code!==undefined;
  if(withApp&&(!/^\d{6}$/.test(code)||!await Promise.all([-1,0,1].map(n=>totp(e.ADMIN_TOTP_SECRET,now+n))).then(codes=>codes.some(x=>equal(x,code)))))return fail('Código del autenticador incorrecto',403);
  if(typeof b.password!=='string'||b.password.length<8||b.password.length>128)return fail('Contraseña: 8 a 128 caracteres');
  const who=googleClient(e)?await checkGoogle(e,u,b.google):null;if(googleClient(e)&&!who)return fail('No se pudo comprobar tu cuenta de Google. Vuelve a intentarlo.',401,'google');
  const hash=await password(e,b.password);
  const result=await one(e,"INSERT INTO staff(id,username,name,role,password) SELECT 'admin','admin','Administrador','admin',? WHERE NOT EXISTS(SELECT 1 FROM staff) RETURNING id",hash);
  if(!result)return fail('Ya configurado',409);
  await run(e,"INSERT INTO settings VALUES('branding',?) ON CONFLICT(key) DO NOTHING",JSON.stringify({name:'Kolel Melajim',logo:'/brand-icon.svg'}));
  if(!withApp)await run(e,"INSERT INTO settings VALUES('admin-app','off') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  if(who)await saveGoogle(e,who);
  const access={device:await trustDevice(e,true)};
  if((await setting(e,'onboarding'))==='{"pending":true}'){const session=await createSession(e,await one(e,"SELECT * FROM staff WHERE id='admin'"));return json({...access,ok:true},200,{'set-cookie':session.headers.get('set-cookie')})}
  return json({...access,ok:true});
 }
 if(p==='/api/bootstrap'&&m==='POST'){
  if(!decode32(e.ADMIN_TOTP_SECRET))return fail('Falta configurar doble autenticación',503);
  if(!e.SETUP_SECRET||e.SETUP_SECRET.length<32||!equal(b.secret,e.SETUP_SECRET))return fail('No autorizado',403);
  if(typeof b.password!=='string'||b.password.length<8||b.password.length>128)return fail('Contraseña: 8 a 128 caracteres');
  if((await one(e,'SELECT COUNT(*) n FROM staff')).n)return fail('Ya configurado',409);
  await run(e,"INSERT INTO staff(id,username,name,role,password) VALUES('admin','admin','Administrador','admin',?)",await password(e,b.password));return json({ok:true});
 }
 if(p.startsWith('/api/passkey/')&&!currentInstitution().modules.biometrics)return fail('El acceso biométrico está desactivado.',403);
 if(p.startsWith('/api/passkey/login-')&&m==='POST'){
  if(!await throttle(e,'passkey-ip:'+await hmac(e.CODE_SECRET,'rate-ip:'+visitor(r)),40,300))return fail('Intenta más tarde',429);
  if(p.endsWith('options'))return json(await makeChallenge(e,u,'login',await generateAuthenticationOptions({rpID:u.hostname,userVerification:'required',timeout:90000})));
  if(p.endsWith('verify')){
   const found=await checkPasskey(e,u,b);return found.response||createSession(e,found.user);
  }
 }
 if(p==='/api/recover-admin'&&m==='POST'){
  const ipKey=await hmac(e.CODE_SECRET,'recover-ip:'+visitor(r));
  if(!await throttle(e,'recover:'+ipKey,5,300))return fail('Demasiados intentos. Espera cinco minutos.',429);
  if(!await throttle(e,'recover-all',30,3600))return fail('Demasiados intentos. Intenta más tarde.',429);
  if(!activationMatches(b.secret,e.SETUP_SECRET))return fail('La frase privada de activación no es correcta.',403,'secret');
  if(typeof b.password!=='string'||b.password.length<8||b.password.length>128)return fail('Escribe una contraseña de 8 a 128 caracteres.',400,'password');
  const admin=await one(e,"SELECT * FROM staff WHERE username='admin' AND role='admin' AND active=1");
  if(!admin)return fail('No hay un administrador activo que recuperar.',409);
  if(!await verifyAdminCode(e,b.code))return fail('Código del autenticador incorrecto, vencido o ya usado. Espera el siguiente código.',403,'code');
  const hash=await password(e,b.password),accountKey='login-account:'+await hmac(e.CODE_SECRET,'rate-user:admin|'+visitor(r)),loginIpKey='login-ip:'+await hmac(e.CODE_SECRET,'rate-ip:'+visitor(r));await ensureNotifications(e);
  await e.DB.batch([q(e,'DELETE FROM push_subscriptions WHERE user_id=?',admin.id),q(e,'UPDATE staff SET password=? WHERE id=?',hash,admin.id),q(e,'DELETE FROM sessions WHERE user_id=?',admin.id),q(e,'DELETE FROM passkeys WHERE user_id=?',admin.id),q(e,'DELETE FROM passkey_challenges WHERE user_id=?',admin.id),q(e,'DELETE FROM attempts WHERE key IN (?,?)',accountKey,loginIpKey),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),admin.id,new Date().toISOString(),'Recuperación de acceso',admin.id,'Contraseña restablecida con frase privada y autenticador')]);
  const alert=await noticeStatements(e,admin.id,'Se recuperó el acceso del jefe','Se cambió la contraseña con la frase de activación. Si no fuiste tú, cámbiala en Ajustes.',admin.id,'admin');await e.DB.batch(alert.statements);
  const session=await createSession(e,{...admin,password:hash});return json({device:await trustDevice(e,true)},200,{'set-cookie':session.headers.get('set-cookie')});
 }
 if(p==='/api/login'&&m==='POST'){
  let name=typeof b.username==='string'?b.username.trim().replace(/ +/g,' ').toLowerCase():'';const pass=b.password,linked=await linkedGoogle(e);
  if(linked&&name===linked.email)name='admin';
  if(!/^[a-z0-9._ -]{3,40}$/.test(name)||typeof pass!=='string'||pass.length>128)return fail('Usuario o contraseña incorrectos',401);
  // Store only a keyed fingerprint of the connecting network for abuse throttling.
  const ipKey=await hmac(e.CODE_SECRET,'rate-ip:'+visitor(r));
  if(!await throttle(e,'login-ip:'+ipKey,35,300)||!await throttle(e,'login-account:'+await hmac(e.CODE_SECRET,'rate-user:'+name+'|'+visitor(r)),8,300)||!await throttle(e,'login-global:'+await hmac(e.CODE_SECRET,'rate-user:'+name),100,300))return fail('Intenta más tarde',429);
  const a=await one(e,'SELECT * FROM staff WHERE username=? AND active=1',name);
  const dummy='0'.repeat(64)+':'+'0'.repeat(64);
  const good=await verify(e,pass,a?.password||dummy);
  if(!a||!good)return fail('Usuario o contraseña incorrectos',401);
  let device;
  if(a.role==='admin'){
   // A new phone confirms once with Google (or with the six digits, while no Google account is linked).
   if(!await deviceKnown(e,b.device)){
    if(linked)return json({error:'Es la primera vez en este teléfono. Entra con Google.',second:'google'},401);
    if(await setting(e,'admin-app')!=='off'){
     const code=String(b.code||'').trim();if(!code)return json({error:'Es la primera vez en este teléfono. Escribe el código de 6 números de tu app.',field:'code',second:'codigo'},401);
     if(!await verifyAdminCode(e,code))return json({error:'El código no es correcto, venció o ya se usó.',field:'code',second:'codigo'},401);
    }
    device=await trustDevice(e);
   }
  }
  const t=random(),now=Date.now(),age=a.role==='admin'?14400:604800;
  await e.DB.batch([q(e,'DELETE FROM attempts WHERE updated<?',now-86400000),q(e,'DELETE FROM sessions WHERE expires<=?',now),q(e,'INSERT INTO sessions VALUES(?,?,?,?,?)',await sha(t),a.id,now+age*1000,now,await version(e,a.role))]);
  return json({user:person(a),...(device?{device}:{})},200,{'set-cookie':cookie(t,age)});
 }
 const account=await current(e,r);if(!account)return fail('Inicia sesión',401);
 const a=['/api/me','/api/checkin','/api/location-check','/api/incidents'].includes(p)?await scopedSeder(e,account,u.searchParams.get('seder')):account;
 if(!a)return fail('Seder no disponible',403);
 if(p==='/api/seders')return sederAPI(r,e,a,b,{json,fail,today:local().day});
 if(p==='/api/onboarding')return onboardingAPI(r,e,a,b,{json,fail});
 if(p==='/api/institution'&&m==='GET')return json(currentInstitution());
 if(p==='/api/institution'&&m==='POST'){
  if(a.role!=='admin')return fail('Solo el administrador puede configurar la institución.',403);
  let config;try{config=validateInstitution(b)}catch(error){return fail(error.message)}
  const old=currentInstitution(),hasRecords=!!await one(e,'SELECT 1 FROM attendance LIMIT 1'),hasRates=!!await one(e,'SELECT 1 FROM pay_rates LIMIT 1');
  if(hasRecords&&(config.calendar!==old.calendar||config.timezone!==old.timezone))return fail('El calendario y la zona horaria requieren una migración si ya hay asistencias. Los datos actuales se conservan.',409);
  if(hasRecords&&(config.holidays!==old.holidays||config.workdays!==old.workdays||config.divisor!==old.divisor)||hasRates&&(config.divisor!==old.divisor||config.payDay!==old.payDay))return fail('Las reglas base ya tienen historial. Usa las reglas de calendario con fecha de vigencia o solicita una migración para cambiar la fecha de pago.',409);
  if(hasRates&&config.currency!==old.currency)return fail('La moneda no puede cambiarse con importes registrados sin una migración.',409);
  await e.DB.batch([q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','institution',JSON.stringify(config)),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Configurar institución','institución',JSON.stringify(config))]);return json(config);
 }
 if(p==='/api/custom-notices')return customNoticeAPI(r,e,a,b,{json,fail});
 if(!currentInstitution().modules.payments&&['/api/pay-rate','/api/close-payments'].includes(p))return fail('El módulo de pagos está desactivado.',403);
 if(p==='/api/logout'&&m==='POST'){const t=sessionToken(r),endpoint=typeof b.endpoint==='string'&&b.endpoint.length<2048?b.endpoint:'';if(endpoint)await ensureNotifications(e);await e.DB.batch([q(e,'DELETE FROM sessions WHERE id=?',await sha(t)),...(endpoint?[q(e,'DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?',endpoint,a.id)]:[])]);return json({ok:true},200,{'set-cookie':cookie('',0)})}
 if(p.startsWith('/api/passkey/')&&['employee','admin'].includes(a.role)){
  if(p.endsWith('/status')&&m==='GET')return json({registered:!!await one(e,'SELECT 1 FROM passkeys WHERE user_id=?',a.id)});
  if(m!=='POST')return fail('Método no autorizado',405);
  if(!await throttle(e,'passkey-user:'+a.id,10,300))return fail('Intenta más tarde',429);
  const sid=await sha(sessionToken(r));
  if(p.endsWith('register-options')){
   if(typeof b.password!=='string'||b.password.length>128||!await verify(e,b.password,a.password))return fail('Contraseña incorrecta',401);
   const existing=await all(e,'SELECT id FROM passkeys WHERE user_id=?',a.id);
   if(existing.length>=5)return fail('Máximo de cinco credenciales',409);
   const options=await generateRegistrationOptions({rpName:(await branding(e)).name,rpID:u.hostname,userName:a.role==='admin'?'admin · '+(await branding(e)).name:a.username,userDisplayName:a.name,userID:enc.encode(passkeyHandle(e,a)),attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},supportedAlgorithmIDs:[-7],excludeCredentials:existing.map(x=>({id:x.id}))});
   return json(await makeChallenge(e,u,'register',options,a.id,sid));
  }
  if(p.endsWith('register-verify')){
   const ch=await consumeChallenge(e,u,b.id,'register',a.id,sid);if(!ch)return fail('Verificación vencida',403);
   let checked;try{checked=await verifyRegistrationResponse({response:b.response,expectedChallenge:ch.challenge,expectedOrigin:u.origin,expectedRPID:u.hostname,requireUserVerification:true,supportedAlgorithmIDs:[-7]})}catch{return fail('Credencial inválida',403)}
   if(!checked.verified||!checked.registrationInfo.userVerified)return fail('Credencial inválida',403);
   const c=checked.registrationInfo.credential;
   try{await run(e,'INSERT INTO passkeys VALUES(?,?,?,?,?)',c.id,a.id,b64url(c.publicKey),c.counter,new Date().toISOString())}catch{return fail('Credencial ya registrada',409)}
   await audit(e,a.id,'Activar llave de acceso',a.id,'');return json({ok:true});
  }
  if(p.endsWith('/remove')){
   if(typeof b.password!=='string'||b.password.length>128||!await verify(e,b.password,a.password))return fail('Contraseña incorrecta',401);
   await e.DB.batch([q(e,'DELETE FROM passkeys WHERE user_id=?',a.id),q(e,"DELETE FROM passkey_challenges WHERE user_id=?",a.id),q(e,'DELETE FROM sessions WHERE user_id=? AND id<>?',a.id,sid)]);await audit(e,a.id,'Revocar llaves de acceso',a.id,'');return json({ok:true});
  }
 }
 if(p==='/api/google/link-start'&&m==='POST'){
  if(a.role!=='admin')return fail('Sin permiso',403);if(!googleClient(e))return fail('La entrada con Google no está disponible.',503);
  if(!await throttle(e,'change:'+a.id,5,300))return fail('Demasiados intentos. Espera unos minutos antes de volver a intentarlo.',429);
  if(typeof b.password!=='string'||b.password.length>128||!await verify(e,b.password,a.password))return fail('La contraseña no es correcta.',400,'password');
  return startGoogle(e,u,'google-link',a.id,await sha(sessionToken(r)));
 }
 if(p==='/api/google/link'&&m==='POST'){
  if(a.role!=='admin')return fail('Sin permiso',403);
  const who=await checkGoogle(e,u,b.google,'google-link',a.id,await sha(sessionToken(r)));if(!who)return fail('No se pudo comprobar tu cuenta de Google. Vuelve a intentarlo.',401);
  await saveGoogle(e,who);await audit(e,a.id,'Correo de Google',a.id,'Correo vinculado para entrar');await ensureNotifications(e);const alert=await noticeStatements(e,a.id,'Correo vinculado','Ya puedes entrar con '+who.email+'. Si no fuiste tú, cambia tu contraseña en Ajustes.',a.id,'admin');await e.DB.batch(alert.statements);
  return json({email:who.email,device:await deviceKnown(e,b.device)?b.device:await trustDevice(e)});
 }
 if(p==='/api/password'&&m==='POST'){
  if(typeof b.next!=='string'||b.next.length<8||b.next.length>128)return fail('La nueva contraseña debe tener entre 8 y 128 caracteres.',400,'next');
  if(!await throttle(e,'change:'+a.id,5,300))return fail('Demasiados intentos. Espera unos minutos antes de volver a intentarlo.',429);
  const sid=await sha(sessionToken(r)),pass=a.role==='admin'&&b.current===undefined?JSON.parse(await setting(e,'password-pass')||'null'):null;
  if(pass?.sid===sid&&pass.until>Date.now()){
   // Forgotten password: keep this session and this phone, close every other one.
   const hash=await password(e,b.next),print=validDevice(b.device)?await devicePrint(e,b.device):'';await saveDevices(e,(await knownDevices(e)).filter(x=>x.id===print));
   await e.DB.batch([q(e,'UPDATE staff SET password=? WHERE id=?',hash,a.id),q(e,'DELETE FROM sessions WHERE user_id=? AND id<>?',a.id,sid),q(e,"DELETE FROM settings WHERE key='password-pass'")]);await audit(e,a.id,'Recuperación de acceso',a.id,'Contraseña nueva con Google');return json({ok:true,kept:true});
  }
  if(typeof b.current!=='string'||b.current.length>128||!await verify(e,b.current,a.password))return fail('La contraseña actual no es correcta.',400,'current');
  const hash=await password(e,b.next);await ensureNotifications(e);
  if(a.role==='admin'){const print=validDevice(b.device)?await devicePrint(e,b.device):'';await saveDevices(e,(await knownDevices(e)).filter(x=>x.id===print))}
  await e.DB.batch([q(e,'DELETE FROM push_subscriptions WHERE user_id=?',a.id),q(e,'UPDATE staff SET password=? WHERE id=?',hash,a.id),q(e,'DELETE FROM sessions WHERE user_id=?',a.id),q(e,'DELETE FROM passkeys WHERE user_id=?',a.id),q(e,'DELETE FROM passkey_challenges WHERE user_id=?',a.id)]);return json({ok:true},200,{'set-cookie':cookie('',0)});
 }

 if(p==='/api/notification-preferences'&&m==='GET')return json({preferences:await notificationPreferences(e,a.id),publicKey:e.VAPID_PUBLIC_KEY||''});
 if(p==='/api/notification-preferences'&&m==='POST'){
  const previous=await notificationPreferences(e,a.id),next={...previous};
  for(const key of Object.keys(notificationDefaults)){if(b[key]!==undefined){if(typeof b[key]!=='boolean')return fail('Preferencias inválidas.');next[key]=b[key]}}
  await run(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','notification-prefs:'+a.id,JSON.stringify(next));return json({ok:true,preferences:next});
 }
 if(p==='/api/notifications'&&m==='GET'){
  await ensureNotifications(e);
  const notices=a.role==='admin'?await all(e,'SELECT n.*,CASE WHEN r.user_id IS NULL THEN n.created_at ELSE r.read_at END read_at,(SELECT COUNT(*) FROM notice_recipients WHERE notice_id=n.id) recipients FROM notices n LEFT JOIN notice_recipients r ON r.notice_id=n.id AND r.user_id=? WHERE NOT EXISTS(SELECT 1 FROM settings c WHERE c.key=\'notice-category:\'||n.id AND c.value IN (\'reminders\',\'deadline\')) AND NOT EXISTS(SELECT 1 FROM notice_dismissals d WHERE d.user_id=? AND d.notice_id=n.id) ORDER BY n.created_at DESC LIMIT 50',a.id,a.id):await all(e,'SELECT n.id,n.title,n.body,n.created_at,r.read_at FROM notices n JOIN notice_recipients r ON r.notice_id=n.id WHERE r.user_id=? AND NOT EXISTS(SELECT 1 FROM settings c WHERE c.key=\'notice-category:\'||n.id AND c.value IN (\'reminders\',\'deadline\')) AND NOT EXISTS(SELECT 1 FROM notice_dismissals d WHERE d.user_id=r.user_id AND d.notice_id=n.id) ORDER BY n.created_at DESC LIMIT 50',a.id);
  return json({notices,publicKey:e.VAPID_PUBLIC_KEY||''});
 }
 if(p==='/api/notifications/read'&&m==='POST'){
  await ensureNotifications(e);if(b.all===true){await run(e,'UPDATE notice_recipients SET read_at=? WHERE user_id=? AND read_at IS NULL',new Date().toISOString(),a.id);return json({ok:true})}
  const values=Array.isArray(b.ids)?b.ids:[b.id];
  if(!values.length||values.length>50||values.some(id=>typeof id!=='string'||!id||id.length>200))return fail('Avisos no válidos.');
  const ids=[...new Set(values)];await run(e,'UPDATE notice_recipients SET read_at=? WHERE user_id=? AND notice_id IN ('+ids.map(()=>'?').join(',')+')',new Date().toISOString(),a.id,...ids);return json({ok:true});
 }
 if(p==='/api/notifications/delete'&&m==='POST'){
  await ensureNotifications(e);const id=typeof b.id==='string'?b.id:'';if(!id||id.length>200)return fail('Aviso no válido.');
  const allowed=await one(e,"SELECT id FROM notices n WHERE id=? AND (?='admin' OR EXISTS(SELECT 1 FROM notice_recipients r WHERE r.notice_id=n.id AND r.user_id=?))",id,a.role,a.id);
  if(!allowed)return fail('Aviso no disponible.',404);
  await e.DB.batch([q(e,'INSERT INTO notice_dismissals VALUES(?,?,?) ON CONFLICT(user_id,notice_id) DO NOTHING',a.id,id,new Date().toISOString()),q(e,'UPDATE notice_recipients SET read_at=? WHERE user_id=? AND notice_id=?',new Date().toISOString(),a.id,id)]);return json({ok:true});
 }
 if(p==='/api/notifications'&&m==='POST'){
  if(a.role!=='admin')return fail('Sin permiso',403);
  if(!await throttle(e,'notice:'+a.id,10,3600))return fail('Espera antes de enviar más avisos.',429);
  const title=String(b.title||'').trim(),body=String(b.body||'').trim();
  if(!title||title.length>80)return fail('Escribe un título de hasta 80 caracteres.',400,'title');
  if(!body||body.length>1000)return fail('Escribe un aviso de hasta 1000 caracteres.',400,'body');
  const targets=Array.isArray(b.targets)?[...new Set(b.targets)]:null;
  if(targets&&(!targets.length||targets.length>200||targets.some(x=>typeof x!=='string'||x.length>100)||(await one(e,"SELECT COUNT(*) n FROM staff WHERE role='employee' AND active=1 AND id IN (SELECT value FROM json_each(?))",JSON.stringify(targets))).n!==targets.length))return fail('Elige personas activas.');
  const n=await noticeStatements(e,a.id,title,body,targets);await e.DB.batch([...n.statements,q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Aviso a Abrejim',n.id,title)]);
  if(ctx?.waitUntil)ctx.waitUntil(deliverNotice(e,n.id));return json({ok:true});
 }
 if(p==='/api/push/test'&&m==='POST'){
  await ensureNotifications(e);const endpoint=typeof b.endpoint==='string'?b.endpoint:'';
  const saved=await one(e,'SELECT subscription FROM push_subscriptions WHERE endpoint=? AND user_id=?',endpoint,a.id);
  if(!saved)return fail('Este teléfono no está vinculado a tu cuenta. Apaga y vuelve a encender las notificaciones.',400);
  const key='push-test:'+a.id,previous=await one(e,'SELECT value FROM settings WHERE key=?',key);
  if(previous&&Date.now()-Number(previous.value)<15000)return fail('Espera unos segundos antes de repetir la prueba.',429);
  await run(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,String(Date.now()));
  const id=random(),result=await sendDevicePush(e,JSON.parse(saved.subscription),{id,test:true,title:'Prueba de notificaciones',body:'Este teléfono recibió la prueba.',user:a.id,category:'test'});
  if(result.code==='expired')await run(e,'DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?',endpoint,a.id);
  return json({...result,id});
 }
 if(p==='/api/push/status'&&m==='POST'){
  await ensureNotifications(e);const endpoint=typeof b.endpoint==='string'?b.endpoint:'';
  return json({configured:!!(e.VAPID_PUBLIC_KEY&&e.VAPID_PRIVATE_KEY),subscribed:!!endpoint&&!!await one(e,'SELECT 1 FROM push_subscriptions WHERE endpoint=? AND user_id=?',endpoint,a.id),publicKey:e.VAPID_PUBLIC_KEY||''});
 }
 if(p==='/api/push/subscribe'&&m==='POST'){
  if(!validSubscription(b.subscription))return fail('Este dispositivo no generó una suscripción válida.');
  if(!e.VAPID_PUBLIC_KEY||!e.VAPID_PRIVATE_KEY)return fail('Las notificaciones aún no están disponibles.',503);
  await ensureNotifications(e);
  const count=await one(e,'SELECT COUNT(*) n FROM push_subscriptions WHERE user_id=?',a.id);
  if(count.n>=5&&!await one(e,'SELECT 1 FROM push_subscriptions WHERE endpoint=? AND user_id=?',b.subscription.endpoint,a.id))return fail('Ya tienes cinco dispositivos activados.');
  await run(e,'INSERT INTO push_subscriptions VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,subscription=excluded.subscription,created_at=excluded.created_at',b.subscription.endpoint,a.id,JSON.stringify(b.subscription),new Date().toISOString());return json({ok:true});
 }
 if(p==='/api/push/unsubscribe'&&m==='POST'){await ensureNotifications(e);await run(e,'DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?',String(b.endpoint||''),a.id);return json({ok:true})}
 if(p==='/api/pras-policy'&&m==='GET'){const current=activePeriod(local().day),next=nextPeriod(current);return json({...await prasPolicy(e),currentPeriod:periodInfo(current),nextPeriod:periodInfo(next)})}
 if(p==='/api/pras-policy'&&m==='POST'){
  if(a.role!=='admin')return fail('Solo el jefe puede cambiar las reglas.',403);const current=activePeriod(local().day),target=b.effective_period?anyPeriod(b.effective_period):current;if(!target||![current.id,nextPeriod(current).id].includes(target.id))return fail('Elige este mes o el próximo.',400);
  const previous=await prasPolicy(e,target.id);let policy;try{policy=validatePrasPolicy(b,previous)}catch(error){return fail(error.message)}
  const financial=['mode','threshold','automatic','excusedLate'].some(k=>policy[k]!==previous[k]);
  if(financial&&target.id===current.id&&(await one(e,'SELECT 1 FROM attendance WHERE day BETWEEN ? AND ? LIMIT 1',current.start,current.end)||await one(e,'SELECT 1 FROM sikum_submissions WHERE period=? AND kind IS NOT NULL LIMIT 1',current.id)))return fail('Las reglas de cálculo se aplican al próximo mes cuando ya existen registros. Selecciona la vigencia siguiente.',409);
  await e.DB.batch([q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','pras-policy:'+target.id,JSON.stringify({...policy,effective_day:target.start})),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Reglas de Pras',target.id,JSON.stringify(policy))]);return json({ok:true});
 }
 if(p==='/api/me'&&m==='GET'){
  const now=local(),p=resolvePeriod(u.searchParams,now.day);if(!p)return fail('Mes inválido');
  // Everything this answer needs is asked at once; the lines below find it already read.
  joinReads();const mine=()=>all(e,'SELECT * FROM attendance WHERE user_id=? AND day BETWEEN ? AND ?',a.id,p.start,p.end),failed=()=>all(e,'SELECT * FROM verification_failures WHERE user_id=? AND day BETWEEN ? AND ?',a.id,p.start,p.end),failedToday=()=>one(e,'SELECT * FROM verification_failures WHERE user_id=? AND day=?',a.id,now.day),arrivedToday=()=>one(e,'SELECT day,at,proof,status FROM attendance WHERE user_id=? AND day=?',a.id,now.day),payRates=()=>all(e,'SELECT * FROM pay_rates WHERE user_id=? ORDER BY effective_day DESC',a.id),worker=a.role==='employee';
  await Promise.allSettled([closure(e,p),mine(),reportEvents(e,p,a.id),policiesFor(e),exceptionsFor(e,p,a.id),schedulesFor(e,a.id),failed(),incidentFor(e,p,a.id),exceptionsFor(e,{start:now.day,end:now.day},a.id),prasPolicy(e,p.id),branding(e),setting(e,'onboarding'),authorizedNetworks(e),geofence(e),failedToday(),arrivedToday(),...(worker?[payRates(),sederDirectory(e),availableSeders(e,account,now.day),unjustifiedDay(e,a,now.day),...(currentInstitution().modules.pras?[sikumRows(e,p.id,a.id)]:[])]:[linkedGoogle(e)])]);
  const frozen=await closure(e,p),recs=frozen?[]:await mine();
  if(!frozen&&!await verifiedRows(e,recs,await reportEvents(e,p,a.id)))return fail('Integridad de registros no comprobada',409);
  if(now.day<p.start||now.day>p.end){const todays=await all(e,'SELECT * FROM attendance WHERE user_id=? AND day=?',a.id,now.day);if(!await verifiedRows(e,todays,await reportEvents(e,{start:now.day,end:now.day},a.id)))return fail('Integridad de registros no comprobada',409)}
  const policies=await policiesFor(e),exceptions=await exceptionsFor(e,p,a.id);
  const schedules=await schedulesFor(e,a.id),frozenUser=frozen?.data.find(x=>x.user.id===a.id);
  const rows=frozen?(frozenUser?.rows||[]):annotatedRows(a,recs,await failed(),p,now.day,exceptions,policies,schedules,await incidentFor(e,p,a.id));
  const todayEx=now.day<a.start_day?{status:'Aún no inicia',reason:'Inicio laboral: '+a.start_day}:dayException(a,now.day,await exceptionsFor(e,{start:now.day,end:now.day},a.id),policies);
  const rates=worker?await payRates():[];
  const awardPolicy=a.role==='employee'?sederPras(await sederDirectory(e),a.id,await prasPolicy(e,p.id),p.start):await prasPolicy(e,p.id);
  const myPras=a.role==='employee'&&!frozen&&currentInstitution().modules.pras?(await sikumRows(e,p.id,a.id))[0]:null;
  return json({accountId:account.id,...(a.role==='admin'&&googleClient(e)?{google:(await linkedGoogle(e))?.email||null}:{}),sedarim:a.role==='employee'?await availableSeders(e,account,now.day):[],institutionName:(await branding(e)).name,pendingUnverified:a.role==='employee'?await unjustifiedDay(e,a,now.day,policies):null,onboardingRequired:a.role==='admin'&&(await setting(e,'onboarding'))==='{"pending":true}',pendingLateReason:a.role==='employee'&&!!await one(e,"SELECT 1 FROM attendance WHERE user_id=? AND day=? AND status='Retardo' AND NOT EXISTS(SELECT 1 FROM incidents WHERE user_id=? AND day=?)",a.id,now.day,a.id,now.day),user:person(a),todaySchedule:{entry:workSchedule(a,now.day,schedules).entry,grace:workSchedule(a,now.day,schedules).grace},closedAt:frozen?.closedAt??null,today:now.day,todayHebrew:currentInstitution().calendar==='hebrew'?toHebrew(now.day).label:'',institution:currentInstitution(),period:periodInfo(p),periods:periodOptions(now.day),rows,summary:summary(rows),payment:a.role==='employee'?(frozen?frozenUser?.payment??null:sikumPayment(payment(a,rows,p,rates,policies,now.day),myPras,awardPolicy,rows,p,now.day)):null,todayEx,network:await network(e,r),configured:(await authorizedNetworks(e)).length>0,geofenceConfigured:!!await geofence(e),todayFailure:await failedToday(),todayRecord:await arrivedToday()});
 }
 if((p==='/api/checkin'||p==='/api/location-check')&&m==='POST'){
  if(a.role!=='employee')return fail('Solo empleados',403);
  if(!await throttle(e,'checkin:'+a.id,12,60))return fail('Demasiados intentos',429);
  const now=local();
  if(now.day<a.start_day||now.day<a.tracking_start||dayException(a,now.day,await exceptionsFor(e,{start:now.day,end:now.day},a.id),await policiesFor(e)))return fail('Día no laborable: no es necesario registrar llegada',409);
  if(await one(e,'SELECT 1 FROM attendance WHERE user_id=? AND day=?',a.id,now.day))return fail('Ya existe un registro de hoy',409);
  const owed=p==='/api/checkin'?await unjustifiedDay(e,a,now.day):null;if(owed)return json({reason_required:true,unverified_day:owed,error:'Antes de registrar tu llegada, escribe el justificativo del día '+owed.split('-').reverse().join('/')+'. Abre la app para completarlo.'},428);
  const status=classify(workSchedule(a,now.day,await schedulesFor(e,a.id)),now.time),lateReason=typeof b.reason==='string'?b.reason.trim():'';
  if(lateReason.length>400)return fail('El motivo debe tener hasta 400 caracteres.',400,'reason');
  if(status==='Retardo'&&currentInstitution().lateReason&&!lateReason)return json({reason_required:true,day:now.day,error:'Es obligatorio escribir el motivo de demora. Abre la app para completar tu registro.'},428);
  let proof='Conexión autorizada';
  const networkOk=await network(e,r),verificationMode=currentInstitution().attendanceMode;
  if(verificationMode==='network'&&!networkOk){await recordFailure(e,a.id,now,'Red no reconocida');return fail('Conéctate a una red institucional autorizada.',403)}
  if(verificationMode==='both'&&!networkOk){await recordFailure(e,a.id,now,'Red no reconocida');return fail('Se necesitan red institucional y ubicación. Conéctate a la red autorizada.',403)}
  if(verificationMode==='location'||verificationMode==='both'||!networkOk){
   const fence=await geofence(e);
   if(!fence){await recordFailure(e,a.id,now,'Red no reconocida y perímetro sin configurar');return fail('No se reconoció la red y falta configurar la ubicación institucional.',403)}
   if(p==='/api/checkin'){
    const token=random();
    // The server has received a check-in attempt even if the handset loses connectivity before returning its location.
    await e.DB.batch([q(e,'INSERT INTO location_challenges VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,day=excluded.day',a.id,await sha(token),Date.now()+90000,now.day),q(e,"INSERT INTO verification_failures VALUES(?,?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET at=excluded.at,reason=excluded.reason",a.id,now.day,now.time,'Verificación de ubicación iniciada, pendiente de completar')]);

    return json({location_required:true,token});
   }
   if(typeof b.token!=='string'||!/^([a-f0-9]{64})$/.test(b.token))return fail('Verificación vencida; vuelve a intentarlo',403);
   const used=await one(e,'DELETE FROM location_challenges WHERE user_id=? AND token_hash=? AND expires>? AND day=? RETURNING user_id',a.id,await sha(b.token),Date.now(),now.day);
   if(!used)return fail('Verificación vencida; vuelve a intentarlo',403);
   let reason='';
   if(b.unavailable===true)reason=({denied:'El teléfono o el navegador bloqueó el acceso a la ubicación. Revisa el permiso del sitio y la Localización del teléfono',unavailable:'El teléfono no consiguió obtener tu ubicación. Comprueba si Mapas puede localizarte y vuelve a intentarlo cerca de una ventana o al aire libre',timeout:'El teléfono agotó el tiempo para obtener tu ubicación. Vuelve a intentarlo cerca de una ventana o al aire libre',unsupported:'La ubicación no está disponible en este navegador. Abre el enlace directamente en Safari o Chrome'})[['denied','unavailable','timeout','unsupported'].includes(b.locationError)?b.locationError:'']||'Ubicación no disponible o permiso denegado';
   else if(!validPoint(b.lat,b.lon)||!validAccuracy(b.accuracy))reason='Ubicación inválida';
   else {const meters=distance(b.lat,b.lon,fence.lat,fence.lon);
    if(meters-b.accuracy>fence.radius)reason='Fuera del perímetro';
    else if(b.accuracy>50||meters+b.accuracy>fence.radius)reason='Ubicación imprecisa';
   }
   if(reason){await recordFailure(e,a.id,now,reason);return fail(reason+(reason==='Ubicación imprecisa'?' (margen de '+Math.round(b.accuracy)+' m). Activa «Ubicación exacta» o «Precisión de ubicación» en tu teléfono y acércate a la entrada':'')+'. No se registró asistencia. Puedes volver a intentarlo.',403)}
   proof='Ubicación puntual';
  }
  const latePeriod=activePeriod(now.day),explained=status==='Retardo'&&!!lateReason;
  const row={user_id:a.id,day:now.day,at:now.time,proof,status};const integrity=await seal(e,row);
  try{await e.DB.batch([q(e,'INSERT INTO attendance VALUES(?,?,?,?,?,?)',a.id,now.day,now.time,proof,status,integrity),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Llegada acreditada',a.id,JSON.stringify({day:now.day,integrity})),...(explained?[q(e,"INSERT INTO incidents VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET reason=excluded.reason,submitted_at=excluded.submitted_at,status='Pendiente',review_at=NULL,review_note=NULL,period=excluded.period",a.id,now.day,lateReason,new Date().toISOString(),'Pendiente',null,null,latePeriod.id)]:[])])}
  catch(err){if(await one(e,'SELECT 1 FROM attendance WHERE user_id=? AND day=?',a.id,now.day))return fail('Ya existe un registro de hoy',409);if(await one(e,'SELECT 1 FROM period_closures WHERE ? BETWEEN start_day AND end_day',now.day))return fail('Periodo cerrado',409);throw err}
  return json({day:now.day,at:now.time,status,proof});
 }
 if(p==='/api/incidents'&&m==='POST'&&a.role==='employee'){
  const day=b.day,reason=typeof b.reason==='string'?b.reason.trim():'',today=local().day;
  if(!validCivil(day)||day>today||day<a.start_day||day<a.tracking_start||!reason||reason.length>400)return fail('Fecha o explicación inválida');
  const period=activePeriod(day);
  if(await closure(e,period))return fail('Periodo cerrado',409);if(today>pendingDeadline(period))return fail('El plazo para justificar ese día ya terminó.',409);
  if(dayException(a,day,await exceptionsFor(e,{start:day,end:day},a.id),await policiesFor(e)))return fail('Día no laborable',409);
  const record=await one(e,'SELECT * FROM attendance WHERE user_id=? AND day=?',a.id,day);if(record?.status==='Puntual')return fail('Llegada puntual ya acreditada',409);
  if(await one(e,'SELECT 1 FROM incidents WHERE user_id=? AND day=?',a.id,day))return fail('Ya existe un Onasim para ese día',409);
  // The administrator finds it under Pendientes; no notice is sent.
  try{await e.DB.batch([q(e,'INSERT INTO incidents VALUES(?,?,?,?,?,?,?,?)',a.id,day,reason,new Date().toISOString(),'Pendiente',null,null,period.id),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Onasim presentado',a.id,day)])}catch{return fail('No se pudo registrar; verifica el periodo y vuelve a consultar',409)}
  return json({ok:true});
 }
 if(a.role!=='admin')return fail('Sin permiso',403);
 if(p==='/api/branding'&&m==='POST'){
  const name=typeof b.name==='string'?b.name.trim():'';
  if(!name||name.length>80)return fail('Escribe un nombre de institución de hasta 80 caracteres');
  if(b.icon_png!==undefined&&(typeof b.icon_png!=='string'||b.icon_png.length>800000||b.icon_png!==''&&!/^data:image\/png;base64,iVBOR[A-Za-z0-9+/=]+$/.test(b.icon_png)))return fail('Icono inválido.');
  if(b.icon_small!==undefined&&(typeof b.icon_small!=='string'||b.icon_small.length>210000||b.icon_small!==''&&!/^data:image\/png;base64,iVBOR[A-Za-z0-9+/=]+$/.test(b.icon_small)))return fail('Icono pequeño inválido.');
  const previous=await branding(e),logo=b.logo===undefined?previous.logo:b.logo;
  if(!validLogo(logo))return fail('Selecciona una imagen PNG, JPEG o WebP de hasta 200 KB');
  await run(e,"INSERT INTO settings VALUES('branding',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify({name,logo,icon_png:b.icon_png===undefined?previous.icon_png||'':b.icon_png,icon_small:b.icon_small??previous.icon_small??''}));await audit(e,a.id,'Actualizar identidad','institución',name);
  return json({name,logo,icon_png:b.icon_png??previous.icon_png??'',icon_small:b.icon_small??previous.icon_small??'',institution:currentInstitution()});
 }
 if(p==='/api/network'&&m==='GET'){
  const hash=ip(r)?await hmac(e.CODE_SECRET,'network:'+visitor(r)):'';
  return json({networks:(await authorizedNetworks(e)).map(x=>({id:x.id,name:x.name,current:equal(hash,x.hash)}))});
 }
 if(p==='/api/network'&&m==='POST'){
  if(!ip(r))return fail('No se pudo identificar la conexión');
  const name=String(b.name||'Conexión institucional').trim();
  if(!name||name.length>60)return fail('Usa un nombre de hasta 60 caracteres');
  const hash=await hmac(e.CODE_SECRET,'network:'+visitor(r)),nets=await authorizedNetworks(e);
  if(nets.some(x=>equal(hash,x.hash)))return json({ok:true,existing:true});
  if(nets.length>=10)return fail('Puedes autorizar hasta diez conexiones',409);
  await run(e,"INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING",'network:'+hash,JSON.stringify({name,hash}));
  await audit(e,a.id,'Autorizar red','red',name);return json({ok:true});
 }
 if(p==='/api/network/remove'&&m==='POST'){
  const id=String(b.id||'');
  if(id!=='legacy'&&!/^[a-f0-9]{64}$/.test(id))return fail('Conexión inválida');
  await run(e,'DELETE FROM settings WHERE key=?',id==='legacy'?'network':'network:'+id);
  await audit(e,a.id,'Retirar red','red','Conexión retirada');return json({ok:true});
 }
 if(p==='/api/geofence'&&m==='POST'){
  if(!validPoint(b.lat,b.lon)||!validAccuracy(b.accuracy)||b.accuracy>30||!Number.isInteger(b.radius)||b.radius<25||b.radius>200||b.radius<b.accuracy+10)return fail('Ubicación institucional imprecisa o radio inválido. Acércate a la entrada y vuelve a intentar.');
  await run(e,"INSERT INTO settings VALUES('geofence',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify({lat:b.lat,lon:b.lon,radius:b.radius}));
  await audit(e,a.id,'Configurar perímetro','institución','Referencia institucional actualizada');
  return json({ok:true,radius:b.radius});
 }
 if(p==='/api/geofence'&&m==='GET'){const fence=await geofence(e);return json({configured:!!fence,radius:fence?.radius??80})}
 if(p==='/api/staff'&&m==='GET')return json({staff:(await all(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) AS profile_history,(SELECT value FROM settings WHERE key='staff-end:'||staff.id) AS end_day FROM staff WHERE role='employee' ORDER BY name")).filter(x=>x.active).map(person)});
 if(p==='/api/staff/edit'&&m==='POST'){
  const id=String(b.id||''),target=await one(e,"SELECT * FROM staff WHERE id=? AND role='employee' AND active=1",id);
  if(!target)return fail('Empleado no disponible',404);
  const shadow=target.username.startsWith('~seder-'),today=local().day,name=shadow?target.name:String(b.name||'').trim(),username=shadow?target.username:String(b.username||'').trim().replace(/ +/g,' ').toLowerCase(),start=b.start_day||target.start_day;
  const entry=b.entry??target.entry,grace=Number(b.grace??target.grace),raw=b.weekdays??target.weekdays;
  const weekdays=typeof raw==='string'&&/^([0-6])(,[0-6])*$/.test(raw)?[...new Set(raw.split(',').filter(d=>d!=='6'||currentInstitution().holidays==='none'))].sort().join(','):'';
  if(!name||name.length>100)return fail('Escribe un nombre de 1 a 100 caracteres.',400,'name');
  if(!shadow&&!/^[a-z0-9._ -]{3,40}$/.test(username))return fail('Usa de 3 a 40 caracteres: letras, números, espacios, punto, guion o guion bajo.',400,'username');
  if(!validCivil(start)||Date.parse(start)-Date.parse(today)>366*86400000)return fail('Selecciona una fecha válida, como máximo a un año.',400,'start_day');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry))return fail('Selecciona una hora válida.',400,'entry');
  if(!Number.isInteger(grace)||grace<0||grace>120)return fail('La tolerancia debe ser de 0 a 120 minutos.',400,'grace');
  if(!weekdays)return fail('Selecciona al menos un día laborable de domingo a viernes.',400,'weekdays');
  if(b.password!==undefined&&b.password!==''&&(typeof b.password!=='string'||b.password.length<8||b.password.length>128))return fail('La contraseña nueva requiere de 8 a 128 caracteres.',400,'password');
  if(await one(e,'SELECT id FROM staff WHERE username=? AND id<>?',username,id))return fail('Ese usuario ya existe. Elige otro.',409,'username');
  const first=await one(e,'SELECT MIN(day) day FROM (SELECT day FROM attendance WHERE user_id=? UNION ALL SELECT day FROM verification_failures WHERE user_id=? UNION ALL SELECT day FROM incidents WHERE user_id=?)',id,id,id);
  if(first?.day&&start>first.day)return fail('El inicio no puede ser posterior al primer registro: '+first.day,409,'start_day');
  const changedSchedule=entry!==target.entry||grace!==target.grace||weekdays!==target.weekdays,replace=b.replace_schedules===true;
  const effective=b.schedule_start||civil(Math.floor(Date.parse(today+'T12:00:00Z')/86400000)+1);
  if((changedSchedule||replace)&&(!validCivil(effective)||effective<today||Date.parse(effective)-Date.parse(today)>366*86400000))return fail('Selecciona una fecha desde hoy y hasta un año.',400,'schedule_start');
  if((changedSchedule||replace)&&effective===today&&await one(e,'SELECT 1 FROM attendance WHERE user_id=? AND day=?',id,today))return fail('La llegada de hoy ya está registrada. Aplica el horario desde mañana.',409,'schedule_start');
  const hasSalary=b.amount_cents!==undefined,period=hasSalary?anyPeriod(String(b.salary_period||'')):null,currentPeriod=activePeriod(today);
  if(hasSalary&&(!period||period.start<currentPeriod.start||!Number.isSafeInteger(b.amount_cents)||b.amount_cents<0||b.amount_cents>100000000))return fail('Revisa el monto y el mes de aplicación.',400,'amount');
  const changePassword=!shadow&&!!b.password,hash=changePassword?await password(e,b.password):target.password,tracking=start>target.tracking_start?start:target.tracking_start;
  const statements=[q(e,'UPDATE staff SET name=?,username=?,start_day=?,tracking_start=?,password=?,entry=?,grace=?,weekdays=? WHERE id=?',name,username,start,tracking,hash,entry,grace,weekdays,id)];
  if(changedSchedule){const stored=await one(e,'SELECT value FROM settings WHERE key=?','staff-profile:'+id);let versions=stored?JSON.parse(stored.value):[{effective_day:'0001-01-01',entry:target.entry,grace:target.grace,weekdays:target.weekdays}];versions=versions.filter(v=>v.effective_day<effective);versions.unshift({effective_day:effective,entry,grace,weekdays});statements.push(q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','staff-profile:'+id,JSON.stringify(versions)))}
  if(replace){const before=civil(Math.floor(Date.parse(effective+'T12:00:00Z')/86400000)-1);statements.push(q(e,'DELETE FROM schedules WHERE user_id=? AND start_day>=?',id,effective),q(e,'UPDATE schedules SET end_day=? WHERE user_id=? AND start_day<? AND (end_day IS NULL OR end_day>=?)',before,id,effective,effective))}
  if(hasSalary)statements.push(q(e,'INSERT INTO pay_rates VALUES(?,?,?) ON CONFLICT(user_id,effective_day) DO UPDATE SET amount_cents=excluded.amount_cents',id,period.start,b.amount_cents));
  if(changePassword||username!==target.username)statements.push(q(e,'DELETE FROM sessions WHERE user_id=?',id),q(e,'DELETE FROM passkey_challenges WHERE user_id=?',id));
  if(changePassword){await ensureNotifications(e);statements.push(q(e,'DELETE FROM passkeys WHERE user_id=?',id),q(e,'DELETE FROM push_subscriptions WHERE user_id=?',id))}
  if(name!==target.name){const {groups,links}=await sederDirectory(e);for(const l of links)if(l.account===id&&l.profile!==id)statements.push(q(e,'UPDATE staff SET name=? WHERE id=?',name+' · '+(groups.find(g=>g.id===l.group)?.name||'Seder'),l.profile))}
  statements.push(q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Editar empleado',id,JSON.stringify({name,username,start,entry,grace,weekdays,effective,salaryPeriod:period?.id,passwordChanged:changePassword,replaceSchedules:replace})));
  await e.DB.batch(statements);return json({ok:true});
 }
 if(p==='/api/staff/archive'&&m==='POST'){
  const id=String(b.id||''),target=await one(e,"SELECT id,name FROM staff WHERE id=? AND role='employee' AND active=1",id);
  if(!target)return fail('Empleado no disponible',404);
  const directory=await sederDirectory(e),children=directory.links.filter(l=>l.account===id&&l.profile!==id).map(l=>l.profile);
  await e.DB.batch([...children.flatMap(cid=>[q(e,"UPDATE staff SET active=0 WHERE id=?",cid),q(e,"INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING",'staff-end:'+cid,local().day)]),q(e,"UPDATE staff SET active=0 WHERE id=? AND role='employee'",id),q(e,'DELETE FROM sessions WHERE user_id=?',id),q(e,'DELETE FROM passkey_challenges WHERE user_id=?',id),q(e,"INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING",'staff-end:'+id,local().day),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Baja de empleado',id,target.name)]);
  return json({ok:true});
 }
 if(p==='/api/staff'&&m==='POST'){
  const name=String(b.name||'').trim(),username=String(b.username||'').trim().replace(/ +/g,' ').toLowerCase(),entry=b.entry,grace=Number(b.grace),rawWeekdays=b.weekdays??'0,1,2,3,4,5';
  const weekdays=typeof rawWeekdays==='string'&&/^([0-6])(,[0-6])*$/.test(rawWeekdays)?[...new Set(rawWeekdays.split(',').filter(d=>d!=='6'||currentInstitution().holidays==='none'))].sort().join(','):'';
  const today=local().day,start=b.start_day??today,tracking=start>today?start:today;
  if(!name||name.length>100)return fail('Escribe un nombre de 1 a 100 caracteres.',400,'name');
  if(!/^[a-z0-9._ -]{3,40}$/.test(username))return fail('Usa de 3 a 40 caracteres: letras, números, espacios, punto, guion o guion bajo.',400,'username');
  if(!validCivil(start)||Date.parse(start)-Date.parse(local().day)>366*86400000)return fail('Selecciona una fecha válida, como máximo a un año.',400,'start_day');
  if(!name||name.length>100||!/^[a-z0-9._ -]{3,40}$/.test(username)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry)||!Number.isInteger(grace)||grace<0||grace>120||!weekdays||!validCivil(start)||Date.parse(start)-Date.parse(today)>366*86400000||typeof b.password!=='string'||b.password.length<8||b.password.length>128)return fail('Revisa los datos: contraseña de 8 caracteres como mínimo y fecha de inicio válida.');
  if(await one(e,'SELECT 1 FROM staff WHERE username=?',username))return fail('Ese usuario ya existe. Elige otro.',409,'username');
  const hasSalary=b.amount_cents!==undefined,salaryPeriod=hasSalary?anyPeriod(String(b.salary_period||'')):null,currentPeriod=activePeriod(today);
  if(hasSalary&&(!salaryPeriod||salaryPeriod.start<currentPeriod.start||!Number.isSafeInteger(b.amount_cents)||b.amount_cents<0||b.amount_cents>100000000))return fail('Revisa el monto y el mes de aplicación.',400,'amount');
  const id=random();await e.DB.batch([q(e,"INSERT INTO staff(id,username,name,role,password,entry,weekdays,grace,start_day,tracking_start) VALUES(?,?,?,'employee',?,?,?,?,?,?)",id,username,name,await password(e,b.password),entry,weekdays,grace,start,tracking),...(hasSalary?[q(e,'INSERT INTO pay_rates VALUES(?,?,?)',id,salaryPeriod.start,b.amount_cents)]:[]),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Alta',id,JSON.stringify({name,start,tracking}))]);return json({ok:true});
 }
 if(p==='/api/schedules'&&m==='GET'){
 const h=toHebrew(local().day),months=[],years=[];
 if(currentInstitution().calendar==='civil'){const y=Number(local().day.slice(0,4));for(let year=y;year<=y+2;year++){years.push({label:String(year),start:year+'-01-01',end:year+'-12-31'});for(let m=1;m<=12;m++)months.push(periodInfo(anyPeriod(year+'-'+String(m).padStart(2,'0'))));}return json({months,years,schedules:await all(e,'SELECT schedules.*,staff.name FROM schedules JOIN staff ON staff.id=schedules.user_id ORDER BY start_day DESC,weekday')})}
 for(let y=h.year;y<=h.year+2;y++){const start=hebrewPeriod('H'+y+'-07').start,end= civil(Math.floor(Date.parse(hebrewPeriod('H'+(y+1)+'-07').start+'T12:00:00Z')/86400000)-1);years.push({label:String(y),start,end});for(let m=1;m<=13;m++){const p=hebrewPeriod('H'+y+'-'+String(m).padStart(2,'0'));if(p)months.push(periodInfo(p))}}
 months.sort((a,b)=>a.start.localeCompare(b.start));
 return json({months,years,schedules:await all(e,'SELECT schedules.*,staff.name FROM schedules JOIN staff ON staff.id=schedules.user_id ORDER BY start_day DESC,weekday')});
 }
 if(p==='/api/schedules'&&m==='POST'){
  const ids=Array.isArray(b.ids)?b.ids:[String(b.id||'')],days=Array.isArray(b.weekdays)?b.weekdays.map(Number):[Number(b.weekday)],start=b.start_day,end=b.end_day||null,grace=Number(b.grace),entry=b.entry;
  if(!ids.length||ids.length>200||ids.some(x=>typeof x!=='string'||!x)||new Set(ids).size!==ids.length||!days.length||days.length>7||new Set(days).size!==days.length||days.some(d=>!Number.isInteger(d)||d<0||d>6)||!validCivil(start)||start<=local().day||(end&&(!validCivil(end)||end<start))||!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry)||!Number.isInteger(grace)||grace<0||grace>120)return fail('Selecciona empleados, días laborables y fechas desde mañana válidos');
  const targets=await all(e,"SELECT * FROM staff WHERE role='employee' AND id IN (SELECT value FROM json_each(?))",JSON.stringify(ids)),works=(t,d)=>t.weekdays.split(',').includes(String(d));
  if(targets.length!==ids.length)return fail('Uno de los empleados ya no está disponible. Actualiza la lista.');
  const idle=targets.filter(t=>!days.some(d=>works(t,d)));if(idle.length||targets.length===1&&days.some(d=>!works(targets[0],d)))return fail('Los días seleccionados no son laborables para: '+(idle.length?idle:targets).map(t=>t.name).join(', ')+'.');
  // One statement for the whole group; people only receive the days they normally work.
  const at=new Date().toISOString(),entries=targets.flatMap(t=>days.filter(d=>works(t,d)).map(d=>[random(),t.id,d]));
  const statements=[q(e,"INSERT INTO schedules SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),?,?,?,? FROM json_each(?) WHERE true ON CONFLICT(user_id,weekday,start_day) DO UPDATE SET end_day=excluded.end_day,entry=excluded.entry,grace=excluded.grace",start,end,entry,grace,JSON.stringify(entries)),q(e,"INSERT INTO audit SELECT json_extract(value,'$[0]'),?,?,'Configurar horario',json_extract(value,'$[1]'),? FROM json_each(?)",a.id,at,JSON.stringify({days,start,end,entry,grace}),JSON.stringify(targets.map(t=>[random(),t.id])))];
  await e.DB.batch(statements);return json({ok:true,employees:targets.length});
 }
 if(p==='/api/unverified-rule'&&m==='POST'){
  if(typeof b.deduct!=='boolean')return fail('Elige si se descuenta o no.');const today=local().day,old=currentInstitution().unverified||[];
  // The first answer covers every undecided day; later changes only affect the days that follow.
  const versions=old.length?old[0].deduct===b.deduct?old:[{from:today,deduct:b.deduct},...old.filter(v=>v.from<today)]:[{from:UNVERIFIED_SINCE,deduct:b.deduct}];
  await e.DB.batch([q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','unverified-rule',JSON.stringify(versions)),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Regla de días sin verificar','institución',JSON.stringify(versions[0]))]);return json({ok:true,versions});
 }
 if(p==='/api/absences/decide'&&m==='POST'){
  const period=anyPeriod(String(b.period||'')),items=Array.isArray(b.items)?b.items:[],today=local().day;
  if(!period||!items.length||items.length>400||typeof b.deduct!=='boolean'||items.some(x=>!Array.isArray(x)||typeof x[0]!=='string'||!validCivil(x[1])||x[1]<period.start||x[1]>period.end||x[1]>=today))return fail('Selecciona los días que quieres decidir.');
  if(await closure(e,period))return fail('Este mes ya está cerrado.',409);if(today>pendingDeadline(period))return fail('El plazo para decidir este mes ya terminó.',409);
  const data=await awardData(e,period),valid=items.every(([id,day])=>{const r=data.get(id)?.find(x=>x.day===day);return r&&(r.status==='Sin registro'||r.status==='No verificado'&&day>=UNVERIFIED_SINCE||r.status==='Retardo'&&r.incident)});
  if(!valid)return fail('Algunos días cambiaron. Actualiza la pantalla.',409);
  const at=new Date().toISOString(),status=b.deduct?'Rechazada':'Aceptada',list=JSON.stringify(items);
  try{await e.DB.batch([q(e,"INSERT INTO incidents SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),'Sin justificativo',?,?,?,'',? FROM json_each(?) WHERE true ON CONFLICT(user_id,day) DO UPDATE SET status=excluded.status,review_at=excluded.review_at,review_note=''",at,status,at,period.id,list),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,at,b.deduct?'Descontar días':'No descontar días',period.id,list)])}catch{return fail('El mes cambió. Actualiza la pantalla.',409)}
  return json({ok:true,count:items.length});
 }
 if(p==='/api/incidents/review'&&m==='POST'){
  const day=b.day,uid=b.id,decision=b.status,note=typeof b.note==='string'?b.note.trim():'';
  if(!validCivil(day)||!['Aceptada','Rechazada'].includes(decision)||note.length>300)return fail('Decisión inválida');
  const x=await one(e,'SELECT * FROM incidents WHERE user_id=? AND day=?',uid,day);if(!x||x.status!=='Pendiente'||local().day>pendingDeadline(anyPeriod(x.period))||await closure(e,{id:x.period}))return fail('Onasim ya resuelto o periodo cerrado',409);
  const result=await one(e,"UPDATE incidents SET status=?,review_at=?,review_note=? WHERE user_id=? AND day=? AND status='Pendiente' RETURNING user_id",decision,new Date().toISOString(),note,uid,day);
  if(!result)return fail('Onasim ya resuelto',409);await audit(e,a.id,'Resolver Onasim',uid,JSON.stringify({day,decision}));return json({ok:true});
 }
 if(p==='/api/pay-rate'&&m==='POST'){
  const target=await one(e,"SELECT id,start_day FROM staff WHERE id=? AND role='employee'",String(b.id||''));
  const now=local().day,current=activePeriod(now);
  const effective=anyPeriod(String(b.period||''));
  if(!target||!effective||!Number.isSafeInteger(b.amount_cents)||b.amount_cents<0||b.amount_cents>100000000)return fail('Monto o periodo inválido');
  // A finished month stays editable only to fill in a salary that was never assigned; otherwise it could never be closed.
  if(effective.start<current.start&&(await closure(e,effective)||await one(e,'SELECT 1 FROM pay_rates WHERE user_id=? AND effective_day<=?',target.id,effective.start)))return fail('Monto o periodo inválido; los periodos anteriores no se modifican');
  await e.DB.batch([q(e,"INSERT INTO pay_rates VALUES(?,?,?) ON CONFLICT(user_id,effective_day) DO UPDATE SET amount_cents=excluded.amount_cents",target.id,effective.start,b.amount_cents),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Configurar monto',target.id,JSON.stringify({effective:effective.start,cents:b.amount_cents}))]);return json({ok:true});
 }
 if(p==='/api/pay-rate'&&m==='GET'){
  const rates=await all(e,'SELECT * FROM pay_rates ORDER BY effective_day DESC');
  const now=local().day,cur=activePeriod(now);
  return json({rates,period:periodInfo(cur),next:periodInfo(nextPeriod(cur))});
 }
 if(p==='/api/paid-days'&&m==='GET'){
  const rows=await all(e,'SELECT paid_days.*,staff.name AS employee FROM paid_days LEFT JOIN staff ON staff.id=paid_days.user_id ORDER BY start_day DESC LIMIT 200'),metadata=await all(e,"SELECT key,value FROM settings WHERE key>='paid-repeat:' AND key<'paid-repeat;'"),staff=await all(e,"SELECT id,name FROM staff WHERE role='employee'");
  const meta=new Map(metadata.map(r=>[r.key.slice('paid-repeat:'.length),JSON.parse(r.value)])),now=local().day,future=expandPaidDays([],metadata,{start:now,end:civil(Math.floor(Date.parse(now+'T12:00:00Z')/86400000)+800)}).filter(r=>r.start_day>=now).sort((a,b)=>a.start_day.localeCompare(b.start_day));
  return json({days:rows.flatMap(r=>{const v=meta.get(r.id)?.versions.at(-1);if(v&&!v.active)return [];const data=v?.data||{...r,repeat:'once'};return [{...r,...data,employee:staff.find(u=>u.id===data.user_id)?.name||null,repeat:data.repeat||'once',next_start:future.find(x=>x.id===r.id)?.start_day,next_end:future.find(x=>x.id===r.id)?.end_day}]})});
 }
 if((p==='/api/paid-days'||p==='/api/paid-days/edit')&&m==='POST'){
  const now=local().day,current=activePeriod(now),start=b.start_day,end=b.end_day,kind=b.kind,note=String(b.note||'').trim(),target=b.id||null,repeat=b.repeat||'once',editing=p.endsWith('/edit');
  if(!validCivil(start)||!validCivil(end)||start>end||start<(editing?now:current.start)||Date.parse(end)-Date.parse(start)>366*86400000)return fail(editing?'Elige fechas desde hoy. Los días anteriores se conservan.':'Elige un rango válido dentro del mes actual o posterior.',400,'start_day');
  if(!['Vacaciones','Festivo'].includes(kind)||!['once','annual'].includes(repeat)||note.length>150)return fail('Tipo, repetición o aclaración inválidos.');
  if(target&&!await one(e,"SELECT id FROM staff WHERE id=? AND role='employee' AND active=1",target))return fail('Empleado inválido',400,'id');
  const hs=toHebrew(start),he=toHebrew(end);if(currentInstitution().calendar==='hebrew'&&repeat==='annual'&&leap(hs.year)&&hs.year===he.year&&hs.month===12&&he.month===13)return fail('Este rango cruza Adar I y Adar II. Regístralo solo esta vez y configura el próximo año por separado.',400,'repeat');
  const id=editing?String(b.record_id||''):random(),old=editing?await one(e,'SELECT * FROM paid_days WHERE id=?',id):null;
  if(editing&&!old)return fail('Programación no disponible',404);
  const stored=editing?await one(e,'SELECT value FROM settings WHERE key=?','paid-repeat:'+id):null,previous=stored?JSON.parse(stored.value):old?{versions:[makePaidVersion({...old,repeat:'once'},old.start_day)]}:null;
  if(previous&&!previous.versions.at(-1).active)return fail('La programación ya fue eliminada.',409);
  const data={id,user_id:target,start_day:start,end_day:end,kind,note,repeat,calendar:currentInstitution().calendar},metadata=previous?updatePaidVersions(previous,data,now):{versions:[makePaidVersion(data,start)]};
  const format=day=>day.split('-').reverse().join('/'),n=await noticeStatements(e,a.id,editing?'Vacaciones o días pagados actualizados':kind==='Vacaciones'?'Vacaciones establecidas':'Días festivos establecidos',kind+': del '+format(start)+' al '+format(end)+'. '+(repeat==='annual'?'Se repite cada año según el calendario '+(currentInstitution().calendar==='hebrew'?'hebreo.':'civil.'):'Solo esta vez.'),target,'employee','vacations');
  const statements=editing?[]:[q(e,'INSERT INTO paid_days VALUES(?,?,?,?,?,?)',id,target,start,end,kind,note)];
  await e.DB.batch([...statements,q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','paid-repeat:'+id,JSON.stringify(metadata)),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),editing?'Editar días pagados':'Día pagado',target||'institución',JSON.stringify({id,start,end,kind,repeat})),...n.statements]);if(ctx?.waitUntil)ctx.waitUntil(deliverNotice(e,n.id));return json({ok:true});
 }
 if(p==='/api/calendar-policy'&&m==='GET'){
  const today=local().day,current=activePeriod(today),policies=await policiesFor(e);
  return json({policy:policyFor(policies,current.start),nextPolicy:policyFor(policies,current.nextPayDate),period:periodInfo(current),next:periodInfo(nextPeriod(current))});
 }
 if(p==='/api/calendar-policy'&&m==='POST'){
  const current=activePeriod(local().day),next=nextPeriod(current);
  const divisor=Number(b.divisor),weekdays=String(b.weekdays||'');
  if(b.period!==next.id||!['none','yomtov','chol','chol_purim'].includes(b.holiday_mode)||!['firstRC','day1'].includes(b.pay_rule)||!Number.isInteger(divisor)||divisor<1||divisor>31||!/^([0-6])(,[0-6])*$/.test(weekdays)||new Set(weekdays.split(',')).size!==weekdays.split(',').length)return fail('Reglas inválidas o vigencia incorrecta');
  const value={effective_day:next.start,holiday_mode:b.holiday_mode,pay_rule:b.pay_rule,divisor,weekdays,unverified_absence:0};
  await e.DB.batch([q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','policy:'+next.start,JSON.stringify(value)),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Reglas del calendario',next.id,JSON.stringify(value))]);return json({ok:true});
 }
 if(p==='/api/paid-days/remove'&&m==='POST'){
  const now=local().day,id=String(b.id||''),old=await one(e,'SELECT * FROM paid_days WHERE id=?',id);if(!old)return fail('Programación no disponible',404);
  const stored=await one(e,'SELECT value FROM settings WHERE key=?','paid-repeat:'+id),previous=stored?JSON.parse(stored.value):{versions:[makePaidVersion({...old,repeat:'once'},old.start_day)]};
  const latest=previous.versions.at(-1);if(!latest.active)return fail('La programación ya fue eliminada.',409);
  const data=latest.data;if(data.repeat!=='annual'&&data.start_day<activePeriod(now).start)return fail('No se modifican periodos anteriores',409);
  const metadata=updatePaidVersions(previous,null,now),n=await noticeStatements(e,a.id,'Programación cancelada',data.kind+' del '+data.start_day.split('-').reverse().join('/')+' al '+data.end_day.split('-').reverse().join('/')+': cancelada desde hoy. Los días anteriores se conservan.',data.user_id,'employee','vacations');
  await e.DB.batch([q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','paid-repeat:'+id,JSON.stringify(metadata)),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',random(),a.id,new Date().toISOString(),'Retirar día pagado',data.user_id||'institución',JSON.stringify({id})),...n.statements]);if(ctx?.waitUntil)ctx.waitUntil(deliverNotice(e,n.id));return json({ok:true});
 }
 if(((p==='/api/report'||p==='/api/export'||p==='/api/report-pdf')&&m==='GET')||(p==='/api/close'&&m==='POST')){
  const now=local(),period=resolvePeriod(p==='/api/close'?new URLSearchParams({period:String(b.period||'')}):u.searchParams,now.day);if(!period)return fail('Mes inválido');
  const people=()=>all(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) AS profile_history,(SELECT value FROM settings WHERE key='staff-end:'||staff.id) AS end_day FROM staff WHERE role='employee' ORDER BY name"),arrivals=()=>all(e,'SELECT * FROM attendance WHERE day BETWEEN ? AND ?',period.start,period.end),unproved=()=>all(e,'SELECT * FROM verification_failures WHERE day BETWEEN ? AND ?',period.start,period.end),payRates=()=>all(e,'SELECT * FROM pay_rates ORDER BY effective_day DESC');
  if(p==='/api/report'){joinReads();await Promise.allSettled([closure(e,period),people(),arrivals(),unproved(),reportEvents(e,period),policiesFor(e),exceptionsFor(e,period),payRates(),schedulesFor(e),incidentFor(e,period),prasPolicy(e,period.id),sederDirectory(e),...(currentInstitution().modules.pras?[sikumRows(e,period.id)]:[])])}
  const frozen=await closure(e,period);let data=frozen?.data,incidents=[],recs=[],failures=[],sikums=[],lateMatters=false;
  if(!frozen){
   const staff=await people();
   recs=await arrivals();failures=await unproved();
   if(!await verifiedRows(e,recs,await reportEvents(e,period)))return fail('Integridad de registros no comprobada',409);
   const policies=await policiesFor(e),exceptions=await exceptionsFor(e,period),rates=await payRates(),schedules=await schedulesFor(e);incidents=await incidentFor(e,period);
   staff.splice(0,staff.length,...staff.filter(s=>!s.end_day||s.end_day>=period.start));
   staff.sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'})||a.username.localeCompare(b.username));
   sikums=currentInstitution().modules.pras?await sikumRows(e,period.id):[];const awardPolicy=await prasPolicy(e,period.id),directory=await sederDirectory(e);
   lateMatters=currentInstitution().modules.pras&&staff.some(s=>{const rule=sederPras(directory,s.id,awardPolicy,period.start);return rule.mode==='punctuality'&&rule.excusedLate});
   data=staff.map(s=>{const rows=annotatedRows(s,recs.filter(r=>r.user_id===s.id),failures.filter(r=>r.user_id===s.id),period,now.day,exceptions,policies,schedules,incidents);return {user:{...person(s),seder:sederGroup(directory,s.id)},rows,summary:summary(rows),sikum:sikums.find(x=>x.user_id===s.id)||null,payment:sikumPayment(payment(s,rows,period,rates,policies,now.day),sikums.find(x=>x.user_id===s.id),sederPras(directory,s.id,awardPolicy,period.start),rows,period,now.day)}});
  }
  if(p==='/api/close'){
   if(period.end>=now.day||frozen)return fail('El periodo debe haber terminado y no estar cerrado',409);
   // Only explanations that change a payment hold the month open; the rest close with the rule in force.
   const open=data.flatMap(x=>x.rows.filter(r=>r.incident?.status==='Pendiente'||r.incident?.expired).map(r=>({user:x.user.id,row:r}))),expired=now.day>pendingDeadline(period),holds=r=>r.status==='Sin registro'||r.status==='Retardo'&&lateMatters;
   if(!expired&&data.some(x=>x.rows.some(r=>r.status==='No verificado'&&unverifiedRule(r.day)===null&&!['Aceptada','Rechazada'].includes(r.incident?.status))))return fail('Primero elige en Pendientes si los días sin verificar se descuentan.',409);
   if(!expired&&open.some(x=>holds(x.row)))return fail('Hay faltas con justificativo por decidir en Pendientes.',409);
   if(currentInstitution().modules.pras&&sikums.some(x=>x.status==='Pendiente de revisión'))return fail('Hay Pras pendientes de revisar. Apruébalos o solicita corrección antes de cerrar.',409);
   if(data.some(x=>x.user.start_day<=period.end&&x.payment?.baseCents===null))return fail('Faltan montos mensuales',409);
   const settled=open.map(x=>({user:x.user,day:x.row.day,status:x.row.incident.expired?x.row.incident.status:x.row.status==='No verificado'&&unverifiedRule(x.row.day)?'Rechazada':'Aceptada'})),closingNote='Resuelto al cerrar el mes';open.forEach((x,i)=>{Object.assign(x.row.incident,{status:settled[i].status,review_note:closingNote});delete x.row.incident.expired});for(const x of data)if(x.payment)x.payment.pendingIncidents=0;
   const snapshot=JSON.stringify({brandName:(await branding(e)).name,data:data.map(x=>({...x,payment:{...x.payment,closed:true}}))}),at=new Date().toISOString(),integrity=await hmac(e.CODE_SECRET,'close-v1:'+JSON.stringify([period.id,at,snapshot]));
   await e.DB.batch([...['Aceptada','Rechazada'].filter(s=>settled.some(x=>x.status===s)).map(s=>q(e,"UPDATE incidents SET status=?,review_at=?,review_note=? WHERE status='Pendiente' AND period=? AND (user_id,day) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))",s,at,closingNote,period.id,JSON.stringify(settled.filter(x=>x.status===s).map(x=>[x.user,x.day])))),q(e,"INSERT INTO period_closures SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM incidents WHERE period=? AND status='Pendiente') AND (SELECT COUNT(*) FROM incidents WHERE period=?)=? AND (SELECT COUNT(*) FROM attendance WHERE day BETWEEN ? AND ?)=? AND (SELECT COUNT(*) FROM verification_failures WHERE day BETWEEN ? AND ?)=? AND (SELECT COALESCE(SUM(version),0) FROM sikum_submissions WHERE period=?)=? ON CONFLICT(period) DO NOTHING",period.id,at,snapshot,integrity,period.start,period.end,period.id,period.id,incidents.length,period.start,period.end,recs.length,period.start,period.end,failures.length,period.id,sikums.reduce((n,x)=>n+x.version,0)),q(e,"INSERT INTO audit SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM period_closures WHERE period=? AND integrity=?) AND NOT EXISTS(SELECT 1 FROM audit WHERE action='Cierre mensual' AND target=?)",random(),a.id,at,'Cierre mensual',period.id,integrity,period.id,integrity,period.id)]);
   const result=await closure(e,period);if(!result||result.closedAt!==at)return fail('El periodo cambió; vuelve a consultar',409);
   return json({ok:true,closedAt:at});
  }
  const groupFilter=u.searchParams.get('group');if(groupFilter&&groupFilter!=='all')data=data.filter(x=>(x.user.seder||'')===(groupFilter==='principal'?'':groupFilter));
  if(p==='/api/report-pdf'){
   const brand=frozen?.brandName||(await branding(e)).name;
   return new Response(pdfReport(data,period,brand,frozen?.closedAt),{headers:{...SECURITY,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="reporte-'+period.id+'.pdf"','Cache-Control':'no-store'}});
  }
  if(p==='/api/report'){
   // Remind about the previous month while it stays open.
   let previousOpen=null;if(period.start<=now.day&&now.day<=period.end){const before=activePeriod(civil(Math.floor(Date.parse(period.start+'T12:00:00Z')/86400000)-1));if(await one(e,"SELECT 1 FROM staff WHERE role='employee' AND start_day<=? AND tracking_start<=? AND NOT EXISTS(SELECT 1 FROM period_closures WHERE period=?) LIMIT 1",before.end,before.end,before.id))previousOpen={...periodInfo(before),deadline:pendingDeadline(before)}}
   return json({previousOpen,pendingDeadline:pendingDeadline(period),lateMatters,unverifiedSince:UNVERIFIED_SINCE,unverifiedRule:currentInstitution().unverified?.[0]??null,month:period.id,period:periodInfo(period),today:now.day,closedAt:frozen?.closedAt??null,data});
  }
  const brandName=frozen?.brandName||(await branding(e)).name,header=[['Institución',brandName],['Periodo',period.label],['Fechas civiles',period.start+' a '+period.end]];
  const sheets=[{name:'Resumen',rows:[...header,['Empleado','Puntual','Retardo','Sin registro','No verificado','Puntualidad (%)','Días no laborables pagados','Sin historial'],...data.map(d=>[d.user.name,d.summary.punctual,d.summary.late,d.summary.absent,d.summary.unverified,d.summary.percent??'',d.summary.paid,d.summary.unknown])]},{name:'Detalle',rows:[...header,['Empleado','Fecha','Horario','Llegada verificada','Estado','Verificación','Hora intento no verificado','Fecha hebrea','Onasim'],...data.flatMap(d=>d.rows.map(r=>[d.user.name,r.day,r.entry||d.user.entry,r.at,r.status,r.proof,r.attempt,r.hebrew,r.incident?.status||'']))]}];
  if(currentInstitution().modules.payments&&(period.hebrew||currentInstitution().calendar==='civil')){const money=c=>c===null?'':c/100,cur=currentInstitution().currency;sheets.push({name:'Pagos estimados',rows:[...header,['Empleado','Monto mensual '+cur,'Días base (divisor '+(data[0]?.payment?.divisor??currentInstitution().divisor)+')','Base proporcional '+cur,'Valor falta (aprox.)','Faltas computadas','Ajuste estimado '+cur,'Adicional Pras aprobado '+cur,'Estado Pras','Total estimado '+cur,'Fecha de pago prevista','Observación'],...data.map(d=>[d.user.name,money(d.payment.baseCents),d.payment.coveredDays,money(d.payment.proportionalCents),money(d.payment.dailyCents),d.payment.absences,money(d.payment.discountCents),money(d.payment.sikumBonusCents||0),d.payment.sikumStatus||'Sin entregar',money(d.payment.netCents),d.payment.payDate,d.payment.baseCents===null?'Sin monto asignado':(d.payment.trackingIncomplete?'Historial incompleto; ':'')+(d.payment.pendingClose?'Periodo no cerrado; ':'')+(frozen?'Periodo cerrado; ':'')+'Estimación, no pago ejecutado'])]})}
  return new Response(xlsx(sheets),{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','content-disposition':'attachment; filename="asistencia-'+period.id+'.xlsx"','cache-control':'no-store',...SECURITY}});
 }
 return fail('No encontrado',404);
}
const REMINDERS_PER_MINUTE=20;
export async function remindArrivals(e){
 const now=local(),minute=min(now.time);await ensureNotifications(e);await ensurePersonalReminders(e);
 if(minute===0)await run(e,'DELETE FROM reminder_dispatches WHERE day<?',civil(Math.floor(Date.parse(now.day+'T12:00:00Z')/86400000)-7));
 const subscriptions=await all(e,'SELECT p.* FROM push_subscriptions p JOIN staff s ON s.id=p.user_id WHERE s.active=1');if(!subscriptions.length)return;
 const directory=await sederDirectory(e),subscribed=new Set(subscriptions.map(x=>x.user_id)),linkOf=new Map(directory.links.map(l=>[l.profile,l]));
 const staff=await all(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) profile_history,(SELECT value FROM settings WHERE key='notification-prefs:'||staff.id) notification_prefs FROM staff WHERE role='employee' AND active=1"),byId=new Map(staff.map(x=>[x.id,x])),people=staff.filter(x=>subscribed.has(linkOf.get(x.id)?.account||x.id));
 if(!people.length)return;
 const registered=new Set((await all(e,'SELECT user_id FROM attendance WHERE day=?',now.day)).map(x=>x.user_id)),policies=await policiesFor(e),exceptions=await exceptionsFor(e,{start:now.day,end:now.day}),schedules=await schedulesFor(e),period=activePeriod(now.day),policy=await prasPolicy(e),prasDue=period.end===now.day;
 const prasItems=prasDue?await sikumRows(e,period.id):[],prasClosed=prasDue&&!!await one(e,'SELECT 1 FROM period_closures WHERE period=?',period.id),deliveries=[];
 const plan=new Map(),starting=new Map(),closing=new Map(),bump=(map,key)=>map.set(key,(map.get(key)||0)+1);
 for(const user of people){if(now.day<user.start_day||now.day<user.tracking_start||registered.has(user.id)||dayException(user,now.day,exceptions,policies))continue;const schedule=workSchedule(user,now.day,schedules),entry=min(schedule.entry),limit=entry+schedule.grace;plan.set(user.id,{schedule,entry,limit});bump(starting,entry);bump(closing,limit)}
 const clock=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 for(const user of people){
  if(now.day<user.start_day)continue;
  const link=linkOf.get(user.id),owner=link?.account||user.id,saved=byId.get(owner)?.notification_prefs?JSON.parse(byId.get(owner).notification_prefs):{},preferences={...notificationDefaults,...saved,deadline:saved.deadline??saved.reminders??notificationDefaults.deadline},candidates=[];
  const individualPolicy=sederPras(directory,user.id,policy,period.start);if(prasDue&&!prasClosed&&preferences.pras&&minute>=min(individualPolicy.reminder_time)){const message=prasReminderMessage(individualPolicy,prasItems.find(x=>x.user_id===user.id),period);if(message)candidates.push({id:'pras:'+user.id+':'+period.id,category:'pras',period:period.id,...message})}
  if(plan.has(user.id)){
   // Large groups sharing one schedule need more than a minute: open the window earlier and state the real time left.
   const {schedule,entry,limit}=plan.get(user.id),warning=limit-1,left=limit-minute,early=Math.floor((closing.get(limit)-1)/REMINDERS_PER_MINUTE),window=Math.max(3,Math.ceil(starting.get(entry)/REMINDERS_PER_MINUTE)),combined=warning===entry&&preferences.reminders&&preferences.deadline;
   if(preferences.reminders&&!combined&&minute>=entry&&minute-entry<window)candidates.push({id:'arrival:'+user.id+':'+now.day,category:'reminders',title:'Registra tu llegada',body:'Tu entrada es a las '+schedule.entry+(schedule.grace?' y tienes hasta las '+clock(limit):'')+'. Toca aquí al llegar.',tapToCheckin:true});
   if(preferences.deadline&&minute<=warning&&minute>=warning-early)candidates.push({id:'deadline:'+user.id+':'+now.day,category:'deadline',title:left===1?'Te queda 1 minuto':'Te quedan '+left+' minutos',body:(combined?'Tu horario comienza ahora. ':'')+'Tu límite es a las '+clock(limit)+' y todavía no registras tu llegada. Toca aquí si ya estás.',tapToCheckin:true});
  }
  for(const candidate of candidates)deliveries.push({notice:{...candidate,user:owner,day:now.day,...link&&link.profile!==link.account?{seder:user.id,title:(directory.groups.find(g=>g.id===link.group)?.name||'Seder')+' · '+candidate.title}:{}},subscriptions:subscriptions.filter(x=>x.user_id===owner),preferences});
 }
 if(!deliveries.length)return;
 const prior=new Map((await all(e,'SELECT id,delivered,attempts,last_attempt FROM reminder_dispatches WHERE day=? UNION ALL SELECT id,1 AS delivered,1 AS attempts,0 AS last_attempt FROM notices WHERE id IN (SELECT value FROM json_each(?))',now.day,JSON.stringify(deliveries.map(item=>item.notice.id)))).map(row=>[row.id,row]));
 const eligible=deliveries.filter(item=>{const row=prior.get(item.notice.id);return !row||!row.delivered&&row.attempts<3&&row.last_attempt<=Date.now()-60000});
 const rank=item=>item.notice.category==='deadline'?0:prior.has(item.notice.id)?3:item.notice.category==='reminders'?1:2;eligible.sort((a,b)=>rank(a)-rank(b));
 await deliverPersonalReminders(e,eligible);
}
// Without a linked mail the administrator could be locked out: one notice a week until it is there, never on Friday or Saturday.
async function remindMail(e){
 const now=local();if(!googleClient(e)||now.time.slice(3,5)!=='00'||now.time<'10:00'||now.time>'19:59')return;
 const date=new Date(now.day+'T12:00:00Z');if(date.getUTCDay()>4||await linkedGoogle(e)||(mode=>mode!=='none'&&holiday(toHebrew(now.day),mode))(policyFor(await policiesFor(e),now.day).holiday_mode)||!await one(e,"SELECT 1 FROM staff WHERE role='admin' AND active=1"))return;
 const id='correo:'+civil(Math.floor(date/86400000)-date.getUTCDay());await ensureNotifications(e);if(await one(e,'SELECT 1 FROM notices WHERE id=?',id))return;
 const notice=await noticeStatements(e,'system','Falta tu correo','Agrégalo para poder entrar si olvidas tu contraseña o cambias de teléfono. Toca aquí y elige Vincula tu correo.',null,'admin','general',id);await e.DB.batch(notice.statements);await deliverNotice(e,id);
}
// One notice a month, on a working day, only when something is still waiting for the administrator.
export async function remindPending(e){
 const now=local(),minute=min(now.time);if(minute<600||minute>602)return;
 const current=activePeriod(now.day),period=activePeriod(addDays(current.start,-1));if(now.day>addDays(period.end,PENDING_NOTICE_DAY))return;
 const policies=await policiesFor(e),free=day=>{const mode=policyFor(policies,day).holiday_mode;return mode!=='none'&&(weekday(day)===6||!!holiday(toHebrew(day),mode))};
 let day=addDays(period.end,PENDING_NOTICE_DAY);while(day>addDays(period.end,1)&&free(day))day=addDays(day,-1);if(now.day!==day)return;
 const id='pending-close:'+period.id;await ensureNotifications(e);if(await one(e,'SELECT 1 FROM notices WHERE id=?',id)||await closure(e,period))return;
 const settled=r=>['Aceptada','Rechazada'].includes(r.incident?.status),count=[...(await awardData(e,period)).values()].flat().filter(r=>!settled(r)&&(r.status==='Sin registro'||r.status==='No verificado'&&r.day>=UNVERIFIED_SINCE)).length;if(!count)return;
 const limit=pendingDeadline(period).split('-').reverse().slice(0,2).join('/');
 const notice=await noticeStatements(e,'system','Pendientes por cerrar',(count===1?'Queda 1 falta':'Quedan '+count+' faltas')+' por decidir de '+period.label+'. Puedes hacerlo hasta el '+limit+'. Después se cierran solas.',null,'admin','general',id);await e.DB.batch(notice.statements);await deliverNotice(e,id);
}
// An image inside an SVG icon is never loaded by phones, so the built-in logo is always served as a real PNG.
const ownLogo=brand=>brand.logo==='/brand-icon.svg';
async function brandImage(r,e,path){const res=await e.ASSETS.fetch(new Request(new URL(path,r.url)));return new Response(res.body,{status:res.status,headers:{...SECURITY,'Content-Type':'image/png','Cache-Control':'no-cache'}})}
// The program itself is the same for everyone: it is served without asking the database, and pictures stay on the phone.
const FIXED=new Set(['/app.js','/style.css','/sw.js','/activar.js','/entrar-google.js','/google','/google.html','/google-regreso.js','/icon.svg','/brand-icon.svg','/brand-maskable.png','/frank-latin.woff2','/frank-hebrew.woff2','/numeros.woff2','/atajo-llegada.png','/atajo-avisos.png','/aviso-marca.png','/aviso-llegada.png','/aviso-limite.png','/aviso-pras.png','/aviso-listo.png','/aviso-general.png']);
async function fixedFile(r,e,path){const res=await e.ASSETS.fetch(r),headers=new Headers(res.headers);for(const [k,v] of Object.entries(SECURITY))headers.set(k,v);headers.set('Cache-Control',/\.(woff2|png)$/.test(path)?'public, max-age=604800':'no-cache');return new Response(res.body,{status:res.status,headers})}
async function serveRequest(r,e,ctx){try{if(new URL(r.url).pathname.startsWith('/api/'))return await api(r,e,ctx);const path=new URL(r.url).pathname;if(!['GET','HEAD'].includes(r.method))return fail('Método no autorizado',405);if(['/icon-192.png','/icon-512.png','/apple-touch-icon.png'].includes(path)){const brand=await branding(e);const png=path==='/icon-192.png'?(brand.icon_small||brand.icon_png):brand.icon_png;if(png)return new Response(Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0)),{headers:{...SECURITY,'Content-Type':'image/png','Cache-Control':'no-cache'}});if(ownLogo(brand))return brandImage(r,e,path==='/icon-512.png'?'/brand-512.png':'/brand-192.png');if(brand.name!==defaultBrand.name)return new Response('No encontrado',{status:404,headers:SECURITY})}if(path==='/theme.css')return new Response(themeCSS(currentInstitution()),{headers:{...SECURITY,'Content-Type':'text/css','Cache-Control':'no-cache'}});if(path==='/manifest.json'){const brand=await branding(e);return json({id:'/',name:brand.name,short_name:brand.name,start_url:'/',scope:'/',display:'standalone',shortcuts:[{name:'Registrar llegada',short_name:'Registrar',description:'Registra tu llegada con un toque',url:'/?registro=ahora',icons:[{src:'/atajo-llegada.png',sizes:'192x192',type:'image/png'}]},{name:'Mis avisos',short_name:'Avisos',url:'/?avisos=1',icons:[{src:'/atajo-avisos.png',sizes:'192x192',type:'image/png'}]}],background_color:ownLogo(brand)?'#2d2e2d':brandDeep(currentInstitution()),theme_color:brandDeep(currentInstitution()),icons:ownLogo(brand)&&!brand.icon_png?[{src:'/icon-192.png?v=3',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png?v=3',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/brand-maskable.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]:[...(brand.icon_small?[{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'}]:[]),...(brand.icon_png?[{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'}]:[]),{src:'/app-icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}]})}if(path==='/app-icon.svg'){const brand=await branding(e);if(ownLogo(brand))return brandImage(r,e,'/brand-512.png');const initials=brand.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').replace(/[^A-Za-z0-9א-ת]/g,'');const logo=typeof brand.logo==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(brand.logo)?'<image href="'+brand.logo+'" x="32" y="32" width="448" height="448" preserveAspectRatio="xMidYMid meet"/>':'<text x="256" y="310" fill="white" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="180">'+initials+'</text>';return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="100" fill="'+currentInstitution().primary+'"/>'+logo+'</svg>',{headers:{...SECURITY,'Content-Type':'image/svg+xml','Cache-Control':'no-cache'}})}if(!['/','/index.html','/app.js','/style.css','/manifest.json','/icon.svg','/icon-192.png','/icon-512.png','/apple-touch-icon.png','/sw.js','/offline.html','/offline','/index','/activar','/activar.html','/activar.js','/entrar-google.js','/google','/google.html','/google-regreso.js','/brand-icon.svg','/brand-maskable.png','/frank-latin.woff2','/frank-hebrew.woff2','/numeros.woff2','/atajo-llegada.png','/atajo-avisos.png','/aviso-marca.png','/aviso-llegada.png','/aviso-limite.png','/aviso-pras.png','/aviso-listo.png','/aviso-general.png'].includes(path))return new Response('No encontrado',{status:404,headers:SECURITY});if(!['GET','HEAD'].includes(r.method))return fail('Método no autorizado',405);let res=await e.ASSETS.fetch(r);if(['/','/index.html','/activar','/activar.html','/offline.html'].includes(path)&&res.headers.get('content-type')?.includes('text/html')){const brand=await branding(e),safe=brand.name.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));res=new Response((await res.text()).replaceAll('Kolel Melajim',safe).replaceAll('/brand-icon.svg','/app-icon.svg'),{status:res.status,headers:{'content-type':'text/html; charset=utf-8'}})}const headers=new Headers(res.headers);for(const [k,v] of Object.entries(SECURITY))headers.set(k,v);if(['/sw.js','/','/index.html','/app.js','/entrar-google.js','/activar.js','/style.css','/manifest.json'].includes(path))headers.set('Cache-Control','no-cache');return new Response(res.body,{status:res.status,headers})}catch(err){console.error('Error interno de Puntual',r.method,new URL(r.url).pathname,err?.name,String(err?.message||'').slice(0,200));return fail('Error del servidor',500)}}

// The installed Kolel app also opens the person's other institutions, so nobody needs a second app.
const HOME_SLUG='kolel-melajim';
const sharedPath=path=>/^\/(i\/|app\/?$|api\/workspace$|sedarim\.(html|js|css|webmanifest)$|sedarim-(192|512)\.png$)/.test(path);
function otherInstitutions(r,e){
 const u=new URL(r.url),home='/i/'+HOME_SLUG;
 if(u.pathname===home||u.pathname.startsWith(home+'/'))return new Response(null,{status:302,headers:{...SECURITY,'Cache-Control':'no-store',Location:'/'+u.pathname.slice(home.length+1)+u.search}});
 return e.PORTAL.fetch(r);
}
export default {
 scheduled(event,e,ctx){ctx.waitUntil(withInstitution(e,async scoped=>{
  if((await setting(scoped,'onboarding'))==='{"pending":true}')return;
  await remindArrivals(scoped);await drainPushQueue(scoped);await remindPending(scoped);await remindMail(scoped);
  let shared;
  await runCustomNotices(scoped,{scheduleFor:async user=>{
   const day=local().day;if(!shared)shared=await Promise.all([schedulesFor(scoped),exceptionsFor(scoped,{start:day,end:day}),policiesFor(scoped),all(scoped,'SELECT user_id FROM attendance WHERE day=?',day)]);
   const [schedules,exceptions,policies,attendance]=shared,config=workSchedule(user,day,schedules);
   return {...config,workday:day>=user.start_day&&!dayException(user,day,exceptions,policies),registered:attendance.some(x=>x.user_id===user.id)};
  }});
 }))},
 async fetch(r,e,ctx){try{const path=new URL(r.url).pathname;if(e.PORTAL&&sharedPath(path))return await otherInstitutions(r,e);if(['GET','HEAD'].includes(r.method)&&FIXED.has(path))return await fixedFile(r,e,path);return await withInstitution(e,scoped=>serveRequest(r,scoped,ctx))}catch(err){console.error('Configuración no disponible',err?.name,String(err?.message||'').slice(0,200));return fail('No se pudo cargar la configuración. Intenta nuevamente.',503)}}
};
