const account=process.env.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN;
const desired='kolelmelajim',previous='mizrahieli18';
async function cf(path,method='GET',body){
 const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const result=await response.json();
 if(!response.ok||!result.success)throw Error('Cloudflare '+response.status+': '+JSON.stringify(result.errors));
 return result.result;
}
const current=await cf('/workers/subdomain');
console.log('Subdominio actual: '+current.subdomain);
if(current.subdomain!==desired){
 if(current.subdomain!==previous)throw Error('La cuenta ya tiene otro subdominio. No se modificó.');
 const scripts=await cf('/workers/scripts');
 const names=scripts.map(s=>s.id);
 console.log('Servicios de la cuenta: '+names.join(', '));
 if(names.some(n=>!['puntual-institucion','kolel-melajim-demo'].includes(n)))throw Error('Hay otros servicios en esta cuenta. No se modificó el subdominio.');
 await cf('/workers/subdomain','PUT',{subdomain:desired});
}
const verified=await cf('/workers/subdomain');
if(verified.subdomain!==desired)throw Error('El nuevo subdominio no quedó confirmado.');
console.log('DIRECCION_CONFIRMADA=https://puntual-institucion.'+verified.subdomain+'.workers.dev');
