import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const template=readFileSync(new URL('../surface_clip_review_page.html',import.meta.url),'utf8');
const clips=[0,1].map(i=>({id:'clip-0'+(i+1),sessionId:'synthetic',sourceSha256:String(i).repeat(64),previewWidth:100,previewHeight:100,times:Array.from({length:33},(_,j)=>j/30),sheets:['s1.jpg','s2.jpg','s3.jpg'],video:'clip.mp4'}));
function boot(){
 const nodes=new Map(),loads=[],exports=[];
 const node=id=>({id,value:id==='clip'?'0':id==='side'||id==='band'?'unknown':'',checked:false,disabled:false,textContent:'',replaceChildren(){},getContext(){return {drawImage(){}}},click(){if(this.href)exports.push(this.href);this.onclick?.();}});
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id)},createElement:()=>node('a')};
 class Img{set src(v){loads.push(this)}}
 class B{constructor(parts){this.data=parts.join('')}}
 const context={document,Image:Img,Option:class{},Blob:B,URL:{createObjectURL:b=>b.data,revokeObjectURL(){}},setTimeout:()=>{}};
 vm.runInNewContext(template.split('<script>')[1].split('</script>')[0].replace('__PRIVATE_CLIP_METADATA__',JSON.stringify({tile:4,clips})),context);
 const q=id=>document.getElementById(id);
 function load(){loads.at(-1).onload()}
 function choose(i){q('scrub').value=String(i);q('scrub').oninput();load()}
 function attest(){q('reviewer').value='reviewer-a';for(const id of ['independent','full','athlete','same','camera'])q(id).checked=true;q('side').value='left';q('band').value='below-image-line'}
 return {q,loads,exports,load,choose,attest};
}
test('exact indexed loaded frame, range and private JSON output',()=>{
 const {q,load,choose,attest,exports}=boot();assert.equal(q('start').disabled,true);load();attest();
 choose(15);q('start').onclick();choose(18);q('end').onclick();q('save').onclick();
 assert.match(q('progress').textContent,/1 מתוך 2/);q('export').onclick();const out=JSON.parse(exports[0]);
 assert.equal(out.schema,'dc-private-clip-review-v1');assert.deepEqual(out.reviews[0].bottomWindowFrames,[15,18]);assert.equal(out.reviews[0].sourceSha256,'0'.repeat(64));assert.equal(out.reviews[0].side,'left');
});
test('stale sprite cannot select unrendered frame, and uncertain is explicit',()=>{
 const {q,loads,load,attest,exports}=boot();load();attest();
 q('scrub').value='17';q('scrub').oninput();q('scrub').value='32';q('scrub').oninput();loads.at(-2).onload();
 assert.equal(q('start').disabled,true);q('start').onclick();load();q('uncertain').onclick();q('export').onclick();
 const out=JSON.parse(exports[0]);assert.equal(out.reviews[0].bottomWindowFrames,null);assert.equal(out.reviews[0].cameraSuitable,false);
});
test('refuses incomplete and overlong intervals',()=>{
 const {q,load,choose,attest,exports}=boot();load();q('save').onclick();assert.match(q('status').textContent,/כינוי/);
 attest();choose(0);q('start').onclick();choose(32);q('end').onclick();q('save').onclick();q('export').onclick();assert.equal(exports.length,0);
});
