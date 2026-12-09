"""Optional local vision inference using a separately installed, reviewed llama.cpp package.
No downloads, remote hosts, provider credentials or paid calls. Local output is
an unverified candidate and follows the existing exact-frame v2 contract.
"""
import base64,hashlib,http.client,io,json,os,subprocess,sys,tempfile,time,socket,re
from pathlib import Path
from surface_dataset import sha
from surface_vision_bridge import PROMPT,SCHEMA,validate_input_frames,validated_result,build_frames,is_digest

def preflight(manifest,root):
    root=Path(root).resolve()
    if manifest.get('schema')!='dc-local-vision-package-v1':raise ValueError('Invalid local package schema')
    if not isinstance(manifest.get('modelId'),str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}',manifest['modelId']):raise ValueError('Missing model identity')
    out={}
    for role in ('binary','weights','projector'):
        x=manifest.get(role,{})
        n=x.get('file')
        if not isinstance(n,str) or Path(n).name!=n or not is_digest(x.get('sha256')):raise ValueError('Missing local artifact provenance')
        p=(root/n).resolve()
        if not p.is_relative_to(root) or not p.is_file():raise ValueError('Local artifact unavailable: '+role)
        if type(x.get('bytes')) is not int or x['bytes']<=0 or p.stat().st_size!=x['bytes'] or sha(p)!=x['sha256']:raise ValueError('Local artifact digest/size mismatch: '+role)
        if role=='binary' and not os.access(p,os.X_OK):raise ValueError('Local executable not executable')
        out[role]=p
    if len(set(out.values()))!=3:raise ValueError('Package artifacts must be distinct')
    return out

def local_request(model,frames):
    validate_input_frames(frames)
    items=[{'type':'text','text':PROMPT}]
    for f in frames:
        b=io.BytesIO();f['image'].save(b,format='PNG')
        if b.tell()>2*1024*1024:raise ValueError('Frame payload limit')
        items.extend([{'type':'text','text':f"frameId={f['frameId']}; timestamp={f['timestamp']:.6f}; crop={f['image'].width}x{f['image'].height}"},{'type':'image_url','image_url':{'url':'data:image/png;base64,'+base64.b64encode(b.getvalue()).decode()}}])
    req={'model':model,'messages':[{'role':'user','content':items}],'temperature':0,'max_tokens':3500,'stream':False,'response_format':{'type':'json_schema','schema':SCHEMA}}
    data=json.dumps(req,separators=(',',':')).encode()
    if len(data)>18*1024*1024:raise ValueError('Request payload too large')
    return data

def parse_local_response(value,frames,manifest,data):
    if not isinstance(value,dict) or not isinstance(value.get('choices'),list) or len(value['choices'])!=1:raise ValueError('Invalid local completion')
    choice=value['choices'][0]
    if choice.get('finish_reason')!='stop':raise ValueError('Incomplete local completion')
    m=choice.get('message',{})
    if not isinstance(m.get('content'),str):raise ValueError('Missing structured response')
    if value.get('model')!=manifest['modelId']:raise ValueError('Local model identity mismatch')
    result=validated_result(json.loads(m['content']),frames)
    result.update({'modelRequested':manifest['modelId'],'modelReported':manifest['modelId']+'@'+manifest['weights']['sha256']+':'+manifest['projector']['sha256'],'requestSha256':hashlib.sha256(data).hexdigest(),'localInference':True,'localRuntimeSha256':manifest['binary']['sha256']})
    return result

def command(paths,model,port):
    # Only local paths, explicit offline mode, CPU, private loopback server.
    return [str(paths['binary']),'--model',str(paths['weights']),'--mmproj',str(paths['projector']),'--host','127.0.0.1','--port',str(port),'--alias',model,'--offline','-ngl','0','--no-mmproj-offload','--ctx-size','16384','--parallel','1','--threads','2','--log-disable']

def request(port,method,path,body=None,timeout=5):
    # http.client is direct, ignores proxy environment and never follows redirects.
    if type(port) is not int or not 1024<=port<=65535 or (method,path) not in (('GET','/health'),('POST','/v1/chat/completions')):raise ValueError('Invalid local endpoint')
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=timeout)
    try:
        c.request(method,path,body=body,headers={'Content-Type':'application/json'} if body is not None else {})
        r=c.getresponse();raw=r.read(1_000_001)
        if len(raw)>1_000_000:raise ValueError('Local response too large')
        if r.status!=200:raise RuntimeError('Local server response '+str(r.status))
        return json.loads(raw)
    finally:c.close()

def run_local(frames,manifest,root):
    paths=preflight(manifest,root);data=local_request(manifest['modelId'],frames)
    with tempfile.TemporaryDirectory(prefix='dc-local-vision-') as d:
        # Model package is separately trusted by the operator. No inherited
        # credentials, proxies, network model IDs, downloads or remote endpoints.
        env={'PATH':os.defpath,'HOME':d,'TMPDIR':d,'LANG':'C.UTF-8','HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1','LLAMA_ARG_OFFLINE':'1'}
        with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as s:
            s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        process=subprocess.Popen(command(paths,manifest['modelId'],port),cwd=d,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            end=time.monotonic()+120
            while time.monotonic()<end:
                if process.poll() is not None:raise RuntimeError('Local model failed to start')
                try:
                    if request(port,'GET','/health',timeout=2).get('status')=='ok':break
                except (OSError,RuntimeError,ValueError):pass
                time.sleep(.5)
            else:raise TimeoutError('Local vision startup timeout')
            if process.poll() is not None:raise RuntimeError('Local model stopped')
            result=request(port,'POST','/v1/chat/completions',body=data,timeout=300)
            return parse_local_response(result,frames,manifest,data)
        finally:
            if process.poll() is None:
                process.terminate()
                try:process.wait(timeout=10)
                except subprocess.TimeoutExpired:process.kill();process.wait()

if __name__=='__main__':
    manifest_file,package_root,video,plan,output=sys.argv[1:]
    manifest=json.loads(Path(manifest_file).read_text())
    preflight(manifest,package_root)
    rows=[r for r in json.loads(Path(plan).read_text()) if r['name']==Path(video).name]
    if len(rows)!=1:raise ValueError('Expected unique source scan')
    frames=build_frames(video,rows[0])
    if not frames:raise ValueError('No automatic sampling window')
    result=run_local(frames,manifest,package_root)
    with Path(output).open('x') as f:json.dump(result,f,indent=2)
