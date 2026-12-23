const key='sedarim-spaces',slugPattern=/^[a-z0-9][a-z0-9-]{2,40}$/;
function saved(){try{return JSON.parse(localStorage.getItem(key)||'[]').filter(x=>slugPattern.test(x.slug)&&typeof x.name==='string')}catch{return[]}}
// Opened from the Kolel app: everything stays in that app, so there is nothing to install or create here.
const insideOther=!location.hostname.startsWith('portal-')&&location.hostname.endsWith('.workers.dev');
// The phone shortcut goes straight to registering.
const direct=new URL(location.href).searchParams.get('registro')==='ahora'?'?registro=ahora':'';
const items=saved(),container=document.querySelector('#spaces');
for(const item of items){const link=document.createElement('a');link.className='space';link.href='/i/'+item.slug+'/'+direct;const img=document.createElement('img');img.src='/i/'+item.slug+'/icon-192.png';img.alt='';img.onerror=()=>{const mark=document.createElement('span');mark.className='mark';mark.textContent=item.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();img.replaceWith(mark)};const label=document.createElement('strong');label.textContent=item.name;const arr=document.createElement('span');arr.className='arrow';arr.textContent='›';arr.setAttribute('aria-hidden','true');link.append(img,label,arr);container.append(link)}
if(items.length===1&&!new URL(location.href).searchParams.has('elegir'))location.replace('/i/'+items[0].slug+'/'+direct);else document.documentElement.classList.add('ready');
const form=document.querySelector('#join'),input=document.querySelector('#slug'),error=document.querySelector('#error');
form.onsubmit=async event=>{event.preventDefault();error.textContent='';let slug=input.value.trim().toLowerCase();if(slug.includes('/')){try{const u=new URL(slug,location.origin);slug=u.pathname.match(/^\/i\/([a-z0-9-]+)\/?$/)?.[1]||''}catch{slug=''}}if(!slugPattern.test(slug)){error.textContent='Escribe el nombre corto o el enlace que te dio tu institución.';return}const button=form.querySelector('button');button.disabled=true;try{const r=await fetch('/api/workspace?slug='+encodeURIComponent(slug));const data=await r.json();if(!r.ok)throw Error(data.error);location.href='/i/'+slug+'/'}catch(e){error.textContent=e.message||'No se pudo conectar.';button.disabled=false}};
const installed=()=>navigator.standalone||matchMedia('(display-mode: standalone)').matches;let offer;
const install=document.querySelector('#install'),dialog=document.querySelector('#guide');
if(!installed()&&!insideOther)install.hidden=false;if(insideOther)document.querySelector('a.quiet')?.remove();
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();offer=e});
window.addEventListener('appinstalled',()=>{install.hidden=true;dialog.close();offer=null});
install.onclick=async()=>{if(offer){const event=offer;offer=null;try{await event.prompt();if((await event.userChoice).outcome==='accepted')return}catch{}}const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);document.querySelector('#instructions').textContent=ios?'Abre en Safari, toca Compartir, elige Agregar a Inicio y confirma.':'Abre en Chrome, toca los tres puntos y selecciona Instalar aplicación o Agregar a pantalla principal.';dialog.showModal()};
document.querySelector('#close').onclick=document.querySelector('#understood').onclick=()=>dialog.close();
if('serviceWorker' in navigator&&isSecureContext&&!insideOther)navigator.serviceWorker.register('/sedarim-sw.js').catch(()=>{});
