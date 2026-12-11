"""Optional local vision inference using a separately installed, reviewed llama.cpp package.
No downloads, remote hosts, provider credentials or paid calls. Local output is
an unverified candidate and follows the existing exact-frame v2 contract.
"""
import base64,copy,hashlib,http.client,io,json,os,subprocess,sys,tempfile,time,socket,re
from pathlib import Path
from surface_dataset import sha
from surface_vision_bridge import PROMPT,SCHEMA,validate_input_frames,validated_result,build_frames,is_digest

# A plain number-or-null schema permits an uncertain point with numeric
# coordinates. Constrain generation as well as retaining the strict validator.
def strict_protocol_schema():
    schema=copy.deepcopy(SCHEMA)
    props=schema['properties']['frames']['items']['properties']
    def point(statuses,coordinate):
        return {'type':'object','additionalProperties':False,'required':['visibility','x','y'],
                'properties':{'visibility':{'type':'string','enum':statuses},'x':coordinate,'y':coordinate}}
    for name in ('hipCrease','topOfKnee'):
        props[name]={'anyOf':[point(['visible'],{'type':'number','minimum':0,'maximum':1}),
                              point(['uncertain','occluded'],{'type':'null'})]}
    return schema

LOCAL_PROMPT=PROMPT+'\nIf there is no clearly identifiable lifting athlete, use athlete uncertain, side unknown, both surfaces uncertain and both coordinates null. Do not output coordinates for an uncertain or occluded surface.'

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
    items=[{'type':'text','text':LOCAL_PROMPT}]
    for f in frames:
        b=io.BytesIO();f['image'].save(b,format='PNG')
        if b.tell()>2*1024*1024:raise ValueError('Frame payload limit')
        items.extend([{'type':'text','text':f"frameId={f['frameId']}; timestamp={f['timestamp']:.6f}; crop={f['image'].width}x{f['image'].height}"},{'type':'image_url','image_url':{'url':'data:image/png;base64,'+base64.b64encode(b.getvalue()).decode()}}])
    req={'model':model,'messages':[{'role':'user','content':items}],'temperature':0,'max_tokens':3500,'stream':False,'response_format':{'type':'json_schema','schema':strict_protocol_schema()}}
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

def isolated_network_snapshot(dev,route,ipv6):
    # Require an OS network namespace with no non-loopback interface or route.
    interfaces=[line.split(':',1)[0].strip() for line in dev.splitlines()[2:] if ':' in line]
    routes=[row.split() for row in route.splitlines() if row.strip()]
    if interfaces!=['lo'] or (routes and routes[0][0]!='Iface'):return False
    return (all(row[0]=='lo' for row in routes[1:]) and
            all(row.split()[-1]=='lo' for row in ipv6.splitlines() if row.strip()))

def require_isolated_network():
    try:
        dev=Path('/proc/net/dev').read_text();route=Path('/proc/net/route').read_text()
        ipv6=Path('/proc/net/ipv6_route').read_text() if Path('/proc/net/ipv6_route').exists() else ''
    except OSError as e:raise RuntimeError('OS network isolation cannot be verified') from e
    if not isolated_network_snapshot(dev,route,ipv6):raise RuntimeError('OS network isolation missing: run in an isolated network namespace')

def run_local_cli(frames,manifest,root):
    """Run a trusted llama-mtmd-cli directly, with no HTTP transport.

    The caller must establish OS-level network isolation before any private
    frames are passed to the executable. Every result is still only a candidate.
    """
    require_isolated_network();validate_input_frames(frames)
    paths=preflight(manifest,root);schema=strict_protocol_schema();rows=[];requests=[]
    options=['--offline','--no-mmproj-offload','-ngl','0','-c','4096','-t','4','-n','700','--temp','0']
    with tempfile.TemporaryDirectory(prefix='dc-isolated-vision-') as d:
        d=Path(d);schema_path=d/'schema.json';schema_path.write_text(json.dumps(schema))
        env={'PATH':os.defpath,'HOME':str(d),'TMPDIR':str(d),'LANG':'C.UTF-8','HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1','LLAMA_ARG_OFFLINE':'1'}
        for i,f in enumerate(frames):
            require_isolated_network()
            img=d/f'frame-{i:02}.png';f['image'].save(img,format='PNG')
            if img.stat().st_size>2*1024*1024:raise ValueError('Frame payload limit')
            prompt=PROMPT+f"\nframeId={f['frameId']}; timestamp={f['timestamp']:.6f}; crop={f['image'].width}x{f['image'].height}"+LOCAL_PROMPT[len(PROMPT):]
            args=[str(paths['binary']),'-m',str(paths['weights']),'--mmproj',str(paths['projector']),'--image',str(img),'-p',prompt,'--json-schema-file',str(schema_path),*options]
            x=subprocess.run(args,cwd=d,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=240)
            if x.returncode!=0:raise RuntimeError('Local CLI failed: '+str(x.returncode))
            if len(x.stdout)>1_000_000:raise ValueError('Local CLI response too large')
            value=json.loads(x.stdout);validated_result(value,[f]);rows.extend(value['frames'])
            requests.append({'prompt':prompt,'schema':schema,'imagePngSha256':sha(img),'options':options})
    result=validated_result({'frames':rows},frames)
    result.update({'modelRequested':manifest['modelId'],'modelReported':manifest['modelId']+'@'+manifest['weights']['sha256']+':'+manifest['projector']['sha256'],'requestSha256':hashlib.sha256(json.dumps({'model':manifest,'requests':requests},sort_keys=True,separators=(',',':')).encode()).hexdigest(),'localInference':True,'localRuntimeSha256':manifest['binary']['sha256'],'localTransport':'llama-mtmd-cli-offline'})
    return result

if __name__=='__main__':
    import argparse
    a=argparse.ArgumentParser();a.add_argument('manifest_file');a.add_argument('package_root');a.add_argument('video');a.add_argument('plan');a.add_argument('output');a.add_argument('--isolated-cli',action='store_true');a.add_argument('--center-only',action='store_true');args=a.parse_args()
    manifest_file,package_root,video,plan,output=args.manifest_file,args.package_root,args.video,args.plan,args.output
    if args.center_only and not args.isolated_cli:raise ValueError('Center-only is an isolated CLI research smoke option')
    if args.isolated_cli:require_isolated_network()
    manifest=json.loads(Path(manifest_file).read_text())
    preflight(manifest,package_root)
    rows=[r for r in json.loads(Path(plan).read_text()) if r['name']==Path(video).name]
    if len(rows)!=1:raise ValueError('Expected unique source scan')
    frames=build_frames(video,rows[0])
    if not frames:raise ValueError('No automatic sampling window')
    if args.center_only:frames=[min(frames,key=lambda f:abs(f['timestamp']-rows[0]['checkpoint']['bottomAt']))]
    result=(run_local_cli if args.isolated_cli else run_local)(frames,manifest,package_root)
    if args.center_only:result['sampleMode']='automatic-window-center-only'
    with Path(output).open('x') as f:json.dump(result,f,indent=2)
