import {validateInstitution} from './institution.mjs';
import {validatePrasPolicy,defaultPrasPolicy} from './pras-policy.mjs';
const pending='{"pending":true}';
export async function onboardingAPI(r,e,a,b,{json,fail}){
 if(!['GET','POST'].includes(r.method))return fail('Método no autorizado.',405);
 if(a.role!=='admin')return fail('Solo el administrador puede configurar la institución.',403);
 const current=await e.DB.prepare("SELECT value FROM settings WHERE key='onboarding'").first();
 if(r.method==='GET')return json({required:current?.value===pending});
 if(current?.value!==pending)return fail('El asistente ya se completó. Usa Configuración para hacer cambios.',409);
 if(await e.DB.prepare("SELECT 1 FROM staff WHERE role='employee' UNION ALL SELECT 1 FROM attendance LIMIT 1").first())return fail('Esta instalación ya tiene datos. Usa Configuración.',409);
 let config,pras;try{config=validateInstitution(b.settings);pras=validatePrasPolicy(b.pras||{},defaultPrasPolicy)}catch(error){return fail(error.message)}
 const name=typeof b.name==='string'?b.name.trim():'';if(!name||name.length>80)return fail('Escribe el nombre de la institución, hasta 80 caracteres.',400,'name');
 const logo=b.logo||'/app-icon.svg',icon=b.icon_png||'',small=b.icon_small||'';
 if(logo!=='/app-icon.svg'&&(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)||logo.length>280000))return fail('Usa un logo PNG, JPG o WebP de hasta 200 KB.',400,'logo');
 if(icon&&(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(icon)||icon.length>800000))return fail('No se pudo preparar el icono. Vuelve a elegir el logo.',400,'logo');
 if(small&&(!/^data:image\/png;base64,iVBOR[A-Za-z0-9+/=]+$/.test(small)||small.length>210000))return fail('No se pudo preparar el icono pequeño.',400,'logo');
 const guard="EXISTS(SELECT 1 FROM settings WHERE key='onboarding' AND value=?)",set=(key,value)=>e.DB.prepare('INSERT INTO settings(key,value) SELECT ?,? WHERE '+guard+' ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE '+guard).bind(key,JSON.stringify(value),pending,pending),at=new Date().toISOString();
 const result=await e.DB.batch([set('branding',{name,logo,icon_png:icon,icon_small:small}),set('institution',config),set('pras-policy',pras),e.DB.prepare('INSERT INTO audit SELECT ?,?,?,?,?,? WHERE '+guard).bind(crypto.randomUUID(),a.id,at,'Completar alta','institución',name,pending),e.DB.prepare("UPDATE settings SET value=? WHERE key='onboarding' AND value=? RETURNING key").bind(JSON.stringify({pending:false,completed_at:at}),pending)]);
 if(!result.at(-1)?.results?.length)return fail('El asistente ya fue guardado desde otra ventana.',409);
 return json({ok:true});
}
