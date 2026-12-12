import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
const path=new URL('../surface_multi_clip_review_page.html',import.meta.url);
function boot(){
 assert.ok(existsSync(path),'multi-rep review template missing');
 const template=readFileSync(path,'utf8'),clips=[{id:'clip-01',sessionId:'synthetic',sourceSha256:'a'.repeat(64),previewWidth:100,previewHeight:100,times:Array.from({length:180},(_,j)=>j/30),sheets:Array.from({length:12},(_,i)=>`s${i}.jpg`),video:'original.mp4'}];
 const nodes=new Map(),loads=[],exports=[];
 const node=id=>({id,value:id==='clip'?'0':id==='side'||id==='band'?'unknown':'',checked:false,disabled:false,textContent:'',replaceChildren(){},getContext(){return {drawImage(){}}},click(){if(this.href)exports.push(this.href);this.onclick?.();}});
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id)},createElement:()=>node('a')};
 class Img{set src(v){loads.push(this)}}class B{constructor(parts){this.data=parts.join('')}}
 vm.runInNewContext(template.split('<script>')[1].split('</script>')[0].replace('__PRIVATE_CLIP_METADATA__',JSON.stringify({tile:4,clips})),{document,Image:Img,Option:class{},Blob:B,URL:{createObjectURL:b=>b.data,revokeObjectURL(){}},setTimeout:()=>{}});
 const q=id=>document.getElementById(id),load=()=>loads.at(-1).onload();
 function choose(i){q('scrub').value=String(i);q('scrub').oninput();load()}
 function attest(){q('reviewer').value='reviewer-a';for(const id of ['independent','full','athlete'])q(id).checked=true;}
 function rep(a,b){choose(a);q('start').onclick();choose(b);q('end').onclick();q('save').onclick()}
 return {q,load,choose,attest,rep,exports,loads};
}
test('records two ordered timings even with unknown anatomy and exports only after final count attestation',()=>{
 const {q,load,attest,rep,exports}=boot();load();attest();rep(29,31);rep(89,91);q('export').onclick();assert.equal(exports.length,0);
 q('allReps').checked=true;q('finish').onclick();q('export').onclick();const r=JSON.parse(exports[0]);assert.equal(r.schema,'dc-private-multi-clip-review-v1');const rows=r.reviews[0].repetitions;assert.equal(rows.length,2);assert.deepEqual(rows.map(x=>x.bottomWindowFrames),[[29,31],[89,91]]);assert.ok(rows.every(x=>x.side==='unknown'&&x.projectedDepthBand===null));
});
test('rejects overlapping rep ranges and preserves explicit unknown timing',()=>{
 const {q,load,attest,rep,exports}=boot();load();attest();rep(29,31);rep(30,32);q('uncertain').onclick();q('allReps').checked=true;q('finish').onclick();q('export').onclick();const rows=JSON.parse(exports[0]).reviews[0].repetitions;assert.equal(rows.length,2);assert.equal(rows[1].bottomWindowFrames,null);
});
