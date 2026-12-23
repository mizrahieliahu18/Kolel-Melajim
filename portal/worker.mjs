import {iconPng} from './brand.mjs';
import {invitations} from './invitations.mjs';
import {workspaceRequest,slotBinding,validSlug} from './gateway.mjs';
const encode=new TextEncoder(),decode=new TextDecoder();
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Strict-Transport-Security':'max-age=31536000; includeSubDomains','Content-Security-Policy':"default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self'; img-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};
const json=(b,status=200,extra={})=>new Response(JSON.stringify(b),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8',...extra}}),failure=(message,status=400,field)=>json({error:message,...field?{field}:{}},status),q=(e,sql,...args)=>e.DB.prepare(sql).bind(...args);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''),hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const validCookie=r=>r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-alta=([a-f0-9]{64})(?:;|$)/)?.[1];
const cookie=token=>'__Host-alta='+token+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000';
async function vault(e,text,seal){if(!/^[a-f0-9]{64}$/.test(e.PORTAL_VAULT_KEY||''))throw Error('vault');const key=await crypto.subtle.importKey('raw',Uint8Array.from(e.PORTAL_VAULT_KEY.match(/../g),x=>parseInt(x,16)),{name:'AES-GCM'},false,['encrypt','decrypt']);if(seal){const iv=crypto.getRandomValues(new Uint8Array(12)),encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode.encode('institution-activation-v1')},key,encode.encode(text));return btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)))}const bytes=Uint8Array.from(atob(text),x=>x.charCodeAt(0));return decode.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encode.encode('institution-activation-v1')},key,bytes.slice(12)))}
async function rate(e,key,max,seconds){const bucket=Math.floor(Date.now()/1000/seconds),row=await q(e,'INSERT INTO rate_limits VALUES(?,?,1) ON CONFLICT(key,bucket) DO UPDATE SET hits=hits+1 RETURNING hits',key,bucket).first();return row.hits<=max}
async function readJSON(r){if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Formato no permitido');if(Number(r.headers.get('content-length'))>8192)throw Error('Solicitud demasiado grande');const reader=r.body?.getReader();let size=0,chunks=[];if(!reader)throw Error('Faltan datos');for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>8192){await reader.cancel();throw Error('Solicitud demasiado grande')}chunks.push(part.value)}const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length}return JSON.parse(decode.decode(bytes))}
const legacySlug='kolel-melajim';
const spacesSeen=new WeakMap();
async function lookupSpace(e,slug){if(slug===legacySlug)return e.SPACE_kolel_melajim?{id:legacySlug,name:'Kolel Melajim',url:'https://puntual-institucion.kolelmelajim.workers.dev'}:null;// An assigned address does not change: remember it for a minute instead of asking for every file.
 let known=spacesSeen.get(e.DB);if(!known)spacesSeen.set(e.DB,known=new Map());const hit=known.get(slug);if(hit?.until>Date.now())return hit.space;
 const space=await q(e,"SELECT id,url,name FROM spaces WHERE slug=? AND status='assigned'",slug).first();if(space){if(known.size>200)known.clear();known.set(slug,{space,until:Date.now()+60000})}return space}
async function activation(e,space){return {name:space.name,workspace:'/i/'+space.slug,activation:(e[slotBinding(space.id)]?'/i/'+space.slug+'/activar':space.url+'/activar')+'#activar='+encodeURIComponent(await vault(e,space.secret_box,false))+'&nombre='+encodeURIComponent(space.name)}}
function spaceURL(e,value){const u=new URL(value),suffix=e.ALLOWED_SPACE_SUFFIX;if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||!suffix||!u.hostname.endsWith('.'+suffix)||!u.hostname.startsWith('institucion-'))throw Error('La dirección no pertenece a una instalación autorizada.');return u.origin}
async function handle(r,e){
 const u=new URL(r.url),path=u.pathname;
 const icon=path.match(/^\/sedarim-(192|512)\.png$/);if(icon&&['GET','HEAD'].includes(r.method))return new Response(r.method==='HEAD'?null:Uint8Array.from(atob(iconPng[icon[1]]),c=>c.charCodeAt(0)),{headers:{...headers,'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}});
 if(r.method==='POST'&&path!=='/api/operator/spaces'&&r.headers.get('origin')!==u.origin)return failure('Origen no autorizado.',403);
 if(path==='/api/operator/spaces'){
  if(r.method!=='POST')return failure('Método no autorizado.',405);
  if(!e.PORTAL_OPERATOR_KEY||e.PORTAL_OPERATOR_KEY.length<32)return failure('Portal pendiente de configurar.',503);
  const auth=r.headers.get('authorization')||'';if(await hash(auth)!==await hash('Bearer '+e.PORTAL_OPERATOR_KEY))return failure('No autorizado.',401);
  let b;try{b=await readJSON(r)}catch{return failure('Solicitud inválida.')}
  let url;try{url=spaceURL(e,b.url)}catch(error){return failure(error.message)}
  if(!/^[a-z0-9-]{3,60}$/.test(b.id||'')||typeof b.secret!=='string'||!/^[a-f0-9]{64}$/.test(b.secret))return failure('Datos del espacio inválidos.');
  // Only the authenticated provisioning runner can attest freshness. It verifies
  // the new space over HTTPS; workers.dev cross-worker requests are not required.
  if(url!=='https://institucion-'+b.id+'.'+e.ALLOWED_SPACE_SUFFIX)return failure('La dirección no coincide con el espacio.',400);
  if(b.prepared!==true)return failure('El espacio no está preparado para un alta nueva.',409);
  const changed=await q(e,'INSERT INTO spaces(id,url,secret_box) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url,secret_box=excluded.secret_box WHERE status=\'available\' AND url=excluded.url RETURNING id',b.id,url,await vault(e,b.secret,true)).first();return changed?json({ok:true}):failure('Ese espacio ya está asignado y no se puede reemplazar.',409);
 }
 if(path==='/api/config'&&r.method==='GET'){
  const token=validCookie(r)||random(),claim=await hash(token),assigned=await q(e,"SELECT name,slug FROM spaces WHERE claim_hash=? AND status='assigned'",claim).first();return json({ready:!!(e.TURNSTILE_SITE_KEY&&e.TURNSTILE_SECRET&&e.PORTAL_VAULT_KEY&&e.ALLOWED_SPACE_SUFFIX),siteKey:e.TURNSTILE_SITE_KEY||'',available:!!await q(e,"SELECT 1 FROM spaces WHERE status='available' LIMIT 1").first(),assigned:assigned?{name:assigned.name,workspace:'/i/'+assigned.slug}:null},200,{'Set-Cookie':cookie(token)});
 }
 if(path==='/api/signup'&&r.method==='POST'){
  if(!e.TURNSTILE_SECRET||!e.TURNSTILE_SITE_KEY||!e.PORTAL_VAULT_KEY)return failure('Las altas todavía no están habilitadas.',503);
  const token=validCookie(r);if(!token)return failure('Abre nuevamente el formulario para comenzar.',403);const claim=await hash(token),assigned=await q(e,"SELECT * FROM spaces WHERE claim_hash=? AND status='assigned'",claim).first();if(assigned)return json(await activation(e,assigned));
  const ip=r.headers.get('CF-Connecting-IP')||'unknown';if(!await rate(e,'ip:'+await hash(e.PORTAL_VAULT_KEY+':'+ip),5,3600))return failure('Alcanzaste el límite de intentos. Intenta más tarde.',429);
  let b;try{b=await readJSON(r)}catch{return failure('Revisa los datos del formulario.')}
  const name=typeof b.name==='string'?b.name.trim():'',slug=typeof b.slug==='string'?b.slug.trim().toLowerCase():'';if(!name||name.length>80)return failure('Escribe el nombre, hasta 80 caracteres.',400,'name');if(!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug)||['admin','api','login','config','portal','www'].includes(slug))return failure('Usa de 3 a 41 letras minúsculas, números o guiones.',400,'slug');
  if(slug===legacySlug||await q(e,'SELECT 1 FROM spaces WHERE slug=?',slug).first())return failure('Ese enlace ya está ocupado. Elige otro.',409,'slug');
  // New institutions only by invitation from the owner; each code works once.
  const invite=await hash('invitacion:'+String(b.invite||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,40)),used='invite:'+invite;
  if(!invitations.has(invite)||await q(e,'SELECT 1 FROM turnstile_uses WHERE token_hash=?',used).first())return failure('Necesitas una invitación válida. Pídela al responsable de Shemirat Sedarim.',403,'invite');
  if(typeof b.challenge!=='string'||!b.challenge||b.challenge.length>2048)return failure('Completa la verificación de seguridad.',400,'challenge');
  if(!await q(e,"SELECT 1 FROM spaces WHERE status='available' LIMIT 1").first())return failure('Por ahora no hay espacios disponibles. Intenta más adelante.',503);
  let verified;try{const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:e.TURNSTILE_SECRET,response:b.challenge,idempotency_key:crypto.randomUUID()}),signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('verify');verified=await response.json()}catch{return failure('No se pudo verificar la solicitud. Intenta otra vez.',503)}
  if(!verified.success||verified.hostname!==u.hostname||verified.action!=='signup')return failure('La verificación venció o no es válida. Vuelve a completarla.',400,'challenge');
  if(!await q(e,'INSERT INTO turnstile_uses VALUES(?,?) ON CONFLICT(token_hash) DO NOTHING RETURNING token_hash',await hash(b.challenge),Date.now()+300000).first())return failure('Completa una verificación nueva.',409,'challenge');
  if(!await q(e,'INSERT INTO turnstile_uses VALUES(?,?) ON CONFLICT(token_hash) DO NOTHING RETURNING token_hash',used,8640000000000000).first())return failure('Esta invitación ya se usó.',409,'invite');
  const release=()=>q(e,'DELETE FROM turnstile_uses WHERE token_hash=?',used).run();
  let space;try{space=await q(e,"UPDATE spaces SET status='assigned',claim_hash=?,slug=?,name=?,assigned_at=? WHERE id=(SELECT id FROM spaces WHERE status='available' ORDER BY id LIMIT 1) AND status='available' RETURNING *",claim,slug,name,Date.now()).first()}catch{
   await release();const resumed=await q(e,"SELECT * FROM spaces WHERE claim_hash=? AND status='assigned'",claim).first();return resumed?json(await activation(e,resumed)):failure('Ese enlace acaba de ocuparse. Elige otro.',409,'slug');
  }
  if(!space){await release();return failure('Se asignó el último espacio disponible. Intenta más adelante.',503)}
  return json(await activation(e,space),201);
 }
 if(path.startsWith('/i/')){const slug=path.split('/')[2];if(!validSlug(slug))return failure('Institución no encontrada.',404);const space=await lookupSpace(e,slug);if(!space)return failure('Institución no encontrada.',404);const response=await workspaceRequest(r,e,space,slug,headers);if(response)return response;if(path==='/i/'+slug&&r.method==='GET')return new Response(null,{status:302,headers:{...headers,Location:space.url}});return failure('Esta institución todavía no está disponible en Sedarim.',503)}
 if(path==='/api/workspace'&&r.method==='GET'){const slug=u.searchParams.get('slug');if(!validSlug(slug||''))return failure('Escribe el enlace de la institución.',400);const space=await lookupSpace(e,slug);return space&&e[slotBinding(space.id)]?json({slug,name:space.name,url:'/i/'+slug+'/'}):failure('Institución no encontrada.',404)}
 if(path==='/app'||path==='/app/'){if(!['GET','HEAD'].includes(r.method))return failure('Método no autorizado.',405);const res=await e.ASSETS.fetch(new Request(new URL('/sedarim.html',u.origin),r));return new Response(res.body,{status:res.status,headers:{...Object.fromEntries(res.headers),...headers}})}

 if(!['GET','HEAD'].includes(r.method)||!['/','/index.html','/portal.js','/portal.css','/sedarim.html','/sedarim.js','/sedarim.css','/sedarim.webmanifest','/sedarim-192.png','/sedarim-512.png','/sedarim-sw.js','/atajo-llegada.png','/google','/google-regreso.js'].includes(path))return failure('No encontrado.',404);
 const res=await e.ASSETS.fetch(path==='/'?new Request(new URL('/index.html',u.origin),r):path==='/google'?new Request(new URL('/google.html',u.origin),r):r);return new Response(res.body,{status:res.status,headers:{...Object.fromEntries(res.headers),...headers,...path==='/sedarim.webmanifest'?{'Content-Type':'application/manifest+json'}:{}}});
}
export default {async fetch(r,e){try{return await handle(r,e)}catch{return failure('No se pudo completar. Intenta nuevamente.',503)}},scheduled(event,e,ctx){ctx.waitUntil(e.DB.batch([q(e,'DELETE FROM rate_limits WHERE bucket<?',Math.floor(Date.now()/1000/3600)-48),q(e,'DELETE FROM turnstile_uses WHERE expires<?',Date.now())]))}};
