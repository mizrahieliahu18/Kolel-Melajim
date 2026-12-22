// Seder assignments reuse signed attendance, salary and closure logic with a
// separate profile ID. Credentials always belong to the original account.
import {validCivil} from './hebrew.mjs';
import {activePeriod,currentInstitution} from './institution.mjs';
import {defaultPrasPolicy,validatePrasPolicy} from './pras-policy.mjs';
const q=(e,s,...p)=>e.DB.prepare(s).bind(...p),one=(e,s,...p)=>q(e,s,...p).first(),all=async(e,s,...p)=>(await q(e,s,...p).all()).results;
const id=()=>crypto.randomUUID().replaceAll('-','');
const linkKey=profile=>'seder-link:'+profile;
const groupKey=group=>'seder-group:'+group;
const parse=row=>row?JSON.parse(row.value):null;
export const sederLink=async(e,profile)=>parse(await one(e,'SELECT value FROM settings WHERE key=?',linkKey(profile)));
export async function sederDirectory(e){
 const rows=await all(e,"SELECT key,value FROM settings WHERE key LIKE 'seder-group:%' OR key LIKE 'seder-link:%'");
 return {groups:rows.filter(x=>x.key.startsWith('seder-group:')).map(x=>JSON.parse(x.value)),links:rows.filter(x=>x.key.startsWith('seder-link:')).map(x=>JSON.parse(x.value))};
}
export async function availableSeders(e,account){
 const d=await sederDirectory(e),profiles=await all(e,"SELECT id,name,entry,active FROM staff WHERE (id=? OR username LIKE '~seder-%') AND active=1",account.id);
 return profiles.filter(p=>p.id===account.id||d.links.some(l=>l.profile===p.id&&l.account===account.id)).map(p=>{
 const l=d.links.find(l=>l.profile===p.id),g=d.groups.find(g=>g.id===l?.group);
 return {id:p.id,name:g?.name||'Horario principal',entry:p.entry,group:g?.id||''};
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
 if(b.action==='create'){
  const name=String(b.name||'').trim(),entry=String(b.entry||''),grace=Number(b.grace),weekdays=String(b.weekdays||''),amount=Number(b.amount_cents);
  if(!name||name.length>60||groups.some(g=>g.name.toLowerCase()===name.toLowerCase())||!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry)||!Number.isInteger(grace)||grace<0||grace>120||!/^([0-6])(,[0-6])*$/.test(weekdays)||(currentInstitution().holidays!=='none'&&weekdays.split(',').includes('6'))||!Number.isSafeInteger(amount)||amount<0||amount>100000000)return fail('Revisa nombre único, horario, días y monto.');
  let pras;try{pras=validatePrasPolicy(b.pras||{},defaultPrasPolicy)}catch(err){return fail(err.message)}
  const group={id:id(),name,entry,grace,weekdays:[...new Set(weekdays.split(','))].sort().join(','),amount_cents:amount,pras,created:today};
  await q(e,'INSERT INTO settings VALUES(?,?)',groupKey(group.id),JSON.stringify(group)).run();return json({ok:true,group});
 }
 if(b.action==='assign'){
  const group=groups.find(g=>g.id===b.group),account=await one(e,"SELECT * FROM staff WHERE id=? AND role='employee' AND active=1 AND username NOT LIKE '~seder-%'",String(b.account||''));
  if(!group||!account)return fail('Selecciona un Seder y un empleado activos.',404);
  if(links.some(l=>l.account===account.id&&l.group===group.id))return fail('Este empleado ya pertenece a ese Seder.',409);
  const start=String(b.start||today);
  if(!validCivil(start)||start<today||Date.parse(start)-Date.parse(today)>366*86400000)return fail('El inicio debe ser desde hoy y hasta un año.');
  const primary=b.primary===true;
  if(primary&&links.some(l=>l.profile===account.id))return fail('El horario principal ya pertenece a un Seder.',409);
  // Primary classification preserves existing hours, pay rates, and prior Pras policy.
  // Secondary assignment starts a genuinely distinct attendance/pay history.
  const profile=primary?account.id:id(),link={profile,account:account.id,group:group.id,start:primary?today:start,primary};
  const guard='NOT EXISTS(SELECT 1 FROM settings WHERE key LIKE \'seder-link:%\' AND json_extract(value,\'$.account\')=? AND json_extract(value,\'$.group\')=?)';
  const stm=[];
  if(!primary){
   const label=account.name+' · '+group.name;
   stm.push(q(e,"INSERT INTO staff(id,username,name,role,password,entry,weekdays,grace,start_day,tracking_start) SELECT ?,?,?,'employee',?,?,?,?,?,? WHERE "+guard,profile,'~seder-'+profile,label,'not-a-login',group.entry,group.weekdays,group.grace,start,start,account.id,group.id));
   if(currentInstitution().modules.payments)stm.push(q(e,'INSERT INTO pay_rates SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM staff WHERE id=?)',profile,activePeriod(start).start,group.amount_cents,profile));
  }
  stm.push(q(e,'INSERT INTO settings SELECT ?,? WHERE '+guard+' AND EXISTS(SELECT 1 FROM staff WHERE id=?)',linkKey(profile),JSON.stringify(link),account.id,group.id,profile));
  try{await e.DB.batch(stm)}catch{return fail('No se pudo asignar. Actualiza la lista antes de volver a intentar.',409)}
  const saved=await sederLink(e,profile);if(!saved||saved.group!==group.id)return fail('La asignación ya existe.',409);
  return json({ok:true,profile});
 }
 return fail('Acción no válida.');
}
export function sederPras(directory,profile,base,periodStart){
 const link=directory.links.find(x=>x.profile===profile);if(!link||link.primary&&link.start>periodStart)return base;
 return directory.groups.find(x=>x.id===link.group)?.pras||base;
}
export function sederGroup(directory,profile,periodStart){const link=directory.links.find(x=>x.profile===profile);return link&&!(periodStart&&link.primary&&link.start>periodStart)?link.group:''}
