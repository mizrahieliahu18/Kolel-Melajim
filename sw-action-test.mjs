import vm from 'node:vm';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const handlers={},shown=[],opened=[],posted=[];let requests=[],account={user:{id:'person'},today:'2026-12-17'},result={day:'2026-12-17',at:'09:00:00',status:'Puntual',proof:'Conexión autorizada'},httpStatus=200;
const self={location:{origin:'https://test.example'},addEventListener:(type,fn)=>handlers[type]=fn,registration:{showNotification:async(title,data)=>shown.push({title,...data})}};
const context={crypto:globalThis.crypto,Date,AbortSignal,self,clients:{matchAll:async()=>[],openWindow:async url=>{opened.push(url);return null}},Notification:{maxActions:2},URL,fetch:async(url,options)=>{requests.push({url,options});if(url==='/api/me')return Response.json(account);if(url==='/api/checkin'){posted.push(options);return Response.json(result,{status:httpStatus})}throw Error(url)}};
vm.runInNewContext(readFileSync('public/sw.js','utf8'),context);
async function event(type,data){let promise;handlers[type]({...data,waitUntil:p=>promise=p});await promise}
const payload={id:'arrival:person:2026-12-17',user:'person',day:'2026-12-17',title:'Recuerda registrar tu llegada',body:'Horario 09:00',category:'reminders',tapToCheckin:true};
await event('push',{data:{json:()=>payload}});assert.equal(shown.at(-1).actions[0].action,'checkin');
const clickData=shown.at(-1).data;const click=()=>event('notificationclick',{action:'checkin',notification:{data:clickData,close(){}}});
await click();assert.equal(posted.length,1);assert.equal(posted[0].method,'POST');assert.equal(posted[0].body,'{}');assert.equal(shown.at(-1).title,'Llegada registrada');assert.equal(opened.length,0);
result={location_required:true,token:'test'};await click();assert.match(opened.at(-1),/^\/\?registro=1&registro_aviso=/);assert.equal(posted.length,2);
result={reason_required:true,day:account.today};httpStatus=428;await click();assert.match(opened.at(-1),/^\/\?registro=1&registro_aviso=/);posted.pop();
account={...account,user:{id:'other'}};await click();assert.equal(posted.length,2);
account={user:{id:'person'},today:'2026-12-18'};await click();assert.equal(posted.length,2);
account={user:{id:'person'},today:'2026-12-17'};result={error:'Fuera del perímetro'};httpStatus=403;await click();assert.equal(shown.at(-1).title,'No se registró la llegada');
result={at:'09:30:00',status:'Retardo'};httpStatus=200;await click();assert.match(shown.at(-1).body,/motivo/);assert.equal(opened.at(-1),'/?registro=1&demora=1');
console.log('Registro desde notificación comprobado: acción explícita, servidor, misma cuenta/día, ubicación obligatoria y motivo al llegar tarde.');

const receipts=[];context.clients.matchAll=async()=>[{url:'https://test.example/',postMessage:message=>receipts.push(message)}];const oldFetch=context.fetch;context.fetch=async()=>{throw Error('Sin conexión de consulta')};const before=requests.length;await event('push',{data:{json:()=>({test:true,id:'probe'})}});assert.equal(shown.at(-1).title,'Prueba de notificaciones');assert.equal(receipts.at(-1).id,'probe');assert.equal(requests.length,before);await event('push',{data:{json:()=>payload}});assert.equal(shown.at(-1).title,'Tienes un aviso nuevo');assert.equal(shown.at(-1).data.tapToCheckin,false);context.fetch=oldFetch;

context.clients.matchAll=async()=>[];
// A body tap (iPhone) opens a single-use foreground handoff; it never posts attendance in the worker.
const beforeTap=posted.length;await event('notificationclick',{action:'',notification:{data:clickData,close(){}}});assert.equal(posted.length,beforeTap);
const handoff=new URL(opened.at(-1),'https://test.example'),ticket=handoff.searchParams.get('registro_aviso');assert.ok(ticket);
const intentResponses=[];handlers.message({data:{type:'CLAIM_CHECKIN_INTENT',ticket},source:{url:'https://foreign.example/',postMessage:value=>intentResponses.push(value)}});assert.equal(intentResponses.length,0);
handlers.message({data:{type:'CLAIM_CHECKIN_INTENT',ticket},source:{url:'https://test.example/?registro=1',postMessage:value=>intentResponses.push(value)}});assert.equal(intentResponses.at(-1).type,'NOTIFICATION_CHECKIN_INTENT');assert.equal(intentResponses.at(-1).intent.user,'person');assert.equal(intentResponses.at(-1).intent.day,'2026-12-17');
handlers.message({data:{type:'CLAIM_CHECKIN_INTENT',ticket},source:{url:'https://test.example/',postMessage:value=>intentResponses.push(value)}});assert.equal(intentResponses.at(-1).type,'CHECKIN_INTENT_UNAVAILABLE');
// Notifications that do not explicitly say tapping registers must remain read-only.
await event('notificationclick',{action:'',notification:{data:{...clickData,tapToCheckin:false},close(){}}});assert.equal(opened.at(-1),'/?registro=1');assert.equal(posted.length,beforeTap);
await event('notificationclick',{action:'',notification:{data:{...clickData,category:'general',tapToCheckin:true},close(){}}});assert.equal(opened.at(-1),'/?avisos=1');assert.equal(posted.length,beforeTap);
console.log('Entrega al abrir: intención explícita, un solo uso, origen propio, toque del aviso sin POST de fondo y avisos generales de solo lectura.');

await event('push',{data:{json:()=>({...payload,category:'pras',tapToCheckin:false,title:'Ya puedes subir tu Pras'})}});assert.equal(shown.at(-1).data.url,'/?pras=1');assert.equal(shown.at(-1).actions.length,0);await event('notificationclick',{action:'',notification:{data:shown.at(-1).data,close(){}}});assert.equal(opened.at(-1),'/?pras=1');assert.equal(posted.length,beforeTap);console.log('Pras abre su sección sin registrar asistencia.');

const prasMessages=[];context.clients.matchAll=async()=>[{url:'https://test.example/',focus:async()=>{},postMessage:message=>prasMessages.push(message)}];await event('notificationclick',{action:'',notification:{data:{category:'pras'},close(){}}});assert.equal(prasMessages.at(-1).type,'OPEN_PRAS');assert.equal(posted.length,beforeTap);

await event('push',{data:{json:()=>({...payload,category:'pras',period:'H5787-10',tapToCheckin:false})}});assert.equal(shown.at(-1).data.url,'/?pras=1&period=H5787-10');await event('notificationclick',{action:'',notification:{data:shown.at(-1).data,close(){}}});assert.equal(prasMessages.at(-1).period,'H5787-10');
