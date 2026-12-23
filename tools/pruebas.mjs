// Runs every automated suite. Each one uses an in-memory database and simulated providers.
import {spawnSync} from 'node:child_process';
const suites=['test','calendar-test','audit-security','notification-test','paid-repeat-test','incidents-vacations-test','reminder-test','sw-action-test','sikum-test','activation-test','push-diagnostic-test','portal-test','platform-test','provision-test','sedarim-test','recovery-test','arreglos-test','annual-test'];
const failed=[];
for(const name of suites){const r=spawnSync(process.execPath,['--no-warnings',name+'.mjs'],{stdio:'inherit'});if(r.status!==0)failed.push(name)}
if(failed.length){console.error('Fallaron: '+failed.join(', '));process.exit(1)}
console.log('Todas las pruebas pasaron: '+suites.length);
