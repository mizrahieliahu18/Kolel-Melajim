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
 const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>{queries++;return db.prepare(sql).get(...args)||null},all:async()=>{queries++;return {results:db.prepare(sql).all(...args)}},run:async()=>{queries++;return db.prepare(sql).run(...args)},raw:()=>{queries++;const s=db.prepare(sql);return /RETURNING/i.test(sql)?{results:s.all(...args)}:s.run(...args)}});
 const env={DB:{prepare:s=>wrap(s),batch:async list=>{db.exec('BEGIN');try{const out=list.map(x=>x.raw());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:key.repeat(64),SETUP_SECRET:'b'.repeat(64),ADMIN_TOTP_SECRET:base32(Buffer.from('12345678901234567890')),VAPID_PUBLIC_KEY:vapid.publicKey,VAPID_PRIVATE_KEY:vapid.privateKey,ASSETS:{fetch:async()=>new Response('')}};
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
{ // Llave de repuesto: basta sola, sirve una vez, se cambia al usarla y nunca queda a la vista.
 at('2026-12-28T09:20:00-06:00');const t=institution(),a=await t.admin(),next='nuevaClave123',clear=()=>t.db.exec("DELETE FROM attempts;DELETE FROM settings WHERE key LIKE 'mfa-last%'");assert.equal((await t.call('me',undefined,a)).spareKey,false);
 await t.add(a,'rec1',{});await t.call('spare-key',{password:'mala'},a,400);const first=(await t.call('spare-key',{password:'Clave de prueba'},a)).key,{key}=await t.call('spare-key',{password:'Clave de prueba'},a);assert.match(key,/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);assert.equal((await t.call('me',undefined,a)).spareKey,true);assert.ok(!t.db.prepare("SELECT value FROM settings WHERE key='recovery-codes'").get().value.includes(key));
 const fresh=institution();await fresh.admin();assert.equal((await fresh.call('login',{username:'admin',password:'Clave de prueba'},'',401)).second,'codigo');const emp=await t.login('rec1');await t.call('spare-key',{password:'Clave de prueba'},emp,403);clear();
 for(const bad of [first,'',undefined,'AAAAA-AAAAA-AAAAA-AAAAA'])await t.call('recover-admin',{recovery:bad,password:next},'',403);clear();await t.call('recover-admin',{recovery:key,password:'corta'},'',400);
 const back=await t.call('recover-admin',{recovery:' '+key.toLowerCase().replaceAll('-',' ')+' ',password:next},''),session=t.cookie;assert.ok(!JSON.stringify(back).includes(t.env.ADMIN_TOTP_SECRET));assert.notEqual(back.key,key);await t.call('report',undefined,session);await t.call('report',undefined,a,401);clear();
 await t.call('recover-admin',{recovery:key,password:next},'',403);assert.ok((await t.call('notifications',undefined,session)).notices.some(n=>/recuperó/.test(n.title)));clear();for(let i=0;i<5;i++)await t.call('recover-admin',{recovery:'x',password:next},'',403);await t.call('recover-admin',{recovery:back.key,password:next},'',429);
 // Teléfono conocido: basta la contraseña. Teléfono nuevo: también la llave, que no se gasta.
 clear();const enter=(extra,status=200)=>t.call('login',{username:'admin',password:next,...extra},'',status);assert.equal(typeof (await enter({device:back.device})).user,'object');
 const asked=await enter({},401);assert.equal(asked.second,'llave');assert.equal(asked.field,'code');assert.ok(!(await t.call('login',{username:'admin',password:'incorrecta'},'',401)).second);clear();await enter({device:'0'.repeat(64)},401);await enter({code:'AAAAA-AAAAA-AAAAA-AAAAA'},401);
 const other=await enter({code:back.key});assert.match(other.device,/^[a-f0-9]{64}$/);await enter({code:back.key});await enter({device:other.device});assert.ok(!t.db.prepare("SELECT value FROM settings WHERE key='admin-devices'").get().value.includes(other.device));clear();
 // Al cambiar la contraseña solo sigue conocido el teléfono desde el que se cambió.
 await enter({device:back.device});await t.call('password',{current:next,next:'terceraClave123',device:back.device},t.cookie);const third=(extra,status=200)=>t.call('login',{username:'admin',password:'terceraClave123',...extra},'',status);await third({device:back.device});await third({device:other.device},401);
 // Sin app de códigos, la frase del alta basta; con ella, sigue pidiendo el código.
 clear();assert.equal((await t.call('recover-admin',{secret:t.env.SETUP_SECRET,password:next},'',403)).field,'code');t.db.exec("INSERT INTO settings VALUES('admin-app','off')");await t.call('recover-admin',{secret:t.env.SETUP_SECRET,password:next},'');clear();await t.call('recover-admin',{fingerprint:{id:'x',response:{}},password:next},'',401);await t.call('recover-admin',{fingerprint:null,password:next},'',403);
}
console.log('Arreglos: bajas proporcionales, monto olvidado, IPv6, regla y decisión de días sin verificar, avisos para todos, Sedarim editables, llaves separadas, espacio y PDF hebreo comprobados.');
