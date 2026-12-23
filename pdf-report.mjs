import {currentInstitution} from './institution.mjs';
import {hebrewFont,hebrewGlyphs,hebrewWidths,hebrewMetrics} from './hebrew-font.mjs';
const latin=s=>String(s??'').normalize('NFC').replace(/[–—]/g,'-').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/…/g,'...').replace(/[^\x20-\x7e\xa0-\xff]/g,'?');
// Helvetica has no Hebrew: those runs use the embedded font, drawn right to left inside the line.
const hebrewRun=/[\u05d0-\u05ea\u05be\u05f3\u05f4]+(?:[ "'][\u05d0-\u05ea\u05be\u05f3\u05f4]+)*/g;
function show(value,font,size){
 const s=String(value??'').replace(/[\u0591-\u05bd\u05bf-\u05c7]/g,'');let out='',last=0;const plain=t=>t?'/'+font+' '+size+' Tf ('+escape(t)+') Tj ':'';
 for(const m of s.matchAll(hebrewRun)){out+=plain(s.slice(last,m.index))+'/F3 '+size+' Tf <'+[...m[0].replaceAll('"','\u05f4').replaceAll("'",'\u05f3')].reverse().map(c=>(hebrewGlyphs[c]??0).toString(16).padStart(4,'0')).join('')+'> Tj ';last=m.index+m[0].length}
 return out+plain(s.slice(last));
}
const escape=s=>latin(s).replaceAll('\\','\\\\').replaceAll('(','\\(').replaceAll(')','\\)');
const cash=n=>n==null?'Sin asignar':new Intl.NumberFormat(currentInstitution().locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100)+' '+currentInstitution().currency;
function wrap(text,width,size){const cap=Math.max(3,Math.floor(width/(size*.55))),parts=[];for(const line of String(text??'').split('\n')){let current='';for(let word of line.split(/\s+/)){while(word.length>cap){if(current){parts.push(current);current=''}parts.push(word.slice(0,cap));word=word.slice(cap)}if((current+' '+word).trim().length>cap){parts.push(current);current=word}else current=(current+' '+word).trim()}parts.push(current)}return parts}
export function pdfReport(data,period,brand,closedAt){
 const brandColor=currentInstitution().primary.slice(1).match(/../g).map(x=>(parseInt(x,16)/255).toFixed(3)).join(' ');
 const pages=[];let cmds=[],y=0;
 const text=(s,x,top,size=10,bold=false,color='0.10 0.22 0.22')=>cmds.push('BT '+color+' rg 1 0 0 1 '+x+' '+(842-top)+' Tm '+show(s,bold?'F2':'F1',size)+'ET');
 const rect=(x,top,w,h,c)=>cmds.push(c+' rg '+x+' '+(842-top-h)+' '+w+' '+h+' re f');
 const newPage=(title,subtitle='')=>{if(cmds.length)pages.push(cmds);cmds=[];rect(0,0,595,88,brandColor);text(brand,36,35,17,true,'1 1 1');text(title,36,58,12,true,'0.91 0.84 0.64');text(period.label+(subtitle?' | '+subtitle:''),36,76,9,false,'0.83 0.92 0.88');y=114};
 const ensure=(height,title)=>{if(y+height>790)newPage(title,'Continuación')};
 const paragraph=(s,bold=false)=>{const lines=wrap(s,523,10);ensure(lines.length*14+12,'Reporte mensual');for(const line of lines){text(line,36,y,10,bold);y+=14}y+=10};
 const table=(headers,rows,widths,title)=>{
  const heading=()=>{rect(36,y,523,29,'0.90 0.94 0.92');let x=42;headers.forEach((h,i)=>{wrap(h,widths[i]-12,8).slice(0,2).forEach((v,j)=>text(v,x,y+12+j*9,8,true));x+=widths[i]});y+=29};
  heading();
  for(const row of rows){const lines=row.map((v,i)=>wrap(v,widths[i]-12,9));const height=Math.max(29,...lines.map(v=>v.length*12+12));if(y+height>785){newPage(title,'Continuación');heading()}rect(36,y,523,height,'0.975 0.985 0.98');let x=42;lines.forEach((arr,i)=>{arr.forEach((v,j)=>text(v,x,y+14+j*12,9,i===0));x+=widths[i]});cmds.push('0.84 0.89 0.86 RG 0.4 w 36 '+(842-y-height)+' m 559 '+(842-y-height)+' l S');y+=height}y+=20;
 };
 newPage('Reporte mensual',closedAt?'Mes finalizado':'Pendiente de confirmar');
 paragraph(closedAt?'Importes confirmados. Reporte conservado al finalizar el mes.':'Los importes son provisionales hasta confirmar el mes.');
 const counts={Puntual:0,Retardo:0,'Sin registro':0,'No verificado':0};
 data.forEach(e=>e.rows.forEach(r=>{if(r.status in counts)counts[r.status]++}));
 paragraph('Asistencia del mes',true);
 table(['Puntuales','Retardos','Sin registro','No verificado'],[Object.values(counts).map(String)],[131,131,131,130],'Resumen de asistencia');
 const total=data.reduce((n,e)=>n+(e.payment?.netCents||0),0);
 paragraph('Total a pagar: '+cash(total),true);
 table(['Empleado','Monto mensual','Faltas','Descuento','Pras','Total a pagar'],data.map(e=>[e.user.name,cash(e.payment?.baseCents),String(e.payment?.absences??'—'),cash(e.payment?.discountCents),cash(e.payment?.sikumBonusCents||0),cash(e.payment?.netCents)]),[133,85,35,85,85,100],'Pagos del mes');
 paragraph('Sin registro y no verificado no acreditan por sí solos una ausencia física. Un día sin verificar se descuenta si su justificativo no fue aceptado.');
 for(const employee of data){
  newPage('Registros de asistencia',employee.user.name);
  paragraph(employee.user.name,true);
  paragraph('Pras del mes: '+(employee.payment?.sikumStatus||'Sin entregar')+' | Adicional aprobado: '+cash(employee.payment?.sikumBonusCents||0));
  if(employee.sikum?.submitted_at)paragraph('Entregado: '+employee.sikum.submitted_at.slice(0,10)+' | '+(employee.sikum.kind==='note'?'Nota escrita':employee.sikum.filename));
  paragraph('Monto mensual: '+cash(employee.payment?.baseCents)+' | Descuento: '+cash(employee.payment?.discountCents)+' | Total: '+cash(employee.payment?.netCents));
  table(['Fecha','Entrada','Llegada','Estado'],employee.rows.map(r=>[r.hebrew+'\n'+r.day,r.entry||employee.user.entry||'-',r.at?.slice(0,5)||'-',r.status]),[200,75,75,173],'Registros de '+employee.user.name);
  const incidents=employee.rows.filter(r=>r.incident);
  if(incidents.length){ensure(55,'Onasim');paragraph('Onasim',true);for(const r of incidents)paragraph(r.day+' | '+r.incident.status+' | '+r.incident.reason)}
 }
 if(cmds.length)pages.push(cmds);
 pages.forEach((p,i)=>{p.push('BT /F1 8 Tf 0.4 0.5 0.46 rg 1 0 0 1 36 25 Tm ('+escape(period.label+' | '+(i+1)+' / '+pages.length)+') Tj ET')});
 const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
 const file=Buffer.from(hebrewFont,'base64'),m=hebrewMetrics;objects.push('<< /Type /Font /Subtype /Type0 /BaseFont /NotoSansHebrew /Encoding /Identity-H /DescendantFonts [6 0 R] >>','<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoSansHebrew /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /W [0 ['+hebrewWidths.join(' ')+']] >>','<< /Type /FontDescriptor /FontName /NotoSansHebrew /Flags 4 /FontBBox ['+m.bbox.join(' ')+'] /ItalicAngle 0 /Ascent '+m.ascent+' /Descent '+m.descent+' /CapHeight 700 /StemV 100 /FontFile2 8 0 R >>',Buffer.concat([Buffer.from('<< /Length '+file.length+' /Length1 '+file.length+' >>\nstream\n'),file,Buffer.from('\nendstream')]));
 const pageIds=[];
 for(const p of pages){const id=objects.length;pageIds.push(id);objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents '+(id+1)+' 0 R >>');const stream=Buffer.from(p.join('\n'),'latin1');objects.push(Buffer.concat([Buffer.from('<< /Length '+stream.length+' >>\nstream\n'),stream,Buffer.from('\nendstream')]))}
 objects[2]='<< /Type /Pages /Count '+pageIds.length+' /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] >>';
 const buffers=[Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n','latin1')],offsets=[0];let size=buffers[0].length;
 for(let i=1;i<objects.length;i++){offsets.push(size);const b=Buffer.concat([Buffer.from(i+' 0 obj\n'),Buffer.isBuffer(objects[i])?objects[i]:Buffer.from(objects[i]),Buffer.from('\nendobj\n')]);buffers.push(b);size+=b.length}
 const xref=size;buffers.push(Buffer.from('xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF'));
 return new Uint8Array(Buffer.concat(buffers));
}
