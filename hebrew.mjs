// Fixed Hebrew calendar. Whole civil workdays use the local daytime Hebrew date.
const D=86400000;
const epochDay=s=>Math.floor(Date.parse(s+'T12:00:00Z')/D);
export const civil=n=>new Date(n*D).toISOString().slice(0,10);
export const leap=y=>((7*y+1)%19)<7;
function delay1(y){const months=Math.floor((235*y-234)/19),parts=12084+13753*months;let day=months*29+Math.floor(parts/25920);if((3*(day+1))%7<3)day++;return day}
function delay2(y){const a=delay1(y-1),b=delay1(y),c=delay1(y+1);return c-b===356?2:b-a===382?1:0}
const yearOffset=y=>delay1(y)+delay2(y);
// Correlate 1 Tishri 5787 = 2026-09-12; verified independently against ICU.
const E=epochDay('2026-09-12')-yearOffset(5787);
export const newYear=y=>E+yearOffset(y);
export const yearLength=y=>newYear(y+1)-newYear(y);
export const monthOrder=y=>[7,8,9,10,11,12,...(leap(y)?[13]:[]),1,2,3,4,5,6];
export function monthDays(y,m){if(!monthOrder(y).includes(m))throw Error('Mes hebreo inválido');if([2,4,6,10,13].includes(m))return 29;if(m===8)return yearLength(y)%10===5?30:29;if(m===9)return yearLength(y)%10===3?29:30;if(m===12&&!leap(y))return 29;return 30}
export const monthName=(y,m)=>({1:'Nisán',2:'Iyar',3:'Siván',4:'Tamuz',5:'Av',6:'Elul',7:'Tishrí',8:'Jeshván',9:'Kislev',10:'Tebet',11:'Shebat',12:leap(y)?'Adar I':'Adar',13:'Adar II'})[m];
export const hebrewId=(y,m)=>'H'+y+'-'+String(m).padStart(2,'0');
export function toHebrew(day){const n=epochDay(day);let y=new Date(n*D).getUTCFullYear()+3760;while(n>=newYear(y+1))y++;while(n<newYear(y))y--;let a=n-newYear(y);for(const m of monthOrder(y)){const len=monthDays(y,m);if(a<len)return {year:y,month:m,day:a+1,id:hebrewId(y,m),label:(a+1)+' de '+monthName(y,m)+' '+y};a-=len}throw Error('Fecha hebrea inválida')}
export function period(id,includeDays=true){if(!/^H(5[0-9]{3})-(0[1-9]|1[0-3])$/.test(id))return null;const [y,m]=id.slice(1).split('-').map(Number);if(!monthOrder(y).includes(m))return null;let n=newYear(y);for(const x of monthOrder(y)){if(x===m)break;n+=monthDays(y,x)}const len=monthDays(y,m);return {id,label:monthName(y,m)+' '+y,start:civil(n),end:civil(n+len-1),nextPayDate:civil(n+len),days:includeDays?Array.from({length:len},(_,i)=>civil(n+i)):undefined,length:len,hebrew:true}}
export function periods(today,count=60){let p=period(toHebrew(today).id,false),list=[];for(let i=0;i<count;i++){list.push(p);p=period(toHebrew(civil(epochDay(p.start)-1)).id,false)}return list}
export const validCivil=s=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(epochDay(s))&&civil(epochDay(s))===s;
export function holiday(h,mode='yomtov'){
 const {year:y,month:m,day:d}=h;
 if(m===7&&[1,2].includes(d))return 'Rosh Hashaná';
 if(m===7&&d===10)return 'Yom Kipur';
 if(m===7&&[15,16].includes(d))return 'Sucot';
 if(m===7&&[22,23].includes(d))return d===22?'Sheminí Atzeret':'Simjat Torá';
 if(m===1&&[15,16,21,22].includes(d))return 'Pésaj';
 if(m===3&&[6,7].includes(d))return 'Shavuot';
 if(mode!=='yomtov'&&m===7&&d>=17&&d<=21)return 'Jol Hamoed Sucot';
 if(mode!=='yomtov'&&m===1&&d>=17&&d<=20)return 'Jol Hamoed Pésaj';
 if(['chol_purim','all'].includes(mode)&&m===(leap(y)?13:12)&&d===14)return 'Purim';
 if(mode==='all'){
  if(m===9&&d>=25||m===10&&d<=8-(monthDays(y,9)-24))return 'Janucá';
  if(d===1||d===30)return 'Rosh Jodesh';
 }
 return '';
}
export function absenceEstimate(rate,absences,coveredDays=30){
 const units=Math.max(0,Math.min(30,coveredDays)),partial=units!==30;
 if(rate==null)return {baseCents:null,proportionalCents:null,dailyCents:null,discountCents:null,netCents:null,coveredDays:units,partial};
 const proportionalCents=Math.round(rate*units/30),discountCents=Math.min(proportionalCents,Math.round(rate*absences/30));
 return {baseCents:rate,proportionalCents,dailyCents:Math.round(rate/30),discountCents,netCents:proportionalCents-discountCents,coveredDays:units,partial}
}
