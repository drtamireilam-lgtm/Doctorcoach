// Only for the 320x240 indexed synthetic fixture in browser-simple-model-smoke.
// Verify decoded content and presentation times after MediaRecorder compression.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const width=320,height=240,stride=width*height*3;
function indexAt(frame){
 // Average the lower portion of each stripe, away from text and the ruler.
 let id=0;
 for(let bit=0;bit<8;bit++){
  let total=0;
  for(let y=155;y<195;y++)for(let x=85+20*bit;x<95+20*bit;x++){
   total+=frame[3*(y*width+x)];
  }
  const gray=total/400;
  assert.ok(Math.abs(gray-128)>35,'ambiguous synthetic frame code');
  if(gray>128)id|=1<<bit;
 }
 return id;
}

function markers(frame){
 // The mock skeleton is cyan. Require a green line on the left margin
 // and a red disc near the final dragged position, allowing chroma loss.
 let line=false,red=0;
 for(let y=128;y<=136;y++){
  let count=0;
  for(let x=10;x<70;x++){
   const k=3*(y*width+x);
   if(frame[k+1]>frame[k]+45&&frame[k+1]>frame[k+2]+35)count++;
  }
  if(count>40)line=true;
 }
 for(let y=87;y<=105;y++)for(let x=113;x<=131;x++){
  const k=3*(y*width+x);
  if(frame[k]>frame[k+1]+65&&frame[k]>frame[k+2]+65)red++;
 }
 assert.equal(line,red>=20,'incomplete or displaced marker pair');
 return line;
}

export function checkIndexedExport(path){
 const options={maxBuffer:128*1024*1024,timeout:30000};
 const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0',
  '-show_entries','stream=width,height:frame=best_effort_timestamp_time','-of','json',path],options));
 assert.equal(probe.streams[0].width,width);assert.equal(probe.streams[0].height,height);
 const pixels=execFileSync('ffmpeg',['-nostdin','-v','error','-i',path,'-map','0:v:0',
  '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],options);
 assert.equal(pixels.length,probe.frames.length*stride);
 const rows=probe.frames.map((f,i)=>{
  const frame=pixels.subarray(i*stride,(i+1)*stride);
  return {at:Number(f.best_effort_timestamp_time),id:indexAt(frame),marked:markers(frame)};
 });
 assert.ok(rows.length>0&&rows.every((r,i)=>Number.isFinite(r.at)&&(!i||r.at>=rows[i-1].at)));
 const start=rows.findIndex(r=>r.marked);
 assert.ok(start>0&&rows.slice(0,start).some(r=>r.id<35),'missing approach or markers');
 const end=rows.findIndex((r,i)=>i>start&&!r.marked);
 assert.ok(end>start,'markers never cleared');
 assert.ok(rows.slice(start,end).every(r=>r.id===35),'markers on the wrong decoded frame');
 assert.ok(rows.slice(end).every(r=>!r.marked),'markers reappeared after the freeze');
 const hold=rows[end].at-rows[start].at;
 assert.ok(hold>=1.25&&hold<=2.2,'unexpected duration of the 1.7 second freeze: '+hold);
 assert.ok(rows.slice(end).some(r=>r.id>35&&r.id<65),'missing ascent');
 assert.equal(rows.at(-1).id,65,'wrong summary frame');
 return {frames:rows.length,markedFrames:end-start,holdSeconds:Number(hold.toFixed(3)),sourceIndex:35,summaryIndex:65};
}
