import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,symlinkSync,existsSync,rmSync} from 'node:fs';
import path from 'node:path';import {spawnSync} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
mkdirSync(path.resolve('tmp'),{recursive:true});
const root=mkdtempSync(path.resolve('tmp/provision-'));
try{
 mkdirSync(root+'/tools');mkdirSync(root+'/node_modules');mkdirSync(root+'/node_modules/.bin');
 for(const file of ['tools/institucion.mjs','institution.mjs','pras-policy.mjs','mfa.mjs','hebrew.mjs','schema.sql','wrangler.toml'])copyFileSync(file,root+'/'+file);
 for(const name of ['web-push','@resvg'])symlinkSync(path.resolve('node_modules',name),root+'/node_modules/'+name);
 const account='a'.repeat(32),uuid='11111111-2222-3333-4444-555555555555';
 writeFileSync(root+'/node_modules/.bin/wrangler',`#!/usr/bin/env node
import fs from 'node:fs';const a=process.argv.slice(2),event=a.slice(0,a.indexOf('--config'));fs.appendFileSync('calls.jsonl',JSON.stringify(event)+'\\n');if(process.env.MOCK_FAILURE){console.error('PRIVATE-TRANSPORT-DETAIL');process.exit(1)}if(a[0]==='d1'&&a[1]==='list')console.log(JSON.stringify(process.env.MOCK_EXISTING?[{name:'institucion-centro-prueba'}]:[]));if(a[0]==='d1'&&a[1]==='create')console.log('database_id = "${uuid}"');if(a[0]==='deploy')console.log('https://institucion-centro-prueba.operador.workers.dev');if(a[0]==='secret'){const x=JSON.parse(fs.readFileSync(0,'utf8'));if(Object.keys(x).length!==5)process.exit(2);console.log('Secrets saved')}
`,{mode:0o700});
 writeFileSync(root+'/package.json','{"type":"module"}');
 writeFileSync(root+'/config.json',JSON.stringify({name:'Centro Prueba',slug:'centro-prueba',contact:'mailto:soporte@centro.org',settings:{calendar:'civil',holidays:'none',theme:'navy'}}));
 const run=(publish=false,env={})=>spawnSync(process.execPath,['tools/institucion.mjs','--config','config.json',...(publish?['--publicar']:[])],{cwd:root,encoding:'utf8',env:{...process.env,CLOUDFLARE_ACCOUNT_ID:account,...env}});
 let result=run();assert.equal(result.status,0,result.stderr);assert.equal(existsSync(root+'/calls.jsonl'),false);assert.equal(existsSync(root+'/instalaciones/centro-prueba/estado-privado.json'),false);
 result=run(true,{MOCK_EXISTING:'1'});assert.equal(result.status,1);assert.match(result.stderr,/Ya existe una base/);
 result=run(true);assert.equal(result.status,0,result.stderr);const state=JSON.parse(readFileSync(root+'/instalaciones/centro-prueba/estado-privado.json')),access=readFileSync(root+'/instalaciones/centro-prueba/ACCESO-PRIVADO.txt','utf8');assert.equal(state.database_id,uuid);assert.equal(state.account_id,account);assert.match(access,/#activar=/);for(const secret of Object.values(state.secrets)){assert.ok(secret.length>=27);assert.equal(result.stdout.includes(secret),false)}
 result=run(true);assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(readFileSync(root+'/instalaciones/centro-prueba/estado-privado.json')).secrets,state.secrets);const commands=readFileSync(root+'/calls.jsonl','utf8').trim().split('\n').map(JSON.parse);assert.equal(commands.filter(x=>x[0]==='d1'&&x[1]==='create').length,1);
 result=run(true,{CLOUDFLARE_ACCOUNT_ID:'b'.repeat(32)});assert.equal(result.status,1);assert.match(result.stderr,/cuenta no coincide/);
 result=run(true,{MOCK_FAILURE:'1'});assert.equal(result.status,1);assert.equal(result.stderr.includes('PRIVATE-TRANSPORT-DETAIL'),false);
 const db=new DatabaseSync(':memory:'),seed=readFileSync(root+'/instalaciones/centro-prueba/inicializar.sql','utf8');db.exec(seed);db.prepare("UPDATE settings SET value=? WHERE key='branding'").run('{"name":"Nombre editado"}');db.exec(seed);assert.equal(JSON.parse(db.prepare("SELECT value FROM settings WHERE key='branding'").get().value).name,'Nombre editado');const icon=JSON.parse(db.prepare("SELECT value FROM settings WHERE key='institution'").get().value);assert.equal(icon.calendar,'civil');db.close();
 console.log('PASS provisioning: plan without remote resources, ownership guards, isolated credentials, repeatable update, private activation, redacted failures and seed preservation. Cloudflare CLI simulated; no live requests.');
}finally{rmSync(root,{recursive:true,force:true})}
