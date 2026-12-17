import assert from 'node:assert/strict';
import {toHebrew,period,civil,leap} from './hebrew.mjs';
import {expandPaidDays,makePaidVersion} from './paid-repeat.mjs';
const at=(year,month,day)=>civil(Math.floor(Date.parse(period('H'+year+'-'+String(month).padStart(2,'0')).start+'T12:00:00Z')/86400000)+day-1);
let count=0;
for(let anchor=5787;anchor<5800;anchor++){const start=at(anchor,10,15),end=at(anchor,10,20),data={id:'rule',user_id:null,start_day:start,end_day:end,kind:'Vacaciones',repeat:'annual'};const metadata=[{key:'paid-repeat:rule',value:JSON.stringify({versions:[makePaidVersion(data,start)]})}];for(let y=anchor;y<anchor+10;y++){const p=period('H'+y+'-10'),rows=expandPaidDays([],metadata,p);assert.equal(rows.length,1);assert.equal(toHebrew(rows[0].start_day).day,15);assert.equal(toHebrew(rows[0].end_day).day,20);assert.equal(toHebrew(rows[0].start_day).year,y);count++}}
// Month lengths vary; an annual day 30 becomes day 29 when needed.
const source=at(5787,9,30);assert.equal(toHebrew(source).day,30);const data={id:'short',user_id:null,start_day:source,end_day:source,kind:'Vacaciones',repeat:'annual'},metadata=[{key:'paid-repeat:short',value:JSON.stringify({versions:[makePaidVersion(data,source)]})}];for(let y=5787;y<5810;y++){const p=period('H'+y+'-09'),rows=expandPaidDays([],metadata,p);assert.equal(toHebrew(rows[0].start_day).day,Math.min(30,p.length));count++}
const plainYear=5788;assert.equal(leap(plainYear),false);const adar=at(plainYear,12,14),am=[{key:'paid-repeat:adar',value:JSON.stringify({versions:[makePaidVersion({id:'adar',user_id:null,start_day:adar,end_day:adar,repeat:'annual'},adar)]})}];const future=expandPaidDays([],am,{start:at(5790,7,1),end:at(5791,7,1)});assert.equal(toHebrew(future[0].start_day).month,leap(5790)?13:12);count++;
console.log(count+' comprobaciones de repetición hebrea: años variables, meses cortos y Adar.');
