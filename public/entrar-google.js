// Shared by the app and the activation page: go to Google and come back to the same place.
window.googleAccess={
 go(base,page,{id,nonce,client},extra={}){
  const state=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')+':'+base+page;
  localStorage.setItem('google:'+base,JSON.stringify({id,state,at:Date.now(),...extra}));
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:client,response_type:'id_token',scope:'openid email',redirect_uri:location.origin+'/google',nonce,state,prompt:'select_account'}));
 },
 // Reads the answer once. Returns null when nobody was coming back from Google.
 back(base){
  if(!location.hash.startsWith('#google&'))return null;
  const answer=new URLSearchParams(location.hash.slice(8));history.replaceState(history.state,'',location.pathname+location.search);
  let saved;try{saved=JSON.parse(localStorage.getItem('google:'+base));localStorage.removeItem('google:'+base)}catch{}
  if(!saved||saved.state!==answer.get('state')||Date.now()-saved.at>900000)return {error:'No se completó. Vuelve a tocar Continuar con Google.'};
  const token=answer.get('id_token');return token?{...saved,google:{id:saved.id,token}}:{...saved,error:answer.get('error')==='access_denied'?'Cancelaste la entrada con Google.':'Google no pudo completar la entrada. Vuelve a intentarlo.'};
 }
};
