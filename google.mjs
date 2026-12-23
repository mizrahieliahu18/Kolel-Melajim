// Sign in with Google for the administrator. Only the signed identity is read: no password, contacts or mail.
// The client id is public by design; it is not a secret.
export const GOOGLE_CLIENT_ID='442428450806-h6t63hkpgp3e60p6j6fjfm2nkpk9fokq.apps.googleusercontent.com';
export const googleClient=e=>e.GOOGLE_CLIENT_ID??GOOGLE_CLIENT_ID;
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)),part=s=>JSON.parse(new TextDecoder().decode(decode(s)));
let keys=[],keysAt=0;
async function signingKey(kid){
 const find=()=>keys.find(k=>k.kid===kid&&k.kty==='RSA');
 if((!find()&&Date.now()-keysAt>60000)||Date.now()-keysAt>3600000){
  const r=await fetch('https://www.googleapis.com/oauth2/v3/certs',{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('certs');keys=(await r.json()).keys;keysAt=Date.now();
 }
 return find();
}
// Returns {sub,email} only for a token Google signed for this app, for this very attempt (nonce), still valid.
export async function verifyGoogle(token,client,nonce){
 try{
  if(!client||!nonce||typeof token!=='string'||token.length>3500)return null;
  const pieces=token.split('.');if(pieces.length!==3)return null;const head=part(pieces[0]),body=part(pieces[1]);
  if(head.alg!=='RS256')return null;const jwk=await signingKey(head.kid);if(!jwk)return null;
  const key=await crypto.subtle.importKey('jwk',{kty:'RSA',n:jwk.n,e:jwk.e},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(pieces[2]),new TextEncoder().encode(pieces[0]+'.'+pieces[1])))return null;
  const now=Date.now()/1000;
  if(!['https://accounts.google.com','accounts.google.com'].includes(body.iss)||body.aud!==client||body.nonce!==nonce||!(body.exp>now-60)||!(body.iat<now+300)||body.email_verified!==true||typeof body.sub!=='string'||!body.sub||typeof body.email!=='string')return null;
  return {sub:body.sub,email:body.email.toLowerCase().slice(0,254)};
 }catch{return null}
}
