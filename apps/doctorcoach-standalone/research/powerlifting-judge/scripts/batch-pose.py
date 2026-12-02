"""Offline batch runner for authorized local clips. No download or judging."""
import argparse, concurrent.futures, importlib.util, json, pathlib, re, sys
from multiprocessing import get_context

def init(model_path):
    global extractor, model
    spec=importlib.util.spec_from_file_location('dc_extractor',pathlib.Path(__file__).with_name('extract-pose.py'))
    extractor=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(extractor)
    extractor.cv2.setNumThreads(1)
    model=extractor.create_model(model_path)

def process(job):
    row, out=job
    row=dict(row); row['trace']=None; row['status']='missing-source'
    clip=row.get('clip')
    if not clip or not pathlib.Path(clip).is_file(): return row
    try:
        trace=extractor.extract_trace(clip,model,start=row.get('start',0),duration=row.get('duration',60),roi=row.get('roi'))
        p=out/(row['id']+'.json'); p.write_text(json.dumps(trace,allow_nan=False))
        row.update(trace=str(p),status='processed',frames=len(trace['samples']))
    except Exception as e:
        row.update(status='error',error=str(e)[:300])
    return row

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('manifest',type=pathlib.Path)
    p.add_argument('--model',required=True,type=pathlib.Path)
    p.add_argument('--out',required=True,type=pathlib.Path)
    p.add_argument('--workers',type=int,default=4)
    a=p.parse_args()
    rows=json.loads(a.manifest.read_text())
    ids=[r['id'] for r in rows]
    if len(set(ids))!=len(ids) or any(not isinstance(i,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,120}',i) for i in ids):
        p.error('Invalid attempt IDs')
    if not 1<=a.workers<=8: p.error('workers must be 1 to 8')
    out=a.out.resolve(); out.mkdir(parents=True,exist_ok=True)
    traces=out/'traces';traces.mkdir(exist_ok=True)
    results=[]
    with concurrent.futures.ProcessPoolExecutor(max_workers=a.workers,mp_context=get_context('spawn'),initializer=init,initargs=(str(a.model.resolve()),)) as pool:
        fs={pool.submit(process,(r,traces)):r for r in rows}
        for future in concurrent.futures.as_completed(fs):
            r=future.result();results.append(r)
            print(len(results),r['id'],r['status'],r.get('frames',0),flush=True)
    results.sort(key=lambda r:ids.index(r['id']))
    (out/'manifest-local.json').write_text(json.dumps(results,indent=2))
    print(json.dumps({s:sum(r['status']==s for r in results) for s in ['processed','missing-source','error']}))
if __name__=='__main__': main()
