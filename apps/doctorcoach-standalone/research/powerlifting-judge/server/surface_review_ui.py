"""Create a local, blinded annotation UI; no network or data storage."""
import sys,json
from pathlib import Path
def build(root):
    root=Path(root);doc=json.loads((root/"manifest.json").read_text())
    # Omit provisional labels from reviewer view to avoid anchoring.
    public=[{k:f[k] for k in ("frameId","sourceSha256","frameIndex","timestamp","image","imageSha256","width","height")} for f in doc["frames"]]
    data=json.dumps(public).replace("<","\\u003c")
    page="""<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DoctorCoach — סקירת סממנים אנטומיים</title>
<style>
body{font-family:system-ui,sans-serif;background:#101923;color:#f4f7fb;margin:0;padding:16px}main{max-width:820px;margin:auto}h1{font-size:1.3rem}p{color:#b9c6d5;line-height:1.55}label{display:block;margin:10px 0}button,input,select{font:inherit;border:1px solid #465469;border-radius:8px;padding:9px;background:#18283b;color:#fff}button{cursor:pointer}button:disabled{opacity:.5}button.selected{border-color:#58a6ff;background:#224a70}#imageBox{position:relative;display:inline-block;max-width:100%;line-height:0}img{display:block;max-width:100%;max-height:68vw;object-fit:contain}#markers{position:absolute;inset:0;pointer-events:none}.mark{position:absolute;width:12px;height:12px;border-radius:100%;border:2px solid white;transform:translate(-50%,-50%)}.hip{background:#fa6464}.knee{background:#36cb83}.controls{display:flex;flex-wrap:wrap;gap:8px}.panel{border:1px solid #435268;border-radius:12px;padding:12px;margin:12px 0}small{color:#b6c1cf}
</style><main><h1>DoctorCoach — סקירת נקודות אנטומיות</h1>
<p>כלי פנימי לתוויות אימון בלבד. סמנו קפל ירך וחלק עליון של הברך באותו צד של המתחרה. אם המיקום מוסתר או לא ברור, אל תמציאו נקודה. לא מוצגים סימונים קודמים ולא נקבע PASS/FAIL.</p>
<div class=panel><label>כינוי הסוקר <input id=reviewer maxlength=64 placeholder="Reviewer A"></label>
<label><input type=checkbox id=independent> אני סוקר עצמאי; לא ראיתי את תוויות הסוקרים האחרים.</label></div>
<div class=controls><button id=prev>הקודם</button><button id=next>הבא</button><span id=counter></span></div>
<p id=frameInfo></p><div id=imageBox><img id=photo alt="פריים לסקירה"><div id=markers></div></div>
<div class=panel><label>צד אנטומי <select id=side><option value="">בחרו</option><option value=left>שמאל</option><option value=right>ימין</option></select></label>
<label><input type=checkbox id=athlete> זיהיתי את המתחרה, לא ספוטר.</label>
<label><input type=checkbox id=same> שני הסממנים באותו צד.</label>
<div class=controls><button id=hipBtn>סימון קפל ירך</button><button id=kneeBtn>סימון עליון של הברך</button></div>
<label>קפל ירך <select id=hipVis><option value=uncertain>לא ברור</option><option value=visible>גלוי</option><option value=occluded>מוסתר</option></select></label>
<label>עליון הברך <select id=kneeVis><option value=uncertain>לא ברור</option><option value=visible>גלוי</option><option value=occluded>מוסתר</option></select></label>
<div class=controls><button id=clear>נקה נקודות</button><button id=save>שמור סקירת פריים</button><button id=export>ייצוא סקירות JSON</button></div>
<p id=status role=status aria-live=polite></p></div></main>
<script>
const frames=__DATA__,reviews={},q=id=>document.getElementById(id);let i=0,active='hipCrease',points={hipCrease:null,topOfKnee:null};
const key=()=>frames[i].frameId;
function draw(){
 q('markers').replaceChildren();const f=frames[i];
 for(const [k,p] of Object.entries(points)){if(!p)continue;const d=document.createElement('span');d.className='mark '+(k==='hipCrease'?'hip':'knee');d.style.left=(100*p[0]/f.width)+'%';d.style.top=(100*p[1]/f.height)+'%';q('markers').append(d);}
 q('hipBtn').classList.toggle('selected',active==='hipCrease');q('kneeBtn').classList.toggle('selected',active==='topOfKnee');
}
function show(){
 const f=frames[i],r=reviews[key()];q('photo').src=f.image;q('counter').textContent=(i+1)+' / '+frames.length;
 q('frameInfo').textContent='זמן מקור: '+f.timestamp.toFixed(3)+' שניות · פריים '+f.frameIndex;
 q('prev').disabled=i===0;q('next').disabled=i===frames.length-1;
 points={hipCrease:r?.landmarks?.hipCrease?.pointPx??null,topOfKnee:r?.landmarks?.topOfKnee?.pointPx??null};
 q('hipVis').value=r?.landmarks?.hipCrease?.visibility??'uncertain';q('kneeVis').value=r?.landmarks?.topOfKnee?.visibility??'uncertain';
 q('side').value=r?.side??'';q('athlete').checked=r?.athleteConfirmed??false;q('same').checked=r?.sameSideConfirmed??false;
 draw();q('status').textContent=r?'סקירה שמורה':'טרם נשמרה סקירה';
}
q('photo').addEventListener('click',e=>{const f=frames[i],r=q('photo').getBoundingClientRect();if(!r.width||!r.height)return;
 const x=Math.max(0,Math.min(f.width-1,Math.round((e.clientX-r.left)/r.width*(f.width-1)))),y=Math.max(0,Math.min(f.height-1,Math.round((e.clientY-r.top)/r.height*(f.height-1))));
 points[active]=[x,y];q(active==='hipCrease'?'hipVis':'kneeVis').value='visible';draw();});
q('hipBtn').onclick=()=>{active='hipCrease';draw()};q('kneeBtn').onclick=()=>{active='topOfKnee';draw()};
for(const [id,k] of [['hipVis','hipCrease'],['kneeVis','topOfKnee']])q(id).onchange=()=>{if(q(id).value!=='visible')points[k]=null;draw()};
q('clear').onclick=()=>{points={hipCrease:null,topOfKnee:null};q('hipVis').value=q('kneeVis').value='uncertain';draw()};
q('prev').onclick=()=>{if(i>0){i--;show()}};q('next').onclick=()=>{if(i+1<frames.length){i++;show()}};
q('save').onclick=()=>{
 const reviewer=q('reviewer').value.trim();if(!reviewer){q('status').textContent='יש למלא כינוי סוקר.';return}
 if(!q('side').value&& (q('hipVis').value==='visible'||q('kneeVis').value==='visible')){q('status').textContent='יש לבחור צד.';return}
 const f=frames[i],landmarks={};
 for(const [k,id] of [['hipCrease','hipVis'],['topOfKnee','kneeVis']]){
  const visibility=q(id).value;if(visibility==='visible'&&!points[k]){q('status').textContent='סמן גלוי חייב לכלול נקודה.';return;}
  landmarks[k]={visibility,pointPx:visibility==='visible'?points[k]:null};
 }
 reviews[key()]={frameId:f.frameId,sourceSha256:f.sourceSha256,frameIndex:f.frameIndex,imageSha256:f.imageSha256,reviewerId:reviewer,independent:q('independent').checked,athleteConfirmed:q('athlete').checked,sameSideConfirmed:q('same').checked,side:q('side').value,landmarks};
 q('status').textContent='נשמרו '+Object.keys(reviews).length+' סקירות. יש לייצא בסיום.';
};
q('export').onclick=()=>{const data={schema:'dc-surface-review-export-v1',reviews:Object.values(reviews)};const b=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='surface-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
show();
</script>"""
    (root/"review.html").write_text(page.replace("__DATA__",data),encoding="utf-8")
if __name__=="__main__":build(sys.argv[1])
