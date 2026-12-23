import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)});
const env={DB:{prepare:sql=>wrap(sql),batch:async statements=>{db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'a'.repeat(64),SETUP_SECRET:'b'.repeat(64),ADMIN_TOTP_SECRET:base32(new TextEncoder().encode('12345678901234567890')),ASSETS:{fetch:async()=>new Response('publico')}};
const origin='https://test.example';
async function call(path,{data,ip='192.0.2.5',cookie='',authorization='',site=origin}={}){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{'origin':site,'content-type':'application/json','CF-Connecting-IP':ip,cookie,authorization},body:data===undefined?undefined:JSON.stringify(data)}),env);const raw=r.headers.get('content-type')?.includes('json')?await r.json():new Uint8Array(await r.arrayBuffer());return {r,raw}}
let checks=0;function expect(x,status){assert.equal(x.r.status,status,JSON.stringify(x.raw));checks++;return x.raw}
expect(await call('bootstrap',{data:{secret:'wrong',password:'adminPassword123!'}}),403);
expect(await call('bootstrap',{data:{secret:env.SETUP_SECRET,password:'adminPassword123!'}}),200);
expect(await call('bootstrap',{data:{secret:env.SETUP_SECRET,password:'adminPassword123!'}}),409);
assert.equal(await totp(env.ADMIN_TOTP_SECRET,1,8),'94287082'); // RFC 6238.
expect(await call('login',{data:{username:'admin',password:'adminPassword123!'}}),401);
const adminCode=await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000));
let res=await call('login',{data:{username:'admin',password:'adminPassword123!',code:adminCode}});expect(res,200);
assert.ok(res.r.headers.get('set-cookie').startsWith('__Host-puntual=')&&res.r.headers.get('set-cookie').includes('HttpOnly')&&res.r.headers.get('set-cookie').includes('SameSite=Strict'));
expect(await call('login',{data:{username:'admin',password:'adminPassword123!',code:adminCode}}),401);

let admin=res.r.headers.get('set-cookie').split(';')[0];
expect(await call('report'),401);
expect(await call('export'),401);
const asset=await worker.fetch(new Request(origin+'/'),env);assert.equal(asset.status,200);assert.ok(asset.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
for(const path of ['/worker.mjs','/schema.sql','/.git/config','/README.md','/test.mjs'])assert.equal((await worker.fetch(new Request(origin+path),env)).status,404);
assert.equal((await worker.fetch(new Request(origin+'/api/report',{method:'DELETE',headers:{origin,cookie:admin}}),env)).status,405);
assert.equal((await worker.fetch(new Request(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'text/plain'},body:'{}'}),env)).status,415);
assert.equal((await worker.fetch(new Request(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({x:'x'.repeat(5000)})}),env)).status,413);
expect(await call('report?month=2099-01',{cookie:admin}),400);

assert.equal(expect(await call('branding'),200).name,'Kolel Melajim');
expect(await call('branding',{cookie:admin,data:{name:'Kolel Melajim',logo:'data:image/svg+xml;base64,AAAA'}}),400);
const logo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1sAAAAASUVORK5CYII=';
expect(await call('branding',{cookie:admin,data:{name:'Kolel Melajim',logo}}),200);
assert.equal(expect(await call('branding'),200).logo,logo);
expect(await call('branding',{cookie:admin,data:{name:'Kolel Melajim'}}),200);
assert.equal(expect(await call('branding'),200).logo,logo);
expect(await call('branding',{cookie:admin,data:{name:'Kolel Melajim',logo:''}}),200);
assert.equal(expect(await call('branding'),200).logo,'');

expect(await call('network',{cookie:admin,data:{},site:'https://other.example'}),403);
expect(await call('network',{cookie:admin,data:{}}),200);
expect(await call('geofence',{cookie:admin,data:{lat:19.4,lon:-99.1,accuracy:100,radius:80}}),400);
expect(await call('geofence',{cookie:admin,data:{lat:19.4,lon:-99.1,accuracy:8,radius:80}}),200);
expect(await call('geofence',{cookie:admin}),200);
async function newEmployee(username){
 expect(await call('staff',{cookie:admin,data:{name:username,username,password:'employeePassword1!',entry:'23:59',grace:0,weekdays:'0,1,2,3,4,5,6'}}),200);
 const res=await call('login',{data:{username,password:'employeePassword1!'}});expect(res,200);return res.r.headers.get('set-cookie').split(';')[0]
}
const employee=await newEmployee('daniel');
expect(await call('network',{cookie:employee}),403);
expect(await call('network/remove',{cookie:employee,data:{id:'legacy'}}),403);
const original=expect(await call('network',{cookie:admin}),200).networks;
assert.equal(original.length,1);assert.equal(original[0].current,true);
expect(await call('network',{cookie:admin,ip:'192.0.2.9',data:{name:'Segunda conexión'}}),200);
let nets=expect(await call('network',{cookie:admin,ip:'192.0.2.9'}),200).networks;
assert.equal(nets.length,2);assert.equal(nets.find(x=>x.name==='Segunda conexión').current,true);
assert.equal(expect(await call('me',{cookie:employee,ip:'192.0.2.9'}),200).network,true);
assert.equal(expect(await call('me',{cookie:employee}),200).network,true);
expect(await call('network',{cookie:admin,ip:'192.0.2.9',data:{name:'Duplicada'}}),200);
assert.equal(expect(await call('network',{cookie:admin}),200).networks.length,2);
expect(await call('network/remove',{cookie:admin,data:{id:nets.find(x=>x.name==='Segunda conexión').id}}),200);
assert.equal(expect(await call('me',{cookie:employee,ip:'192.0.2.9'}),200).network,false);
assert.equal(expect(await call('me',{cookie:employee}),200).network,true);
expect(await call('network/remove',{cookie:admin,data:{id:'../../network'}}),400);

expect(await call('staff',{cookie:employee}),403);
expect(await call('branding',{cookie:employee,data:{name:'Cambio no autorizado'}}),403);
expect(await call('geofence',{cookie:employee,data:{lat:1,lon:1,accuracy:1,radius:80}}),403);
expect(await call('geofence',{cookie:employee}),403);
const wifi=expect(await call('checkin',{cookie:employee,data:{at:'00:00'}}),200);
assert.equal(wifi.proof,'Conexión autorizada');assert.notEqual(wifi.at,'00:00');
expect(await call('checkin',{cookie:employee,data:{}}),409);
const me=expect(await call('me',{cookie:employee}),200);assert.equal(me.summary.punctual,1);assert.equal(me.summary.absent,0);assert.equal(me.todayRecord.at,wifi.at);
const sara=await newEmployee('sara');
const away='192.0.2.8';
async function challenge(cookie=sara){const c=expect(await call('checkin',{cookie,ip:away,data:{}}),200);assert.equal(c.location_required,true);return c.token}
async function geo(token,point,cookie=sara){return call('location-check',{cookie,ip:away,data:{token,...point}})}
expect(await geo('a'.repeat(64),{lat:19.4,lon:-99.1,accuracy:5}),403);
const outside=await challenge();expect(await geo(outside,{lat:19.41012345,lon:-99.1,accuracy:5}),403);
expect(await geo(outside,{lat:19.4,lon:-99.1,accuracy:5}),403);
const pending=expect(await call('me',{cookie:sara}),200);assert.equal(pending.todayRecord,null);assert.equal(pending.summary.unverified,1);assert.equal(pending.summary.percent,0);assert.equal(pending.todayFailure.reason,'Fuera del perímetro');
const imprecise=await challenge();expect(await geo(imprecise,{lat:19.4,lon:-99.1,accuracy:80}),403);
const borderline=await challenge();expect(await geo(borderline,{lat:19.40065,lon:-99.1,accuracy:20}),403);
const denied=await challenge();expect(await geo(denied,{unavailable:true}),403);
const valid=await challenge();const location=expect(await geo(valid,{lat:19.40012345,lon:-99.10012345,accuracy:5,at:'00:00'}),200);
assert.equal(location.proof,'Ubicación puntual');assert.notEqual(location.at,'00:00');
const approved=expect(await call('me',{cookie:sara}),200);assert.equal(approved.todayRecord.at,location.at);assert.equal(approved.summary.punctual,1);assert.equal(approved.summary.unverified,0);
const david=await newEmployee('david');const expire=await challenge(david);
const disconnected=expect(await call('me',{cookie:david}),200);assert.equal(disconnected.todayRecord,null);assert.equal(disconnected.rows[0].status,'No verificado');assert.equal(disconnected.todayFailure.reason,'Verificación de ubicación iniciada, pendiente de completar');assert.ok(disconnected.rows[0].attempt);
db.prepare("UPDATE location_challenges SET expires=0").run();expect(await geo(expire,{lat:19.4,lon:-99.1,accuracy:5},david),403);
const fresh=await challenge(david);expect(await geo(fresh,{unavailable:true},david),403);
const davidMe=expect(await call('me',{cookie:david}),200);assert.equal(davidMe.rows[0].status,'No verificado');assert.equal(davidMe.rows[0].at,'');assert.ok(davidMe.rows[0].attempt);
expect(await call('request',{cookie:david,data:{reason:'Intento'}}),403);
expect(await call('reviews',{cookie:admin}),404);
expect(await call('review',{cookie:admin,data:{}}),404);
expect(await call('correction',{cookie:admin,data:{}}),404);
const list=expect(await call('report',{cookie:admin}),200);
assert.equal(list.data.find(d=>d.user.username==='david').summary.unverified,1);
assert.equal(list.data.find(d=>d.user.username==='sara').summary.punctual,1);
const dump=JSON.stringify(['attendance','audit','attempts','settings','verification_failures','location_challenges'].map(t=>db.prepare('SELECT * FROM '+t).all()));
assert.ok(!dump.includes('19.40012345')&&!dump.includes('-99.10012345')&&!dump.includes('19.41012345'));
assert.ok(dump.includes('19.4')); // Solo referencia institucional.
const saved=db.prepare('SELECT * FROM attendance WHERE user_id=?').get(me.user.id);
db.prepare("UPDATE attendance SET at='00:00:00' WHERE user_id=?").run(me.user.id);
expect(await call('report',{cookie:admin}),409);
expect(await call('me',{cookie:employee}),409);
expect(await call('export',{cookie:admin}),409);
db.prepare('UPDATE attendance SET at=? WHERE user_id=?').run(saved.at,me.user.id);
db.prepare('DELETE FROM attendance WHERE user_id=?').run(me.user.id);
expect(await call('report',{cookie:admin}),409);
db.prepare('INSERT INTO attendance VALUES(?,?,?,?,?,?)').run(saved.user_id,saved.day,saved.at,saved.proof,saved.status,saved.integrity);
res=await call('export',{cookie:admin});expect(res,200);writeFileSync('test-report.xlsx',res.raw);
expect(await call('export',{cookie:employee}),403);
// Synthetic WebAuthn authenticator: real challenge, P-256 signing, validation, replay and UV tests.
const {publicKey:pk,privateKey:sk}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk=pk.export({format:'jwk'}),cred=randomBytes(32),credentialID=cred.toString('base64url'),userHandle=Buffer.from(me.user.id).toString('base64url');
const digest=v=>createHash('sha256').update(v).digest();
const rpHash=digest('test.example'),num=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
const cose=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,Buffer.from(jwk.x,'base64url')],[-3,Buffer.from(jwk.y,'base64url')]]));
const authReg=Buffer.concat([rpHash,Buffer.from([0x45]),num(0),Buffer.alloc(16),Buffer.from([0,cred.length]),cred,cose]);
const client=(type,challenge,origin='https://test.example')=>Buffer.from(JSON.stringify({type,challenge,origin,crossOrigin:false}));
function registration(options){const cd=client('webauthn.create',options.challenge),ao=encodeCBOR(new Map([['fmt','none'],['attStmt',new Map()],['authData',authReg]]));return {id:credentialID,rawId:credentialID,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:cd.toString('base64url'),attestationObject:Buffer.from(ao).toString('base64url'),transports:['internal']}}}
function assertion(options,counter,flags=5,origin='https://test.example'){const cd=client('webauthn.get',options.challenge,origin),ad=Buffer.concat([rpHash,Buffer.from([flags]),num(counter)]);return {id:credentialID,rawId:credentialID,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:cd.toString('base64url'),authenticatorData:ad.toString('base64url'),signature:sign('sha256',Buffer.concat([ad,digest(cd)]),sk).toString('base64url'),userHandle}}}
expect(await call('passkey/register-options',{cookie:employee,data:{password:'wrong'}}),401);
const reg=expect(await call('passkey/register-options',{cookie:employee,data:{password:'employeePassword1!'}}),200);
expect(await call('passkey/register-verify',{cookie:sara,data:{id:reg.id,response:registration(reg.options)}}),403);
expect(await call('passkey/register-verify',{cookie:employee,data:{id:reg.id,response:registration(reg.options)}}),200);
expect(await call('passkey/register-verify',{cookie:employee,data:{id:reg.id,response:registration(reg.options)}}),403);
assert.equal(expect(await call('passkey/status',{cookie:employee}),200).registered,true);
const loginPk=expect(await call('passkey/login-options',{data:{}}),200);
const validPK=await call('passkey/login-verify',{data:{id:loginPk.id,response:assertion(loginPk.options,1)}});expect(validPK,200);
const pkCookie=validPK.r.headers.get('set-cookie').split(';')[0];assert.equal(expect(await call('me',{cookie:pkCookie}),200).user.id,me.user.id);
expect(await call('passkey/login-verify',{data:{id:loginPk.id,response:assertion(loginPk.options,1)}}),401);
let rejectPk=expect(await call('passkey/login-options',{data:{}}),200);
expect(await call('passkey/login-verify',{data:{id:rejectPk.id,response:assertion(rejectPk.options,2,1)}}),401);
rejectPk=expect(await call('passkey/login-options',{data:{}}),200);
expect(await call('passkey/login-verify',{data:{id:rejectPk.id,response:assertion(rejectPk.options,2,5,'https://other.example')}}),401);
rejectPk=expect(await call('passkey/login-options',{data:{}}),200);
expect(await call('passkey/login-verify',{data:{id:rejectPk.id,response:assertion(rejectPk.options,1)}}),401);
expect(await call('passkey/remove',{cookie:employee,data:{password:'employeePassword1!'}}),200);expect(await call('me',{cookie:pkCookie}),401);
rejectPk=expect(await call('passkey/login-options',{data:{}}),200);
expect(await call('passkey/login-verify',{data:{id:rejectPk.id,response:assertion(rejectPk.options,2)}}),401);
// Administrator biometrics: real signed WebAuthn proof, ownership, UV and revocation.
expect(await call('passkey/register-options',{cookie:admin,data:{password:'wrong'}}),401);
const adminReg=expect(await call('passkey/register-options',{cookie:admin,data:{password:'adminPassword123!'}}),200);
expect(await call('passkey/register-verify',{cookie:sara,data:{id:adminReg.id,response:registration(adminReg.options)}}),403);
expect(await call('passkey/register-verify',{cookie:admin,data:{id:adminReg.id,response:registration(adminReg.options)}}),200);
assert.equal(expect(await call('passkey/status',{cookie:admin}),200).registered,true);
function adminAssertion(options,counter,flags=5){const proof=assertion(options,counter,flags);proof.response.userHandle=Buffer.from('admin').toString('base64url');return proof}
let adminLogin=expect(await call('passkey/login-options',{data:{}}),200);
expect(await call('passkey/login-verify',{data:{id:adminLogin.id,response:adminAssertion(adminLogin.options,1,1)}}),401);
adminLogin=expect(await call('passkey/login-options',{data:{}}),200);
const unlockedAdmin=await call('passkey/login-verify',{data:{id:adminLogin.id,response:adminAssertion(adminLogin.options,1)}});assert.equal(expect(unlockedAdmin,200).user.role,'admin');

// Una firma alterada no entra. Con la huella el jefe repone su contraseña y la huella sigue sirviendo.
{const forged=expect(await call('passkey/login-options',{data:{}}),200),fake=adminAssertion(forged.options,2),bytes=Buffer.from(fake.response.signature,'base64url');bytes[bytes.length-1]^=1;fake.response.signature=bytes.toString('base64url');expect(await call('passkey/login-verify',{data:{id:forged.id,response:fake}}),401);expect(await call('recover-admin',{data:{fingerprint:{id:forged.id,response:fake},password:'adminPassword123!'}}),401);}
const adminPkCookie=unlockedAdmin.r.headers.get('set-cookie').split(';')[0];expect(await call('report',{cookie:adminPkCookie}),200);
expect(await call('passkey/login-verify',{data:{id:adminLogin.id,response:adminAssertion(adminLogin.options,1)}}),401);
{const c=expect(await call('passkey/login-options',{data:{}}),200),done=await call('recover-admin',{data:{fingerprint:{id:c.id,response:adminAssertion(c.options,2)},password:'adminPassword123!'}});assert.match(expect(done,200).key,/^[A-Z2-9-]{23}$/);expect(await call('report',{cookie:adminPkCookie}),401);admin=done.r.headers.get('set-cookie').split(';')[0];assert.equal(expect(await call('passkey/status',{cookie:admin}),200).registered,true);}
expect(await call('passkey/remove',{cookie:admin,data:{password:'wrong'}}),401);
expect(await call('passkey/remove',{cookie:admin,data:{password:'adminPassword123!'}}),200);
expect(await call('report',{cookie:adminPkCookie}),401);
expect(await call('logout',{cookie:employee,data:{}}),200);
expect(await call('me',{cookie:employee}),401);
// Historical month: verify order and separation with signed records through the real handler.
const RealDate=Date, currentDay=me.today, pastMonth=new RealDate(Date.UTC(Number(currentDay.slice(0,4)),Number(currentDay.slice(5,7))-2,1)).toISOString().slice(0,7);
const previousUser=await newEmployee('historico');
const previousMe=expect(await call('me',{cookie:previousUser}),200);
db.prepare("UPDATE staff SET start_day=?,tracking_start=?,entry='09:00' WHERE id=?").run(pastMonth+'-01',pastMonth+'-01',previousMe.user.id);
function freeze(instant){globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[instant]))}static now(){return instant}}}
try{
 freeze(RealDate.parse(pastMonth+'-01T13:50:00Z')); // 07:50 Mexico City.
 assert.equal(expect(await call('checkin',{cookie:previousUser,data:{}}),200).status,'Puntual');
 freeze(RealDate.parse(pastMonth+'-02T16:15:00Z')); // 10:15.
 assert.equal(expect(await call('checkin',{cookie:previousUser,data:{reason:'x'}}),200).status,'Retardo');
}finally{globalThis.Date=RealDate}
const historical=expect(await call('report?month='+pastMonth,{cookie:admin}),200);
const h=historical.data.find(x=>x.user.username==='historico');
assert.equal(h.rows[0].day,pastMonth+'-01');assert.equal(h.rows[0].status,'Puntual');assert.equal(h.rows[1].status,'Retardo');
assert.equal(h.summary.punctual,1);assert.equal(h.summary.late,1);assert.equal(h.summary.absent,h.rows.length-2-h.summary.paid);
const oldExport=await call('export?month='+pastMonth,{cookie:admin});expect(oldExport,200);writeFileSync('test-history.xlsx',oldExport.raw);

expect(await call('report-pdf'),401);
const pdfEmployee=await newEmployee('pdfemployee');
expect(await call('report-pdf',{cookie:pdfEmployee}),403);
const pdf=await call('report-pdf',{cookie:admin});expect(pdf,200);assert.equal(Buffer.from(pdf.raw).subarray(0,8).toString(),'%PDF-1.4');assert.match(pdf.r.headers.get('content-type'),/application\/pdf/);
const editCookie=await newEmployee('editable');
const editStaff=expect(await call('staff',{cookie:admin}),200).staff.find(x=>x.username==='editable');
expect(await call('staff/edit',{cookie:editCookie,data:{id:editStaff.id,name:'No',username:'other'}}),403);
expect(await call('staff/edit',{cookie:admin,data:{id:editStaff.id,name:'Nombre nuevo',username:'usuario con espacios',start_day:editStaff.start_day,password:''}}),200);
expect(await call('login',{data:{username:'usuario con espacios',password:'employeePassword1!'}}),200);
expect(await call('me',{cookie:editCookie}),401);
expect(await call('staff/edit',{cookie:admin,data:{id:editStaff.id,name:'Nombre nuevo',username:'usuario con espacios',password:'nuevaClave123'}}),200);
expect(await call('login',{data:{username:'usuario con espacios',password:'employeePassword1!'}}),401);
expect(await call('login',{data:{username:'usuario con espacios',password:'nuevaClave123'}}),200);
expect(await call('staff/archive',{cookie:admin,data:{id:editStaff.id}}),200);
assert.ok(!expect(await call('staff',{cookie:admin}),200).staff.some(x=>x.id===editStaff.id));
expect(await call('login',{data:{username:'usuario con espacios',password:'nuevaClave123'}}),401);

// Institutional notices: authorization, exact recipients, paid-date transaction, and untrusted endpoints.
const noticesEmployee=await newEmployee('noticesemployee');
const noticesUser=expect(await call('me',{cookie:noticesEmployee}),200).user;
expect(await call('notifications'),401);
expect(await call('notifications',{cookie:noticesEmployee,data:{title:'No autorizado',body:'Prueba'}}),403);
expect(await call('notifications',{cookie:admin,data:{title:'',body:'Texto'}}),400);
expect(await call('notifications',{cookie:admin,data:{title:'Aviso general',body:'Mañana habrá sesión especial.'}}),200);
const inbox=expect(await call('notifications',{cookie:noticesEmployee}),200);assert.equal(inbox.notices[0].body,'Mañana habrá sesión especial.');
assert.equal(inbox.notices[0].read_at,null);expect(await call('notifications/read',{cookie:noticesEmployee,data:{id:inbox.notices[0].id}}),200);
assert.ok(expect(await call('notifications',{cookie:noticesEmployee}),200).notices[0].read_at);
const todayForNotice=expect(await call('me',{cookie:noticesEmployee}),200).today;
expect(await call('paid-days',{cookie:admin,data:{id:noticesUser.id,start_day:todayForNotice,end_day:todayForNotice,kind:'Vacaciones',note:'Aviso de prueba'}}),200);
const targeted=expect(await call('notifications',{cookie:noticesEmployee}),200).notices.find(n=>n.title==='Vacaciones establecidas');assert.ok(targeted);assert.ok(!targeted.body.includes('Aviso de prueba'));assert.ok(targeted.body.includes(todayForNotice.split('-').reverse().join('/')));
assert.ok(!expect(await call('notifications',{cookie:pdfEmployee}),200).notices.some(n=>n.id===targeted.id));
expect(await call('push/subscribe',{cookie:noticesEmployee,data:{subscription:{endpoint:'https://127.0.0.1/private',keys:{p256dh:'x'.repeat(87),auth:'x'.repeat(22)}}}}),400);
// Reading and deleting are personal, bounded, and never erase shared institutional notices.
expect(await call('notifications/delete',{data:{id:targeted.id}}),401);
expect(await call('notifications/delete',{cookie:pdfEmployee,data:{id:targeted.id}}),404);
const targetedRead=db.prepare('SELECT read_at FROM notice_recipients WHERE notice_id=? AND user_id=?').get(targeted.id,noticesUser.id).read_at;
expect(await call('notifications/read',{cookie:pdfEmployee,data:{ids:[targeted.id]}}),200);assert.equal(db.prepare('SELECT read_at FROM notice_recipients WHERE notice_id=? AND user_id=?').get(targeted.id,noticesUser.id).read_at,targetedRead);
expect(await call('notifications/read',{cookie:noticesEmployee,data:{ids:[]}}),400);expect(await call('notifications/read',{cookie:noticesEmployee,data:{ids:Array(51).fill(targeted.id)}}),400);
expect(await call('notifications/read',{cookie:noticesEmployee,data:{ids:[targeted.id,inbox.notices[0].id]}}),200);assert.ok(expect(await call('notifications',{cookie:noticesEmployee}),200).notices.every(n=>n.read_at));
expect(await call('notifications/delete',{cookie:noticesEmployee,data:{id:inbox.notices[0].id}}),200);assert.ok(!expect(await call('notifications',{cookie:noticesEmployee}),200).notices.some(n=>n.id===inbox.notices[0].id));assert.ok(expect(await call('notifications',{cookie:pdfEmployee}),200).notices.some(n=>n.id===inbox.notices[0].id));assert.ok(db.prepare('SELECT 1 FROM notices WHERE id=?').get(inbox.notices[0].id));
expect(await call('notifications/delete',{cookie:noticesEmployee,data:{id:inbox.notices[0].id}}),200);
expect(await call('notifications/delete',{cookie:admin,data:{id:targeted.id}}),200);assert.ok(!expect(await call('notifications',{cookie:admin}),200).notices.some(n=>n.id===targeted.id));assert.ok(expect(await call('notifications',{cookie:noticesEmployee}),200).notices.some(n=>n.id===targeted.id));
const lateCookie=await newEmployee('lateprompt');const lateUser=expect(await call('me',{cookie:lateCookie}),200).user;
db.prepare("UPDATE staff SET entry='00:00' WHERE id=?").run(lateUser.id);
const required=expect(await call('checkin',{cookie:lateCookie,data:{}}),428);assert.equal(required.reason_required,true);assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id=?').get(lateUser.id).n,0);
assert.equal(expect(await call('checkin',{cookie:lateCookie,data:{reason:'   '}}),428).reason_required,true);
const lateResult=expect(await call('checkin',{cookie:lateCookie,data:{reason:'x'}}),200);assert.equal(lateResult.status,'Retardo');
assert.equal(expect(await call('me',{cookie:lateCookie}),200).pendingLateReason,false);
expect(await call('incidents',{cookie:lateCookie,data:{day:lateResult.day,reason:'El transporte tuvo una demora.'}}),409);
assert.equal(expect(await call('me',{cookie:lateCookie}),200).pendingLateReason,false);
assert.equal(db.prepare('SELECT at FROM attendance WHERE user_id=? AND day=?').get(lateUser.id,lateResult.day).at,lateResult.at);


// Late registration cannot bypass justification through GPS or a direct API call.
const lateGeoCookie=await newEmployee('lategeo'),lateGeoUser=expect(await call('me',{cookie:lateGeoCookie}),200).user;
db.prepare("UPDATE staff SET entry='00:00' WHERE id=?").run(lateGeoUser.id);
const geoGate=expect(await call('checkin',{cookie:lateGeoCookie,ip:away,data:{}}),428);assert.equal(geoGate.reason_required,true);
const geoChallenge=expect(await call('checkin',{cookie:lateGeoCookie,ip:away,data:{reason:'x'}}),200);assert.equal(geoChallenge.location_required,true);
assert.equal(expect(await geo(geoChallenge.token,{lat:19.4,lon:-99.1,accuracy:5},lateGeoCookie),428).reason_required,true);
assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id=?').get(lateGeoUser.id).n,0);
assert.equal(db.prepare('SELECT COUNT(*) n FROM incidents WHERE user_id=?').get(lateGeoUser.id).n,0);
assert.equal(expect(await geo(geoChallenge.token,{lat:19.4,lon:-99.1,accuracy:5,reason:'x'},lateGeoCookie),200).status,'Retardo');
assert.equal(db.prepare('SELECT reason FROM incidents WHERE user_id=?').get(lateGeoUser.id).reason,'x');

// Full editing: defaults, salary, explicit overrides, and prior schedule history.
const fullCookie=await newEmployee('fullprofile'),fullMe=expect(await call('me',{cookie:fullCookie}),200),fullId=fullMe.user.id;
const fullToday=fullMe.today,tomorrowDate=new Date(fullToday+'T12:00:00Z');tomorrowDate.setUTCDate(tomorrowDate.getUTCDate()+1);const fullTomorrow=tomorrowDate.toISOString().slice(0,10);
const fullPeriod=expect(await call('pay-rate',{cookie:admin}),200).period;
expect(await call('staff/edit',{cookie:admin,data:{id:fullId,name:'Perfil completo',username:'fullprofile',entry:'08:30',grace:15,weekdays:'1,3,5',schedule_start:fullTomorrow,replace_schedules:true,start_day:fullMe.user.start_day,amount_cents:1600000,salary_period:fullPeriod.id}}),200);
const fullStaff=expect(await call('staff',{cookie:admin}),200).staff.find(x=>x.id===fullId);assert.equal(fullStaff.entry,'08:30');assert.equal(fullStaff.grace,15);assert.equal(fullStaff.weekdays,'1,3,5');
assert.equal(expect(await call('me',{cookie:fullCookie}),200).todaySchedule.entry,'23:59');
assert.equal(expect(await call('pay-rate',{cookie:admin}),200).rates.find(x=>x.user_id===fullId).amount_cents,1600000);
expect(await call('staff/edit',{cookie:admin,data:{id:fullId,name:'Perfil completo',username:'fullprofile',entry:'25:00'}}),400);
expect(await call('staff/edit',{cookie:admin,data:{id:fullId,name:'Perfil completo',username:'fullprofile',weekdays:'6'}}),400);
const fakeTomorrow=new Date(fullTomorrow+'T16:00:00Z').getTime();try{freeze(fakeTomorrow);const futureMe=expect(await call('me',{cookie:fullCookie}),200);assert.equal(futureMe.todaySchedule.entry,'08:30');assert.equal(futureMe.todaySchedule.grace,15)}finally{globalThis.Date=RealDate}

// Device state must be confirmed for this authenticated account.
expect(await call('push/status',{data:{}}),401);
const vapid=await import('web-push'),deviceKeys=vapid.default.generateVAPIDKeys();env.VAPID_PUBLIC_KEY=deviceKeys.publicKey;env.VAPID_PRIVATE_KEY=deviceKeys.privateKey;
const testDevice={endpoint:'https://fcm.googleapis.com/fcm/send/test-switch',keys:{p256dh:deviceKeys.publicKey,auth:Buffer.from('1234567890123456').toString('base64url')}};
expect(await call('push/subscribe',{cookie:fullCookie,data:{subscription:testDevice}}),200);
assert.equal(expect(await call('push/status',{cookie:fullCookie,data:{endpoint:testDevice.endpoint}}),200).subscribed,true);
assert.equal(expect(await call('push/status',{cookie:pdfEmployee,data:{endpoint:testDevice.endpoint}}),200).subscribed,false);
// A self-test never sends to another account, reports provider rejection, and is rate limited.
expect(await call('push/test',{data:{endpoint:testDevice.endpoint}}),401);
expect(await call('push/test',{cookie:pdfEmployee,data:{endpoint:testDevice.endpoint}}),400);
const priorFetch=globalThis.fetch;try{let sent=0;globalThis.fetch=async(url,request)=>{sent++;assert.equal(url,testDevice.endpoint);assert.match(request.headers.Authorization,/^vapid /);return new Response('',{status:403})};const probe=expect(await call('push/test',{cookie:fullCookie,data:{endpoint:testDevice.endpoint}}),200);assert.equal(probe.accepted,false);assert.equal(probe.code,'authorization');assert.equal(probe.status,403);assert.equal(sent,1);expect(await call('push/test',{cookie:fullCookie,data:{endpoint:testDevice.endpoint}}),429);const testUser=db.prepare('SELECT user_id FROM push_subscriptions WHERE endpoint=?').get(testDevice.endpoint).user_id;db.prepare('DELETE FROM settings WHERE key=?').run('push-test:'+testUser);globalThis.fetch=async()=>new Response('',{status:201});const success=expect(await call('push/test',{cookie:fullCookie,data:{endpoint:testDevice.endpoint}}),200);assert.equal(success.accepted,true);assert.ok(success.id)}finally{globalThis.fetch=priorFetch}
expect(await call('push/unsubscribe',{cookie:fullCookie,data:{endpoint:testDevice.endpoint}}),200);
assert.equal(expect(await call('push/status',{cookie:fullCookie,data:{endpoint:testDevice.endpoint}}),200).subscribed,false);
// Recovery requires both owner phrase and a fresh second factor, and preserves institutional records.
const beforeRecovery={staff:db.prepare('SELECT COUNT(*) n FROM staff').get().n,attendance:db.prepare('SELECT COUNT(*) n FROM attendance').get().n,rates:db.prepare('SELECT COUNT(*) n FROM pay_rates').get().n};
expect(await call('recover-admin',{data:{secret:'wrong',password:'newAdminPass123!',code:'000000'}}),403);
expect(await call('recover-admin',{data:{secret:env.SETUP_SECRET,password:'short',code:'000000'}}),400);
expect(await call('recover-admin',{data:{secret:env.SETUP_SECRET,password:'newAdminPass123!',code:'badcode'}}),403);
let recoveredAdmin;
try{freeze(RealDate.now()+60000);const code=await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000));const recovery=(db.exec("DELETE FROM attempts WHERE key LIKE 'recover%'"),await call('recover-admin',{data:{secret:env.SETUP_SECRET,password:'newAdminPass123!',code}}));expect(recovery,200);recoveredAdmin=recovery.r.headers.get('set-cookie').split(';')[0]}finally{globalThis.Date=RealDate}
expect(await call('report',{cookie:admin}),401);
expect(await call('report',{cookie:recoveredAdmin}),200);
expect(await call('login',{data:{username:'admin',password:'adminPassword123!',code:'000000'}}),401);
assert.deepEqual({staff:db.prepare('SELECT COUNT(*) n FROM staff').get().n,attendance:db.prepare('SELECT COUNT(*) n FROM attendance').get().n,rates:db.prepare('SELECT COUNT(*) n FROM pay_rates').get().n},beforeRecovery);
assert.ok(!JSON.stringify(db.prepare("SELECT * FROM audit WHERE action='Recuperación de acceso'").all()).includes('newAdminPass123!'));
// Configuration reads and identity-only edits preserve all saved salaries and schedules.
const beforeConfig={rates:db.prepare('SELECT * FROM pay_rates ORDER BY user_id,effective_day').all(),schedules:db.prepare('SELECT * FROM schedules ORDER BY id').all()};
expect(await call('staff',{cookie:recoveredAdmin}),200);expect(await call('pay-rate',{cookie:recoveredAdmin}),200);expect(await call('schedules',{cookie:recoveredAdmin}),200);
assert.deepEqual(db.prepare('SELECT * FROM pay_rates ORDER BY user_id,effective_day').all(),beforeConfig.rates);assert.deepEqual(db.prepare('SELECT * FROM schedules ORDER BY id').all(),beforeConfig.schedules);
const setupRates=expect(await call('pay-rate',{cookie:recoveredAdmin}),200),setupToday=expect(await call('me',{cookie:recoveredAdmin}),200).today;
const createWithPay={name:'Alta con pago',username:'alta con pago',password:'EmployeePass123!',entry:'10:00',grace:15,weekdays:'0,1,2,3,4,5',start_day:setupToday,amount_cents:1250000,salary_period:setupRates.period.id};
expect(await call('staff',{cookie:recoveredAdmin,data:{...createWithPay,username:'bad salary',amount_cents:-1}}),400);assert.equal(db.prepare('SELECT 1 FROM staff WHERE username=?').get('bad salary'),undefined);
expect(await call('staff',{cookie:recoveredAdmin,data:createWithPay}),200);const newPaid=db.prepare('SELECT * FROM staff WHERE username=?').get('alta con pago');assert.equal(db.prepare('SELECT amount_cents FROM pay_rates WHERE user_id=?').get(newPaid.id).amount_cents,1250000);
const preservedPay=db.prepare('SELECT * FROM pay_rates ORDER BY user_id,effective_day').all(),preservedSchedule=db.prepare('SELECT * FROM schedules ORDER BY id').all();
expect(await call('staff/edit',{cookie:recoveredAdmin,data:{id:newPaid.id,name:'Nombre actualizado',username:newPaid.username,start_day:newPaid.start_day,entry:newPaid.entry,grace:newPaid.grace,weekdays:newPaid.weekdays,password:''}}),200);
assert.deepEqual(db.prepare('SELECT * FROM pay_rates ORDER BY user_id,effective_day').all(),preservedPay);assert.deepEqual(db.prepare('SELECT * FROM schedules ORDER BY id').all(),preservedSchedule);
const newSecret=base32(crypto.getRandomValues(new Uint8Array(20)));env.ADMIN_TOTP_SECRET=newSecret;
expect(await call('report',{cookie:admin}),401);
console.log(checks+' verificaciones HTTP aprobadas + aserciones de seguridad, integridad, mes y privacidad');
