import {ensureNotifications,ensurePersonalReminders,deliverPersonalReminders,notificationDefaults} from './notifications.mjs';
import {sederDirectory} from './seders.mjs';
import {institutionDay,activePeriod,anyPeriod,remainingBudget} from './institution.mjs';
const ready=new WeakMap(),q=(e,s,...a)=>e.DB.prepare(s).bind(...a),one=(e,s,...a)=>q(e,s,...a).first(),rows=async(e,s,...a)=>(await q(e,s,...a).all()).results;
export async function ensureCustomNotices(e){if(!ready.has(e.DB)){const p=e.DB.batch([e.DB.prepare('CREATE TABLE IF NOT EXISTS custom_notice_rules(id TEXT PRIMARY KEY,version INTEGER NOT NULL,active INTEGER NOT NULL,definition TEXT NOT NULL,created_by TEXT NOT NULL,updated_at TEXT NOT NULL)')]);ready.set(e.DB,p);p.catch(()=>ready.delete(e.DB))}await ready.get(e.DB)}
const dateValid=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
export function validateCustomNotice(b,today){
 const title=typeof b.title==='string'?b.title.trim():'',body=typeof b.body==='string'?b.body.trim():'';
 if(!title||title.length>80||!body||body.length>800)throw Error('Escribe título (80 caracteres) y mensaje (800 caracteres).');
 if(!['all','selected','admins'].includes(b.audience)||!['inbox','push','both'].includes(b.channel)||!['once','daily','weekly','monthly','period_end','work_start','deadline'].includes(b.repeat))throw Error('Revisa destinatarios, canal y repetición.');
 const start=b.start||today,end=b.end||'';if(!dateValid(start)||end&&(!dateValid(end)||end<start))throw Error('Revisa la vigencia del aviso.');
 const time=String(b.time||'09:00');if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Revisa la hora.');
 const weekdays=Array.isArray(b.weekdays)?b.weekdays.map(Number):[1,2,3,4,5],monthday=Number(b.monthday||1),offset=Number(b.offset||0);
 if(weekdays.some(x=>!Number.isInteger(x)||x<0||x>6)||!weekdays.length||!Number.isInteger(monthday)||monthday<1||monthday>31||!Number.isInteger(offset)||offset< -7||offset>0)throw Error('Revisa días y anticipación.');
 const targets=Array.isArray(b.targets)?[...new Set(b.targets)]:[];if(targets.length>50||targets.some(x=>typeof x!=='string'||x.length>100)||b.audience==='selected'&&!targets.length)throw Error('Selecciona destinatarios válidos.');
 const tokens=[...body.matchAll(/\{([^}]+)\}/g),...title.matchAll(/\{([^}]+)\}/g)].map(x=>x[1]);if(tokens.some(x=>!['nombre','institucion','fecha','mes','hora_entrada','fecha_limite'].includes(x)))throw Error('Usa únicamente las variables disponibles.');
 return {title,body,audience:b.audience,channel:b.channel,repeat:b.repeat,start,end,time,weekdays,monthday,offset,targets};
}
export async function customNoticeAPI(r,e,a,b,{json,fail}){
 if(a.role!=='admin')return fail('Solo administradores',403);await ensureCustomNotices(e);
 if(r.method==='GET')return json({rules:(await rows(e,'SELECT * FROM custom_notice_rules ORDER BY updated_at DESC')).map(x=>({id:x.id,version:x.version,active:!!x.active,...JSON.parse(x.definition)}))});
 const today=institutionDay().day,id=b.id||crypto.randomUUID(),previous=b.id?await one(e,'SELECT * FROM custom_notice_rules WHERE id=?',b.id):null;
 if(b.id&&!previous)return fail('Aviso no disponible',404);if(previous&&b.version!==previous.version)return fail('El aviso cambió. Actualiza antes de editar.',409);
 if(b.remove===true){await q(e,'UPDATE custom_notice_rules SET active=0,version=version+1,updated_at=? WHERE id=? AND version=?',new Date().toISOString(),id,b.version).run();return json({ok:true})}
 let definition;try{definition=validateCustomNotice(b,today)}catch(error){return fail(error.message)}
 if(definition.audience==='selected')if((await one(e,"SELECT COUNT(*) n FROM staff WHERE active=1 AND id IN (SELECT value FROM json_each(?))",JSON.stringify(definition.targets))).n!==definition.targets.length)return fail('Uno de los destinatarios ya no está activo.');
 const at=new Date().toISOString();const changed=await one(e,'INSERT INTO custom_notice_rules VALUES(?,1,1,?,?,?) ON CONFLICT(id) DO UPDATE SET definition=excluded.definition,version=version+1,active=1,updated_at=excluded.updated_at WHERE version=? RETURNING id',id,JSON.stringify(definition),a.id,at,previous?.version||0);if(!changed)return fail('El aviso cambió. Actualiza antes de guardar.',409);
 await q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),a.id,at,'Programar aviso',id,definition.title).run();return json({ok:true,id});
}
export function customNoticeDue(rule,now,period,schedule){const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5)),current=minute(now.time);if(now.day<rule.start||rule.end&&now.day>rule.end)return false;
 let time=minute(rule.time),day=true;const wd=new Date(now.day+'T12:00:00Z').getUTCDay();
 if(rule.repeat==='once')day=now.day===rule.start;
 if(rule.repeat==='weekly')day=rule.weekdays.includes(wd);
 if(rule.repeat==='monthly')day=Number(now.day.slice(-2))===Math.min(rule.monthday,new Date(Number(now.day.slice(0,4)),Number(now.day.slice(5,7)),0).getDate());
 if(rule.repeat==='period_end')day=Date.parse(now.day+'T12:00:00Z')===Date.parse(period.end+'T12:00:00Z')+rule.offset*86400000;
 if(['work_start','deadline'].includes(rule.repeat)){if(!schedule)return false;time=minute(schedule.entry)+(rule.repeat==='deadline'?schedule.grace-1:0);day=schedule.workday&&!schedule.registered;}
 return day&&current>=time&&(!['work_start','deadline'].includes(rule.repeat)||current-time<3);
}
export async function runCustomNotices(e,{scheduleFor=()=>null,limit=40}={}){if(remainingBudget()<14)return;await ensureCustomNotices(e);const rules=await rows(e,'SELECT * FROM custom_notice_rules WHERE active=1');if(!rules.length)return;
 const now=institutionDay(),period=activePeriod(now.day),brand=await one(e,"SELECT value FROM settings WHERE key='branding'"),name=brand?JSON.parse(brand.value).name:'Institución';await ensureNotifications(e);await ensurePersonalReminders(e);
 const staff=await rows(e,"SELECT id,username,name,role,entry,grace,weekdays,start_day,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) profile_history,(SELECT value FROM settings WHERE key='notification-prefs:'||staff.id) prefs FROM staff WHERE active=1"),byId=new Map(staff.map(x=>[x.id,x])),owners=new Map((await sederDirectory(e)).links.filter(l=>l.profile!==l.account).map(l=>[l.profile,l.account]));
 const due=[];
 for(const stored of rules){const rule=JSON.parse(stored.definition),personal=['work_start','deadline'].includes(rule.repeat),needsSchedule=personal||/\{(?:hora_entrada|fecha_limite)\}/.test(rule.title+rule.body);
  if(!personal&&!customNoticeDue(rule,now,period,null))continue;
  for(const user of staff){if(rule.audience==='admins'?user.role!=='admin':rule.audience==='all'?user.role!=='employee':!rule.targets.includes(user.id))continue;
   // Additional Sedarim only matter for messages tied to their own schedule.
   if(owners.has(user.id)&&!personal&&rule.audience==='all')continue;
   const schedule=needsSchedule?await scheduleFor(user,now.day):null;if(!customNoticeDue(rule,now,period,schedule))continue;
   const minutes=schedule?Number(schedule.entry.slice(0,2))*60+Number(schedule.entry.slice(3,5))+schedule.grace:0,vars={nombre:byId.get(owners.get(user.id))?.name||user.name,institucion:name,fecha:now.day,mes:period.label,hora_entrada:schedule?.entry||user.entry,fecha_limite:schedule?String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'):''},text=s=>s.replace(/\{([^}]+)\}/g,(_,key)=>vars[key]||'');
   due.push({id:'custom:'+stored.id+':'+stored.version+':'+user.id+':'+now.day,user:owners.get(user.id)||user.id,channel:rule.channel,title:text(rule.title),body:text(rule.body),by:stored.created_by});
 }}
 if(!due.length)return;
 const state=JSON.stringify(due.map(x=>x.id)),inbox=new Set((await rows(e,'SELECT id FROM notices WHERE id IN (SELECT value FROM json_each(?))',state)).map(x=>x.id)),sent=new Set((await rows(e,'SELECT id FROM reminder_dispatches WHERE id IN (SELECT value FROM json_each(?)) AND (delivered=1 OR attempts>=3 OR last_attempt>?)',state,Date.now()-60000)).map(x=>x.id));
 const fresh=due.filter(x=>x.channel!=='push'&&!inbox.has(x.id)).slice(0,limit);
 if(fresh.length){const data=JSON.stringify(fresh.map(x=>[x.id,x.title,x.body,x.by,x.user]));await e.DB.batch([q(e,"INSERT OR IGNORE INTO notices SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),?,json_extract(value,'$[3]') FROM json_each(?)",new Date().toISOString(),data),q(e,"INSERT OR IGNORE INTO notice_recipients(notice_id,user_id) SELECT json_extract(value,'$[0]'),json_extract(value,'$[4]') FROM json_each(?)",data)]);for(const x of fresh)inbox.add(x.id)}
 const push=due.filter(x=>x.channel!=='inbox'&&!sent.has(x.id)&&(x.channel==='push'||inbox.has(x.id)));if(!push.length)return;
 const subscriptions=await rows(e,'SELECT * FROM push_subscriptions');
 await deliverPersonalReminders(e,push.slice(0,limit).map(x=>({notice:{id:x.id,user:x.user,day:now.day,category:'custom',inbox:x.channel==='both',title:x.title,body:x.body},subscriptions:subscriptions.filter(s=>s.user_id===x.user),preferences:{...notificationDefaults,...(byId.get(x.user)?.prefs?JSON.parse(byId.get(x.user).prefs):{})}})));
}
