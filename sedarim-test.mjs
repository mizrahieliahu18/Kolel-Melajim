import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import worker from './worker.mjs';import {base32,totp} from './mfa.mjs';import {validateInstitution,withInstitution,currentInstitution,activePeriod,institutionDay,themeCSS,contrast} from './institution.mjs';import {runCustomNotices,customNoticeDue} from './custom-notices.mjs';import {prasQualification} from './pras-policy.mjs';
const RealDate=Date;let clock=RealDate.parse('2026-12-21T16:00:00Z');globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[clock]))}static now(){return clock}};const freeze=iso=>clock=RealDate.parse(iso);let checks=0;const origin='https://institution.test';
function fixture(name,config){const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8').replace('weekday BETWEEN 0 AND 6',name==='Kolel Melajim'?'weekday BETWEEN 0 AND 5':'weekday BETWEEN 0 AND 6'));const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>/RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args)}:db.prepare(sql).run(...args)}),env={DB:{prepare:sql=>wrap(sql),batch:async statements=>{db.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());db.exec('COMMIT');return out}catch(error){db.exec('ROLLBACK');throw error}}},CODE_SECRET:name.padEnd(64,'!'),SETUP_SECRET:name.padEnd(64,'?'),GOOGLE_CLIENT_ID:'',ADMIN_TOTP_SECRET:base32(new TextEncoder().encode('12345678901234567890')),ASSETS:{fetch:async r=>{let path=new URL(r.url).pathname;if(path==='/')path='/index.html';try{return new Response(readFileSync('public'+path),{headers:{'content-type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.svg')?'image/svg+xml':'text/html'}})}catch{return new Response('',{status:404})}}}};db.prepare('INSERT INTO settings VALUES(?,?)').run('institution',JSON.stringify(validateInstitution(config)));db.prepare('INSERT INTO settings VALUES(?,?)').run('branding',JSON.stringify({name,logo:'/app-icon.svg'}));return {db,env}}
async function call(f,path,cookie='',data,status=200){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.5'},body:data===undefined?undefined:JSON.stringify(data)}),f.env),body=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());assert.equal(r.status,status,path+': '+JSON.stringify(body));checks++;return {r,body}}
const get=async(...args)=>(await call(...args)).body;
async function adminLogin(f){const x=await call(f,'login','',{username:'admin',password:'Platform password!',code:await totp(f.env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000))});return x.r.headers.get('set-cookie').split(';')[0]}
async function setup(f){await get(f,'bootstrap','',{secret:f.env.SETUP_SECRET,password:'Platform password!'});return adminLogin(f)}
async function employee(f,admin,username='daniel',weekdays='1,2,3,4,5'){await get(f,'staff',admin,{name:username,username,password:'Employee password!',entry:'09:00',grace:10,weekdays,start_day:'2026-12-21'});const x=await call(f,'login','',{username,password:'Employee password!'});return {cookie:x.r.headers.get('set-cookie').split(';')[0],id:f.db.prepare('SELECT id FROM staff WHERE username=?').get(username).id}}

const multi=fixture('Kolel Melajim',{calendar:'civil',holidays:'none'}),ma=await setup(multi),me=await employee(multi,ma,'mendel'),other=await employee(multi,ma,'other');
await get(multi,'network',ma,{name:'Kolel'});
const group=(await get(multi,'seders',ma,{action:'create',name:'Seder tarde',entry:'12:00',grace:10,weekdays:'1,2,3,4,5',amount_cents:300000,pras:{mode:'manual'}})).group;
const extra=(await get(multi,'seders',ma,{action:'assign',group:group.id,account:me.id,start:'2026-12-21'})).profile;
await get(multi,'seders',ma,{action:'assign',group:group.id,account:me.id,start:'2026-12-21'},409);
assert.equal((await get(multi,'me',me.cookie)).sedarim.length,2);
assert.equal((await get(multi,'me?seder='+extra,me.cookie)).user.id,extra);
await get(multi,'me?seder='+extra,other.cookie,undefined,403);
freeze('2026-12-21T15:00:00Z');await get(multi,'checkin',me.cookie,{});
freeze('2026-12-21T18:00:00Z');await get(multi,'checkin?seder='+extra,me.cookie,{});
assert.equal(multi.db.prepare('SELECT COUNT(*) n FROM attendance').get().n,2);
assert.equal((await get(multi,'me?seder='+extra,me.cookie)).todayRecord.status,'Puntual');
assert.equal((await get(multi,'sikum?period=2026-12&seder='+extra,me.cookie)).policy.mode,'manual');
console.log('PASS multi-Seder independent records, access isolation and Pras');
freeze('2026-12-21T16:00:00Z');
import portal from './portal/worker.mjs';
const spaces={uno:{id:'one',name:'Instituto Uno',url:'https://institucion-one.operator.workers.dev'},dos:{id:'two',name:'Instituto Dos',url:'https://institucion-two.operator.workers.dev'}};
const uno=fixture('Instituto Uno',{calendar:'civil',holidays:'none'}),dos=fixture('Instituto Dos',{calendar:'civil',holidays:'none'});
const adminUno=await setup(uno),adminDos=await setup(dos);
await employee(uno,adminUno,'daniel');await employee(dos,adminDos,'daniel');
const env={DB:{prepare:sql=>({bind:slug=>({first:async()=>spaces[slug]||null})})},SPACE_kolel_melajim:{fetch:r=>worker.fetch(r,multi.env)},SPACE_one:{fetch:r=>worker.fetch(r,uno.env)},SPACE_two:{fetch:r=>worker.fetch(r,dos.env)},ASSETS:{fetch:async r=>{const path=new URL(r.url).pathname;try{return new Response(readFileSync('portal/public'+path),{headers:{'content-type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':path.endsWith('.webmanifest')?'application/manifest+json':'text/html'}})}catch{return new Response('',{status:404})}}}};
const base='https://sedarim.test';
const getPortal=(path,data,cookie='',origin=base)=>portal.fetch(new Request(base+path,{method:data?'POST':'GET',headers:{origin,cookie,'content-type':'application/json','CF-Connecting-IP':'192.0.2.5'},body:data?JSON.stringify(data):undefined}),env);
const loginBody={username:'daniel',password:'Employee password!'};
const a=await getPortal('/i/uno/api/login',loginBody),b=await getPortal('/i/dos/api/login',loginBody);assert.equal(a.status,200,await a.clone().text());assert.equal(b.status,200,await b.clone().text());
const ca=a.headers.get('set-cookie'),cb=b.headers.get('set-cookie');assert.match(ca,/^__Secure-sedarim-uno=.+Path=\/i\/uno\//);assert.match(cb,/^__Secure-sedarim-dos=.+Path=\/i\/dos\//);
const both=ca.split(';')[0]+'; '+cb.split(';')[0],verify=async(slug)=>{const r=await getPortal('/i/'+slug+'/api/me',undefined,both);assert.equal(r.status,200,await r.clone().text());return r.json()};
assert.equal((await verify('uno')).institutionName,'Instituto Uno');assert.equal((await verify('dos')).institutionName,'Instituto Dos');
assert.equal((await getPortal('/i/dos/api/me',undefined,ca.split(';')[0])).status,401);
assert.equal((await getPortal('/i/uno/api/logout',{},both,'https://evil.test')).status,403);
const logout=await getPortal('/i/uno/api/logout',{},both);assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/^__Secure-sedarim-uno=;/);assert.equal((await verify('dos')).institutionName,'Instituto Dos');
const html=await getPortal('/i/dos/');assert.equal(html.status,200);const content=await html.text();assert.match(content,/href="\/sedarim.webmanifest"/);assert.match(content,/src="\/i\/dos\/app.js"/);
assert.equal((await getPortal('/i/dos')).headers.get('location'),'/i/dos/');assert.equal((await getPortal('/api/workspace?slug=dos')).status,200);assert.equal((await getPortal('/api/workspace?slug=missing')).status,404);
assert.equal((await getPortal('/app/')).status,200);assert.equal((await getPortal('/api/workspace?slug=kolel-melajim')).status,200);const km=await getPortal('/i/kolel-melajim/api/login',{username:'mendel',password:'Employee password!'});assert.equal(km.status,200);
{ // La app ya instalada del Kolel abre también las otras instituciones, con sesiones separadas.
 const host='https://kolel.test',homeEnv={...multi.env,PORTAL:{fetch:r=>portal.fetch(r,env)}},go=(path,data,cookie='')=>worker.fetch(new Request(host+path,{method:data?'POST':'GET',headers:{origin:host,cookie,'content-type':'application/json','CF-Connecting-IP':'192.0.2.5'},body:data?JSON.stringify(data):undefined}),homeEnv);
 assert.equal((await go('/app/')).status,200);assert.equal((await (await go('/api/branding')).json()).switcher,'kolel-melajim');assert.equal((await (await go('/api/workspace?slug=uno')).json()).url,'/i/uno/');
 const home=await go('/i/kolel-melajim/?registro=1');assert.equal(home.status,302);assert.equal(home.headers.get('location'),'/?registro=1');assert.equal((await go('/sedarim-sw.js')).status,404,'no reemplaza el servicio del Kolel');
 const own=(await go('/api/login',{username:'mendel',password:'Employee password!'})).headers.get('set-cookie').split(';')[0],other=await go('/i/uno/api/login',loginBody);assert.equal(other.status,200);const both=own+'; '+other.headers.get('set-cookie').split(';')[0];
 assert.equal((await (await go('/api/me',undefined,both)).json()).institutionName,'Kolel Melajim');assert.equal((await (await go('/i/uno/api/me',undefined,both)).json()).institutionName,'Instituto Uno');assert.equal((await go('/i/uno/api/me',undefined,own)).status,401);
}
console.log('PASS Sedarim: real institution APIs, independent sessions and logout, origin check, manifest and scoped assets, private lookup.');
if(process.argv.includes('--browser')){
 const {createRequire}=await import('node:module'),require=createRequire(import.meta.url),{chromium}=require('../ui-tools/node_modules/playwright-core'),portable=require('../ui-tools/node_modules/@sparticuz/chromium');const browser=await chromium.launch({executablePath:await portable.executablePath(),args:portable.args});
 try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('response',r=>{if(r.url().includes('/api/'))console.log(r.status(),r.url().split(base)[1])});
 await page.route(base+'/**',async route=>{const req=route.request(),r=await portal.fetch(new Request(req.url(),{method:req.method(),headers:{...await req.allHeaders(),origin:base,'CF-Connecting-IP':'192.0.2.5'},body:req.method()==='POST'?req.postDataBuffer():undefined}),env);await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())})});
 // Fresh login in both independent institutions, no real device or push.
 await page.goto(base+'/i/uno/');
 await page.locator('#loginForm [name=username]').fill('daniel');await page.locator('#loginForm [name=password]').fill('Employee password!');await page.locator('#loginForm button[type=submit], #loginForm button:not([type=button])').first().click();
 try{await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sedarim-spaces')||'[]').some(x=>x.slug==='uno'),undefined,{timeout:5000})}catch(e){console.log(await page.locator('body').innerText(),errors);throw e}
 await page.locator('.brand').click();await page.waitForURL('**/app/?elegir=1');
 await page.locator('#slug').fill('dos');await page.locator('#join button').click();await page.waitForURL('**/i/dos/');
 await page.locator('#loginForm [name=username]').fill('daniel');await page.locator('#loginForm [name=password]').fill('Employee password!');await page.locator('#loginForm button[type=submit], #loginForm button:not([type=button])').first().click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sedarim-spaces')||'[]').length===2);
 await page.locator('.brand').click();await page.waitForURL('**/app/?elegir=1');assert.equal(await page.locator('.space').count(),2);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:'tmp/sedarim-selector.png'});
 await page.locator('.space').filter({hasText:'Instituto Uno'}).click();await page.waitForURL('**/i/uno/');await page.waitForSelector('#logout');assert.equal(await page.locator('#brandName').innerText(),'Instituto Uno');assert.deepEqual(errors,[]);
 console.log('PASS browser: logins, switcher, two remembered institutions and return without reauthentication.');

 }finally{await browser.close()}
}
