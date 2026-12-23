// Seder assignments reuse signed attendance, salary and closure logic with a
// separate profile ID. Credentials always belong to the original account.
import {validCivil,civil} from './hebrew.mjs';
import {activePeriod,nextPeriod,currentInstitution} from './institution.mjs';
import {defaultPrasPolicy,validatePrasPolicy} from './pras-policy.mjs';
const q=(e,s,...p)=>e.DB.prepare(s).bind(...p),one=(e,s,...p)=>q(e,s,...p).first(),all=async(e,s,...p)=>(await q(e,s,...p).all()).results;
const id=()=>crypto.randomUUID().replaceAll('-','');
const linkKey=profile=>'seder-link:'+profile;
const groupKey=group=>'seder-group:'+group;
const parse=row=>row?JSON.parse(row.value):null;
export const sederLink=async(e,profile)=>parse(await one(e,'SELECT value FROM settings WHERE key=?',linkKey(profile)));
export async function sederDirectory(e){
 const rows=await all(e,"SELECT key,value FROM settings WHERE key>='seder-group:' AND key<'seder-link;'");
 return {groups:rows.filter(x=>x.key.startsWith('seder-group:')).map(x=>JSON.parse(x.value)),links:rows.filter(x=>x.key.startsWith('seder-link:')).map(x=>JSON.parse(x.value))};
}
export async function availableSeders(e,account,today=''){
 const d=await sederDirectory(e),mine=[account.id,...d.links.filter(l=>l.account===account.id).map(l=>l.profile)],profiles=await all(e,"SELECT id,name,entry,active,(SELECT at FROM attendance WHERE user_id=staff.id AND day=?) arrived FROM staff WHERE active=1 AND id IN (SELECT value FROM json_each(?))",today,JSON.stringify(mine));
 return profiles.filter(p=>p.id===account.id||d.links.some(l=>l.profile===p.id&&l.account===account.id)).map(p=>{
 const l=d.links.find(l=>l.profile===p.id),g=d.groups.find(g=>g.id===l?.group);
 return {id:p.id,name:g?.name||'Horario principal',entry:p.entry,arrived:p.arrived?.slice(0,5)||'',group:g?.id||''};
 });
}
export async function scopedSeder(e,account,profile){
 if(!profile||profile===account.id)return account;
 if(account.role!=='employee'||!(/^[a-f0-9]{32}$/.test(profile)))return null;
 const link=await sederLink(e,profile);if(!link||link.account!==account.id)return null;
 const target=await one(e,"SELECT staff.*,(SELECT value FROM settings WHERE key='staff-profile:'||staff.id) AS profile_history FROM staff WHERE id=? AND active=1 AND role='employee' AND username LIKE '~seder-%'",profile);
 return target?{...target,account_id:account.id}:null;
}
export async function sederAPI(r,e,a,b,{json,fail,today}){
 if(a.role!=='admin')return fail('Solo el administrador puede configurar Sedarim.',403);
 const {groups,links}=await sederDirectory(e);
 if(r.method==='GET')return json({groups,links,accounts:await all(e,"SELECT id,name,entry FROM staff WHERE active=1 AND role='employee' AND username NOT LIKE '~seder-%' ORDER BY name"),profiles:await all(e,"SELECT id,name,entry,grace,weekdays FROM staff WHERE active=1 AND role='employee' ORDER BY name")});
 const stamp=(action,target,detail)=>q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',id(),a.id,new Date().toISOString(),action,target,JSON.stringify(detail));
 if(b.action==='create'||b.action==='update'){
  const old=b.action==='update'?groups.find(g=>g.id===b.group):null;if(b.action==='update'&&!old)return fail('Ese Seder ya no existe. Actualiza la lista.',404);
  const name=String(b.name||'').trim(),entry=String(b.entry||''),grace=Number(b.grace),weekdays=String(b.weekdays||''),amount=Number(b.amount_cents);
  if(!name||name.length>60||groups.some(g=>g.id!==old?.id&&!g.archived&&g.name.toLowerCase()===name.toLowerCase())||!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry)||!Number.isInteger(grace)||grace<0||grace>120||!/^([0-6])(,[0-6])*$/.test(weekdays)||(currentInstitution().holidays!=='none'&&weekdays.split(',').includes('6'))||!Number.isSafeInteger(amount)||amount<0||amount>100000000)return fail('Revisa nombre único, horario, días y monto.');
  const next=nextPeriod(activePeriod(today)),previousPras=old?prasFor(old,next.start):defaultPrasPolicy;let pras;try{pras=validatePrasPolicy(b.pras||{},previousPras)}catch(err){return fail(err.message)}
  const days=[...new Set(weekdays.split(','))].sort().join(',');
  if(!old){const group={id:id(),name,entry,grace,weekdays:days,amount_cents:amount,pras,created:today};await q(e,'INSERT INTO settings VALUES(?,?)',groupKey(group.id),JSON.stringify(group)).run();return json({ok:true,group})}
  // Hours change from tomorrow; pay and Pras from next month, so days already worked keep their rules.
  const group={...old,name,entry,grace,weekdays:days,amount_cents:amount},stm=[];
  if(JSON.stringify(pras)!==JSON.stringify(previousPras))group.pras_versions=[{from:next.start,pras},...(old.pras_versions||[]).filter(v=>v.from<next.start)];
  stm.push(q(e,'UPDATE settings SET value=? WHERE key=?',JSON.stringify(group),groupKey(group.id)),stamp('Editar Seder',group.id,{name,entry,grace,weekdays:days,amount}));
  const members=(await all(e,"SELECT s.*,(SELECT value FROM settings WHERE key='staff-profile:'||s.id) history,(SELECT name FROM staff WHERE id=json_extract(k.value,'$.account')) account_name FROM settings k JOIN staff s ON s.id=json_extract(k.value,'$.profile') WHERE k.key>='seder-link:' AND k.key<'seder-link;' AND json_extract(k.value,'$.group')=? AND s.active=1 AND s.username LIKE '~seder-%'",group.id));
  if(members.length){
   const tomorrow=civil(Math.floor(Date.parse(today+'T12:00:00Z')/86400000)+1);
   if(name!==old.name)stm.push(q(e,"UPDATE staff SET name=(SELECT json_extract(value,'$[1]') FROM json_each(?) WHERE json_extract(value,'$[0]')=staff.id) WHERE id IN (SELECT json_extract(value,'$[0]') FROM json_each(?))",...Array(2).fill(JSON.stringify(members.map(m=>[m.id,m.account_name+' · '+name])))));
   if(entry!==old.entry||grace!==old.grace||days!==old.weekdays){
    const histories=members.map(m=>['staff-profile:'+m.id,JSON.stringify([{effective_day:tomorrow,entry,grace,weekdays:days},...(m.history?JSON.parse(m.history):[{effective_day:'0001-01-01',entry:m.entry,grace:m.grace,weekdays:m.weekdays}]).filter(v=>v.effective_day<tomorrow)])]);
    stm.push(q(e,"INSERT INTO settings SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?) WHERE true ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(histories)),q(e,'UPDATE staff SET entry=?,grace=?,weekdays=? WHERE id IN (SELECT value FROM json_each(?))',entry,grace,days,JSON.stringify(members.map(m=>m.id))));
   }
   if(amount!==old.amount_cents&&currentInstitution().modules.payments)stm.push(q(e,'INSERT INTO pay_rates SELECT value,?,? FROM json_each(?) WHERE true ON CONFLICT(user_id,effective_day) DO UPDATE SET amount_cents=excluded.amount_cents',next.start,amount,JSON.stringify(members.map(m=>m.id))));
  }
  await e.DB.batch(stm);return json({ok:true,group,members:members.length,paymentFrom:next.label});
 }
 const active=new Set((await all(e,"SELECT id FROM staff WHERE active=1 AND role='employee'")).map(x=>x.id));
 if(b.action==='archive'){
  const group=groups.find(g=>g.id===b.group);if(!group)return fail('Ese Seder ya no existe. Actualiza la lista.',404);
  if(links.some(l=>l.group===group.id&&active.has(l.profile)))return fail('Termina primero las asignaciones de este Seder.',409);
  await e.DB.batch([q(e,'UPDATE settings SET value=? WHERE key=?',JSON.stringify({...group,archived:true}),groupKey(group.id)),stamp('Retirar Seder',group.id,{name:group.name})]);return json({ok:true});
 }
 if(b.action==='end'){
  const link=links.find(l=>l.profile===b.profile&&active.has(l.profile));if(!link)return fail('Esa asignación ya terminó. Actualiza la lista.',404);
  // A primary link only groups the person's own hours and pay, so ending it never touches their account.
  await e.DB.batch([...(link.profile===link.account?[q(e,'DELETE FROM settings WHERE key=?',linkKey(link.profile))]:[q(e,'UPDATE staff SET active=0 WHERE id=?',link.profile),q(e,'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING','staff-end:'+link.profile,today)]),stamp('Terminar asignación de Seder',link.profile,link)]);return json({ok:true});
 }
 if(b.action==='assign'){
  const group=groups.find(g=>g.id===b.group&&!g.archived),account=await one(e,"SELECT * FROM staff WHERE id=? AND role='employee' AND active=1 AND username NOT LIKE '~seder-%'",String(b.account||''));
  if(!group||!account)return fail('Selecciona un Seder y un empleado activos.',404);
  if(links.some(l=>l.account===account.id&&l.group===group.id&&active.has(l.profile)))return fail('Este empleado ya pertenece a ese Seder.',409);
  const start=String(b.start||today);
  if(!validCivil(start)||start<today||Date.parse(start)-Date.parse(today)>366*86400000)return fail('El inicio debe ser desde hoy y hasta un año.');
  const primary=b.primary===true;
  if(primary&&links.some(l=>l.profile===account.id))return fail('El horario principal ya pertenece a un Seder.',409);
  // Primary classification preserves existing hours, pay rates, and prior Pras policy.
  // Secondary assignment starts a genuinely distinct attendance/pay history, also when someone returns.
  const profile=primary?account.id:id(),link={profile,account:account.id,group:group.id,start:primary?today:start,primary};
  const guard="NOT EXISTS(SELECT 1 FROM settings k JOIN staff s ON s.id=json_extract(k.value,'$.profile') WHERE k.key>='seder-link:' AND k.key<'seder-link;' AND s.active=1 AND s.id<>? AND json_extract(k.value,'$.account')=? AND json_extract(k.value,'$.group')=?)";
  const stm=[];
  if(!primary){
   const label=account.name+' · '+group.name;
   stm.push(q(e,"INSERT INTO staff(id,username,name,role,password,entry,weekdays,grace,start_day,tracking_start) SELECT ?,?,?,'employee',?,?,?,?,?,? WHERE "+guard,profile,'~seder-'+profile,label,'not-a-login',group.entry,group.weekdays,group.grace,start,start,profile,account.id,group.id));
   if(currentInstitution().modules.payments)stm.push(q(e,'INSERT INTO pay_rates SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM staff WHERE id=?)',profile,activePeriod(start).start,group.amount_cents,profile));
  }
  stm.push(q(e,'INSERT INTO settings SELECT ?,? WHERE '+guard+' AND EXISTS(SELECT 1 FROM staff WHERE id=?)',linkKey(profile),JSON.stringify(link),profile,account.id,group.id,profile));
  try{await e.DB.batch(stm)}catch{return fail('No se pudo asignar. Actualiza la lista antes de volver a intentar.',409)}
  const saved=await sederLink(e,profile);if(!saved||saved.group!==group.id)return fail('La asignación ya existe.',409);
  return json({ok:true,profile});
 }
 return fail('Acción no válida.');
}
export const prasFor=(group,start)=>(group.pras_versions||[]).find(v=>v.from<=start)?.pras||group.pras;
export function sederPras(directory,profile,base,periodStart){
 const link=directory.links.find(x=>x.profile===profile);if(!link||link.primary&&link.start>periodStart)return base;
 const group=directory.groups.find(x=>x.id===link.group);return group?prasFor(group,periodStart)||base:base;
}
export function sederGroup(directory,profile,periodStart){const link=directory.links.find(x=>x.profile===profile);return link&&!(periodStart&&link.primary&&link.start>periodStart)?link.group:''}
