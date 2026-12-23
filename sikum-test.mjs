import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Buffer} from 'node:buffer';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
import {toHebrew,period as hebrewPeriod,periods} from './hebrew.mjs';
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
let statementCount=0;
const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>{statementCount++;return db.prepare(sql).get(...args)||null},all:async()=>{statementCount++;return {results:db.prepare(sql).all(...args)}},run:async()=>{statementCount++;return db.prepare(sql).run(...args)}});
const env={DB:{prepare:sql=>wrap(sql),batch:async statements=>{db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'a'.repeat(64),SETUP_SECRET:'b'.repeat(64),GOOGLE_CLIENT_ID:'',ADMIN_TOTP_SECRET:base32(new TextEncoder().encode('12345678901234567890')),ASSETS:{fetch:async r=>{let path=new URL(r.url).pathname;if(path==='/')path='/index.html';try{const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.svg')?'image/svg+xml':'text/html';return new Response(readFileSync('public'+path),{headers:{'content-type':type}})}catch{return new Response('',{status:404})}}}};
const origin='https://sikum.test',day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),period=hebrewPeriod(toHebrew(day).id),past=periods(day,3)[1];let checks=0;
async function call(path,cookie='',data,site=origin){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin:site,cookie,'content-type':'application/json','CF-Connecting-IP':'192.0.2.5'},body:data===undefined?undefined:JSON.stringify(data)}),env);const body=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());return {r,body}}
const expect=(x,status=200)=>{assert.equal(x.r.status,status,JSON.stringify(x.body));checks++;return x.body};
expect(await call('bootstrap','',{secret:env.SETUP_SECRET,password:'Local admin password!'}));
const login=await call('login','',{username:'admin',password:'Local admin password!',code:await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))});expect(login);const admin=login.r.headers.get('set-cookie').split(';')[0];
const employees=[];
for(const name of ['Daniel','Sara']){expect(await call('staff',admin,{name,username:name.toLowerCase(),password:'Local employee password!',entry:'09:00',weekdays:'0,1,2,3,4,5',grace:10,start_day:past.start}));const user=db.prepare('SELECT * FROM staff WHERE username=?').get(name.toLowerCase());db.prepare('INSERT INTO pay_rates VALUES(?,?,?)').run(user.id,past.start,1000000);const session=await call('login','',{username:name.toLowerCase(),password:'Local employee password!'});expect(session);employees.push({id:user.id,cookie:session.r.headers.get('set-cookie').split(';')[0]})}
const [daniel,sara]=employees;
const info=async(cookie=daniel.cookie,p=period.id)=>expect(await call('sikum?period='+p,cookie));
const version=async(uid=daniel.id,p=period.id)=>db.prepare('SELECT version FROM sikum_submissions WHERE user_id=? AND period=?').get(uid,p)?.version||0;
async function change(action,cookie,data){db.prepare("DELETE FROM attempts WHERE key LIKE 'sikum:%'").run();return call('sikum/'+action,cookie,{period:period.id,version:await version(data?.id||daniel.id,data?.period||period.id),...data})}
expect(await call('sikum?period='+period.id),401);expect(await call('sikum/submit',daniel.cookie,{period:period.id,version:0,note:'Una nota completa'},'https://foreign.test'),403);
assert.equal((await info(admin)).items.length,2);assert.equal((await info()).items.length,1);
const pdf=Buffer.from('%PDF-1.4\n'+'documento '.repeat(50000));
expect(await change('submit',daniel.cookie,{file:{name:'Pras.pdf',data:pdf.toString('base64')}}));
let response=await call('sikum/content?period='+period.id+'&id='+daniel.id,admin);expect(response);assert.deepEqual(response.body,pdf);assert.match(response.r.headers.get('content-disposition'),/^attachment;/);assert.equal(response.r.headers.get('cache-control'),'no-store');
expect(await call('sikum/content?period='+period.id+'&id='+daniel.id,sara.cookie),404);
expect(await change('review',sara.cookie,{id:daniel.id,status:'Aprobado'}),403);
expect(await change('amount',admin,{id:daniel.id,amount_cents:150000}));
let report=expect(await call('report?period='+period.id,admin));let pay=report.data.find(x=>x.user.id===daniel.id).payment;const baseNet=pay.netCents;assert.equal(pay.sikumBonusCents,0);
expect(await change('review',admin,{id:daniel.id,status:'Aprobado'}));
report=expect(await call('report?period='+period.id,admin));pay=report.data.find(x=>x.user.id===daniel.id).payment;assert.equal(pay.sikumBonusCents,150000);assert.equal(pay.netCents,baseNet+150000);
expect(await change('submit',daniel.cookie,{note:'Intento reemplazar una entrega aprobada.'}),409);
expect(await change('review',admin,{id:daniel.id,status:'Requiere corrección',note:'Amplía el tema estudiado.'}));
report=expect(await call('report?period='+period.id,admin));assert.equal(report.data.find(x=>x.user.id===daniel.id).payment.netCents,baseNet);
const sameVersion=await version();
const concurrent=await Promise.all([change('submit',daniel.cookie,{version:sameVersion,note:'Primera entrega concurrente con detalle.'}),change('submit',daniel.cookie,{version:sameVersion,note:'Segunda entrega concurrente con detalle.'})]);
assert.deepEqual(concurrent.map(x=>x.r.status).sort(),[200,409]);checks+=2;
expect(await change('submit',daniel.cookie,{note:'Notas del Pras con suficiente detalle.\nUna segunda línea con שלום.'}));
response=await call('sikum/content?period='+period.id,daniel.cookie);assert.match(expect(response).note,/שלום/);assert.equal(db.prepare('SELECT COUNT(*) n FROM sikum_parts WHERE user_id=?').get(daniel.id).n,0);
expect(await change('submit',daniel.cookie,{version:0,note:'Entrega con versión antigua.'}),409);
for(const [name,bytes] of [['Word.doc',Buffer.from('d0cf11e0a1b11ae100010203','hex')],['Word.docx',Buffer.from('504b030400010203','hex')],['Pages.pages',Buffer.from('504b030400010203','hex')],['Notas.txt',Buffer.from('Notas del mes con acentos y שלום')],['Notas.md',Buffer.from('# Pras\nNotas del mes')],['Notas.rtf',Buffer.from('{\\rtf1 Texto del mes}')]]){
 expect(await change('submit',daniel.cookie,{file:{name,data:bytes.toString('base64')}}));const download=await call('sikum/content?period='+period.id,daniel.cookie);assert.deepEqual(expect(download),bytes);
}
for(const [name,bytes] of [['Falso.pdf','<html>falso</html>'],['Malware.exe','binario'],['../secreto.pdf','%PDF-1.4'],['Texto.txt','\0binario']])expect(await change('submit',daniel.cookie,{file:{name,data:Buffer.from(bytes).toString('base64')}}),400);
const maximum=Buffer.alloc(4*1024*1024,32);maximum.write('%PDF-1.4');
const beforeMaximum=statementCount;expect(await change('submit',daniel.cookie,{file:{name:'Maximo.pdf',data:maximum.toString('base64')}}));assert.ok(statementCount-beforeMaximum<50,'File submission stays within the free per-request query budget');
assert.deepEqual(expect(await call('sikum/content?period='+period.id+'&id='+daniel.id,admin)),maximum);
expect(await change('submit',daniel.cookie,{file:{name:'Grande.pdf',data:Buffer.alloc(4*1024*1024+1).toString('base64')}}),400);
expect(await change('submit',daniel.cookie,{note:'Nota válida para revisar.',file:{name:'Pras.pdf',data:pdf.toString('base64')}}),400);
expect(await change('amount',admin,{id:daniel.id,amount_cents:1.5}),400);
expect(await change('review',admin,{id:daniel.id,status:'Requiere corrección',note:''}),400);
expect(await change('submit',daniel.cookie,{period:past.id,version:0,note:'Entrega correspondiente al mes hebreo anterior.'}));
expect(await call('close',admin,{period:past.id}),409);
expect(await change('amount',admin,{id:daniel.id,period:past.id,amount_cents:200000}));
expect(await change('review',admin,{id:daniel.id,period:past.id,status:'Aprobado'}));
expect(await call('close',admin,{period:past.id}));
const frozen=expect(await call('report?period='+past.id,admin));assert.equal(frozen.data.find(x=>x.user.id===daniel.id).payment.sikumBonusCents,200000);
for(const [action,data] of [['amount',{amount_cents:0}],['review',{status:'Requiere corrección',note:'Cambiar después del cierre'}],['submit',{note:'Reemplazo después del cierre.'}]])expect(await change(action,action==='submit'?daniel.cookie:admin,{...data,id:daniel.id,period:past.id}),409);
const pdfReport=expect(await call('report-pdf?period='+past.id,admin));assert.match(pdfReport.toString('latin1'),/Pras/);assert.match(pdfReport.toString('latin1'),/Aprobado/);
const employeeMe=expect(await call('me?period='+past.id,daniel.cookie));assert.equal(employeeMe.payment.sikumBonusCents,200000);
const replay=expect(await call('report?period='+past.id,admin));assert.deepEqual(replay.data,frozen.data);
assert.ok(db.prepare("SELECT COUNT(*) n FROM notices WHERE title='Pras recibido'").get().n>0);assert.equal(db.prepare("SELECT COUNT(*) n FROM notices n JOIN notice_recipients r ON r.notice_id=n.id JOIN staff s ON s.id=r.user_id WHERE n.title='Pras recibido' AND s.role<>'admin'").get().n,0);
expect(await call('pras-policy',sara.cookie,{instructions:'Reglas ajenas'}),403);
expect(await call('pras-policy',admin,{instructions:'Para obtener el Pras entrega una nota del tema estudiado.'}));
assert.match((await info()).policy.instructions,/tema estudiado/);
assert.equal(expect(await call('pras-policy',daniel.cookie)).mode,'submission');
expect(await change('submit',daniel.cookie,{note:'x'}));assert.equal(expect(await call('sikum/content?period='+period.id,daniel.cookie)).note,'x');
console.log('PASS '+checks+' Pras HTTP checks plus content, privacy, file types, revision, approval-only bonus, immutable closure and report assertions.');
if(process.argv.includes('--browser')){
 expect(await call('network',admin,{name:'Red de prueba'}));db.prepare("UPDATE staff SET entry='00:00' WHERE id=?").run(sara.id);
 const {createRequire}=await import('node:module'),require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'../ui-tools/node_modules/playwright-core'),portable=require(process.env.PORTABLE_CHROMIUM_MODULE||'../ui-tools/node_modules/@sparticuz/chromium');
 const browser=await chromium.launch({executablePath:await portable.executablePath(),args:portable.args}),errors=[];
 for(const width of [360,390,768,1280]){
  const context=await browser.newContext({viewport:{width,height:900}});await context.addCookies([{name:'__Host-puntual',value:admin.split('=')[1],url:origin,secure:true,httpOnly:true,sameSite:'Strict'}]);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route(origin+'/**',async route=>{const request=route.request(),headers=await request.allHeaders();const resp=await worker.fetch(new Request(request.url(),{method:request.method(),headers:{...headers,origin,cookie:admin,'CF-Connecting-IP':'192.0.2.5'},body:['GET','HEAD'].includes(request.method())?undefined:request.postDataBuffer()}),env);await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:Buffer.from(await resp.arrayBuffer())})});
  await page.goto(origin);await page.waitForSelector('[data-tab=sikum]');await page.locator('[data-tab=sikum]').click();await page.waitForSelector('.sikum-person');assert.equal(await page.locator('.sikum-person').count(),2);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Pras horizontal overflow '+width);
  if(width===390)await page.screenshot({path:'tmp/sikum-admin-mobile.png',fullPage:true});
  await page.locator('[data-sikum-filter="Sin entregar"]').click();assert.equal(await page.locator('.sikum-person:visible').count(),1);
  await page.locator('[data-tab=payments]').click();await page.waitForSelector('[data-sikum-amount-form]');assert.equal(await page.locator('[data-sikum-amount-form]').count(),2);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'payment horizontal overflow '+width);
  if(width===390){await page.locator('[data-tab=staff]').click();await page.waitForSelector('#configSection');await page.locator('#configSection').click();await page.locator('[data-config-go=pras-rules]').click();await page.waitForSelector('#prasRulesForm');assert.equal(await page.locator('[name=reminder_time]').inputValue(),'12:00');await page.locator('[name=reminder_time]').fill('12:30');await page.locator('#prasRulesForm button').click();await page.waitForSelector('#feedbackDialog[open]');assert.equal(JSON.parse(db.prepare("SELECT value FROM settings WHERE key LIKE 'pras-policy:%' ORDER BY key DESC LIMIT 1").get().value).reminder_time,'12:30');}

 }
 const context=await browser.newContext({viewport:{width:390,height:844}});await context.addCookies([{name:'__Host-puntual',value:sara.cookie.split('=')[1],url:origin,secure:true,httpOnly:true,sameSite:'Strict'}]);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.route(origin+'/**',async route=>{const request=route.request(),resp=await worker.fetch(new Request(request.url(),{method:request.method(),headers:{...await request.allHeaders(),origin,cookie:sara.cookie,'CF-Connecting-IP':'192.0.2.5'},body:request.method()==='GET'?undefined:request.postDataBuffer()}),env);await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:Buffer.from(await resp.arrayBuffer())})});
 await page.goto(origin+'/?pras=1');try{await page.waitForSelector('[data-employee-section=sikum]',{timeout:7000})}catch(error){console.log('EMPLOYEE UI',await page.locator('body').innerText(),errors);throw error};await page.locator('[data-employee-section=sikum]').click();await page.waitForSelector('#sikumForm');await page.locator('[data-sikum-mode=note]').click();await page.locator('[name=note]').fill('Pras real de prueba escrito desde el formulario.');await page.locator('#sikumForm button[type=submit]').click();try{await page.waitForSelector('[data-sikum-note]',{timeout:7000})}catch(error){console.log('SUBMIT UI',await page.locator('body').innerText(),errors);throw error};await page.locator('#feedbackDialog .dialog-close').click();await page.locator('[data-sikum-note]').click();await page.waitForSelector('.sikum-note-dialog[open]');assert.match(await page.locator('.sikum-note-content').textContent(),/formulario/);await page.locator('.sikum-note-dialog .dialog-close').click();
 await page.locator('[data-employee-section=arrival]').click();await page.locator('#checkin button').click();await page.waitForSelector('#requiredLateReasonDialog[open]');
 await page.locator('#requiredLateReasonForm textarea').fill('  ');await page.locator('#requiredLateReasonForm button').click();assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id=?').get(sara.id).n,0);
 await page.locator('#requiredLateReasonDialog .dialog-close').click();await page.waitForSelector('#requiredLateReasonDialog',{state:'detached'});assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id=?').get(sara.id).n,0);
 await page.locator('#checkin button').click();await page.waitForSelector('#requiredLateReasonDialog[open]');await page.locator('#requiredLateReasonForm textarea').fill('x');await page.locator('#requiredLateReasonForm button').click();await page.waitForSelector('#feedbackDialog[open]');assert.equal(db.prepare('SELECT reason FROM incidents WHERE user_id=? AND day=?').get(sara.id,day).reason,'x');assert.equal(db.prepare('SELECT status FROM attendance WHERE user_id=? AND day=?').get(sara.id,day).status,'Retardo');
 await page.locator('#feedbackDialog .dialog-close').click();await page.locator('#changePassword').click();await page.waitForSelector('[data-notification-pref=pras]');assert.equal(await page.locator('[data-notification-pref=pras]').isChecked(),true);await page.locator('[data-notification-pref=pras]').uncheck();await page.waitForFunction(()=>document.querySelector('.preference-status')?.textContent==='Guardado.');assert.equal(JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get('notification-prefs:'+sara.id).value).pras,false);
 await page.screenshot({path:'tmp/sikum-employee-mobile.png',fullPage:true});
 await page.goto(origin+'/?pras=1&period='+past.id);await page.waitForSelector('#sikumPeriod');assert.equal(await page.locator('#sikumPeriod').inputValue(),past.id);assert.equal(await page.locator('#sikumForm').count(),0);assert.match(await page.locator('.sikum-shell .period-badge').textContent(),/cerrado/);
 assert.deepEqual(errors,[]);console.log('PASS Pras browser: four admin widths, filtering, payment fields, employee notes, mandatory late reason, cancellation without record, blank rejected and one-character reason saved.');await browser.close();
}
