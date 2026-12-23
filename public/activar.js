const workspaceBase=new URL('./',location.href).pathname;

const dialogStack=[];
window.addEventListener('popstate',()=>{while(dialogStack.length&&dialogStack.at(-1).dataset.navigationId!==history.state?.appDialog){const dialog=dialogStack.pop();if(dialog.open)dialog.close()}});
function showAppDialog(dialog){
 const id=crypto.randomUUID();dialog.dataset.navigationId=id;
 const close=document.createElement('button');close.type='button';close.className='dialog-close';close.setAttribute('aria-label','Cerrar ventana');close.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';close.onclick=()=>dialog.close();dialog.prepend(close);
 dialogStack.push(dialog);history.pushState({...history.state,appDialog:id},'',location.href);
 dialog.addEventListener('close',()=>{const index=dialogStack.indexOf(dialog);if(index>=0)dialogStack.splice(index,1);if(history.state?.appDialog===id)history.back()},{once:true});dialog.showModal();
}

let feedbackId=0;
function popupMessage(message,ok=false){
 const existing=document.querySelector('#feedbackDialog');if(existing?.open){existing.querySelector('#feedbackTitle').textContent=ok?'Listo':'No se pudo completar';existing.querySelector('#feedbackBody').textContent=message;return}
 const dialog=document.createElement('dialog');dialog.id='feedbackDialog';dialog.className='feedback-dialog';
 const title=document.createElement('h2');title.id='feedbackTitle';title.textContent=ok?'Listo':'No se pudo completar';
 const body=document.createElement('p');body.id='feedbackBody';body.textContent=message;
 const button=document.createElement('button');button.type='button';button.textContent='Entendido';
 dialog.setAttribute('aria-labelledby',title.id);dialog.setAttribute('aria-describedby',body.id);dialog.append(title,body,button);document.body.append(dialog);
 const previous=document.activeElement;button.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{dialog.remove();if(previous?.isConnected)previous.focus({preventScroll:true})},{once:true});showAppDialog(dialog);button.focus({preventScroll:true});
}
function clearFieldError(input){const id=input.dataset.errorId;if(id){document.getElementById(id)?.remove();const refs=(input.getAttribute('aria-describedby')||'').split(' ').filter(v=>v&&v!==id);if(refs.length)input.setAttribute('aria-describedby',refs.join(' '));else input.removeAttribute('aria-describedby');delete input.dataset.errorId}input.removeAttribute('aria-invalid')}
function fieldError(input,message){if(!input)return;clearFieldError(input);const error=document.createElement('small');error.id='fieldError'+(++feedbackId);error.className='field-error';error.setAttribute('aria-live','polite');error.textContent=message;input.dataset.errorId=error.id;input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby')||'')+' '+error.id).trim());const anchor=input.closest('.password-control')||input;anchor.after(error)}
function fieldProblem(input){
 if(input.disabled||['hidden','submit','button','reset'].includes(input.type))return '';
 const value=String(input.value||''),v=input.validity;
 if(v.valueMissing||(input.required&&!['checkbox','radio','file'].includes(input.type)&&!value.trim()))return 'Completa este campo.';
 if(!value)return '';
 if(v.badInput)return 'Escribe un valor válido.';
 if(input.minLength>0&&value.length<input.minLength)return 'Escribe al menos '+input.minLength+' caracteres.';
 if(input.maxLength>0&&value.length>input.maxLength)return 'Usa como máximo '+input.maxLength+' caracteres.';
 if(v.patternMismatch)return input.name==='username'?'Usa de 3 a 40 caracteres: letras, números, espacios, punto, guion o guion bajo.':input.name==='code'?'Escribe el código de 6 dígitos.':'Revisa el formato de este campo.';
 if(v.typeMismatch)return input.type==='email'?'Escribe un correo válido.':'Revisa el formato de este campo.';
 if(v.rangeUnderflow)return 'El mínimo permitido es '+input.min+'.';
 if(v.rangeOverflow)return 'El máximo permitido es '+input.max+'.';
 if(v.stepMismatch)return 'Elige un valor válido para este campo.';
 if(v.customError)return input.validationMessage;
 if(input.name==='name'&&(value.trim().length>100))return 'Usa como máximo 100 caracteres.';
 if(input.name==='start_day'&&input.form?.id==='staffForm'&&Date.parse(value)-Date.now()>366*86400000)return 'El inicio laboral no puede estar a más de un año.';
 return '';
}
function validateForm(form){
 let first;
 for(const input of form.querySelectorAll('input,select,textarea')){clearFieldError(input);const problem=fieldProblem(input);if(problem){fieldError(input,problem);first ||= input}}
 const confirmation=form.elements.namedItem('confirm'),password=form.elements.namedItem('next')||form.elements.namedItem('password');
 if(confirmation&&password&&confirmation.value!==password.value){fieldError(confirmation,'Las contraseñas no coinciden.');first ||= confirmation}
 if(first){first.focus({preventScroll:true});first.scrollIntoView({block:'nearest',behavior:'auto'});return false}return true;
}
function formFailure(form,error){
 const message=error.message||'No se pudo completar. Intenta nuevamente.';let name=error.field;
 if(!name&&/contraseñas no coinciden/i.test(message))name='confirm';
 if(!name&&/usuario (ya existe|existente)/i.test(message))name='username';
 if(!name&&/no se puede cambiar su inicio/i.test(message))name='start_day';
 if(!name&&/contraseña/i.test(message)&&form.id==='passwordForm')name='current';
 if(!name&&/contraseña/i.test(message)&&['passkeyForm','removePasskey'].includes(form.id))name='password';
 if(!name&&/frase de activación/i.test(message))name='secret';
 const input=name&&form.elements.namedItem(name);
 if(input){fieldError(input,message);input.focus({preventScroll:true});input.scrollIntoView({block:'nearest',behavior:'auto'})}else popupMessage(message);
}
function prepareFeedbackForms(root){root.querySelectorAll('form').forEach(form=>{form.noValidate=true});}
document.addEventListener('input',e=>{if(e.target.matches('input,select,textarea')){clearFieldError(e.target);if(e.target.name==='password'||e.target.name==='next'){const c=e.target.form?.elements.namedItem('confirm');if(c)clearFieldError(c)}}});
document.addEventListener('focusout',e=>{const input=e.target;if(!input.matches('input,select,textarea')||!input.form||!input.value)return;const problem=fieldProblem(input);if(problem)fieldError(input,problem)});

prepareFeedbackForms(document);
const unlock=document.querySelector('#unlock'),activate=document.querySelector('#activate'),status=document.querySelector('#status');let activationSecret='',googleProof;
async function send(path,data){const r=await fetch(workspaceBase+'api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const j=await r.json();if(!r.ok){const error=Error(j.error||'No se pudo completar');error.field=j.field;throw error}return j}
unlock.onsubmit=async e=>{e.preventDefault();if(!validateForm(e.target))return;const btn=unlock.querySelector('button:not(.password-eye)');btn.disabled=true;btn.setAttribute('aria-busy','true');try{activationSecret=unlock.elements.secret.value;const info=await send('setup-info',{secret:activationSecret});unlock.reset();unlock.hidden=true;document.querySelector('#chooseGoogle').hidden=!info.google;activate.hidden=info.google;status.textContent=''}catch(err){formFailure(e.target,err)}finally{btn.disabled=false;btn.removeAttribute('aria-busy')}};
activate.onsubmit=async e=>{e.preventDefault();if(!validateForm(e.target))return;const btn=activate.querySelector('button:not(.password-eye)');btn.disabled=true;btn.setAttribute('aria-busy','true');try{const result=await send('activate',{secret:activationSecret,password:activate.elements.password.value,...(googleProof?{google:googleProof}:{})});activationSecret='';activate.reset();try{localStorage.setItem('equipo:'+workspaceBase,result.device)}catch{}location.replace(workspaceBase)}catch(err){if(err.field==='google'){activate.hidden=true;document.querySelector('#chooseGoogle').hidden=false;status.textContent=err.message}else formFailure(e.target,err)}finally{btn.disabled=false;btn.removeAttribute('aria-busy')}};
document.querySelector('#googleActivate').onclick=async event=>{const button=event.currentTarget;button.disabled=true;status.textContent='';try{googleAccess.go(workspaceBase,'activar',await send('google/start',{}),{secret:activationSecret})}catch(error){status.textContent=error.message;button.disabled=false}};
const googleBack=googleAccess.back(workspaceBase);
if(googleBack?.secret){activationSecret=googleBack.secret;unlock.hidden=true;if(googleBack.error){document.querySelector('#chooseGoogle').hidden=false;status.textContent=googleBack.error}else{googleProof=googleBack.google;let mail='';try{mail=JSON.parse(atob(googleProof.token.split('.')[1].replaceAll('-','+').replaceAll('_','/'))).email}catch{}document.querySelector('#chosen').textContent='Vas a entrar con '+mail+'.';activate.hidden=false}}else if(googleBack)status.textContent='Abre otra vez tu enlace de activación.';

const eyeIcon=hidden=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'+(hidden?'<path d="m3 3 18 18"/>':'')+'</svg>';
function passwordEyes(){document.querySelectorAll('.secret-input').forEach(input=>{if(input.dataset.hasEye)return;input.dataset.hasEye='true';const wrap=document.createElement('span');wrap.className='password-control';input.replaceWith(wrap);wrap.append(input);const b=document.createElement('button');b.type='button';b.className='password-eye';b.setAttribute('aria-label','Mostrar contraseña');b.setAttribute('aria-pressed','false');b.innerHTML=eyeIcon(true);let show=false;b.onclick=()=>{show=!show;input.classList.toggle('is-shown',show);b.setAttribute('aria-label',show?'Ocultar contraseña':'Mostrar contraseña');b.setAttribute('aria-pressed',String(show));b.innerHTML=eyeIcon(!show)};wrap.append(b)})}

passwordEyes();

const activationFragment=new URLSearchParams(location.hash.slice(1));if(activationFragment.get('nombre')){try{sessionStorage.setItem('altaNombre:'+workspaceBase,activationFragment.get('nombre').slice(0,80))}catch{}}const activationToken=activationFragment.get('activar');if(activationToken){const input=document.querySelector('#unlock [name=secret]');if(input){input.value=activationToken;history.replaceState(history.state,'',location.pathname);document.querySelector('#unlock').requestSubmit()}}
