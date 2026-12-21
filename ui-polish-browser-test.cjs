// Optional UI check: install playwright-core and point CHROMIUM_PATH to Chromium.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const portable=process.env.PORTABLE_CHROMIUM_MODULE?require(process.env.PORTABLE_CHROMIUM_MODULE):null;
const fs=require('fs'),assert=require('node:assert/strict');
fs.mkdirSync('tmp/polish-evidence',{recursive:true});
const html=fs.readFileSync('public/index.html','utf8'),css=fs.readFileSync('public/style.css','utf8');
const js=fs.readFileSync('public/app.js','utf8').replace('\ninit();','\nwindow.uiTest={load,admin,employee,api,invalidateReads,openAccountSettings,askLateReason,login,setTab:value=>tab=value};init();').replace("if('serviceWorker' in navigator&&window.isSecureContext)","if(false)");
const period={id:'5787-10',label:'Tebet 5787',start:'2026-12-11',end:'2027-01-08',nextPayDate:'2027-01-09'};
const user={id:'demo',role:'employee',name:'Daniel Levy',username:'Daniel Levy',entry:'10:00',grace:20,start_day:'2026-12-01',weekdays:'0,1,2,3,4,5',active:1};
const rows=Array.from({length:12},(_,i)=>({day:`2026-12-${String(i+6).padStart(2,'0')}`,hebrew:`${i+1} de Tebet 5787`,entry:'10:00',at:i%3===0?'10:25:00':'09:59:00',status:i%3===0?'Retardo':i===2?'Sin registro':'Puntual',proof:'Red institucional'}));
const summary={percent:73,punctual:8,late:3,absent:1,unverified:0,unknown:0};
const payment={baseCents:1000000,netCents:966667,discountCents:33333,absences:1,pendingIncidents:0};
const state={user,today:'2026-12-17',todayHebrew:'7 de Tebet 5787',period,periods:[period],summary,rows,network:true,todayRecord:null,closedAt:null};
let role='employee',counts={},delay=0,reportVersion=0;
function data(path){switch(path.split('?')[0]){
 case 'branding':return {name:'Kolel Melajim',logo:'/brand-icon.svg'};
 case 'me':return {...state,user:{...user,role}};
 case 'notifications':return {notices:[],publicKey:null};
 case 'notification-preferences':return {preferences:{general:true,vacations:true,reminders:true,deadline:true,incidents:true}};
 case 'passkey/status':return {registered:true};
 case 'report':return {period,today:state.today,data:[{user,rows,summary,payment}],closedAt:null,canClose:false,version:reportVersion};
 case 'staff':return {staff:[user]};
 case 'pay-rate':return {period,next:period,rates:[{user_id:'demo',amount_cents:1000000,effective_day:period.start}]};
 case 'schedules':return {schedules:[{...user,weekday:1}],months:[period],years:[{...period,label:'5787'}]};
 case 'calendar-policy':return {period,next:period,policy:{divisor:30},nextPolicy:{divisor:30}};
 case 'paid-days':return {days:[{id:'paid',employee:'Todos',kind:'Vacaciones',start_day:'2026-12-23',end_day:'2026-12-24',repeat:'once'}]};
 case 'geofence':return {configured:true,radius:80};
 case 'network':return {networks:[{id:'net',name:'Oficina principal',current:true}],recognized:true};
 default:return {};
}}
(async()=>{const browser=await chromium.launch({executablePath:portable?await portable.executablePath():process.env.CHROMIUM_PATH,args:portable?portable.args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('https://fixture.test/**',async route=>{const url=new URL(route.request().url()),p=url.pathname;if(p.startsWith('/api/')){const key=p.slice(5)+url.search;counts[key]=(counts[key]||0)+1;if(delay&&p.endsWith('/report'))await new Promise(r=>setTimeout(r,delay));if(route.request().method()==='POST'){reportVersion++;return route.fulfill({json:{ok:true}})}return route.fulfill({json:data(key)})}if(p==='/')return route.fulfill({contentType:'text/html',body:html});if(p==='/app.js')return route.fulfill({contentType:'text/javascript',body:js});if(p==='/style.css')return route.fulfill({contentType:'text/css',body:css});if(p==='/brand-icon.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#193c36"/><text x="12" y="65" font-size="48" fill="#dbbc73">KM</text></svg>'});return route.fulfill({status:404,body:''})});
await page.goto('https://fixture.test/');await page.waitForSelector('.employee-shell');
async function check(label){await page.waitForTimeout(40);const issues=await page.evaluate(()=>{const issues=[];if(document.documentElement.scrollWidth>innerWidth+1)issues.push('page overflow '+document.documentElement.scrollWidth);for(const el of document.querySelectorAll('.head-inner button,.account-tabs button,.admin-nav button')){const r=el.getBoundingClientRect();if(r.width&& (r.left<0||r.right>innerWidth+1))issues.push('control overflow '+el.textContent)}const b=document.querySelector('.brand').getBoundingClientRect(),t=document.querySelector('#top').getBoundingClientRect();if(t.width&&b.right>t.left)issues.push('header collision');return issues});assert.deepEqual(issues,[],label);await page.screenshot({path:`tmp/polish-evidence/${label}.png`,fullPage:true});}
for(const width of [320,360,390,768,1280]){
 await page.setViewportSize({width,height:844});await page.evaluate(()=>uiTest.load());await check('employee-'+width);
 assert.equal(await page.locator('.employee-settings').count(),0);
 await page.locator('#changePassword').click();await page.waitForSelector('#biometricsTab');await check('settings-'+width);
 await page.locator('#biometricsTab').click();await page.waitForSelector('#biometricsForm');assert.equal(await page.locator('#biometricsOptions input').count(),1);assert.equal(await page.locator('#biometricsOptions input[name="password"]').count(),1);assert.equal(await page.locator('#biometricsOptions .recovery-link').count(),0);await check('biometrics-'+width);
 await page.locator('#passwordTab').click();await check('password-'+width);
 await page.evaluate(()=>uiTest.load());await page.locator('[data-employee-section=history]').click();await page.locator('[data-justify-late]').first().click();await page.waitForSelector('#lateReasonDialog[open]');await check('late-dialog-'+width);await page.locator('.dialog-close').click();await page.waitForSelector('#lateReasonDialog',{state:'detached'});
}
await page.setViewportSize({width:390,height:844});await page.evaluate(()=>uiTest.load());await page.locator('[data-employee-section=history]').click();await page.evaluate(()=>window.scrollTo(0,700));await page.waitForTimeout(50);const y=await page.evaluate(()=>scrollY);await page.locator('#changePassword').click();await page.waitForSelector('#notificationsTab');await page.waitForTimeout(80);await page.evaluate(()=>uiTest.invalidateReads());const backRequests=JSON.stringify(counts);await page.goBack();await page.waitForSelector('.employee-shell');await page.waitForTimeout(150);assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<3,'back preserves scroll');assert.equal(JSON.stringify(counts),backRequests,'native Back renders without API requests');await page.locator('#changePassword').click();await page.waitForSelector('#notificationsTab');await page.locator('#appBack').click();await page.waitForSelector('.employee-shell');
role='admin';await page.evaluate(()=>{uiTest.invalidateReads();return uiTest.load()});await page.waitForSelector('#staffSummary');
for(const width of [320,360,390,768,1280]){await page.setViewportSize({width,height:844});for(const tab of ['report','payments','pay','staff','schedule','calendar','network','brand','notices']){await page.evaluate(async tab=>{uiTest.setTab(tab);await uiTest.admin()},tab);await check('admin-'+tab+'-'+width)}}
// Each metric renders only its own matching category on demand.
await page.evaluate(()=>{uiTest.setTab('report');return uiTest.admin()});
assert.equal(await page.locator('.category-results table').count(),0);
for(const status of ['Puntual','Retardo','Sin registro','No verificado']){
 await page.locator('[data-category="'+status+'"]').click();
 const visible=page.locator('[data-category-panel]:visible');assert.equal(await visible.count(),1);assert.equal(await visible.getAttribute('data-category-panel'),status);
 const labels=await visible.locator('tbody .tag').allTextContents();assert.ok(labels.every(x=>x===status));assert.equal(labels.length,rows.filter(x=>x.status===status).length);
}
// Slow reads retain the current DOM until the destination is ready.
await page.evaluate(()=>{uiTest.setTab('staff');return uiTest.admin()});assert.equal(await page.locator('#staffForm').count(),1);await page.evaluate(()=>uiTest.invalidateReads());delay=350;await page.evaluate(()=>{uiTest.setTab('report');window.pending=uiTest.admin()});assert.equal(await page.locator('#staffForm').count(),1,'old view retained during slow navigation');await page.evaluate(()=>window.pending);delay=0;
// Cache coalesces navigation reads, and writes force a fresh server read.
await page.evaluate(()=>uiTest.invalidateReads());const before=counts['report?period=5787-10']||0;await page.evaluate(()=>Promise.all([uiTest.api('report?period=5787-10'),uiTest.api('report?period=5787-10')]));assert.equal(counts['report?period=5787-10'],before+1);await page.evaluate(()=>uiTest.api('report?period=5787-10'));assert.equal(counts['report?period=5787-10'],before+1);const vbefore=reportVersion;await page.evaluate(()=>uiTest.api('fixture-mutation',{}));assert.equal((await page.evaluate(()=>uiTest.api('report?period=5787-10'))).version,vbefore+1);assert.equal(counts['report?period=5787-10'],before+2);
assert.deepEqual(errors,[]);console.log('PASS: 70 responsive views, biometric separation, dialog close, back scroll, read coalescing, fresh reads after writes, no browser errors.');await browser.close();})().catch(e=>{console.error(e);process.exit(1)});
