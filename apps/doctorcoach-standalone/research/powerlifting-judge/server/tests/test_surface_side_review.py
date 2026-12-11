import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

class MultiRepTimingTests(unittest.TestCase):
    def setUp(self):
        self.sha='a'*64;self.session='synthetic';self.times=[i/30 for i in range(150)]
        self.windows=[{'bottomAt':1.0},{'bottomAt':3.0}]
    def review(self,name,reps=((29,31),(89,91))):
        return {'sourceSha256':self.sha,'sessionId':self.session,'reviewerId':name,'independent':True,'fullClipReviewed':True,'allRepsRecorded':True,'repetitions':[{'repIndex':i+1,'athleteConfirmed':True,'bottomWindowFrames':list(r) if r else None} for i,r in enumerate(reps)]}
    def call(self,reviews,windows=None):
        try:from surface_side_review import compare_side_timing
        except ImportError:self.fail('multi-repetition timing evaluator not implemented')
        return compare_side_timing(self.windows if windows is None else windows,reviews,self.sha,self.session,self.times)
    def test_two_independent_reviewers_can_score_ordered_rep_timing_but_never_release(self):
        r=self.call([self.review('a'),self.review('b',((30,32),(90,92)))])
        self.assertEqual(r['status'],'scored-research-only');self.assertEqual(r['matched'],2);self.assertEqual(r['withinTolerance'],2);self.assertFalse(r['anatomicalDepthVerified']);self.assertFalse(r['releaseEligible'])
    def test_missing_disagreement_and_unknown_reps_block(self):
        for reviews in ([self.review('a')],[self.review('a'),self.review('b',((29,31),))],[self.review('a'),self.review('b',((29,31),None))],[self.review('a'),self.review('b',((35,36),(89,91))) ]):
            self.assertEqual(self.call(reviews)['status'],'blocked')
    def test_count_mismatch_not_success(self):
        r=self.call([self.review('a'),self.review('b')],windows=[{'bottomAt':1.0}]);self.assertEqual(r['status'],'unverified');self.assertEqual(r['referenceCount'],2);self.assertEqual(r['candidateCount'],1);self.assertFalse(r['releaseEligible'])
    def test_duplicate_reviewer_and_overlapping_reps_rejected(self):
        with self.assertRaises(ValueError):self.call([self.review('a'),self.review('a')])
        with self.assertRaises(ValueError):self.call([self.review('a',((29,32),(30,31))),self.review('b')])

if __name__=='__main__':unittest.main()
