import {sederDirectory,sederPras,sederGroup,prasFor} from './seders.mjs';
import {anyPeriod,currentInstitution} from './institution.mjs';
import {prasPolicy,prasQualification} from './pras-policy.mjs';
// Private monthly submissions. Files are bounded, chunked and served only after authentication.
import {Buffer} from 'node:buffer';
import {period as hebrewPeriod} from './hebrew.mjs';
import {noticeStatements,deliverNotice} from './notifications.mjs';
const ready=new WeakMap();
const q=(e,s,...a)=>e.DB.prepare(s).bind(...a);
const one=(e,s,...a)=>q(e,s,...a).first();
const rows=async(e,s,...a)=>(await q(e,s,...a).all()).results;
export const MAX_SIKUM_FILE=4*1024*1024;
// Files stop well before the 500 MB free database fills up, so arrivals can always be saved.
export const MAX_SIKUM_STORAGE=240*1024*1024;
const stored=async(e,period)=>(await one(e,"SELECT COALESCE(SUM(size),0) n FROM sikum_submissions WHERE kind='file'"+(period?' AND period=?':''),...(period?[period]:[]))).n;
export async function ensurePras(e){
 if(!ready.has(e.DB)){const promise=e.DB.batch([
  e.DB.prepare("CREATE TABLE IF NOT EXISTS sikum_submissions(user_id TEXT NOT NULL REFERENCES staff(id),period TEXT NOT NULL,version INTEGER NOT NULL,mutation TEXT NOT NULL,kind TEXT,filename TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'Sin entregar',bonus_cents INTEGER NOT NULL DEFAULT 0,submitted_at TEXT,review_at TEXT,review_note TEXT NOT NULL DEFAULT '',PRIMARY KEY(user_id,period))"),
  e.DB.prepare('CREATE TABLE IF NOT EXISTS sikum_parts(user_id TEXT NOT NULL,period TEXT NOT NULL,part INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(user_id,period,part),FOREIGN KEY(user_id,period) REFERENCES sikum_submissions(user_id,period))'),
  e.DB.prepare('CREATE INDEX IF NOT EXISTS sikum_by_period ON sikum_submissions(period)')
 ]);ready.set(e.DB,promise);promise.catch(()=>ready.delete(e.DB))}await ready.get(e.DB);
}
const columns='user_id,period,version,kind,filename,size,status,bonus_cents,submitted_at,review_at,review_note';
export async function sikumRows(e,period,user){await ensurePras(e);return user?rows(e,'SELECT '+columns+' FROM sikum_submissions WHERE period=? AND user_id=?',period,user):rows(e,'SELECT '+columns+' FROM sikum_submissions WHERE period=?',period)}
export function sikumPayment(payment,item,policy=null,rows=[],period=null,today=''){
 if(!payment)return payment;let status=item?.status||'Sin entregar',qualification=null;
 if(policy?.mode==='punctuality'){qualification=prasQualification(policy,rows,period,today);if(policy.automatic&&qualification.complete&&status!=='No aprobado')status=qualification.eligible?'Aprobado':qualification.pending?'Por revisar':'No cumple';if(status==='Aprobado'&&!qualification.eligible)status=qualification.complete?'No cumple':'Mes en curso';}
 if(policy?.mode==='punctuality'&&!qualification.complete&&status==='Sin entregar')status='Mes en curso';
 if(policy?.mode==='manual'&&status==='Sin entregar')status='Por evaluar';
 const bonus=status==='Aprobado'?item?.bonus_cents||0:0;return {...payment,sikumStatus:status,sikumAmountCents:item?.bonus_cents||0,sikumBonusCents:bonus,sikumVersion:item?.version||0,prasQualification:qualification,netCents:payment.netCents===null?null:payment.netCents+bonus};
}
function validateFile(file){
 if(!file||typeof file.name!=='string'||file.name.length>180||/[\x00-\x1f\\/]/.test(file.name)||typeof file.data!=='string'||file.data.length>Math.ceil(MAX_SIKUM_FILE/3)*4||(file.data.length%4!==0||! /^[A-Za-z0-9+/]*={0,2}$/.test(file.data)))throw Error('Selecciona un archivo válido de hasta 4 MB.');
 const data=Buffer.from(file.data,'base64'),ext=file.name.toLowerCase().split('.').pop();
 if(!data.length||data.length>MAX_SIKUM_FILE)throw Error('El archivo debe pesar entre 1 byte y 4 MB.');
 const types={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pages:'application/vnd.apple.pages',txt:'text/plain',md:'text/plain',rtf:'application/rtf'};
 if(!Object.hasOwn(types,ext))throw Error('Usa PDF, Word (.doc o .docx), Pages, TXT, MD o RTF.');
 if(ext==='pdf'&&data.subarray(0,5).toString()!=='%PDF-')throw Error('El contenido no corresponde a un PDF.');
 if(ext==='doc'&&data.subarray(0,8).toString('hex')!=='d0cf11e0a1b11ae1')throw Error('El contenido no corresponde a un documento Word.');
 if(['docx','pages'].includes(ext)&&data.subarray(0,4).toString('hex')!=='504b0304')throw Error('El documento debe ser un archivo Word o Pages válido, no una carpeta.');
 if(ext==='rtf'&&!data.subarray(0,5).toString().toLowerCase().startsWith('{\\rtf'))throw Error('El contenido no corresponde a un RTF.');
 if(['txt','md'].includes(ext)){try{new TextDecoder('utf-8',{fatal:true}).decode(data)}catch{throw Error('Guarda las notas como texto UTF-8.')}if(data.includes(0))throw Error('El archivo de notas contiene datos no válidos.');}
 return {data,ext,mime:types[ext]};
}
export async function handlePras(r,e,a,b,{day,json,fail,security,throttle,ctx,getAwardData}){
 const u=new URL(r.url),action=u.pathname.slice('/api/sikum'.length),period=anyPeriod(String(b?.period||u.searchParams.get('period')||''));
 if(!period||period.start>day)return fail('Selecciona un mes hebreo válido.',400,'period');
 await ensurePras(e);const directory=await sederDirectory(e),basePolicy=await prasPolicy(e,period.id);let policy=sederPras(directory,a.id,basePolicy,period.start);
 const closed=!!await one(e,'SELECT 1 FROM period_closures WHERE period=?',period.id);
 if(r.method==='GET'&&action===''){
  let staff=a.role==='admin'?await rows(e,"SELECT id,name,active,start_day FROM staff WHERE role='employee' AND start_day<=? AND (active=1 OR EXISTS(SELECT 1 FROM sikum_submissions s WHERE s.user_id=staff.id AND s.period=?)) ORDER BY name",period.end,period.id):[{id:a.id,name:a.name}];
  if(a.role==='admin'&&directory.groups.length){const group=u.searchParams.get('group')||'principal';staff=staff.filter(x=>(sederGroup(directory,x.id,period.start)||'principal')===group);const sample=staff[0];policy=sample?sederPras(directory,sample.id,basePolicy,period.start):(g=>g?prasFor(g,period.start):basePolicy)(directory.groups.find(g=>g.id===group));}
  const submissions=await sikumRows(e,period.id,a.role==='admin'?null:a.id);
  const awardData=policy.mode==='punctuality'?await getAwardData(e,period,a.role==='admin'?null:a.id):new Map();
  return json({groups:a.role==='admin'?directory.groups:[],policy,period:{id:period.id,label:period.label},closed,items:staff.map(user=>({user,submission:submissions.find(x=>x.user_id===user.id)||null,award:policy.mode==='punctuality'?prasQualification(policy,awardData.get(user.id)||[],period,day):null})),maxBytes:MAX_SIKUM_FILE,...(a.role==='admin'?{storage:{used:await stored(e),limit:MAX_SIKUM_STORAGE,period:await stored(e,period.id)}}:{})});
 }
 if(r.method==='POST'&&['/review','/amount'].includes(action)&&a.role!=='admin')return fail('Solo el jefe puede aprobar o ajustar el adicional.',403);
 if(r.method==='POST'&&action==='/submit'&&a.role!=='employee')return fail('Solo el empleado puede entregar su Pras.',403);
 if(r.method==='POST'&&action==='/free'){
  if(a.role!=='admin')return fail('Solo el jefe puede eliminar archivos.',403);if(!closed)return fail('Solo se eliminan archivos de meses cerrados.',409);
  const freed=await stored(e,period.id);await e.DB.batch([q(e,'DELETE FROM sikum_parts WHERE period=?',period.id),q(e,"UPDATE sikum_submissions SET size=0 WHERE period=? AND kind='file'",period.id),q(e,'INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),a.id,new Date().toISOString(),'Eliminar archivos de Pras',period.id,String(freed))]);return json({ok:true,freed});
 }
 const uid=a.role==='admin'?String(b?.id||u.searchParams.get('id')||''):a.id;
 if(!uid||!await one(e,"SELECT 1 FROM staff WHERE id=? AND role='employee' AND start_day<=?",uid,period.end))return fail('Empleado no disponible.',404);
 policy=sederPras(directory,uid,basePolicy,period.start);
 const previous=await one(e,'SELECT * FROM sikum_submissions WHERE user_id=? AND period=?',uid,period.id);
 if(r.method==='GET'&&action==='/content'){
  if(!previous?.kind||previous.kind==='award')return fail('Todavía no se ha entregado el Pras.',404);
  if(previous.kind==='note')return json({note:previous.note});
  if(!previous.size)return fail('El archivo se eliminó para liberar espacio. La entrega y su aprobación se conservan.',410);
  const parts=await rows(e,'SELECT data FROM sikum_parts WHERE user_id=? AND period=? AND EXISTS(SELECT 1 FROM sikum_submissions WHERE user_id=? AND period=? AND version=?) ORDER BY part',uid,period.id,uid,period.id,previous.version),data=Buffer.from(parts.map(x=>x.data).join(''),'base64');
  if(data.length!==previous.size)return fail('No se pudo recuperar el archivo completo.',409);
  const name=previous.filename.replace(/[^A-Za-z0-9._ -]/g,'_');
  return new Response(data,{headers:{...security,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+name+'"; filename*=UTF-8\'\''+encodeURIComponent(previous.filename),'Cache-Control':'no-store','Content-Length':String(data.length)}});
 }
 if(r.method!=='POST'||!['/submit','/review','/amount'].includes(action))return fail('No encontrado',404);
 if(closed)return fail('Este mes ya está cerrado. La entrega y el pago se conservan.',409);
 if(!Number.isSafeInteger(b.version)||b.version!==(previous?.version||0))return fail('La entrega cambió. Actualiza la sección antes de guardar.',409);
 if(!await throttle(e,'sikum:'+a.id,12,3600))return fail('Demasiados cambios. Intenta más tarde.',429);
 const mutation=crypto.randomUUID(),at=new Date().toISOString(),guard=' AND NOT EXISTS(SELECT 1 FROM period_closures WHERE period=?)';
 let statements=[];
 if(action==='/submit'&&policy.mode!=='submission')return fail('Esta modalidad de Pras no requiere archivos.',400);
 if(action==='/submit'){
  if(a.role!=='employee')return fail('Solo el empleado puede entregar su Pras.',403);
  const note=typeof b.note==='string'?b.note.trim():'';let file=null;
  if(b.file&&note)return fail('Elige un archivo o una nota, no ambos.',400);
  if(b.file){try{file=validateFile(b.file)}catch(error){return fail(error.message,400,'file')}}
  else if(!note||note.length>20000)return fail('Escribe una nota de hasta 20,000 caracteres.',400,'note');
  if(file&&await stored(e)-(previous?.size||0)+file.data.length>MAX_SIKUM_STORAGE)return fail('No queda espacio para archivos. Escribe tu Pras como nota o pide al jefe que libere espacio de meses cerrados.',507,'file');
  if(previous?.status==='Aprobado')return fail('La entrega ya fue aprobada. Pide al jefe que solicite una corrección antes de reemplazarla.',409);
  statements.push(q(e,"INSERT INTO sikum_submissions(user_id,period,version,mutation,kind,filename,size,note,status,submitted_at) SELECT ?,?,1,?,?,?,?,?,'Pendiente de revisión',? WHERE NOT EXISTS(SELECT 1 FROM period_closures WHERE period=?) ON CONFLICT(user_id,period) DO UPDATE SET version=sikum_submissions.version+1,mutation=excluded.mutation,kind=excluded.kind,filename=excluded.filename,size=excluded.size,note=excluded.note,status=excluded.status,submitted_at=excluded.submitted_at,review_at=NULL,review_note='' WHERE sikum_submissions.version=? AND sikum_submissions.status<>'Aprobado'"+guard,uid,period.id,mutation,file?'file':'note',file?b.file.name:'',file?.data.length||0,note,at,period.id,b.version,period.id));
  statements.push(q(e,'DELETE FROM sikum_parts WHERE user_id=? AND period=? AND EXISTS(SELECT 1 FROM sikum_submissions WHERE user_id=? AND period=? AND mutation=?)',uid,period.id,uid,period.id,mutation));
  if(file)for(let pos=0,part=0;pos<b.file.data.length;pos+=262144,part++)statements.push(q(e,'INSERT INTO sikum_parts SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM sikum_submissions WHERE user_id=? AND period=? AND mutation=?)',uid,period.id,part,b.file.data.slice(pos,pos+262144),uid,period.id,mutation));
 }else{
  if(a.role!=='admin')return fail('Solo el jefe puede aprobar o ajustar el adicional.',403);
  if(action==='/review'){
   if(policy.mode==='submission'&&!previous?.kind||!['Aprobado',policy.mode==='submission'?'Requiere corrección':'No aprobado'].includes(b.status))return fail('Selecciona una entrega y una decisión válida.',400);
   if(policy.mode==='punctuality'&&b.status==='Aprobado'){const data=await getAwardData(e,period,uid),qualification=prasQualification(policy,data.get(uid)||[],period,day);if(!qualification.eligible)return fail('No cumple el porcentaje o aún hay días o justificaciones por revisar. La puntualidad se evalúa al terminar el mes.',409)}
   const note=typeof b.note==='string'?b.note.trim():'';if(note.length>300||b.status==='Requiere corrección'&&!note)return fail('Indica qué debe corregirse (hasta 300 caracteres).',400,'note');
   if(policy.mode!=='submission')statements.push(q(e,"INSERT INTO sikum_submissions(user_id,period,version,mutation,kind,status,review_at,review_note) SELECT ?,?,1,?,'award',?,?,? WHERE NOT EXISTS(SELECT 1 FROM period_closures WHERE period=?) ON CONFLICT(user_id,period) DO UPDATE SET status=excluded.status,review_at=excluded.review_at,review_note=excluded.review_note,kind='award',version=version+1,mutation=excluded.mutation WHERE version=?"+guard,uid,period.id,mutation,b.status,at,note,period.id,b.version,period.id));
   else statements.push(q(e,'UPDATE sikum_submissions SET status=?,review_at=?,review_note=?,version=version+1,mutation=? WHERE user_id=? AND period=? AND version=?'+guard,b.status,at,note,mutation,uid,period.id,b.version,period.id));
  }else{
   if(!Number.isSafeInteger(b.amount_cents)||b.amount_cents<0||b.amount_cents>100000000)return fail('Introduce un monto válido.',400,'amount');
   statements.push(q(e,'INSERT INTO sikum_submissions(user_id,period,version,mutation,bonus_cents) SELECT ?,?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM period_closures WHERE period=?) ON CONFLICT(user_id,period) DO UPDATE SET bonus_cents=excluded.bonus_cents,version=sikum_submissions.version+1,mutation=excluded.mutation WHERE sikum_submissions.version=?'+guard,uid,period.id,mutation,b.amount_cents,period.id,b.version,period.id));
  }
 }
 statements.push(q(e,"INSERT INTO audit SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sikum_submissions WHERE user_id=? AND period=? AND mutation=?)",crypto.randomUUID(),a.id,at,'Pras '+action.slice(1),uid,JSON.stringify({period:period.id,status:b.status||null,amount_cents:b.amount_cents??null}),uid,period.id,mutation));
 await e.DB.batch(statements);
 if(!(await one(e,'SELECT 1 FROM sikum_submissions WHERE user_id=? AND period=? AND mutation=?',uid,period.id,mutation)))return fail('El mes o la entrega cambió. Actualiza antes de guardar.',409);
 if(action!=='/amount'){
  const notify=async()=>{try{const employee=await one(e,'SELECT name FROM staff WHERE id=?',uid),title=action==='/submit'?'Pras recibido':b.status==='Aprobado'?'Pras aprobado':policy.mode==='submission'?'Pras: requiere corrección':'Pras no aprobado',body=action==='/submit'?employee.name+' entregó su Pras de '+period.label+'. Puedes revisarlo en Pras del mes.':period.label+': '+(b.status==='Aprobado'?'tu Pras quedó aprobado.':policy.mode==='submission'?'revisa la corrección solicitada en Pras del mes.':'consulta la evaluación del Pras en la aplicación.'),notice=await noticeStatements(e,a.id,title,body,action==='/submit'?null:uid,action==='/submit'?'admin':'employee','general');await e.DB.batch(notice.statements);await deliverNotice(e,notice.id)}catch{console.error('Aviso de Pras pendiente; la entrega se conserva.')}};
  if(ctx?.waitUntil)ctx.waitUntil(notify());else await notify();
 }
 return json({ok:true});
}
