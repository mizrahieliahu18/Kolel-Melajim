import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,symlinkSync,existsSync,rmSync} from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {recovery} from './tools/recovery.mjs';
import {randomBytes} from 'node:crypto';
import webpush from 'web-push';
mkdirSync(path.resolve('tmp'),{recursive:true});
const root=mkdtempSync(path.resolve('tmp/recovery-'));
const account='a'.repeat(32),key=randomBytes(32).toString('hex'),other=randomBytes(32).toString('hex');
const original=recovery(account,'institution-a',key);
assert.deepEqual(original.secrets(),recovery(account,'institution-a',key).secrets());
assert.notDeepEqual(original.secrets(),recovery(account,'institution-b',key).secrets());
assert.notDeepEqual(original.secrets(),recovery(account,'institution-a',other).secrets());
assert.notDeepEqual(original.secrets(),recovery('b'.repeat(32),'institution-a',key).secrets());
assert.throws(()=>recovery(account,'institution-a','short'));
webpush.setVapidDetails('mailto:example@test.net',original.secrets().VAPID_PUBLIC_KEY,original.secrets().VAPID_PRIVATE_KEY);
try{
 for(const dir of ['tools','portal','node_modules','node_modules/.bin'])mkdirSync(root+'/'+dir);
 for(const file of ['tools/institucion.mjs','tools/portal.mjs','tools/recovery.mjs','portal/schema.sql','institution.mjs','pras-policy.mjs','mfa.mjs','hebrew.mjs','schema.sql','wrangler.toml'])copyFileSync(file,root+'/'+file);
 for(const name of ['web-push','@resvg'])symlinkSync(path.resolve('node_modules',name),root+'/node_modules/'+name);
 writeFileSync(root+'/package.json','{"type":"module"}');
 writeFileSync(root+'/cloud.json',JSON.stringify({dbs:[],workers:{},spaces:{}}));
 writeFileSync(root+'/config.json',JSON.stringify({slug:'instituciones',space_suffix:'operador.workers.dev',contact:'mailto:soporte@centro.org'}));
 writeFileSync(root+'/node_modules/.bin/wrangler',`#!/usr/bin/env node
import fs from 'node:fs';import {randomUUID} from 'node:crypto';
const a=process.argv.slice(2),cfg=JSON.parse(fs.readFileSync(a[a.indexOf('--config')+1],'utf8')),c=JSON.parse(fs.readFileSync('cloud.json','utf8')),save=()=>fs.writeFileSync('cloud.json',JSON.stringify(c));
if(a[0]==='d1'&&a[1]==='list')console.log(JSON.stringify(c.dbs));
if(a[0]==='d1'&&a[1]==='create'){const uuid=randomUUID();if(c.dbs.some(d=>d.name===a[2]))process.exit(4);c.dbs.push({name:a[2],uuid});save();if(process.env.INTERRUPT==='create')process.exit(8);console.log('database_id = "'+uuid+'"')}
if(a[0]==='d1'&&a[1]==='execute'&&a.includes('--command'))console.log(JSON.stringify([{success:true,results:Object.keys(c.spaces).map(id=>({id}))}]));
if(a[0]==='deploy'){c.workers[cfg.name]={db:cfg.d1_databases[0].database_id,secrets:c.workers[cfg.name]?.secrets};save();if(process.env.INTERRUPT==='deploy')process.exit(8);console.log('https://'+cfg.name+'.operador.workers.dev')}
if(a[0]==='secret'){c.workers[cfg.name].secrets=JSON.parse(fs.readFileSync(0,'utf8'));save();}
`,{mode:0o700});
 writeFileSync(root+'/mock-network.mjs',`import fs from 'node:fs';globalThis.fetch=async(url,options)=>{const c=JSON.parse(fs.readFileSync('cloud.json','utf8'));if(url.includes('/workers/scripts/')){const name=url.split('/').at(-2),w=c.workers[name];return w?Response.json({success:true,result:{bindings:[{name:'DB',type:'d1',id:w.db}]}}):new Response('',{status:404})}if(url.endsWith('/api/enrollment-status'))return Response.json({available:true});if(!url.endsWith('/api/operator/spaces'))throw Error('Unexpected URL');const data=JSON.parse(options.body);if(data.prepared!==true)throw Error('Missing verified readiness');if(c.spaces[data.id])throw Error('Existing slot must not be uploaded again');if(process.env.INTERRUPT==='preupload')throw Error('Connection lost before registration');c.spaces[data.id]={url:data.url,secret:data.secret};fs.writeFileSync('cloud.json',JSON.stringify(c));if(process.env.INTERRUPT==='upload')throw Error('Connection lost after commit');return Response.json({ok:true})}`);
 const run=(capacity=2,interrupt='',master=key)=>spawnSync(process.execPath,['tools/portal.mjs','--config','config.json','--cupos',String(capacity),'--publicar'],{cwd:root,encoding:'utf8',env:{...process.env,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:'mock-token',PORTAL_MASTER_KEY:master,TURNSTILE_SITE_KEY:'site',TURNSTILE_SECRET:'private',NODE_OPTIONS:'--import '+root+'/mock-network.mjs',INTERRUPT:interrupt}});
 const reset=()=>rmSync(root+'/instalaciones',{recursive:true,force:true}),cloud=()=>JSON.parse(readFileSync(root+'/cloud.json'));
 let r=run(2,'create');assert.equal(r.status,1);assert.equal(cloud().dbs.length,1);reset();
 r=run(2,'deploy');assert.equal(r.status,1);assert.equal(cloud().dbs.length,1);assert.equal(Object.keys(cloud().workers).length,1);reset();
 r=run(2,'preupload');assert.equal(r.status,1);assert.equal(Object.keys(cloud().spaces).length,0);assert.equal(cloud().dbs.length,2);reset();
 r=run(2,'upload');assert.equal(r.status,1);assert.equal(Object.keys(cloud().spaces).length,1);reset();
 r=run();assert.equal(r.status,0,r.stderr);const before=cloud();assert.equal(before.dbs.length,3);assert.equal(Object.keys(before.workers).length,3);assert.equal(Object.keys(before.spaces).length,2);reset();
 r=run();assert.equal(r.status,0,r.stderr);assert.deepEqual(cloud(),before);reset();
 r=run(3,'',other);assert.equal(r.status,1);assert.deepEqual(cloud(),before);reset();
 r=run(3);assert.equal(r.status,0,r.stderr);const after=cloud();assert.equal(after.dbs.length,4);for(const id of Object.keys(before.spaces))assert.deepEqual(after.spaces[id],before.spaces[id]);for(const name of Object.keys(before.workers))assert.deepEqual(after.workers[name],before.workers[name]);
 assert.equal(r.stdout.includes(key),false);assert.equal(r.stderr.includes(key),false);
 console.log('PASS recovery: fresh runner, interruption after DB creation, deployment and slot registration; stable secrets and VAPID, wrong key blocked, capacity expanded without duplication. Simulated Cloudflare.');
}finally{rmSync(root,{recursive:true,force:true})}
