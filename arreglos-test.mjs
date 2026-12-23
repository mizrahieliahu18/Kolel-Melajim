// Regression cases found in the December 2026 audit. In-memory databases, simulated push provider.
import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import {createECDH,randomBytes} from 'node:crypto';import webpush from 'web-push';
const RealDate=Date;let offset=0;const at=iso=>{offset=RealDate.parse(iso)-RealDate.now()};
globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[RealDate.now()+offset]))}static now(){return RealDate.now()+offset}};
const {default:worker,networkAddress}=await import('./worker.mjs'),{totp,base32}=await import('./mfa.mjs');
const vapid=webpush.generateVAPIDKeys(),pushes=[];globalThis.fetch=async url=>{assert.ok(String(url).startsWith('https://fcm.googleapis.com/'),'sin red real');pushes.push(String(url));return new Response('',{status:201})};
const device=i=>{const k=createECDH('prime256v1');k.generateKeys();return {endpoint:'https://fcm.googleapis.com/fcm/send/'+i,keys:{p256dh:k.getPublicKey('base64url'),auth:randomBytes(16).toString('base64url')}}};
const civil={calendar:'civil',holidays:'none',workdays:'1,2,3,4,5',currency:'USD'},week='1,2,3,4,5';
function institution(settings,origin='https://uno.test',key='a'){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));if(settings)db.prepare("INSERT INTO settings VALUES('institution',?)").run(JSON.stringify(settings));let queries=0;
 const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>{queries++;return db.prepare(sql).get(...args)||null},all:async()=>{queries++;return {results:db.prepare(sql).all(...args)}},run:async()=>{queries++;return db.prepare(sql).run(...args)},raw:()=>{queries++;const s=db.prepare(sql);return /RETURNING|^\s*SELECT/i.test(sql)?{results:s.all(...args)}:s.run(...args)}});
 const env={DB:{prepare:s=>wrap(s),batch:async list=>{db.exec('BEGIN');try{const out=list.map(x=>x.raw());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:key.repeat(64),SETUP_SECRET:'b'.repeat(64),GOOGLE_CLIENT_ID:'',ADMIN_TOTP_SECRET:base32(Buffer.from('12345678901234567890')),VAPID_PUBLIC_KEY:vapid.publicKey,VAPID_PRIVATE_KEY:vapid.privateKey,ASSETS:{fetch:async()=>new Response('')}};
 const x={db,env,limitOk(label){assert.ok(queries<=50,label+': '+queries+' consultas')},
  async call(path,data,cookie='',status=200,ip='192.0.2.5'){queries=0;const w=[],r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,'content-type':'application/json','CF-Connecting-IP':ip,cookie},body:data===undefined?undefined:JSON.stringify(data)}),env,{waitUntil:p=>w.push(p)});await Promise.all(w);x.limitOk(path);const body=(r.headers.get('content-type')||'').includes('json')?await r.json():Buffer.from(await r.arrayBuffer());assert.equal(r.status,status,path+' '+JSON.stringify(body).slice(0,300));x.cookie=r.headers.get('set-cookie')?.split(';')[0];return body},
  async cron(){queries=0;const w=[];worker.scheduled({},env,{waitUntil:p=>w.push(p)});await Promise.all(w);x.limitOk('cron')},
  async admin(){if(!db.prepare('SELECT 1 FROM staff').get())await x.call('bootstrap',{secret:env.SETUP_SECRET,password:'Clave de prueba'});db.exec("DELETE FROM settings WHERE key LIKE 'mfa-last%'");await x.call('login',{username:'admin',password:'Clave de prueba',code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))});return x.cookie},
  async login(username){db.exec('DELETE FROM attempts');await x.call('login',{username,password:'Clave de prueba'});return x.cookie},
  async add(admin,username,extra={}){await x.call('staff',{name:username,username,password:'Clave de prueba',entry:'09:00',grace:10,weekdays:week,...extra},admin);return db.prepare('SELECT id FROM staff WHERE username=?').get(username).id}};return x}
const pay={amount_cents:3000000,salary_period:'2026-11'};
{ // Baja a mitad de mes, monto olvidado y cierre.
 at('2026-11-01T12:00:00-06:00');const t=institution(civil);let a=await t.admin();const left=await t.add(a,'baja',pay),forgot=await t.add(a,'olvidado');
 at('2026-11-03T12:00:00-06:00');a=await t.admin();await t.call('staff/archive',{id:left},a);
 at('2026-12-02T12:00:00-06:00');a=await t.admin();const p=(await t.call('report?period=2026-11',undefined,a)).data.find(x=>x.user.id===left).payment;assert.equal(p.coveredDays,3);assert.equal(p.proportionalCents,300000);assert.equal(p.netCents,100000);
 await t.call('close',{period:'2026-11'},a,409);await t.call('pay-rate',{id:left,period:'2026-11',amount_cents:1},a,400);await t.call('pay-rate',{id:forgot,period:'2026-11',amount_cents:3000000},a);await t.call('pay-rate',{id:forgot,period:'2026-11',amount_cents:1},a,400);
 const xlsx=(await t.call('export?period=2026-11',undefined,a)).toString('latin1');assert.ok(xlsx.includes('Monto mensual USD')&&!xlsx.includes('MXN'));
 await t.call('close',{period:'2026-11'},a);await t.call('pay-rate',{id:forgot,period:'2026-11',amount_cents:1},a,400);
}
{ // IPv6: misma red, otro teléfono, y ampliación automática de redes antiguas.
 assert.equal(networkAddress('2806:10AE:1:2::9'),'2806:10ae:1:2::/64');assert.equal(networkAddress('::1'),'0:0:0:0::/64');assert.equal(networkAddress('::ffff:192.0.2.5'),'192.0.2.5');assert.equal(networkAddress('192.0.2.5'),'192.0.2.5');
 at('2026-11-03T08:00:00-06:00');const t=institution({...civil,attendanceMode:'network'}),a=await t.admin();await t.add(a,'ana');await t.add(a,'eli');await t.call('network',{name:'Wi-Fi'},a,200,'2806:10ae:1:2:aaaa::1');
 await t.call('checkin',{},await t.login('ana'),200,'2806:10ae:1:2:bbbb::9');await t.call('checkin',{},await t.login('eli'),403,'2806:10ae:1:3:bbbb::9');
 const {createHmac}=await import('node:crypto'),old=createHmac('sha256',t.env.CODE_SECRET).update('network:2001:db8::7').digest('hex');t.db.prepare("DELETE FROM settings WHERE key LIKE 'network:%'").run();t.db.prepare('INSERT INTO settings VALUES(?,?)').run('network:'+old,JSON.stringify({name:'Anterior',hash:old}));
 const c=await t.login('eli');assert.equal((await t.call('me',undefined,c,200,'2001:db8::7')).network,true);assert.equal((await t.call('me',undefined,c,200,'2001:db8::8')).network,true);assert.equal(t.db.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'network:%'").get().n,1);
}
{ // Días sin verificar: regla del jefe, decisión por día y pendientes sin avisos.
 const run=async({rule,decide,month='2027-02'})=>{
  at(month+'-04T08:30:00-06:00');const t=institution({...civil,attendanceMode:'location'});let a=await t.admin();const id=await t.add(a,'ana',{amount_cents:3000000,salary_period:month}),d=n=>month+'-'+String(n).padStart(2,'0');t.db.prepare("INSERT INTO settings VALUES('geofence',?)").run(JSON.stringify({lat:19.4,lon:-99.1,radius:80}));await t.call('pras-policy',{mode:'punctuality',threshold:80,automatic:true},a);
  let c=await t.login('ana');await t.call('checkin',{},c);
  at(d(5)+'T08:30:00-06:00');c=await t.login('ana');const owed=month>='2026-12';assert.equal((await t.call('me',undefined,c)).pendingUnverified,owed?d(4):null);
  if(owed){assert.equal((await t.call('checkin',{},c,428)).unverified_day,d(4));await t.call('incidents',{day:d(4),reason:'Sin señal'},c);assert.ok(!t.db.prepare("SELECT 1 FROM sqlite_master WHERE name='notices'").get()||!t.db.prepare('SELECT 1 FROM notices').get(),'sin avisos')}
  for(let n=5;n<=new RealDate(RealDate.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();n++){if(n===9||[0,6].includes(new RealDate(d(n)+'T12:00Z').getUTCDay()))continue;at(d(n)+'T'+(n===10?'09:30':'08:30')+':00-06:00');c=await t.login('ana');const reason=n===10?'Tráfico':undefined,x=await t.call('checkin',{reason},c);await t.call('location-check',{reason,token:x.token,lat:19.4,lon:-99.1,accuracy:10},c)}
  const next=new RealDate(RealDate.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,7);at(next+'-02T08:30:00-06:00');a=await t.admin();
  const now=async()=>(await t.call('report?period='+month,undefined,a)).data[0].payment.absences;
  if(owed&&rule===undefined&&!decide){await t.call('close',{period:month},a,409);return}
  if(rule!==undefined)await t.call('unverified-rule',{deduct:rule},a);
  if(decide){await t.call('absences/decide',{period:month,items:[[id,d(5)]],deduct:true},a,409);for(const [day,deduct] of decide){const before=await now();await t.call('absences/decide',{period:month,items:[[id,d(day)]],deduct},a);assert.ok(Math.abs(await now()-before)<=1)}}
  assert.equal((await t.call('report?period='+next,undefined,a)).previousOpen.id,month);
  await t.call('close',{period:month},a);await t.call('absences/decide',{period:month,items:[[id,d(9)]],deduct:false},a,409);assert.equal((await t.call('report?period='+next,undefined,a)).previousOpen,null);
  const x=(await t.call('report?period='+month,undefined,a)).data[0];assert.ok(x.rows.every(r=>r.incident?.status!=='Pendiente'));assert.equal(x.payment.discountCents,x.payment.absences*100000);assert.equal(x.payment.sikumStatus,'Aprobado');return x.payment.absences};
 // Falta del día 9: se descuenta por defecto. Día 4 sin verificar: según regla o decisión.
 assert.equal(await run({}),undefined);assert.equal(await run({rule:true}),2);assert.equal(await run({rule:false}),1);
 assert.equal(await run({rule:true,decide:[[4,false]]}),1);assert.equal(await run({rule:false,decide:[[4,true],[9,false]]}),1);assert.equal(await run({decide:[[4,false],[9,false]]}),0);assert.equal(await run({rule:true,decide:[[4,true],[4,false],[9,false]]}),0);
 assert.equal(await run({month:'2026-11'}),1,'los días anteriores conservan su regla');
}
{ // Los pendientes duran la primera semana del mes siguiente; un solo aviso y después se cierran solos.
 at('2027-02-02T08:30:00-06:00');const t=institution(civil);let a=await t.admin();const id=await t.add(a,'ana',{amount_cents:3000000,salary_period:'2027-02'});await t.call('notifications',undefined,a);
 at('2027-02-27T09:00:00-06:00');let c=await t.login('ana');await t.call('incidents',{day:'2027-02-25',reason:'Enfermo'},c);t.db.prepare('INSERT INTO verification_failures VALUES(?,?,?,?)').run(id,'2027-02-26','09:00:00','x');
 const notices=()=>t.db.prepare("SELECT body FROM notices WHERE id LIKE 'pending-close:%'").all();
 for(const day of ['2027-03-04T10:00','2027-03-05T09:59','2027-03-05T10:00','2027-03-05T10:01','2027-03-06T10:00']){at(day+':05-06:00');await t.cron();assert.equal(notices().length,day>='2027-03-05T10:00'?1:0,day)}assert.match(notices()[0].body,/Quedan 19 faltas por decidir de febrero.*hasta el 07\/03/);
 const view=async()=>(await t.call('report?period=2027-02',undefined,a)).data[0];
 at('2027-03-07T09:00:00-06:00');a=await t.admin();let x=await view();assert.equal(x.payment.absences,17);await t.call('close',{period:'2027-02'},a,409);await t.call('absences/decide',{period:'2027-02',items:[[id,'2027-02-03']],deduct:false},a);assert.equal((await view()).payment.absences,16);
 at('2027-03-08T09:00:00-06:00');a=await t.admin();c=await t.login('ana');x=await view();assert.equal(x.payment.absences,18);assert.ok(x.rows.every(r=>r.incident?.status!=='Pendiente'));await t.call('absences/decide',{period:'2027-02',items:[[id,'2027-02-04']],deduct:false},a,409);await t.call('incidents',{day:'2027-02-04',reason:'tarde'},c,409);
 await t.call('close',{period:'2027-02'},a);assert.equal((await view()).payment.absences,18);assert.equal(t.db.prepare("SELECT COUNT(*) n FROM incidents WHERE status='Pendiente'").get().n,0);
}
for(const total of [15,45]){ // Todos reciben: avisos generales, inicio de horario, límite y avisos propios.
 at('2026-11-03T07:00:00-06:00');const t=institution(civil);let a=await t.admin();await t.call('notifications',undefined,a);for(let i=0;i<total;i++){const id=await t.add(a,'emp'+i),d=device(total+'-'+i);t.db.prepare('INSERT INTO push_subscriptions VALUES(?,?,?,?)').run(d.endpoint,id,JSON.stringify(d),'x')}
 const during=async(from,to)=>{pushes.length=0;for(let m=from;m<=to;m++){at('2026-11-03T'+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')+':05-06:00');await t.cron()}assert.equal(pushes.length,new Set(pushes).size,'sin duplicados');return pushes.length};
 pushes.length=0;await t.call('notifications',{title:'Aviso',body:'Texto'},a);const first=pushes.length;assert.equal(first+await during(421,423),total,'aviso general');assert.equal(t.db.prepare('SELECT COUNT(*) n FROM push_queue').get().n,0);
 assert.equal(await during(538,544),total,'inicio de horario');assert.equal(await during(545,549),total,'límite');
 a=await t.admin();await t.call('custom-notices',{title:'Hola {nombre}',body:'Texto',audience:'all',channel:'both',repeat:'daily',time:'10:00'},a);assert.equal(await during(599,604),total,'aviso propio');
 const ids=t.db.prepare("SELECT id FROM staff WHERE role='employee'").all().map(x=>x.id);a=await t.admin();assert.equal((await t.call('schedules',{ids,weekdays:[1,2,6],start_day:'2026-11-05',entry:'10:00',grace:0},a)).employees,total);assert.equal(t.db.prepare('SELECT COUNT(*) n FROM schedules').get().n,total*2);
 const c=await t.login('emp0');assert.ok((await t.call('notifications',undefined,c)).notices.some(n=>!n.read_at));await t.call('notifications/read',{all:true},c);assert.ok((await t.call('notifications',undefined,c)).notices.every(n=>n.read_at));
 const mine=()=>t.db.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id=?').get(ids[0]).n;assert.equal(mine(),1);await t.call('password',{current:'Clave de prueba',next:'Otra clave larga'},c);assert.equal(mine(),0);
}
{ // Sedarim: editar, terminar, volver a asignar y retirar.
 at('2026-11-03T07:00:00-06:00');const t=institution(civil);let a=await t.admin();const id=await t.add(a,'ana');const base={name:'Tarde',entry:'16:00',grace:5,weekdays:'1,2',amount_cents:100000,pras:{mode:'manual'}},g=(await t.call('seders',{action:'create',...base},a)).group;
 const p1=(await t.call('seders',{action:'assign',group:g.id,account:id},a)).profile;assert.equal((await t.call('seders',{action:'update',group:g.id,...base,name:'Noche',entry:'20:00',amount_cents:200000,pras:{mode:'submission'}},a)).members,1);
 const c=await t.login('ana');let m=await t.call('me?seder='+p1,undefined,c);assert.equal(m.todaySchedule.entry,'16:00');assert.equal(m.user.name,'ana · Noche');assert.equal((await t.call('sikum?period=2026-11&seder='+p1,undefined,c)).policy.mode,'manual');
 at('2026-11-04T07:00:00-06:00');assert.equal((await t.call('me?seder='+p1,undefined,c)).todaySchedule.entry,'20:00');a=await t.admin();const rates=(await t.call('pay-rate',undefined,a)).rates.filter(r=>r.user_id===p1);assert.deepEqual(rates.map(r=>[r.effective_day,r.amount_cents]),[['2026-12-01',200000],['2026-11-01',100000]]);
 await t.call('seders',{action:'archive',group:g.id},a,409);await t.call('seders',{action:'end',profile:p1},a);const p2=(await t.call('seders',{action:'assign',group:g.id,account:id},a)).profile;assert.notEqual(p1,p2);await t.call('seders',{action:'assign',group:g.id,account:id},a,409);assert.equal((await t.call('me',undefined,c)).sedarim.length,2);
 await t.call('seders',{action:'end',profile:p2},a);await t.call('seders',{action:'archive',group:g.id},a);at('2026-12-02T07:00:00-06:00');assert.equal((await t.call('sikum?period=2026-12&group='+g.id,undefined,await t.admin())).policy.mode,'submission');
}
{ // Bloqueo ajeno, llaves separadas por institución y archivos de meses cerrados.
 at('2026-11-03T07:00:00-06:00');const portal='https://portal.test',t=institution(civil,portal),u=institution(civil,portal,'c');for(let i=0;i<9;i++)await t.call('login',{username:'admin',password:'mal'},'',i<8?401:429,'198.51.100.7');const a=await t.admin(),b=await u.admin();
 const handle=async(x,cookie)=>(await x.call('passkey/register-options',{password:'Clave de prueba'},cookie)).options.user.id;assert.notEqual(await handle(t,a),await handle(u,b));
 await t.add(a,'ana',pay);await t.call('sikum/submit',{period:'2026-11',version:0,file:{name:'pras.txt',data:Buffer.from('contenido').toString('base64')}},await t.login('ana'));await t.call('sikum/free',{period:'2026-11'},a,409);
 at('2026-12-02T07:00:00-06:00');const z=await t.admin(),id=t.db.prepare("SELECT id FROM staff WHERE username='ana'").get().id;await t.call('sikum/review',{period:'2026-11',id,version:1,status:'Aprobado',note:''},z);await t.call('close',{period:'2026-11'},z);assert.equal((await t.call('sikum/free',{period:'2026-11'},z)).freed,9);await t.call('sikum/content?period=2026-11&id='+id,undefined,z,410);assert.equal((await t.call('report?period=2026-11',undefined,z)).data[0].payment.sikumStatus,'Aprobado');
}
{ // Un nombre en hebreo se dibuja en el PDF.
 at('2026-11-03T07:00:00-06:00');const t=institution(),a=await t.admin();await t.add(a,'heb',{name:'אברהם כהן',weekdays:'0,1,2,3,4'});const pdf=(await t.call('report-pdf',undefined,a)).toString('latin1');assert.ok(pdf.includes('/Identity-H'));assert.ok(!/\(\?+ \?+\) Tj/.test(pdf));
}
{ // El navegador solo puede ofrecer guardar la contraseña al iniciar sesión.
 const count=f=>(readFileSync(f,'utf8').match(/type=["']password["']/g)||[]).length;assert.equal(count('public/index.html'),1);for(const f of ['public/app.js','public/activar.html','public/activar.js','portal/public/index.html','portal/public/sedarim.html','portal/public/portal.js','portal/public/sedarim.js'])assert.equal(count(f),0,f);assert.ok(!/current-password|new-password/.test(readFileSync('public/app.js','utf8').replace(/if\(input\.type==='password'&&!input\.autocomplete\)[^;]*;/,'')));
}
{ // Aviso inmediato: a todos o solo a las personas elegidas, nunca a una cuenta ajena o de baja.
 at('2026-12-28T09:20:00-06:00');const t=institution(),a=await t.admin(),one=await t.add(a,'uno1',{}),two=await t.add(a,'dos2',{});await t.add(a,'tres3',{});
 const got=title=>t.db.prepare('SELECT r.user_id FROM notices n JOIN notice_recipients r ON r.notice_id=n.id WHERE n.title=?').all(title).map(x=>x.user_id).sort();
 await t.call('notifications',{title:'Dos',body:'x',targets:[one,two]},a);assert.deepEqual(got('Dos'),[one,two].sort());await t.call('notifications',{title:'Todos',body:'x'},a);assert.equal(got('Todos').length,3);
 await t.call('notifications',{title:'Mal',body:'x',targets:['no-existe']},a,400);await t.call('notifications',{title:'Mal',body:'x',targets:[]},a,400);
}
{ // En la app compartida: con sesión se ve el logo de la institución; sin sesión, el libro. El programa se guarda en el teléfono; lo personal, nunca.
 const {workspaceRequest,slotBinding}=await import('./portal/gateway.mjs'),t=institution(),site='https://portal.example',type={html:'text/html',js:'text/javascript'};t.env.ASSETS={fetch:async r=>{const p=new URL(r.url).pathname,file=p==='/'?'/index.html':p;return new Response(readFileSync('public'+file),{headers:{'content-type':type[file.split('.').pop()]||'image/png'}})}};
 const e={[slotBinding('x')]:{fetch:r=>worker.fetch(r,t.env)}},get=(tail,cookie='')=>workspaceRequest(new Request(site+'/i/demo/'+tail,{headers:{cookie}}),e,{id:'x'},'demo',{}),boot=async c=>(await (await get('',c)).text()).match(/<div class="boot.*?<template/s)[0];
 assert.match(await boot(),/book-lockup/);assert.doesNotMatch(await boot('__Secure-sedarim-demo='+'a'.repeat(64)),/book-lockup/);assert.match(await boot('__Secure-sedarim-demo='+'a'.repeat(64)),/\/i\/demo\/app-icon\.svg/);
 for(const [tail,rule] of [['app.js','no-cache'],['aviso-general.png','public, max-age=604800'],['api/branding','no-store'],['api/me','no-store'],['theme.css','no-store'],['','no-store']])assert.equal((await get(tail)).headers.get('cache-control'),rule,tail);
}
{ // Correo de Google del jefe: vincular, entrar, contraseña olvidada, teléfono nuevo y aviso mientras falte.
 at('2026-12-28T09:20:00-06:00');const t=institution(),client='prueba.apps.googleusercontent.com',a=await t.admin(),clear=()=>t.db.exec("DELETE FROM attempts;DELETE FROM settings WHERE key LIKE 'mfa-last%'"),first='Clave de prueba';await t.add(a,'rec1',{});
 assert.equal((await t.call('me',undefined,a)).google,undefined);await t.call('google/start',{},'',503);t.env.GOOGLE_CLIENT_ID=client;assert.equal((await t.call('me',undefined,a)).google,null);
 for(const page of ['index','activar','google'])for(const [,src] of readFileSync('public/'+page+'.html','utf8').matchAll(/<script[^>]*src="([^"?]+)/g))assert.equal((await worker.fetch(new Request('https://test.example'+src),t.env)).status,200,src);
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']),jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'k1'},b64=x=>Buffer.from(x).toString('base64url'),keep=globalThis.fetch;
 globalThis.fetch=async()=>new Response(JSON.stringify({keys:[jwk]}));
 const sign=async(nonce,extra={},head={})=>{const now=Math.floor(Date.now()/1000),text=b64(JSON.stringify({alg:'RS256',kid:'k1',...head}))+'.'+b64(JSON.stringify({iss:'https://accounts.google.com',aud:client,sub:'111',email:'Jefe@Hotmail.com',email_verified:true,iat:now,exp:now+3600,nonce,...extra}));return text+'.'+b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(text))))};
 const proof=async(extra,head)=>{const s=await t.call('google/start',{},'');return {id:s.id,token:await sign(s.nonce,extra,head)}};
 try{
  // Aviso semanal mientras falta el correo; nunca viernes ni sábado.
  const tick=async when=>{at(when);const jobs=[];worker.scheduled({},t.env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs)},asks=()=>t.db.prepare("SELECT COUNT(*) n FROM notices WHERE title='Falta tu correo'").get()?.n;
  await tick('2026-12-25T10:00:00-06:00');await tick('2026-12-26T10:00:00-06:00');await tick('2026-12-28T09:00:00-06:00');await t.call('notifications',undefined,await t.login('rec1'));assert.equal(asks(),0);await tick('2026-12-28T10:00:00-06:00');await tick('2026-12-28T11:00:00-06:00');await tick('2026-12-29T10:00:00-06:00');assert.equal(asks(),1);
  assert.equal(t.db.prepare("SELECT COUNT(*) n FROM notice_recipients r JOIN notices n ON n.id=r.notice_id WHERE n.title='Falta tu correo' AND r.user_id<>'admin'").get().n,0);await tick('2027-01-03T10:00:00-06:00');assert.equal(asks(),2);
  clear();const s=await t.admin();await t.call('google/login',{google:await proof()},'',403);
  // Vincular pide la contraseña y solo vale en esa misma sesión.
  await t.call('google/link-start',{password:'mala'},s,400);const emp=await t.login('rec1');await t.call('google/link-start',{password:first},emp,403);const begin=await t.call('google/link-start',{password:first},s),good={id:begin.id,token:await sign(begin.nonce)};await t.call('google/login',{google:good},'',401);await t.call('google/link',{google:await proof()},s,401);assert.equal((await t.call('google/link',{google:good},s)).email,'jefe@hotmail.com');await t.call('google/link',{google:good},s,401);assert.equal((await t.call('branding')).google,true);assert.equal((await t.call('me',undefined,s)).google,'jefe@hotmail.com');await tick('2027-01-10T10:00:00-06:00');assert.equal(asks(),2);
  // Nada alterado, vencido, repetido o de otra app entra.
  clear();for(const [extra,head] of [[{aud:'otra'}],[{iss:'https://malo.example'}],[{exp:1}],[{nonce:'x'}],[{email_verified:false}],[{},{alg:'none'}],[{},{kid:'k9'}]])await t.call('google/login',{google:await proof(extra,head)},'',401);
  const forged=await proof();forged.token=forged.token.slice(0,-6)+'AAAAAA';await t.call('google/login',{google:forged},'',401);await t.call('google/login',{google:await proof({sub:'222',email:'jefe@hotmail.com'})},'',403);for(const bad of [null,'x',{},{id:'x'}])await t.call('google/login',{google:bad},'',401);
  clear();const once=await proof(),inside=await t.call('google/login',{google:once},''),cookie=t.cookie;assert.match(inside.device,/^[a-f0-9]{64}$/);await t.call('google/login',{google:once},'',401);
  // Teléfono nuevo: la contraseña sola no basta. Conocido: sí, con "admin" o con el correo.
  const enter=(extra,status=200)=>t.call('login',{username:'admin',password:first,...extra},'',status);assert.equal((await enter({},401)).second,'google');assert.ok(!(await t.call('login',{username:'admin',password:'no'},'',401)).second);await enter({device:inside.device});await enter({username:'JEFE@hotmail.com',device:inside.device});const other=t.cookie;clear();
  // Contraseña olvidada: tras entrar con Google se pone otra sin la anterior, una vez, y se cierran las demás sesiones.
  await t.call('password',{next:'nuevaClave123'},other,400);await t.call('password',{next:'corta'},cookie,400);await t.call('password',{next:'nuevaClave123',device:inside.device},cookie);await t.call('report',undefined,cookie);await t.call('report',undefined,other,401);await t.call('password',{next:'otraClave1234'},cookie,400);clear();await enter({device:inside.device},401);await enter({password:'nuevaClave123',device:inside.device});
  clear();await t.call('google/login',{google:await proof(),device:inside.device},'');const late=t.cookie;at('2027-01-10T10:20:00-06:00');await t.call('password',{next:'tardeClave123'},late,400);
 }finally{globalThis.fetch=keep}
}
console.log('Arreglos: bajas proporcionales, monto olvidado, IPv6, regla y decisión de días sin verificar, avisos para todos, Sedarim editables, llaves separadas, espacio y PDF hebreo comprobados.');
