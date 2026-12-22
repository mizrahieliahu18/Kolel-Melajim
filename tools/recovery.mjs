// A dedicated, stable 256-bit root key permits recovery on a fresh runner.
// No key or credential is ever written to a public repository.
import {createHmac,createECDH} from 'node:crypto';
import {base32} from '../mfa.mjs';
export function recovery(account,scope,key=process.env.PORTAL_MASTER_KEY){
 if(!key)return null;
 if(!/^[a-f0-9]{64}$/i.test(key))throw Error('PORTAL_MASTER_KEY debe tener exactamente 64 caracteres hexadecimales aleatorios.');
 const derive=(label)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(['portal-recovery-v1',account,scope,label])).digest();
 const hex=(label)=>derive(label).toString('hex');
 const vapid=()=>{for(let i=0;i<100;i++){const ec=createECDH('prime256v1');try{ec.setPrivateKey(derive('vapid-'+i));return {VAPID_PUBLIC_KEY:ec.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:derive('vapid-'+i).toString('base64url')}}catch{}}throw Error('No se pudo derivar la clave VAPID.')};
 return {hex,dbSuffix:hex('database').slice(0,20),secrets:()=>({CODE_SECRET:hex('code')+hex('code-extra').slice(0,32),SETUP_SECRET:hex('setup'),ADMIN_TOTP_SECRET:base32(derive('totp').subarray(0,20)),...vapid()})};
}
// Refuse to overwrite a Worker unless its DB is the one recovered for this scope.
export async function guardWorker(account,worker,expected){
 if(!process.env.CLOUDFLARE_API_TOKEN)throw Error('La recuperación requiere CLOUDFLARE_API_TOKEN.');
 const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker+'/settings',{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},signal:AbortSignal.timeout(15000),redirect:'error'});
 if(response.status===404)return false;
 if(!response.ok)throw Error('No se pudo comprobar la propiedad del Worker.');
 const data=await response.json();
 if(!data.success||!expected||!data.result?.bindings?.some(b=>b.name==='DB'&&b.type==='d1'&&(b.database_id||b.id)===expected))throw Error('Se bloqueó un Worker que no corresponde a la base recuperada.');
 return true;
}
