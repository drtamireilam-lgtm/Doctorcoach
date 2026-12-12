"""Merge independent local reviewer exports into a private manifest.
Never changes the image, source, session or split metadata."""
import sys,json
from pathlib import Path

def merge(manifest,exports):
    if manifest.get("schema")!="dc-surface-review-v1":raise ValueError("Invalid manifest")
    frames={f["frameId"]:f for f in manifest["frames"]}
    if len(frames)!=len(manifest["frames"]):raise ValueError("Duplicate frame IDs")
    for doc in exports:
        if doc.get("schema")!="dc-surface-review-export-v1":raise ValueError("Invalid review export")
        for r in doc.get("reviews",[]):
            f=frames.get(r.get("frameId"))
            if not f or any(r.get(k)!=f[k] for k in ("sourceSha256","imageSha256","frameIndex")):raise ValueError("Mismatched source/frame digest")
            reviewer=r.get("reviewerId")
            if not isinstance(reviewer,str) or not reviewer.strip() or len(reviewer)>64:raise ValueError("Invalid reviewer alias")
            if any(x.get("reviewerId")==reviewer for x in f["reviews"]):raise ValueError("Duplicate reviewer/frame; resolve before merging")
            # Preserve exact reviewer attestation; never generate independent status.
            f["reviews"].append(r)
    return manifest

if __name__=="__main__":
    manifest,output,*inputs=sys.argv[1:];d=json.loads(Path(manifest).read_text())
    r=merge(d,[json.loads(Path(p).read_text()) for p in inputs])
    Path(output).write_text(json.dumps(r,indent=2,ensure_ascii=False))
