const {JSDOM,VirtualConsole}=require('jsdom');
const fs=require('fs'),assert=require('assert/strict');
const errors=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
const html=fs.readFileSync(require('node:path').join(__dirname,'../dist/DoctorCoach-Powerlifting-Judge.html'),'utf8').replace('<script type="module">','<script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://local.test/',virtualConsole:vc,pretendToBeVisual:true,beforeParse(w){
 w.URL.createObjectURL=()=> 'blob:mock';w.URL.revokeObjectURL=()=>{};
 const h=w.HTMLMediaElement.prototype;
 for(const [k,v] of Object.entries({readyState:4,paused:true,seeking:false,duration:7.4}))Object.defineProperty(h,k,{configurable:true,get:()=>v});
 for(const [k,v] of Object.entries({videoWidth:1280,videoHeight:720}))Object.defineProperty(w.HTMLVideoElement.prototype,k,{configurable:true,get:()=>v});
 h.load=function(){this.dispatchEvent(new w.Event('loadeddata'))};h.pause=function(){};h.play=()=>Promise.resolve();
 w.HTMLElement.prototype.scrollIntoView=function(){};
 w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({getImageData:()=>({data:new Uint8ClampedArray(4)})},{get:(o,k)=>o[k]??(()=>{})});
 w.HTMLCanvasElement.prototype.getBoundingClientRect=()=>({x:0,y:0,left:0,top:0,width:720,height:405,right:720,bottom:405});
 }});
const w=dom.window,d=w.document,$=s=>d.querySelector(s);
function change(el){el.dispatchEvent(new w.Event('change',{bubbles:true}));}
function upload(){const el=$('#videoFile');Object.defineProperty(el,'files',{configurable:true,value:[new w.File(['test'],'test.webm',{type:'video/webm'})]});change(el);}
function check(id){const el=$(id);el.checked=true;change(el)}
function mark(k,x,y){$('[data-dl-mark='+k+']').click();$('#deadliftCanvas').dispatchEvent(new w.MouseEvent('click',{bubbles:true,clientX:x*720,clientY:y*405}));}
assert.deepEqual(errors,[]);
for(const [lift,count] of [['squat',3],['bench',4],['deadlift',4]]){
 $('[data-lift='+lift+']').click();upload();assert.equal(d.querySelectorAll('.simple-row').length,count);
 assert.equal($('#deadliftReview').hidden,lift!=='deadlift');
}
$('#deadliftReview').open=true;$('#deadliftCapture').click();assert.equal($('#deadliftCanvas').hidden,false);
mark('bar',.6,.65);mark('deltoid',.45,.25);
$('#deadliftFacing').value='right';change($('#deadliftFacing'));check('#deadliftFinish');check('#deadliftSide');
assert.equal($('#deadliftSave').disabled,true);check('#deadliftVisible');assert.equal($('#deadliftSave').disabled,false);$('#deadliftSave').click();
assert.equal($('[data-criterion=shoulders] .simple-state').dataset.state,'pass');
assert.equal($('.simple-light').dataset.light,'pending');
$('video').currentTime=3;$('#simpleAddRep').click();
assert.equal($('[data-criterion=shoulders] .simple-state').dataset.state,'unknown');
for(const row of d.querySelectorAll('.simple-row'))row.querySelector('.simple-verdicts button').click();
check('#simpleAllChecked');assert.equal($('.simple-light').dataset.light,'white');
assert.deepEqual(errors,[]);console.log('PASS mocked-media DOM flow: squat/bench/deadlift, marks, evidence gating, stale mark guard, white light');dom.window.close()
