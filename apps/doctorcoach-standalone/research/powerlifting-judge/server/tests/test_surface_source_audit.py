"""Synthetic source-copy checks. No athlete media or private hashes."""
import hashlib,json,subprocess,sys,tempfile,unittest
from pathlib import Path

SCRIPT=Path(__file__).resolve().parents[1]/'surface_source_audit.py'

class SourceAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        cls.root=Path(cls.temp.name)
        def make(name,pattern):
            subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i',pattern,'-c:v','libx264','-pix_fmt','yuv420p',str(cls.root/name)],check=True,timeout=20)
        make('original.mp4','testsrc2=s=128x228:r=12:d=3')
        subprocess.run(['ffmpeg','-nostdin','-v','error','-i',str(cls.root/'original.mp4'),'-c:v','libx264','-crf','20','-metadata','comment=copy',str(cls.root/'copy.mp4')],check=True,timeout=20)
        make('other.mp4','color=c=blue:s=128x228:r=12:d=3')
    @classmethod
    def tearDownClass(cls):cls.temp.cleanup()
    def row(self,name,session,split):
        return {'video':name,'sourceSha256':hashlib.sha256((self.root/name).read_bytes()).hexdigest(),'sessionId':session,'split':split}
    def run_audit(self,rows):
        spec=self.root/'spec.json';out=self.root/'report.json'
        if out.exists():out.unlink()
        spec.write_text(json.dumps({'schema':'dc-private-source-audit-v1','sources':rows}))
        p=subprocess.run([sys.executable,str(SCRIPT),str(spec),str(self.root),str(out)],capture_output=True,text=True,timeout=40)
        return p,json.loads(out.read_text()) if out.exists() else None
    def test_transcode_in_separate_session_and_split_is_flagged(self):
        a,b=self.row('original.mp4','s1','train'),self.row('copy.mp4','s2','holdout')
        self.assertNotEqual(a['sourceSha256'],b['sourceSha256'])
        p,r=self.run_audit([a,b]);self.assertEqual(p.returncode,0,p.stderr)
        self.assertEqual(len(r['suspectedRepeatedRecordings']),1)
        self.assertFalse(r['screenPassed'])
        self.assertEqual(len(r['splitConflicts']),1)
        self.assertEqual(len(r['sessionConflicts']),1)
        self.assertFalse(r['independentSessionsVerified'])
        self.assertFalse(r['releaseEligible'])
    def test_grouped_copy_and_different_clip_do_not_inflate_session_count(self):
        rows=[self.row('original.mp4','s1','train'),self.row('copy.mp4','s1','train'),self.row('other.mp4','s2','holdout')]
        p,r=self.run_audit(rows);self.assertEqual(p.returncode,0,p.stderr)
        self.assertEqual(len(r['suspectedRepeatedRecordings']),1)
        self.assertTrue(r['screenPassed'])
        self.assertFalse(r['independentSessionsVerified'])
        self.assertEqual(r['declaredSessions'],2)
    def test_mismatched_digest_rejected(self):
        a=self.row('original.mp4','s1','train');a['sourceSha256']='0'*64
        p,r=self.run_audit([a]);self.assertNotEqual(p.returncode,0);self.assertIsNone(r)
        self.assertIn('Source digest mismatch',p.stderr)
if __name__=='__main__':unittest.main()
