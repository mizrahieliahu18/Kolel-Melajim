// Google returns here; hand the answer to the page that asked for it, only inside this site.
const answer=location.hash.slice(1),path=(new URLSearchParams(answer).get('state')||'').split(':')[1]||'';
location.replace(/^\/(i\/[a-z0-9-]+\/)?(activar)?$/.test(path)?path+'#google&'+answer:'/');
