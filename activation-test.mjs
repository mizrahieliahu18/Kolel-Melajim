import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {totp,base32} from './mfa.mjs';
const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
const wrap=(sql,args=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)});
const env={DB:{prepare:sql=>wrap(sql),batch:async statements=>{db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}},CODE_SECRET:'a'.repeat(64),SETUP_SECRET:'b'.repeat(64),ADMIN_TOTP_SECRET:base32(new TextEncoder().encode('12345678901234567890')),ASSETS:{fetch:async()=>new Response('publico')}};
const origin='https://test.example';
async function call(path,{data,ip='192.0.2.5',cookie='',authorization='',site=origin}={}){const r=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{'origin':site,'content-type':'application/json','CF-Connecting-IP':ip,cookie,authorization},body:data===undefined?undefined:JSON.stringify(data)}),env);const raw=r.headers.get('content-type')?.includes('json')?await r.json():new Uint8Array(await r.arrayBuffer());return {r,raw}}

const bad=await call('setup-info',{data:{secret:'wrong'}});assert.equal(bad.r.status,403);
const info=await call('setup-info',{data:{secret:env.SETUP_SECRET}});assert.equal(info.r.status,200);assert.ok(!JSON.stringify(info.raw).includes(env.ADMIN_TOTP_SECRET));
const wrong=await call('activate',{data:{secret:env.SETUP_SECRET,password:'adminPassword123!',code:'wrong'}});assert.equal(wrong.r.status,403);
const code=await totp(env.ADMIN_TOTP_SECRET,Math.floor(Date.now()/30000));
const activation=await call('activate',{data:{secret:env.SETUP_SECRET,password:'adminPassword123!',code}});assert.equal(activation.r.status,200);assert.match(activation.raw.key,/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
assert.equal((await call('setup-info',{data:{secret:env.SETUP_SECRET}})).r.status,409);
assert.equal((await call('activate',{data:{secret:env.SETUP_SECRET,password:'adminPassword123!',code}})).r.status,409);
assert.equal(db.prepare("SELECT COUNT(*) n FROM staff").get().n,1);
console.log('Activación: frase privada, TOTP, contraseña y bloqueo tras crear administrador verificados.');
