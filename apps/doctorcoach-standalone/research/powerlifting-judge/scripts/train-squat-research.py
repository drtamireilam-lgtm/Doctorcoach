"""Research-only squat form classifier; group-disjoint holdout, no IPF verdict."""
import argparse,json,math, pathlib
import numpy as np
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import Pipeline
from sklearn.metrics import balanced_accuracy_score,confusion_matrix

FEATURES=['kneeLow','hipLow','femurLow','kneeRange','hipRange','torsoLeanHigh','kneeAsymmetry','hipAsymmetry']
VIEWS=['front','side','diagonal']
CS=[.01,.1,1.,10.]
def data(rows):
    x=np.array([[r['features'].get(k) if r['features'].get(k) is not None else np.nan for k in FEATURES] for r in rows],dtype=float)
    y=np.array([1 if r['quality']=='good' else 0 for r in rows])
    return x,y,np.array([r['group'] for r in rows])

def make(c):
    return Pipeline([('impute',SimpleImputer(strategy='median',keep_empty_features=True)),('scale',StandardScaler()),('classify',LogisticRegression(C=c,max_iter=2000,random_state=20261201,class_weight='balanced'))])

def evaluate(y,p,confidence=.6):
    pred=(p>=.5).astype(int)
    covered=np.maximum(p,1-p)>=confidence
    cm=confusion_matrix(y,pred,labels=[0,1]).tolist()
    return dict(n=len(y),balancedAccuracy=float(balanced_accuracy_score(y,pred)) if len(set(y))==2 else None,accuracy=float(np.mean(y==pred)),confusionBadGood=cm,confidenceThreshold=confidence,confidentN=int(covered.sum()),confidentAccuracy=float(np.mean(y[covered]==pred[covered])) if covered.any() else None)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('features',type=pathlib.Path)
    p.add_argument('--out',required=True,type=pathlib.Path)
    a=p.parse_args()
    raw=json.loads(a.features.read_text()); rows=raw['rows']
    groups={}
    for r in rows:
        if r['quality'] not in ['good','bad'] or r['view'] not in VIEWS or r['split'] not in ['development','holdout']: p.error('Invalid research row')
        old=groups.setdefault(r['group'],r['split'])
        if old!=r['split']: p.error('Participant leaked into holdout')
    models={}; reports={}; predictions=[]
    for view in VIEWS:
        viewrows=[r for r in rows if r['view']==view]
        dev=[r for r in viewrows if r['split']=='development' and r.get('usable')]
        hold=[r for r in viewrows if r['split']=='holdout' and r.get('usable')]
        info={'total':len(viewrows),'devUsable':len(dev),'holdoutUsable':len(hold),'holdoutTotal':sum(r['split']=='holdout' for r in viewrows)}
        if len({r['group'] for r in dev})<5 or len({r['quality'] for r in dev})<2 or not hold:
            reports[view]={**info,'status':'insufficient-data'};continue
        x,y,g=data(dev); xt,yt,gt=data(hold)
        # Development-only group cross-validation. Holdout never enters selection.
        cv=GroupKFold(n_splits=5)
        scores={}
        for c in CS:
            scores[c]=[]
            for train,val in cv.split(x,y,g):
                if len(set(y[train]))<2 or len(set(y[val]))<2:continue
                m=make(c);m.fit(x[train],y[train]);scores[c].append(balanced_accuracy_score(y[val],m.predict(x[val])))
        valid=[c for c in CS if scores[c]]
        if not valid: reports[view]={**info,'status':'insufficient-cv'};continue
        best=max(valid,key=lambda c:(float(np.mean(scores[c])),-c))
        m=make(best);m.fit(x,y);pt=m.predict_proba(xt)[:,1]
        info.update(status='trained-research-only',selectedC=best,developmentCV={str(c):float(np.mean(scores[c])) for c in valid},holdout=evaluate(yt,pt))
        # Compare with an intentionally weak projection-only reference, only in side view.
        # Generic form labels are not evidence of legal depth.
        if view=='side':
            valid=[i for i,r in enumerate(hold) if r['features']['femurLow'] is not None]
            if valid:
                yv=yt[valid]; pp=np.array([float(hold[i]['features']['femurLow']<90) for i in valid])
                info['projectedFemurOnlyReference']=evaluate(yv,pp)
        reports[view]=info
        models[view]=dict(features=FEATURES,impute=m['impute'].statistics_.tolist(),mean=m['scale'].mean_.tolist(),scale=m['scale'].scale_.tolist(),coef=m['classify'].coef_[0].tolist(),intercept=float(m['classify'].intercept_[0]),trainingParticipants=len(set(g)),status='research-only')
        predictions += [dict(id=r['id'],view=view,sourceQuality=r['quality'],pGood=float(v),abstained=bool(max(v,1-v)<.6)) for r,v in zip(hold,pt)]
    total_holdout=sum(r['split']=='holdout' for r in rows)
    usable_predictions=[r for r in predictions if not r['abstained']]
    summary=dict(total=len(rows),processed=sum(r['status']=='processed' for r in rows),totalFrames=sum(r.get('frames',0) for r in rows),measuredFrames=sum(r.get('measured',0) for r in rows),participants=len(groups),developmentParticipants=sum(v=='development' for v in groups.values()),holdoutParticipants=sum(v=='holdout' for v in groups.values()),candidateClipCount=sum(r.get('candidates',0)>0 for r in rows),usable=sum(bool(r.get('usable')) for r in rows),holdoutTotal=total_holdout,holdoutPredicted=len(predictions),holdoutConfident=len(usable_predictions),holdoutConfidentCorrect=sum((r['pGood']>=.5)==(r['sourceQuality']=='good') for r in usable_predictions),officialAccuracy=None)
    out=a.out;out.mkdir(parents=True,exist_ok=True)
    report={'schema':'dc-general-squat-research-v1','dataset':'10.17632/kgbb3yn47p.3','warning':'General bodyweight squat form labels, not official powerlifting judging, depth, or safety. No production decision logic changed. Camera view must be known.', 'summary':summary,'views':reports,'holdoutPredictions':predictions}
    (out/'report.json').write_text(json.dumps(report,indent=2,allow_nan=False))
    (out/'research-model.json').write_text(json.dumps({'schema':'dc-general-squat-research-model-v1','status':'not-for-production','source':report['dataset'],'warning':report['warning'],'models':models},indent=2,allow_nan=False))
    print(json.dumps(summary,indent=2))
    print(json.dumps(reports,indent=2))
if __name__=='__main__':main()
