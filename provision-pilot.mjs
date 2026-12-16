import webpush from 'web-push';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {base32} from './mfa.mjs';
const setup=process.env.PILOT_SETUP_SECRET||'';
if(setup.length<32)throw Error('Falta SETUP_SECRET de al menos 32 caracteres en GitHub');
const args=['--config','wrangler.toml'];
const wrangler='./node_modules/.bin/wrangler';
const raw=execFileSync(wrangler,['secret','list',...args],{encoding:'utf8'});
const names=JSON.parse(raw.slice(raw.indexOf('['))).map(x=>x.name);
const values={SETUP_SECRET:setup};
if(!names.includes('CODE_SECRET'))values.CODE_SECRET=randomBytes(48).toString('hex');
if(!names.includes('ADMIN_TOTP_SECRET'))values.ADMIN_TOTP_SECRET=base32(randomBytes(20));
if(!names.includes('VAPID_PUBLIC_KEY')||!names.includes('VAPID_PRIVATE_KEY')){const pair=webpush.generateVAPIDKeys();values.VAPID_PUBLIC_KEY=pair.publicKey;values.VAPID_PRIVATE_KEY=pair.privateKey}
for(const v of Object.values(values))console.log('::add-mask::'+v);
execFileSync(wrangler,['secret','bulk',...args],{input:JSON.stringify(values),stdio:['pipe','pipe','pipe']});
console.log('Secretos cifrados configurados; las claves existentes se conservaron.');
