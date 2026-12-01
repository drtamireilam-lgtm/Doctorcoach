"""Create a subject-disjoint, deduplicated manifest from the open dataset.

Input: already extracted authorized MP4 files with published names.
Exact duplicates link subject groups before splitting. Conflicting labels
are excluded in full; same-label duplicates retain just one member.
"""
import argparse,collections,hashlib,json,pathlib,random,re
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('clips',type=pathlib.Path)
    p.add_argument('--out',required=True,type=pathlib.Path)
    a=p.parse_args()
    rows=[]
    pattern=r'subject_(\d+)_squat_(good|bad)_(front|side|diagonal)'
    for f in sorted(a.clips.glob('*.mp4')):
        m=re.fullmatch(pattern,f.stem)
        if not m: continue
        subject,quality,view=m.groups()
        digest=hashlib.sha256(f.read_bytes()).hexdigest()
        rows.append(dict(id=f.stem,lift='squat',subject='subject_'+subject,quality=quality,view=view,clip=str(f.resolve()),sha256=digest,officialResult=None,source='doi:10.17632/kgbb3yn47p.3'))
    subjects=sorted({r['subject'] for r in rows}); original=subjects.copy()
    random.Random(20261201).shuffle(original)
    hold=set(original[:6])
    parent={x:x for x in subjects}
    def root(x):
        while x!=parent[x]:x=parent[x]
        return x
    by=collections.defaultdict(list)
    for r in rows:by[r['sha256']].append(r)
    for dup in by.values():
        for r in dup[1:]:
            x,y=root(dup[0]['subject']),root(r['subject'])
            parent[max(x,y)]=min(x,y)
    groups=collections.defaultdict(set)
    for s in subjects: groups[root(s)].add(s)
    excluded={};duplicates=[]
    for dup in by.values():
        if len(dup)<2:continue
        conflict=len({r['quality'] for r in dup})>1 or len({r['view'] for r in dup})>1
        duplicates.append(dict(ids=[r['id'] for r in dup],conflict=conflict))
        for r in dup if conflict else dup[1:]:excluded[r['id']]='conflicting-duplicate' if conflict else 'same-label-duplicate'
    for r in rows:
        group=root(r['subject'])
        r['group']=group
        r['split']='holdout' if groups[group]<=hold else 'development'
        r['excludeReason']=excluded.get(r['id'])
    a.out.mkdir(parents=True,exist_ok=True)
    (a.out/'manifest-all.json').write_text(json.dumps(rows,indent=2))
    (a.out/'manifest-clean.json').write_text(json.dumps([r for r in rows if not r['excludeReason']],indent=2))
    report=dict(total=len(rows),uniqueFiles=len(by),duplicateGroups=duplicates,excluded=len(excluded),retained=len(rows)-len(excluded),sourceSubjects=len(subjects),participantGroups=len(groups),holdoutGroups=sum(m<=hold for m in groups.values()))
    (a.out/'dedup-report.json').write_text(json.dumps(report,indent=2))
    print(json.dumps(report,indent=2))
if __name__=='__main__':main()
