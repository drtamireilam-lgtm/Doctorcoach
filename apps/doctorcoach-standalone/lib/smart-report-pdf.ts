import type {SmartReport} from './smart-reports.ts';
import {reportSectionTitle,reportTitle,reportValue,reportNum,reportNotes,type ReportLanguage} from './smart-report-presentation.ts';
export type JpegPage={bytes:Uint8Array;width:number;height:number};
const ascii=(s:string)=>new TextEncoder().encode(s);
const concat=(chunks:Uint8Array[])=>{const b=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let at=0;for(const c of chunks){b.set(c,at);at+=c.length;}return b;};
/** A minimal standards-compatible PDF with one JPEG image per A4 page.
 * All data remains in browser memory. No external PDF service or remote font. */
export function jpegPagesPdf(pages:JpegPage[]):Uint8Array{
 if(!pages.length||pages.length>50)throw Error('Invalid report page count');
 const chunks:Uint8Array[]=[ascii('%PDF-1.4\n')],offsets=[0];let length=chunks[0].length;
 const append=(b:Uint8Array)=>{chunks.push(b);length+=b.length;};
 const obj=(id:number,body:Uint8Array)=>{offsets[id]=length;append(ascii(id+' 0 obj\n'));append(body);append(ascii('\nendobj\n'));};
 obj(1,ascii('<< /Type /Catalog /Pages 2 0 R >>'));
 obj(2,ascii('<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>'));
 pages.forEach((p,i)=>{
  if(!p.bytes.length||p.width<1||p.height<1)throw Error('Invalid report image');
  const id=3+i*3,content=ascii('q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n');
  obj(id,ascii('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>'));
  obj(id+1,concat([ascii('<< /Length '+content.length+' >>\nstream\n'),content,ascii('endstream')]));
  obj(id+2,concat([ascii('<< /Type /XObject /Subtype /Image /Width '+p.width+' /Height '+p.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+p.bytes.length+' >>\nstream\n'),p.bytes,ascii('\nendstream')]));
 });
 const xref=length;append(ascii('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'));
 return concat(chunks);
}
const W=1240,H=1754,M=78,END=H-95;
const FAMILY='"DC Report Sans", Arial, sans-serif';
let fontLoad:Promise<void>|undefined;
function reportFonts(){
 if(!fontLoad)fontLoad=(async()=>{
  // The PDF export must not depend on device-specific Hebrew fallback fonts.
  for(const [weight,style] of [['400','regular'],['700','bold']]){
   const font=await new FontFace('DC Report Sans',`url(/report-fonts/dc-report-${style}.ttf)`,{weight}).load();
   document.fonts.add(font);
  }
 })().catch(error=>{fontLoad=undefined;throw error;});
 return fontLoad;
}
async function brandLogo(){const img=new Image();img.src='/branding/doctorcoach-original.png';await img.decode();if(!img.naturalWidth||!img.naturalHeight)throw Error('Logo not available');return img;}
function lines(ctx:CanvasRenderingContext2D,text:string,max:number){
 const out:string[]=[];let line='';
 for(const raw of text.split(/\s+/)){let word=raw;if(ctx.measureText(word).width>max){if(line){out.push(line);line='';}let part='';for(const char of Array.from(word)){if(part&&ctx.measureText(part+char).width>max){out.push(part);part=char;}else part+=char;}word=part;}
  if(line&&ctx.measureText(line+' '+word).width>max){out.push(line);line=word;}else line=line?line+' '+word:word;
 }if(line)out.push(line);return out.length?out:[''];
}
async function jpg(canvas:HTMLCanvasElement):Promise<JpegPage>{const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PDF image failed')),'image/jpeg',.9));return {bytes:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height};}
export async function makeSmartReportFile(report:SmartReport,language:ReportLanguage):Promise<File>{
 const rtl=language==='he',t=(h:string,e:string)=>rtl?h:e,logo=await brandLogo(),canvases:HTMLCanvasElement[]=[];
 await reportFonts();
 let canvas!:HTMLCanvasElement,ctx!:CanvasRenderingContext2D,y=0;
 const left=rtl?W-M:M,far=rtl?M:W-M;
 function text(value:string,x:number,at:number,size=27,bold=false,dir:CanvasDirection=rtl?'rtl':'ltr',align:CanvasTextAlign=rtl?'right':'left',color='#172033'){
  ctx.font=(bold?'700 ':'')+size+'px '+FAMILY;ctx.fillStyle=color;ctx.direction=dir;ctx.textAlign=align;ctx.textBaseline='top';ctx.fillText(value,x,at);
 }
 function newPage(){
  canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d')!;if(!ctx)throw Error('Canvas unavailable');canvases.push(canvas);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  const scale=Math.min(280/logo.naturalWidth,90/logo.naturalHeight),lw=logo.naturalWidth*scale,lh=logo.naturalHeight*scale;ctx.drawImage(logo,rtl?W-M-lw:M,45,lw,lh);
  text(reportTitle(report,language),left,155,40,true);
  text(report.current.start+' – '+report.current.end,left,212,25,false,'ltr',rtl?'right':'left');
  text(t('מול התקופה:','Compared with:'),left,246,25);text(report.previous.start+' – '+report.previous.end,left+(rtl?-205:205),246,25,false,'ltr',rtl?'right':'left');
  text('DoctorCoach',far,155,24,true,'ltr',rtl?'left':'right','#2563eb');
  ctx.fillStyle='#dce3ea';ctx.fillRect(M,292,W-2*M,2);y=320;
  text(t('עמוד ','Page ')+canvases.length+' · '+report.generatedAt.slice(0,10),W/2,H-55,22,false,rtl?'rtl':'ltr','center','#64748b');
 }
 function ensure(height:number){if(y+height>END)newPage();}
 function paragraph(value:string,size=25,bold=false,color='#334155'){ctx.font=(bold?'700 ':'')+size+'px '+FAMILY;const wrapped=lines(ctx,value,W-2*M);ensure(wrapped.length*(size+9)+10);for(const line of wrapped){text(line,left,y,size,bold,rtl?'rtl':'ltr',rtl?'right':'left',color);y+=size+9;}y+=8;}
 function heading(value:string){ensure(100);paragraph(value,33,true,'#1d4ed8');}
 newPage();
 if(report.scope==='coached')paragraph(t('דוח תוכנית משויכת','Assigned program report'),24,true);
 for(const s of report.sections){
  heading(reportSectionTitle(s.metric,language));
  if(!s.rows.length){paragraph(t('אין תיעוד זמין בתקופה זו.','No recorded data in this period.'));continue;}
  if(s.partial)paragraph(t('תצוגה חלקית','Partial data'),23,false,'#92400e');
  const columns=rtl?[W-78,W-530,W-770,W-1010]:[78,530,770,1010],valueAlign:CanvasTextAlign=rtl?'right':'left';
  function header(){text(t('מדד','Metric'),columns[0],y,24,true);text(t('תקופה נוכחית','Current'),columns[1],y,24,true);text(t('קודמת','Previous'),columns[2],y,24,true);text(t('שינוי','Change'),columns[3],y,24,true);y+=47;}
  header();
  for(const r of s.rows){
   ctx.font='26px '+FAMILY;const label=lines(ctx,rtl?r.he:r.en,420),current=lines(ctx,reportValue(r.current,r,language,r.currentCount),215),previous=lines(ctx,reportValue(r.previous,r,language,r.previousCount),215),delta=lines(ctx,(r.change!==null&&r.change>0?'+':'')+reportNum(r.change,language),140),height=Math.max(label.length,current.length,previous.length,delta.length)*35+23;
   if(y+height>END){newPage();heading(reportSectionTitle(s.metric,language));header();}
   label.forEach((line,i)=>text(line,columns[0],y+i*35,26));current.forEach((line,i)=>text(line,columns[1],y+i*35,25,true,'ltr',valueAlign));previous.forEach((line,i)=>text(line,columns[2],y+i*35,25,false,'ltr',valueAlign));delta.forEach((line,i)=>text(line,columns[3],y+i*35,25,false,'ltr',valueAlign));
   y+=height;ctx.fillStyle='#e2e8f0';ctx.fillRect(M,y-10,W-2*M,1);
  }
  y+=15;
 }
 if(report.strengthSeries.length){
  ensure(440);heading(t('מגמת משקל מתועד · ק״ג','Recorded load trend · kg'));
  const series=report.strengthSeries,colors=['#2563eb','#0f766e','#b45309'],values=series.flatMap(s=>s.points.map(p=>p.value)),max=Math.max(...values,1),x0=M+85,x1=W-M-10,top=y+25,bottom=y+300,dateStart=Date.parse(report.current.start),span=Math.max(86400000,Date.parse(report.current.end)-dateStart);
  ctx.strokeStyle='#cbd5e1';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x0,top);ctx.lineTo(x0,bottom);ctx.lineTo(x1,bottom);ctx.stroke();
  for(const [i,s] of series.entries()){ctx.strokeStyle=colors[i];ctx.fillStyle=colors[i];ctx.lineWidth=3;ctx.beginPath();for(const [j,p] of s.points.entries()){const x=x0+(Date.parse(p.day)-dateStart)/span*(x1-x0),y1=bottom-p.value/max*(bottom-top);j?ctx.lineTo(x,y1):ctx.moveTo(x,y1);}ctx.stroke();for(const p of s.points){const x=x0+(Date.parse(p.day)-dateStart)/span*(x1-x0),y1=bottom-p.value/max*(bottom-top);ctx.beginPath();ctx.arc(x,y1,5,0,Math.PI*2);ctx.fill();}}
  text(reportNum(max,language),x0-14,top,22,false,'ltr','right');text('0',x0-14,bottom-15,22,false,'ltr','right');text(report.current.start,x0,bottom+12,21,false,'ltr','left');text(report.current.end,x1,bottom+12,21,false,'ltr','right');
  y=bottom+57;series.forEach((s,i)=>{paragraph((i+1)+'. '+(rtl?s.he:s.en),23,true,colors[i]);});
 }
 heading(t('הערות לדוח','Report notes'));for(const note of reportNotes(report,language))paragraph(note,23);
 const pages=await Promise.all(canvases.map(jpg));const bytes=jpegPagesPdf(pages);
 return new File([bytes.buffer as ArrayBuffer],`DoctorCoach-${report.kind}-${report.current.start}-${report.current.end}.pdf`,{type:'application/pdf'});
}
