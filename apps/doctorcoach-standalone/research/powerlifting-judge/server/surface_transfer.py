"""Experimental local visual correspondence, not anatomy recognition.
A manually estimated template can be matched in unseen images. A correspondence
may be clothing, a plate or a rack; scores are not visibility or correctness.
No learned model, official judgment, or release eligibility is claimed.
"""
import math,json
from pathlib import Path
import numpy as np
from PIL import Image
from surface_dataset import sha

def texture(a):
    rgb=np.asarray(a.convert('RGB'),dtype=np.float32)/255
    gray=rgb.mean(axis=2)
    gx=np.gradient(gray,axis=1); gy=np.gradient(gray,axis=0)
    return np.stack([gray, gx*2, gy*2, (rgb[:,:,0]-rgb[:,:,1])*.8,(rgb[:,:,2]-rgb[:,:,1])*.8],axis=2)

def patch(img,pt,r):
    x,y=map(round,pt);w,h=img.size
    if x-r<0 or y-r<0 or x+r>=w or y+r>=h:return None
    return img.crop((x-r,y-r,x+r+1,y+r+1))

def ncc_map(image,template):
    """Valid normalized correlation using FFT convolution and integral sums.
    Center each feature channel separately (resistant to brightness offsets).
    """
    a=texture(image);b=texture(template);H,W,C=a.shape;h,w,_=b.shape
    if h>H or w>W:return None
    b=b-b.mean(axis=(0,1),keepdims=True)
    norm=float(np.square(b).sum())
    if norm<.15:return None
    shape=(H+h-1,W+w-1)
    kernel=np.fft.rfft2(b[::-1,::-1],s=shape,axes=(0,1))
    corr=np.fft.irfft2((np.fft.rfft2(a,s=shape,axes=(0,1))*kernel).sum(axis=2),s=shape,axes=(0,1))[h-1:H,w-1:W]
    def rectsum(q):
        p=np.pad(np.cumsum(np.cumsum(q.astype(np.float64),axis=0),axis=1),((1,0),(1,0),(0,0)))
        return p[h:,w:]-p[:-h,w:]-p[h:,:-w]+p[:-h,:-w]
    sums=rectsum(a);ss=rectsum(a*a)
    energy=np.maximum(0,(ss-sums*sums/(h*w)).sum(axis=2))
    return np.divide(corr,np.sqrt(norm*energy),out=np.full_like(corr,-1.),where=energy>.15).clip(-1,1)

def match(image,template,*,region=None,scales=(1.,),minimum=.73,margin=.055):
    if template is None:return {'status':'unverified','reason':'missing-template'}
    W,H=image.size
    box=(0,0,W,H) if region is None else tuple(map(int,region))
    x0,y0,x1,y1=box
    if not 0<=x0<x1<=W or not 0<=y0<y1<=H:return {'status':'unverified','reason':'invalid-region'}
    crop=image.crop(box); candidates=[]
    for scale in scales:
        if not .5<=scale<=2:raise ValueError('Invalid scale')
        w=max(9,round(template.width*scale)//2*2+1);h=max(9,round(template.height*scale)//2*2+1)
        m=ncc_map(crop,template.resize((w,h),Image.Resampling.BILINEAR))
        if m is None:continue
        # Keep spatially distinct peaks, not nearby samples of the same ridge.
        for _ in range(3):
            i=int(np.argmax(m));y,x=divmod(i,m.shape[1]);score=float(m[y,x])
            candidates.append({'pointPx':[x+x0+(w-1)/2,y+y0+(h-1)/2],'score':score,'scale':scale})
            rad=max(5,round(min(w,h)*.55))
            m[max(0,y-rad):y+rad+1,max(0,x-rad):x+rad+1]=-1
    candidates.sort(key=lambda p:p['score'],reverse=True)
    if not candidates:return {'status':'unverified','reason':'low-texture'}
    best=candidates[0];second=next((p for p in candidates[1:] if math.dist(p['pointPx'],best['pointPx'])>max(5,template.width*.55)),None)
    separation=best['score']-(second['score'] if second else -1)
    result={'best':best,'distinctPeakMargin':separation}
    if best['score']<minimum:return {**result,'status':'unverified','reason':'weak-match'}
    if separation<margin:return {**result,'status':'unverified','reason':'ambiguous-match'}
    return {**result,'status':'correspondence-candidate','reason':None}

def transfer_pair(source,target,marks,r=12,region=None):
    """Target annotations are never consumed. Scale search is not a pose model."""
    rs={}
    for key,p in marks.items():
        t=patch(source,p,r)
        rs[key]=match(target,t,region=region,scales=(.7,.85,1.,1.2,1.45),minimum=.76,margin=.07)
    accepted=all(v['status']=='correspondence-candidate' for v in rs.values())
    if accepted:
        a,b=[v['best']['pointPx'] for v in rs.values()]
        points=list(marks.values());ratio=math.dist(a,b)/max(1,math.dist(*points))
        # A generic pair geometry sanity check, not anatomy.
        if not .45<=ratio<=2.2:accepted=False
    return {'status':'pair-candidate' if accepted else 'unverified','matches':rs,'hipCrease':None,'topOfKnee':None,'anatomicalDepthVerified':False,'officialJudgment':None,'releaseEligible':False}

def follow(source,target,point,seed_image,seed_point,r=10,search=28):
    """Track adjacent images with a reverse check and immutable first template.
    One failed step terminates the chain, rather than silently reacquiring.
    """
    W,H=target.size;x,y=map(round,point)
    rect=(max(0,x-search-r),max(0,y-search-r),min(W,x+search+r+1),min(H,y+search+r+1))
    base=patch(source,point,r)
    res=match(target,base,region=rect,minimum=.78,margin=.05)
    if res['status']!='correspondence-candidate':return res
    p=res['best']['pointPx'];a,b=map(round,p)
    rev=match(source,patch(target,p,r),region=(max(0,x-search-r),max(0,y-search-r),min(source.width,x+search+r+1),min(source.height,y+search+r+1)),minimum=.78,margin=.05)
    if rev['status']!='correspondence-candidate' or math.dist(rev['best']['pointPx'],point)>2.5:
        return {**res,'status':'unverified','reason':'reverse-check-failed'}
    original=patch(seed_image,seed_point,r)
    local=patch(target,p,r)
    if original is None or local is None:return {**res,'status':'unverified','reason':'missing-seed-patch'}
    score=ncc_map(local,original)
    if score is None or float(score[0,0])<.62:return {**res,'status':'unverified','reason':'seed-appearance-drift'}
    return {**res,'reverseErrorPx':math.dist(rev['best']['pointPx'],point),'seedScore':float(score[0,0])}

def read_image(root,f):
    root=Path(root).resolve();p=(root/f['image']).resolve()
    if not p.is_relative_to(root) or sha(p)!=f['imageSha256']:raise ValueError('Image digest mismatch')
    with Image.open(p) as im:
        if im.size!=(f['width'],f['height']):raise ValueError('Dimension mismatch')
        return im.convert('RGB')

def benchmark(doc,root):
    rows=doc['frames'];refs=[x for x in rows if x.get('previousEstimate',{}).get('status')=='provisional']
    # Exactly one reference-centre frame per source, selected from the review kit
    # not by an automatic depth detector. Hold target estimates back until scoring.
    groups={}
    for f in rows:groups.setdefault(f['sourceSha256'],[]).append(f)
    results=[];tracking=[]
    for source in refs:
        img=read_image(root,source);e=source['previousEstimate'];marks={'hip':e['hipCreasePx'],'knee':e['topOfKneePx']}
        for digest,group in groups.items():
            if digest==source['sourceSha256']:continue
            target=sorted(group,key=lambda f:f['timestamp'])[len(group)//2]
            out=transfer_pair(img,read_image(root,target),marks)
            ref=target.get('previousEstimate')
            errors=None
            if ref:
                errors={}
                for k,field in [('hip','hipCreasePx'),('knee','topOfKneePx')]:
                    match_=out['matches'][k]
                    errors[k]=math.dist(match_['best']['pointPx'],ref[field]) if 'best' in match_ else None
            results.append({'sourceFrame':source['frameId'],'targetFrame':target['frameId'],'targetReferenceWasNotUsedForMatching':True,'targetReferenceErrorsPx':errors,**out})
        # Each direction begins at the original estimated frame. No unobserved
        # frame is labelled; comparison is limited to kit's sampled image times.
        group=sorted(groups[source['sourceSha256']],key=lambda f:f['timestamp'])
        j=next(i for i,f in enumerate(group) if f['frameId']==source['frameId'])
        for direction in [-1,1]:
            prev=img;points=marks.copy()
            for i in range(j+direction,len(group) if direction>0 else -1,direction):
                f=group[i];im=read_image(root,f);m={k:follow(prev,im,p,img,marks[k]) for k,p in points.items()}
                ok=all(v['status']=='correspondence-candidate' for v in m.values())
                tracking.append({'sourceFrame':source['frameId'],'targetFrame':f['frameId'],'direction':direction,'pairTracked':ok,'matches':m})
                if not ok:break
                points={k:v['best']['pointPx'] for k,v in m.items()};prev=im
    return {'schema':'dc-surface-transfer-provisional-v1','transfers':results,'temporalChecks':tracking,'usesIndependentAnatomicalLabels':False,'timeSelection':'prior review-kit centres, not automatic timing','anatomicalDepthVerified':False,'releaseEligible':False}

if __name__=='__main__':
    import sys
    p=Path(sys.argv[1]);r=benchmark(json.loads(p.read_text()),p.parent)
    Path(sys.argv[2]).write_text(json.dumps(r,indent=2,allow_nan=False))
    print(json.dumps({'crossClipTransfers':len(r['transfers']),'pairCandidates':sum(x['status']=='pair-candidate' for x in r['transfers']),'temporalChecks':len(r['temporalChecks']),'pairsTracked':sum(x['pairTracked'] for x in r['temporalChecks']),'releaseEligible':False}))
