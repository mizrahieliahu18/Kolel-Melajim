// Bindings are created only for inventory-backed institution workers.
export const slotBinding=id=>'SPACE_'+id.replace(/-/g,'_');
export const validSlug=s=>/^[a-z0-9][a-z0-9-]{2,40}$/.test(s);
const sessionName=slug=>'__Secure-sedarim-'+slug;
export async function workspaceRequest(r,e,space,slug,headers){
 const u=new URL(r.url),base='/i/'+slug+'/',binding=e[slotBinding(space.id)];
 if(!binding)return null;
 if(u.pathname===base.slice(0,-1))return new Response(null,{status:302,headers:{...headers,Location:base+u.search}});
 const tail=u.pathname.slice(base.length);
 if(!['GET','HEAD','POST'].includes(r.method)||tail.startsWith('/')||tail.includes('%')||tail.includes('..')||tail.includes('\\'))return new Response('No encontrado',{status:404,headers});
 if(r.method==='POST'&&r.headers.get('origin')!==u.origin)return new Response('Origen no autorizado',{status:403,headers});
 const upstream=new URL('/'+tail,u.origin);upstream.search=u.search;
 const h=new Headers(r.headers);h.delete('cookie');h.delete('authorization');h.delete('x-real-ip');
 const token=r.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(sessionName(slug)+'='))?.split('=')[1];
 // Someone already inside sees the logo of their institution; the book opens only on the way to signing in.
 const signedIn=/^[a-f0-9]{64}$/.test(token||'');if(signedIn)h.set('cookie','__Host-puntual='+token);
 const ip=r.headers.get('CF-Connecting-IP');if(ip)h.set('x-real-ip',ip);
 const response=await binding.fetch(new Request(upstream,{method:r.method,headers:h,body:['GET','HEAD'].includes(r.method)?undefined:r.body,duplex:'half',redirect:'manual'}));
 const out=new Headers(response.headers),set=out.get('set-cookie');out.delete('set-cookie');
 if(set){const match=set.match(/^__Host-puntual=([a-f0-9]{64}|); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=(\d+)$/);if(!match)throw Error('unexpected cookie');out.set('set-cookie',sessionName(slug)+'='+match[1]+'; Path='+base+'; HttpOnly; Secure; SameSite=Strict; Max-Age='+match[2])}
 // Program files keep the cache rule of the institution; everything personal is never stored.
 if(!/^[a-z-]+\.(js|css|woff2|png|svg)$/.test(tail)||/^(theme\.css|icon-|app-icon|apple-touch)/.test(tail))out.set('Cache-Control','no-store');
 if(response.status>=300&&response.status<400){const loc=out.get('location');if(loc){const dest=new URL(loc,u.origin);if(dest.origin!==u.origin)throw Error('unexpected redirect');out.set('location',base+dest.pathname.slice(1)+dest.search+dest.hash)}}
 if(['','index.html','activar','activar.html','offline.html'].includes(tail)&&out.get('content-type')?.includes('text/html')){
  const source=await response.text(),html=source.replace(/(href|src)="\/(?!\/)([^"]*)"/g,(_,attr,path)=>attr+'="'+(path==='manifest.json'?'/sedarim.webmanifest':path.startsWith('apple-touch-icon.png')?'/sedarim-192.png':base+path)+'"').replace(/<div class="boot">.*?<\/div><\/main>/s,boot=>signedIn?boot:'<div class="boot is-shared">'+(source.match(/<template id="book">(.*?)<\/template>/s)?.[1]||'')+'<p class="sr-only">Cargando…</p></div></main>');
  out.delete('content-length');out.delete('content-encoding');return new Response(html,{status:response.status,headers:out});
 }
 return new Response(response.body,{status:response.status,headers:out});
}
