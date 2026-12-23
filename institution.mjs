import {AsyncLocalStorage} from 'node:async_hooks';
import {period as hebrewPeriod,toHebrew,civil,validCivil} from './hebrew.mjs';
const context=new AsyncLocalStorage();
export const institutionDefaults={timezone:'America/Mexico_City',calendar:'hebrew',currency:'MXN',locale:'es-MX',theme:'forest',primary:'#12634f',secondary:'#85642b',modules:{payments:true,pras:true,biometrics:true},divisor:30,payDay:1,workdays:'0,1,2,3,4,5',holidays:'chol_purim',lateReason:true,attendanceMode:'either'};
export const themePresets={forest:{primary:'#12634f',secondary:'#85642b'},navy:{primary:'#174b85',secondary:'#956713'},plum:{primary:'#713b76',secondary:'#845f18'},slate:{primary:'#354c60',secondary:'#806021'}};
export const currentInstitution=()=>context.getStore()?.config||institutionDefaults;
export async function institution(e){const {results}=await e.DB.prepare("SELECT key,value FROM settings WHERE key IN ('institution','unverified-rule')").all(),read=key=>{const row=results.find(x=>x.key===key);return row?JSON.parse(row.value):null},saved=read('institution')||{};return {...institutionDefaults,...saved,modules:{...institutionDefaults.modules,...saved.modules},unverified:read('unverified-rule')||[]}}
export async function withInstitution(e,callback){return context.run({config:await institution(e),queries:0,providers:0},()=>callback(trackedEnv(e)))}
export function validateInstitution(input){
 if(!input||typeof input!=='object')throw Error('Configuración inválida.');
 const result={...institutionDefaults,...input,modules:{...institutionDefaults.modules,...input.modules}};
 try{new Intl.DateTimeFormat('es',{timeZone:result.timezone}).format()}catch{throw Error('Selecciona una zona horaria válida.')}
 if(!['hebrew','civil'].includes(result.calendar)||!['MXN','USD','EUR','ILS','ARS','COP','PEN','CLP'].includes(result.currency)||!['es-MX','es-ES','en-US'].includes(result.locale))throw Error('Revisa calendario, moneda e idioma.');
 if(!/^([0-6])(,[0-6])*$/.test(result.workdays)||new Set(result.workdays.split(',')).size!==result.workdays.split(',').length)throw Error('Selecciona los días laborables.');
 if(!['none','yomtov','chol','chol_purim'].includes(result.holidays)||!Number.isInteger(result.divisor)||result.divisor<1||result.divisor>31||!Number.isInteger(result.payDay)||result.payDay<1||result.payDay>28)throw Error('Revisa las reglas de calendario y pagos.');
 if(!['either','network','location','both'].includes(result.attendanceMode)||typeof result.lateReason!=='boolean'||Object.values(result.modules).some(x=>typeof x!=='boolean')||Object.keys(result.modules).some(k=>!Object.hasOwn(institutionDefaults.modules,k)))throw Error('Revisa módulos y verificación.');
 if(!['custom',...Object.keys(themePresets)].includes(result.theme))throw Error('Selecciona un tema válido.');
 if(result.theme!=='custom')Object.assign(result,themePresets[result.theme]);
 for(const key of ['primary','secondary']){if(!/^#[0-9a-f]{6}$/i.test(result[key]))throw Error('Usa colores hexadecimales válidos.');if(contrast(result[key],'#ffffff')<4.5)throw Error('El color '+(key==='primary'?'principal':'secundario')+' debe permitir texto blanco legible (contraste 4.5:1).');}
 const allowed=Object.keys(institutionDefaults);return Object.fromEntries(allowed.map(k=>[k,result[k]]));
}
function luminance(hex){const a=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722}
export function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
export function civilPeriod(id){if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(id))return null;const [y,m]=id.split('-').map(Number),start=id+'-01',end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),length=Number(end.slice(-2)),next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);return {id,start,end,length,days:Array.from({length},(_,i)=>id+'-'+String(i+1).padStart(2,'0')),label:new Intl.DateTimeFormat(currentInstitution().locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(start+'T12:00:00Z')),hebrew:false,nextPayDate:civil(Math.floor(Date.parse(next+'T12:00:00Z')/86400000)+currentInstitution().payDay-1)}}
export function anyPeriod(id){return String(id).startsWith('H')?hebrewPeriod(id):civilPeriod(id)}
export function activePeriod(day){return currentInstitution().calendar==='hebrew'?hebrewPeriod(toHebrew(day).id):civilPeriod(day.slice(0,7))}
export function institutionPeriods(day,count=60){let p=activePeriod(day),list=[];for(let i=0;i<count;i++){list.push(p);p=activePeriod(civil(Math.floor(Date.parse(p.start+'T12:00:00Z')/86400000)-1))}return list}
export function nextPeriod(p){return activePeriod(civil(Math.floor(Date.parse(p.end+'T12:00:00Z')/86400000)+1))}
export function institutionDay(date=new Date()){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:currentInstitution().timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));return {day:parts.year+'-'+parts.month+'-'+parts.day,time:parts.hour+':'+parts.minute+':'+parts.second}}
function mix(a,b,n){return '#'+a.slice(1).match(/../g).map((v,i)=>Math.round(parseInt(v,16)*(1-n)+parseInt(b.slice(1).match(/../g)[i],16)*n).toString(16).padStart(2,'0')).join('')}
export const brandDeep=config=>mix(config.primary,'#071119',.5);
export function themeCSS(config){const p=config.primary,s=config.secondary;return ':root{--primary:'+p+';--accent:'+p+';--primary-hover:'+mix(p,'#000000',.22)+';--ink:'+mix(p,'#071119',.55)+';--soft:'+mix(p,'#ffffff',.93)+';--canvas:'+mix(p,'#ffffff',.975)+';--line:'+mix(p,'#ffffff',.82)+';--muted:'+mix(p,'#35423e',.6)+';--gold:'+s+';--brand-deep:'+mix(p,'#071119',.5)+';--brand-light:'+mix(p,'#ffffff',.9)+';} .auth-intro,.hero{background:var(--brand-deep)}.sikum-metrics>div,.pras-rules-note,.sikum-payment-form{background:var(--soft)}.admin-subnav,.employee-section-nav,.account-tabs,.nav{background:var(--soft)}.simple-nav button.active,.employee-section-nav [aria-pressed=true]{background:var(--brand-light);color:var(--ink)}.eyebrow{color:var(--gold)}';}

const trackedDatabases=new WeakMap();
// Workers Free counts database queries and outside requests separately, 50 each per run.
export function remainingBudget(){const store=context.getStore();return store?Math.max(0,45-Math.max(store.queries,store.providers)):1000}
export function providerCall(){const store=context.getStore();if(store)store.providers++}
// Reads of one GET are sent to the database together instead of one by one, and never twice.
export function joinReads(){const store=context.getStore();if(store)store.reads=new Map()}
const plainStatements=new WeakMap();
function joinedRead(source,sql){
 const load=(args,raw)=>{
  const store=context.getStore(),key=sql+JSON.stringify(args);if(!store?.reads)return raw.all();if(store.reads.has(key))return store.reads.get(key);
  store.queries++;const promise=new Promise((resolve,reject)=>{
   if(!store.waiting){store.waiting=[];const flush=()=>{const list=store.waiting;store.waiting=null;sendTogether(source,list)};Promise.resolve().then(()=>{}).then(()=>{}).then(()=>{}).then(flush)}
   store.waiting.push({raw,resolve,reject});
  });store.reads.set(key,promise);return promise;
 };
 const make=(args,raw)=>{const statement={bind:(...next)=>make(next,raw.bind(...next)),run:()=>raw.run(),
  all:async()=>{const r=await load(args,raw);return {...r,results:r.results.map(x=>({...x}))}},
  first:async column=>{const row=(await load(args,raw)).results[0];return row?column?row[column]:{...row}:null}};plainStatements.set(statement,raw);return statement};
 return make([],source.prepare(sql));
}
async function sendTogether(source,list){
 const alone=()=>list.forEach(x=>x.raw.all().then(x.resolve,x.reject));if(list.length===1)return alone();
 try{const out=await source.batch(list.map(x=>x.raw));if(out.length!==list.length||out.some(x=>!Array.isArray(x?.results)))return alone();out.forEach((x,n)=>list[n].resolve(x))}catch{alone()}
}
function trackedEnv(e){let db=trackedDatabases.get(e.DB);if(!db){const source=e.DB;db=new Proxy(source,{get(target,key){if(key==='prepare')return sql=>{const store=context.getStore();if(store?.reads){if(/^\s*SELECT\b/i.test(sql))return joinedRead(source,sql);const table=sql.match(/^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/i)?.[1];if(table)for(const key of store.reads.keys())if(key.includes(table))store.reads.delete(key)}if(store)store.queries++;return source.prepare(sql)};if(key==='batch')return list=>source.batch(list.map(x=>plainStatements.get(x)||x));const value=Reflect.get(target,key);return typeof value==='function'?value.bind(source):value}});trackedDatabases.set(source,db)}const value=Object.create(e);Object.defineProperty(value,'DB',{value:db});return value}
