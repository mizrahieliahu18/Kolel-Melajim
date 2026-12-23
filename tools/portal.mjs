#!/usr/bin/env node
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';import {randomBytes} from 'node:crypto';import {recovery,guardWorker} from './recovery.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),args=process.argv.slice(2),publish=args.includes('--publicar'),configPath=args[args.indexOf('--config')+1],capacity=Number(args.includes('--cupos')?args[args.indexOf('--cupos')+1]:2);
async function waitReady(url){
 let last='sin respuesta';
 for(let attempt=0;attempt<12;attempt++){
  try{const r=await fetch(url+'/api/enrollment-status',{redirect:'error',signal:AbortSignal.timeout(10000)});last='HTTP '+r.status;
   if(r.ok){const b=await r.json();if(b.available===true)return true;if(b.available===false)throw Error('El cupo ya no está disponible.')}
   else{const body=await r.text();if(body.includes('Configuración del servidor pendiente'))last+=' · claves en propagación';else if(/cloudflare/i.test(body))last+=' · respuesta de Cloudflare';}
  }catch(e){if(e.message==='El cupo ya no está disponible.')throw e;last='conexión o respuesta inválida'}
  if(attempt<11)await new Promise(resolve=>setTimeout(resolve,5000));
 }
 throw Error('El cupo no confirmó disponibilidad ('+last+') tras esperar la propagación.');
}
try{
 if(!args.includes('--config')||!configPath||!Number.isInteger(capacity)||capacity<0||capacity>5)throw Error('Usa --config ejemplos/portal.json y --cupos de 0 a 5. Añade --publicar solo al habilitarlo.');
 const input=JSON.parse(readFileSync(path.resolve(configPath),'utf8')),slug=input.slug;if(!/^[a-z0-9][a-z0-9-]{2,35}$/.test(slug||''))throw Error('Revisa el slug del portal.');
 const folder=path.join(root,'instalaciones','portal-'+slug);mkdirSync(folder,{recursive:true,mode:0o700});const statePath=path.join(folder,'estado-privado.json'),state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{slots:[]},account=process.env.CLOUDFLARE_ACCOUNT_ID||input.account_id,workerName='portal-'+slug;
 const recover=publish?recovery(account,workerName):null,dbName=recover?workerName+'-'+recover.dbSuffix:workerName;
 if(recover&&state.operatorKey&&state.operatorKey!==recover.hex('operator'))throw Error('La clave de recuperación no corresponde al portal.');
 if(state.worker&&state.worker!==workerName)throw Error('El estado pertenece a otro portal.');
 const file=path.join(folder,'wrangler.jsonc'),config={name:workerName,main:'../../portal/worker.mjs',compatibility_date:'2026-12-01',workers_dev:true,preview_urls:false,assets:{directory:'../../portal/public',binding:'ASSETS',run_worker_first:true,html_handling:'none'},d1_databases:[{binding:'DB',database_name:dbName,database_id:state.database_id||'00000000-0000-0000-0000-000000000000'}],triggers:{crons:['17 * * * *']},vars:{TURNSTILE_SITE_KEY:process.env.TURNSTILE_SITE_KEY||'',ALLOWED_SPACE_SUFFIX:input.space_suffix||''},...account?{account_id:account}:{}};const save=()=>writeFileSync(statePath,JSON.stringify(state,null,2),{mode:0o600}),saveConfig=()=>writeFileSync(file,JSON.stringify(config,null,2));saveConfig();
 if(!publish){console.log('Plan preparado: '+file+'\nCupos totales previstos: '+capacity+'. No se crearon recursos ni credenciales.');process.exit(0)}
 if(!/^[a-f0-9]{32}$/i.test(account||'')||!process.env.TURNSTILE_SITE_KEY||!process.env.TURNSTILE_SECRET)throw Error('Configura CLOUDFLARE_ACCOUNT_ID, TURNSTILE_SITE_KEY y TURNSTILE_SECRET para publicar.');
 if(!/^[a-z0-9-]+\.workers\.dev$/.test(input.space_suffix||''))throw Error('space_suffix debe ser el subdominio de la cuenta, por ejemplo operador.workers.dev.');
 if(!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contact||'')||/\.(example|invalid)$|@example\./i.test(input.contact))throw Error('Indica un correo real en contact.');
 if(state.account_id&&state.account_id!==account)throw Error('La cuenta no coincide con el estado de este portal.');
 const wrangler=path.join(root,'node_modules','.bin','wrangler'),run=(command,options={})=>{try{return execFileSync(wrangler,[...command,'--config',file],{cwd:root,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:16*1024*1024,env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true'},...options})}catch(error){const detail=String(error.stderr||'')+' '+String(error.stdout||'');const code=detail.match(/(?:code|código)\s*[:=]\s*(\d{3,6})/i)?.[1],category=/authentication|unauthorized|authorization|permission|forbidden|not authorized/i.test(detail)?'permisos o autenticación':/unknown argument|unexpected argument|invalid argument|validation/i.test(detail)?'argumentos o configuración':/quota|limit exceeded/i.test(detail)?'cuota':/not found|does not exist/i.test(detail)?'recurso no encontrado':/network|fetch failed|timeout/i.test(detail)?'conexión':'detalle protegido';throw Error('Wrangler: '+command.slice(0,command[0]==='d1'?2:1).join(' ')+' · '+category+(code?' · código '+code:''))}};
 const raw=run(['d1','list','--json']),existing=JSON.parse(raw.slice(raw.indexOf('['))),found=existing.find(x=>x.name===dbName);
 if(recover){
  await guardWorker(account,workerName,found?.uuid);
  if(found){state.database_id=found.uuid;state.account_id=account;state.worker=workerName;save()}
  while(state.slots.length<capacity){const id='alta-'+recover.hex('slot-'+state.slots.length).slice(0,20);state.slots.push({id,uploaded:false});save()}
 }
 const missing=recover?state.slots.filter(slot=>!existing.some(x=>{const worker='institucion-'+slot.id;return x.name===worker+'-'+recovery(account,worker).dbSuffix})).length:Math.max(0,capacity-state.slots.length)+state.slots.filter(slot=>!existsSync(path.join(root,'instalaciones',slot.id,'estado-privado.json'))).length;
 if(capacity>3)throw Error('El plan gratuito permite cinco tareas automáticas por cuenta: Kolel, portal y hasta tres cupos. Para más instituciones se necesita el plan de pago de Workers.');
 const required=(state.database_id?0:1)+missing;if(existing.length+required>10)throw Error('El alta superaría diez bases en esta cuenta. Revisa los cupos disponibles antes de continuar; no se creó ningún recurso.');
 if(!state.database_id){if(found)throw Error('Ya existe una base del portal sin estado local de propiedad.');const out=run(['d1','create',dbName,'--update-config=false']),match=out.match(/database_id["\s]*[=:]\s*"([a-f0-9-]{36})"/i)||out.match(/"uuid"\s*:\s*"([a-f0-9-]{36})"/i);if(!match)throw Error('No se reconoció el UUID del portal. Revisa Cloudflare antes de repetir.');state.database_id=match[1];state.account_id=account;state.worker=workerName;save()}
 config.d1_databases[0].database_id=state.database_id;saveConfig();run(['d1','execute',dbName,'--remote','--yes','--file',path.join(root,'portal/schema.sql')]);
 if(!state.operatorKey){state.operatorKey=recover?recover.hex('operator'):randomBytes(32).toString('hex');state.vaultKey=recover?recover.hex('vault'):randomBytes(32).toString('hex');save()}
 if(recover){
  const result=JSON.parse(run(['d1','execute',dbName,'--remote','--yes','--json','--command','SELECT id FROM spaces']));
  if(!Array.isArray(result)||!result[0]?.success||!Array.isArray(result[0].results))throw Error('No se pudo recuperar el inventario de cupos.');
  const uploaded=new Set(result[0].results.map(row=>row.id));for(const slot of state.slots)slot.uploaded=uploaded.has(slot.id);save();
 }
 config.services=state.slots.filter(slot=>slot.uploaded).map(slot=>({binding:'SPACE_'+slot.id.replace(/-/g,'_'),service:'institucion-'+slot.id}));if(account==='64fe2c23ffcccf1fbf86fb33428eae86'&&process.env.CLOUDFLARE_API_TOKEN&&await guardWorker(account,'puntual-institucion','1a711ce1-9750-4643-a645-81d0a7d6221b'))config.services.push({binding:'SPACE_kolel_melajim',service:'puntual-institucion'});saveConfig();
 const output=run(['deploy']);run(['secret','bulk'],{input:JSON.stringify({PORTAL_OPERATOR_KEY:state.operatorKey,PORTAL_VAULT_KEY:state.vaultKey,TURNSTILE_SECRET:process.env.TURNSTILE_SECRET})});state.url=output.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/gi)?.find(x=>x.includes(workerName+'.'))||state.url;if(!state.url)throw Error('No se encontró el enlace del portal. Revisa el Worker antes de repetir.');save();
 while(state.slots.length<capacity){const id='alta-'+randomBytes(6).toString('hex');state.slots.push({id,uploaded:false});save()}
 for(const slot of state.slots){
  if(slot.uploaded)continue;
  let installed=null;
  // A previously deployed unclaimed slot can be recovered without publishing it again.
  if(recover){
   const worker='institucion-'+slot.id,derived=recovery(account,worker),db=existing.find(x=>x.name===worker+'-'+derived.dbSuffix);
   if(db&&await guardWorker(account,worker,db.uuid)){
    const url='https://'+worker+'.'+input.space_suffix;
    try{const response=await fetch(url+'/api/enrollment-status',{redirect:'error',signal:AbortSignal.timeout(10000)});if(response.ok&&(await response.json()).available===true)installed={url,secrets:derived.secrets()}}catch{}
   }
  }
  if(!installed){
   const slotFile=path.join(folder,slot.id+'.json');writeFileSync(slotFile,JSON.stringify({slug:slot.id,name:'Tu institución',contact:input.contact,onboarding:true,settings:{calendar:'civil',holidays:'none',workdays:'1,2,3,4,5'}}));
   try{execFileSync(process.execPath,[path.join(root,'tools/institucion.mjs'),'--config',slotFile,'--publicar'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,CLOUDFLARE_ACCOUNT_ID:account},maxBuffer:16*1024*1024})}catch(error){const safe=String(error.stderr||'').match(/Wrangler: (?:d1 (?:list|create|execute)|deploy|secret) · (?:permisos o autenticación|argumentos o configuración|cuota|recurso no encontrado|conexión|detalle protegido)(?: · código \d{3,6})?/);throw Error('No se pudo preparar un cupo'+(safe?' · '+safe[0]:'')+'.')}
   installed=JSON.parse(readFileSync(path.join(root,'instalaciones',slot.id,'estado-privado.json'),'utf8'));await waitReady(installed.url);
  }
  const response=await fetch(state.url+'/api/operator/spaces',{method:'POST',headers:{Authorization:'Bearer '+state.operatorKey,'Content-Type':'application/json'},body:JSON.stringify({id:slot.id,url:installed.url,secret:installed.secrets.SETUP_SECRET,prepared:true}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('No se pudo registrar un cupo (HTTP '+response.status+'). Se puede retomar sin cambiar sus claves.');
  slot.uploaded=true;save();
 }

 config.services=state.slots.filter(slot=>slot.uploaded).map(slot=>({binding:'SPACE_'+slot.id.replace(/-/g,'_'),service:'institucion-'+slot.id}));if(account==='64fe2c23ffcccf1fbf86fb33428eae86'&&process.env.CLOUDFLARE_API_TOKEN&&await guardWorker(account,'puntual-institucion','1a711ce1-9750-4643-a645-81d0a7d6221b'))config.services.push({binding:'SPACE_kolel_melajim',service:'puntual-institucion'});saveConfig();run(['deploy']);
 console.log('Portal publicado: '+state.url+'\nEspacios preparados: '+state.slots.filter(x=>x.uploaded).length+'. Las instituciones se configuran desde ese enlace; no reciben tokens.');
}catch(error){console.error('No se completó: '+(error.status!==undefined?'Falló una operación de publicación. Revisa los recursos antes de repetir; no se imprimen credenciales.':error.message||'error'));process.exitCode=1}
