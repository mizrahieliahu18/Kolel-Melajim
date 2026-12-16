// Run only on a trusted private computer; do not save the printed secret in the repository.
import {base32} from './mfa.mjs';
const secret=base32(crypto.getRandomValues(new Uint8Array(20)));
console.log('Clave secreta para autenticador (no compartir): '+secret);
console.log('Cuenta: Kolel Melajim / admin; tipo basado en tiempo; 6 cifras; 30 segundos; SHA1.');
console.log('Guardar esta clave en ADMIN_TOTP_SECRET como secreto de Cloudflare; no pegarla en chats.');
