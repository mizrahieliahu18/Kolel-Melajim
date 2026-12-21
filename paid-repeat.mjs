import {toHebrew,period,leap,civil} from './hebrew.mjs';
const epoch=s=>Math.floor(Date.parse(s+'T12:00:00Z')/86400000);
export const previousDay=s=>civil(epoch(s)-1);
function annualDate(anchor,year){let month=anchor.month;if(month===13)month=leap(year)?13:12;else if(month===12&&!leap(anchor.year))month=leap(year)?13:12;const p=period('H'+year+'-'+String(month).padStart(2,'0'));if(!p)return null;return civil(epoch(p.start)+Math.min(anchor.day,p.length)-1)}
export function expandPaidDays(rows,metadata,range,user){
 const rules=new Map(metadata.map(r=>[r.key.slice('paid-repeat:'.length),JSON.parse(r.value)]));
 const result=rows.filter(r=>!rules.has(r.id));
 for(const [id,meta] of rules){for(const version of meta.versions){if(!version.active||version.from>range.end||(version.to&&version.to<range.start))continue;const data=version.data;if(user&&data.user_id!==null&&data.user_id!==user)continue;
  const intervals=[];
  if(data.repeat==='annual'&&data.calendar==='civil'){
   const offset=Number(data.end_day.slice(0,4))-Number(data.start_day.slice(0,4));
   const at=(anchor,year)=>{const month=Number(anchor.slice(5,7)),day=Number(anchor.slice(8)),last=new Date(Date.UTC(year,month,0)).getUTCDate();return year+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(day,last)).padStart(2,'0')};
   for(let year=Math.max(Number(data.start_day.slice(0,4)),Number(range.start.slice(0,4))-1);year<=Number(range.end.slice(0,4))+1;year++)intervals.push([at(data.start_day,year),at(data.end_day,year+offset)]);
  }else if(data.repeat==='annual'){
   const start=toHebrew(data.start_day),end=toHebrew(data.end_day),offset=end.year-start.year;
   const from=Math.max(start.year,toHebrew(range.start).year-1),until=toHebrew(range.end).year+1;
   for(let year=from;year<=until;year++){const a=annualDate(start,year),b=annualDate(end,year+offset);if(a&&b&&a<=b)intervals.push([a,b])}
  }else intervals.push([data.start_day,data.end_day]);
  for(const [a,b] of intervals){const start=[a,version.from].sort().at(-1),end=version.to&&version.to<b?version.to:b;if(start<=end&&start<=range.end&&end>=range.start)result.push({...data,id,start_day:start,end_day:end})}
 }}return result;
}
export function makePaidVersion(data,from){return {active:true,from,to:null,data}}
export function updatePaidVersions(old,data,effective){const versions=old.versions.filter(v=>v.from<effective).map(v=>({...v,to:!v.to||v.to>=effective?previousDay(effective):v.to}));versions.push(data?makePaidVersion(data,effective):{active:false,from:effective,to:null});return {versions}}
