import json,sys,tempfile,unittest,os
from pathlib import Path
from unittest.mock import patch
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from surface_dataset import sha
from surface_vision_bridge import rgb_digest
from surface_local_vision import preflight,local_request,parse_local_response,command,request,run_local
import surface_local_vision as adapter

def frame():
    im=Image.new('RGB',(100,100),'gray')
    return {'frameId':'f00001','frameIndex':1,'timestamp':.03,'roi':[0,0,100,100],'sourceWidth':100,'sourceHeight':100,'sourceSha256':'a'*64,'sourceFrameRgbSha256':rgb_digest(im),'image':im}
def mock_manifest(root):
    m={'schema':'dc-local-vision-package-v1','modelId':'synthetic-test'}
    for role in ('binary','weights','projector'):
        p=root/role;p.write_text('synthetic-'+role)
        if role=='binary':p.chmod(0o700)
        m[role]={'file':p.name,'sha256':sha(p),'bytes':p.stat().st_size}
    return m
class LocalVisionTests(unittest.TestCase):
    def test_preflight_needs_artifacts_and_fails_on_change(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);m=mock_manifest(root)
            paths=preflight(m,root);args=command(paths,m['modelId'],12345)
            self.assertIn('--offline',args);self.assertIn('127.0.0.1',args)
            self.assertNotIn('-hf',args)
            (root/'weights').write_text('changed')
            with self.assertRaisesRegex(ValueError,'digest/size'):preflight(m,root)
            m['weights']['file']='../outside'
            with self.assertRaisesRegex(ValueError,'provenance'):preflight(m,root)
    def test_request_local_and_no_secret(self):
        req=json.loads(local_request('synthetic-test',[frame()]))
        self.assertEqual(req['response_format']['type'],'json_schema')
        self.assertTrue(req['messages'][0]['content'][-1]['image_url']['url'].startswith('data:image/png;base64,'))
        self.assertNotIn('api_key',req)
        with self.assertRaises(ValueError):local_request('synthetic-test',[frame(),frame()])
    def test_local_schema_requires_null_for_uncertain_or_occluded_points(self):
        req=json.loads(local_request('synthetic-test',[frame()]))
        props=req['response_format']['schema']['properties']['frames']['items']['properties']
        for name in ('hipCrease','topOfKnee'):
            self.assertIn('anyOf',props[name])
            versions=props[name]['anyOf']
            by_status={status:v['properties'] for v in versions for status in v['properties']['visibility']['enum']}
            for status in ('uncertain','occluded'):
                self.assertEqual(by_status[status]['x']['type'],'null')
                self.assertEqual(by_status[status]['y']['type'],'null')
            self.assertEqual(by_status['visible']['x']['type'],'number')
            self.assertEqual(by_status['visible']['y']['type'],'number')
    def test_cli_network_snapshot_fails_closed_for_any_nonloopback_interface(self):
        check=getattr(adapter,'isolated_network_snapshot',None)
        self.assertIsNotNone(check)
        dev='header\nheader\n lo: 0 0 0 0\n'; route='Iface Destination Gateway Flags\n'
        self.assertTrue(check(dev,route,''))
        self.assertTrue(check(dev,'','0 0 0 0 0 0 0 0 0 lo\n')) # kernel may omit an empty IPv4 route table header
        self.assertFalse(check(dev+' eth0: 0 0 0 0\n',route,''))
        self.assertFalse(check(dev,route+'eth0 00000000 00000000 0003\n',''))
        self.assertFalse(check(dev,route,'0 0 0 0 0 0 0 0 0 eth0\n'))
        self.assertFalse(check('',route,''))
    def test_isolated_cli_subprocess_contract_and_fail_closed(self):
        runner=getattr(adapter,'run_local_cli',None)
        self.assertIsNotNone(runner)
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);m=mock_manifest(root);p=root/'binary'
            p.write_text('''#!/usr/bin/python3
import json,os,sys
from pathlib import Path
assert '--offline' in sys.argv and not os.environ.get('OPENAI_API_KEY') and not os.environ.get('HTTP_PROXY')
assert Path(sys.argv[sys.argv.index('--image')+1]).is_file()
schema=json.loads(Path(sys.argv[sys.argv.index('--json-schema-file')+1]).read_text())
assert 'anyOf' in schema['properties']['frames']['items']['properties']['hipCrease']
point={'visibility':'uncertain','x':None,'y':None}
print(json.dumps({'frames':[{'frameId':'f00001','athlete':'uncertain','side':'unknown','hipCrease':point,'topOfKnee':point,'observation':'synthetic blank only'}]}))
''')
            p.chmod(0o700);m['binary'].update({'sha256':sha(p),'bytes':p.stat().st_size})
            with patch.object(adapter,'require_isolated_network',side_effect=RuntimeError('network isolation missing')):
                with self.assertRaisesRegex(RuntimeError,'network isolation'):runner([frame()],m,root)
            with patch.object(adapter,'require_isolated_network'),patch.dict(os.environ,{'OPENAI_API_KEY':'synthetic-not-real','HTTP_PROXY':'http://example.invalid'}):
                out=runner([frame()],m,root)
            self.assertFalse(out['releaseEligible']);self.assertEqual(out['localTransport'],'llama-mtmd-cli-offline')
            self.assertIsNone(out['frames'][0]['candidates']['hipCrease']['pointPx'])
            p.write_text(p.read_text().replace("'x':None","'x':0.5"));m['binary'].update({'sha256':sha(p),'bytes':p.stat().st_size})
            with patch.object(adapter,'require_isolated_network'):
                with self.assertRaisesRegex(ValueError,'Hidden geometry'):runner([frame()],m,root)
    def test_candidate_mapping_and_unknown(self):
        with tempfile.TemporaryDirectory() as d:
            m=mock_manifest(Path(d));f=frame();data=local_request(m['modelId'],[f])
            value={'frames':[{'frameId':'f00001','athlete':'identified','side':'left','hipCrease':{'visibility':'visible','x':.5,'y':.5},'topOfKnee':{'visibility':'occluded','x':None,'y':None},'observation':'mock only'}]}
            response={'model':m['modelId'],'choices':[{'finish_reason':'stop','message':{'content':json.dumps(value)}}]}
            r=parse_local_response(response,[f],m,data)
            self.assertEqual(r['frames'][0]['candidates']['hipCrease']['pointPx'],[49.5,49.5]);self.assertIsNone(r['frames'][0]['candidates']['topOfKnee']['pointPx'])
            self.assertFalse(r['releaseEligible']);self.assertTrue(r['localInference'])
            response['model']='other'
            with self.assertRaisesRegex(ValueError,'identity'):parse_local_response(response,[f],m,data)
            response['model']=m['modelId'];response['choices'][0]['finish_reason']='length'
            with self.assertRaisesRegex(ValueError,'Incomplete'):parse_local_response(response,[f],m,data)
    def test_endpoint_is_fixed_loopback(self):
        with patch('surface_local_vision.http.client.HTTPConnection') as connect:
            response=connect.return_value.getresponse.return_value
            response.status=200;response.read.return_value=b'{"status":"ok"}'
            self.assertEqual(request(12345,'GET','/health'),{'status':'ok'})
            connect.assert_called_once_with('127.0.0.1',12345,timeout=5)
            with self.assertRaises(ValueError):request(12345,'GET','https://external.invalid')
    def test_actual_loopback_transport_with_synthetic_server(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);m=mock_manifest(root);p=root/'binary'
            p.write_text("""#!/usr/bin/python3
import sys,json,os
from http.server import BaseHTTPRequestHandler,HTTPServer
assert '--offline' in sys.argv and os.environ.get('OPENAI_API_KEY') is None and os.environ.get('HTTP_PROXY') is None
port=int(sys.argv[sys.argv.index('--port')+1]);model=sys.argv[sys.argv.index('--alias')+1]
class H(BaseHTTPRequestHandler):
    def send_json(self,value):
        b=json.dumps(value).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
    def do_GET(self):
        self.send_json({'status':'ok'})
    def do_POST(self):
        r=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert r['messages'][0]['content'][-1]['image_url']['url'].startswith('data:image/png;base64,')
        point={'visibility':'uncertain','x':None,'y':None}
        content=json.dumps({'frames':[{'frameId':'f00001','athlete':'uncertain','side':'unknown','hipCrease':point,'topOfKnee':point,'observation':'synthetic only'}]})
        self.send_json({'model':model,'choices':[{'finish_reason':'stop','message':{'content':content}}]})
HTTPServer(('127.0.0.1',port),H).serve_forever()
""")
            p.chmod(0o700);m['binary'].update({'sha256':sha(p),'bytes':p.stat().st_size})
            with patch.dict(os.environ,{'OPENAI_API_KEY':'synthetic-not-real','HTTP_PROXY':'http://example.invalid'}):
                result=run_local([frame()],m,root)
            self.assertFalse(result['releaseEligible'])
            self.assertIsNone(result['frames'][0]['candidates']['hipCrease']['pointPx'])
if __name__=='__main__':unittest.main()
