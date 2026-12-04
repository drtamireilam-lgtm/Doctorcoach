import json,gzip,struct,numpy as np
from scipy.spatial.transform import Rotation
from pathlib import Path
def read(p):
 raw=gzip.decompress(Path(p).read_bytes()) if p.endswith('.gz') else Path(p).read_bytes()
 n,k=struct.unpack_from('<II',raw,12);j=json.loads(raw[20:20+n]);bn,bk=struct.unpack_from('<II',raw,20+n);buf=raw[28+n:28+n+bn]
 out={}
 def traverse(i,parent):
  nd=j['nodes'][i];mat=np.eye(4);mat[:3,:3]=Rotation.from_quat(nd.get('rotation',[0,0,0,1])).as_matrix()@np.diag(nd.get('scale',[1,1,1]));mat[:3,3]=nd.get('translation',[0,0,0]);mat=parent@mat
  if 'mesh' in nd:
   a=j['accessors'][j['meshes'][nd['mesh']]['primitives'][0]['attributes']['POSITION']];v=j['bufferViews'][a['bufferView']];dt={5122:np.dtype('<i2'),5126:np.dtype('<f4')}[a['componentType']];p=np.ndarray((a['count'],3),dtype=dt,buffer=buf,offset=v.get('byteOffset',0)+a.get('byteOffset',0),strides=(v.get('byteStride',dt.itemsize*3),dt.itemsize));p=p@mat[:3,:3].T+mat[:3,3];out[nd['name']]=p
  for c in nd.get('children',[]):traverse(c,mat)
 for i in j['scenes'][j.get('scene',0)]['nodes']:traverse(i,np.eye(4))
 return out
s=read('public/anatomy/neuro-3d.glb.gz');t=read('public/anatomy/detailed.glb')
ord=['','first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth','eleventh','twelfth']
pairs={}
for n in ['Scapula','Clavicle','Humerus','Radius','Ulna','Hip bone','Femur','Tibia','Fibula']:
 for side,short in [('right','r'),('left','l')]:pairs[n+'.'+short]='detail-'+side+'-'+n.lower().replace(' ','-')
for prefix,num,region in [('C',7,'cervical'),('T',12,'thoracic'),('L',5,'lumbar')]:
 for i in range(3 if prefix=='C' else 1,num+1): pairs[f'Vertebra {prefix}{i}']='detail-'+ord[i]+'-'+region+'-vertebra'
pairs.update({'Atlas (C1)':'detail-atlas','Axis (C2)':'detail-axis','Sacrum':'detail-sacrum','Manubrium of sternum':'detail-manubrium','Body of sternum':'detail-body-of-sternum'})
for i in range(1,13):
 for side,short in [('right','r'),('left','l')]:pairs[ord[i].title()+' rib.'+short]='detail-'+side+'-'+ord[i]+'-rib'
assert all(a in s and b in t for a,b in pairs.items()) and len(pairs)==69
def mid(p):return (p.min(0)+p.max(0))/2
X=np.array([mid(s[a]) for a in pairs]);Y=np.array([mid(t[b]) for b in pairs.values()]);
def fit(X,Y,xx,lam=.15,sigma=.15):
 # Fit translation + Gaussian residual; stable bounded field, no hard seams.
 shift=(Y-X).mean(0);D=Y-X-shift
 K=np.exp(-np.sum((X[:,None,:]-X[None,:,:])**2,axis=2)/(2*sigma**2));coef=np.linalg.solve(K+lam*np.eye(len(X)),D)
 return xx+shift+np.exp(-np.sum((xx[:,None,:]-X[None,:,:])**2,axis=2)/(2*sigma**2))@coef,shift,coef
pred,shift,coef=fit(X,Y,X)
err=np.linalg.norm(pred-Y,axis=1);print('n',len(X),'shift',shift,'raw max',np.max(np.linalg.norm(X-Y,axis=1)),'fit RMS',np.sqrt(np.mean(err**2)),'max',max(err))
loo=[]
for i in range(len(X)):
 keep=np.arange(len(X))!=i;pr,*_=fit(X[keep],Y[keep],X[i:i+1]);loo.append(np.linalg.norm(pr[0]-Y[i]))
print('loo rms max',np.sqrt(np.mean(np.array(loo)**2)),max(loo));

# Sample all neural source vertices, checking deformation is modest and orientation-preserving.
manifest=json.load(open('public/anatomy/neuro-3d-source-and-license.json'))
pts=np.concatenate([s[o['name']] for o in manifest['objects'] if o['layer'] in ['nerve','origin']])
maxDisp=0; minDet=10; maxStretch=0; minStretch=10
for start in range(0,len(pts),4096):
 q=pts[start:start+4096];d=q[:,None,:]-X[None,:,:];k=np.exp(-np.sum(d*d,axis=2)/(2*.15**2));delta=shift+k@coef
 J=np.eye(3)[None,:,:]-np.einsum('pi,pij,ik->pkj',k,d,coef)/.15**2
 sv=np.linalg.svd(J,compute_uv=False);maxDisp=max(maxDisp,float(np.linalg.norm(delta,axis=1).max()));minDet=min(minDet,float(np.linalg.det(J).min()));maxStretch=max(maxStretch,float(sv.max()));minStretch=min(minStretch,float(sv.min()))
assert minDet>0.5 and maxStretch<1.35 and minStretch>.65 and maxDisp<.05
print('neural points',len(pts),'max correction',maxDisp,'min determinant',minDet,'stretch range',minStretch,maxStretch)
import hashlib
out={'sourceSha256':manifest['sha256'],'targetSha256':hashlib.sha256(Path('public/anatomy/detailed.glb').read_bytes()).hexdigest(),'sigma':.15,'regularization':.15,'shift':shift.tolist(),'anchors':[{'source':a,'target':b,'from':X[i].tolist(),'to':Y[i].tolist(),'weight':coef[i].tolist()} for i,(a,b) in enumerate(pairs.items())],'metrics':{'fitRmsM':float(np.sqrt(np.mean(err**2))),'fitMaxM':float(max(err)),'looRmsM':float(np.sqrt(np.mean(np.array(loo)**2))),'looMaxM':float(max(loo)),'neuralVertices':len(pts),'maxDisplacementM':maxDisp,'minDeterminant':minDet,'minStretch':minStretch,'maxStretch':maxStretch}}
Path('lib/prepared/neural-detailed-registration.json').write_text(json.dumps(out,indent=2)+'\n')
