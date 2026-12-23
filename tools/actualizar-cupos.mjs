import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {recovery,guardWorker} from './recovery.mjs';
const account=process.env.CLOUDFLARE_ACCOUNT_ID,contact=process.env.PORTAL_CONTACT,portal='portal-instituciones';
if(!/^[a-f0-9]{32}$/i.test(account||'')||!process.env.CLOUDFLARE_API_TOKEN||!process.env.PORTAL_MASTER_KEY||!contact)throw Error('Falta autorización o configuración del operador.');
const root=recovery(account,portal),dbName=portal+'-'+root.dbSuffix,run=args=>execFileSync('node_modules/.bin/wrangler',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true'},maxBuffer:16*1024*1024});
const version=process.env.GITHUB_SHA||'';if(!/^[a-f0-9]{40}$/.test(version))throw Error('Falta la versión que se va a publicar.');
let stage="inventario D1";
try{
 const output=run(['d1','list','--json']),list=JSON.parse(output.slice(output.indexOf('['))),db=list.find(x=>x.name===dbName);
 stage='verificación del portal';
 if(!db||!await guardWorker(account,portal,db.uuid))throw Error('Portal no verificado.');
 stage='lectura de cupos';
 const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+db.uuid+'/query',{method:'POST',headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({sql:'SELECT id FROM spaces'}),signal:AbortSignal.timeout(20000)});
 const query=await response.json();if(!response.ok||!query.success)throw Error('Inventario no disponible.');const rows=query.result;
 if(!rows[0]?.success||!Array.isArray(rows[0].results))throw Error('Inventario no disponible.');
 const permitted=new Set(Array.from({length:5},(_,i)=>'alta-'+root.hex('slot-'+i).slice(0,20)));
 const updates=[];stage='verificación de cupos';
 for(const {id} of rows[0].results){
  if(!permitted.has(id))throw Error('Cupo no verificado.');
  const name='institucion-'+id,database_name=name+'-'+recovery(account,name).dbSuffix,found=list.find(x=>x.name===database_name);
  if(!found||!await guardWorker(account,name,found.uuid))throw Error('Instalación no verificada.');
  updates.push({id,name,database_name,database_id:found.uuid});
 }
 const legacyDB='1a711ce1-9750-4643-a645-81d0a7d6221b',legacyName='puntual-institucion';
 stage='verificación de Kolel Melajim';
 if(!list.some(x=>x.uuid===legacyDB&&x.name==='puntual')||!await guardWorker(account,legacyName,legacyDB))throw Error('Kolel Melajim no verificado.');
 updates.push({id:'kolel-melajim',name:legacyName,database_name:'puntual',database_id:legacyDB,legacy:true});
 mkdirSync('instalaciones/actualizacion',{recursive:true,mode:0o700});
 for(const {name,database_name,database_id,legacy} of updates){
  const config={name,account_id:account,main:'../../worker.mjs',compatibility_date:'2026-12-01',compatibility_flags:['nodejs_compat'],workers_dev:true,preview_urls:false,assets:{directory:'../../public',binding:'ASSETS',run_worker_first:true},d1_databases:[{binding:'DB',database_name,database_id}],...(legacy?{services:[{binding:'PORTAL',service:portal}]}:{}),triggers:{crons:['* * * * *']},vars:{APP_VERSION:version,...(legacy?{}:{PUSH_CONTACT:contact})}};
  const file='instalaciones/actualizacion/'+name+'.json';writeFileSync(file,JSON.stringify(config),{mode:0o600});
  stage='despliegue de instalación';
  const check=async()=>{try{const r=await fetch('https://'+name+'.kolelmelajim.workers.dev/api/version',{signal:AbortSignal.timeout(10000),cache:'no-store'});return r.ok&&(await r.json()).version===version}catch{return false}};
  // Same commit already live: skip the upload. Any other commit is always published.
  if(!await check())run(['deploy','--keep-vars','--config',file]);
  stage='propagación de instalación';
  let ready=false;for(let i=0;i<8;i++){if(await check()){ready=true;break}await new Promise(r=>setTimeout(r,5000))}if(!ready)throw Error('No se pudo verificar la versión publicada.');
  console.log('Instalación actualizada y verificada.');
 }
 const portalConfig={name:portal,account_id:account,main:'../../portal/worker.mjs',compatibility_date:'2026-12-01',workers_dev:true,preview_urls:false,assets:{directory:'../../portal/public',binding:'ASSETS',run_worker_first:true,html_handling:'none'},d1_databases:[{binding:'DB',database_name:dbName,database_id:db.uuid}],triggers:{crons:['17 * * * *']},services:updates.map(x=>({binding:'SPACE_'+x.id.replace(/-/g,'_'),service:x.name})),vars:{TURNSTILE_SITE_KEY:process.env.TURNSTILE_SITE_KEY,ALLOWED_SPACE_SUFFIX:'kolelmelajim.workers.dev'}};
 if(!process.env.TURNSTILE_SITE_KEY)throw Error('Falta la configuración pública del portal.');
 stage='despliegue del portal';
 const portalFile='instalaciones/actualizacion/portal.json';writeFileSync(portalFile,JSON.stringify(portalConfig),{mode:0o600});run(['deploy','--keep-vars','--config',portalFile]);
 stage='propagación del portal';
 const manifest=await fetch('https://portal-instituciones.kolelmelajim.workers.dev/sedarim.webmanifest',{signal:AbortSignal.timeout(20000)});if(!manifest.ok||(await manifest.json()).short_name!=='Sedarim')throw Error('No se pudo verificar el lanzador.');
 console.log('Instalaciones actualizadas: '+updates.length+'. Sin crear cupos ni modificar bases o secretos.');
}catch(error){const detail=String(error.stderr||'')+' '+String(error.stdout||'');const code=detail.match(/(?:code|código)\s*[:=]\s*(\d{3,6})/i)?.[1];const category=/authentication|unauthorized|forbidden|permission/i.test(detail)?'permisos':/unknown argument|configuration|validation|invalid/i.test(detail)?'configuración':/quota|limit exceeded/i.test(detail)?'cuota':/not found/i.test(detail)?'recurso no encontrado':'detalle protegido';console.error('Actualización detenida en '+stage+'. '+(error.status!==undefined?category+(code?' · código '+code:''):error.message?.match(/^(Portal no verificado|Inventario no disponible|Cupo no verificado|Instalación no verificada|No existen cupos que actualizar|Falta la configuración pública del portal|No se pudo verificar la versión publicada|No se pudo verificar el lanzador|No se pudo comprobar la propiedad del Worker|Se bloqueó un Worker que no corresponde a la base recuperada)\./)?.[0]||'detalle protegido'));process.exitCode=1}
