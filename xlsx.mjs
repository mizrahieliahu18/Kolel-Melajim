const te=new TextEncoder();
const esc=v=>String(v??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const xml=s=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s;
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n});
function crc(a){let c=0xffffffff;for(let i=0;i<a.length;i++)c=(c>>>8)^crcTable[(c^a[i])&255];return (c^0xffffffff)>>>0}
function buf(n,values){const a=new Uint8Array(n),d=new DataView(a.buffer);for(const [offset,size,v] of values)size===2?d.setUint16(offset,v,true):d.setUint32(offset,v,true);return a}
function concat(a){let n=a.reduce((s,x)=>s+x.length,0),out=new Uint8Array(n),i=0;for(const x of a){out.set(x,i);i+=x.length}return out}
function zip(files){let pos=0;const data=[],central=[];for(const [name,content] of Object.entries(files)){const n=te.encode(name),v=te.encode(content),c=crc(v);const local=buf(30,[[0,4,0x04034b50],[4,2,20],[14,4,c],[18,4,v.length],[22,4,v.length],[26,2,n.length]]);data.push(local,n,v);central.push(buf(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[16,4,c],[20,4,v.length],[24,4,v.length],[28,2,n.length],[42,4,pos]]),n);pos+=local.length+n.length+v.length}const c=concat(central),count=Object.keys(files).length;return concat([...data,c,buf(22,[[0,4,0x06054b50],[8,2,count],[10,2,count],[12,4,c.length],[16,4,pos]])])}
export function xlsx(sheets){const files={};files['[Content_Types].xml']=xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
const rels=(rows)=>xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rows.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>');
files['_rels/.rels']=rels([['rId1','officeDocument','xl/workbook.xml']]);
files['xl/workbook.xml']=xml('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+esc(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
files['xl/_rels/workbook.xml.rels']=rels([...sheets.map((s,i)=>['rId'+(i+1),'worksheet','worksheets/sheet'+(i+1)+'.xml']),['rId'+(sheets.length+1),'styles','styles.xml']]);
const solid=c=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+c+'"/><bgColor indexed="64"/></patternFill></fill>';
const font=(color,bold=false,size=11)=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Calibri"/><family val="2"/></font>';
const xf=(fontId,fillId)=>'<xf numFmtId="0" fontId="'+fontId+'" fillId="'+fillId+'" borderId="0" xfId="0" applyFont="1" applyFill="1"/>';
files['xl/styles.xml']=xml('<styleSheet xmlns="'+ns+'"><fonts count="5">'+font('203438')+font('FFFFFF',true)+font('153F42',true,14)+font('197143',true)+font('925900',true)+'</fonts><fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+solid('18484A')+solid('F0F5F3')+solid('E4F4E9')+solid('FFF0D7')+solid('FBE9E6')+'</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">'+xf(0,0)+xf(1,2)+xf(2,0)+xf(0,3)+xf(3,4)+xf(4,5)+xf(0,6)+'<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
sheets.forEach((s,i)=>{
 const widths=s.name==='Resumen'?[29,15,15,17,19,20,19,28]:s.name==='Detalle'?[29,16,16,22,20,40,28,27,20]:[29,23,24,25,24,22,25,24,24,65];
 const last=String.fromCharCode(64+widths.length),end=Math.max(4,s.rows.length);
 const views='<sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A5" sqref="A5"/></sheetView></sheetViews>';
 const cols='<cols>'+widths.map((w,x)=>'<col min="'+(x+1)+'" max="'+(x+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols>';
 const rows=s.rows.map((r,y)=>'<row r="'+(y+1)+'"'+(y===3?' ht="24" customHeight="1"':'')+'>'+r.map((v,x)=>{
  const ref=String.fromCharCode(65+x)+(y+1);
  let style=y===3?1:y===0?2:y>3&&y%2===1?3:0;
  if(s.name==='Pagos estimados'&&y>3&&[1,3,4,6,7].includes(x)&&typeof v==='number')style=7;
  if(s.name==='Detalle'&&y>3&&x===4)style=v==='Puntual'?4:v==='Retardo'?5:v==='Sin registro'||v==='No verificado'?6:style;
  return typeof v==='number'?'<c r="'+ref+'" s="'+style+'"><v>'+v+'</v></c>':'<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';
 }).join('')+'</row>').join('');
 files['xl/worksheets/sheet'+(i+1)+'.xml']=xml('<worksheet xmlns="'+ns+'">'+views+cols+'<sheetData>'+rows+'</sheetData><autoFilter ref="A4:'+last+end+'"/></worksheet>');
});return zip(files)}
