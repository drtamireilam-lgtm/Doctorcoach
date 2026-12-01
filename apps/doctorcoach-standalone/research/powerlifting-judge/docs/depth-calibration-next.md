# Squat surface depth calibration workbench (research only)

Following the 150-clip bodyweight squat benchmark, 27 side-view clips with a research motion candidate were selected, using the candidate with smallest finite projected femur angle per clip. This is a candidate selection, not a ground-truth bottom frame. For each candidate the workbench contains five adjacent decoded frames (±0.4 s, 0.2 s steps), 135 in all. The visually reviewed center frames showed occlusion, clothing and camera limitations; no manual surface reference was claimed as confirmed.

The self-contained HTML is generated offline from authorized local media:
```sh
python scripts/build-depth-calibration.py /path/to/depth-candidates.json --out DoctorCoach_Depth_Calibration_LAB.html
node scripts/evaluate-depth-calibration.mjs /path/to/depth-candidates.json DoctorCoach-Depth-Calibration.json report.json
```
Candidate array rows require id, group, split, bottomAt, clip (local file), trace (local trace), side. The static index stores only source IDs, group, split and candidate time; it is not a trained model. The review tool supports choosing adjacent frames, enlarging, marking the top of patella and hip crease, confirming visibility/bottom/level camera, specifying anatomical side and uncertainty, skipping unusable footage and exporting JSON. It never turns an estimate into an official ruling. The evaluator reconstructs source geometry; it omits indeterminate references, unknown anatomical side, missing same-time pose and near-parallel proxy from its comparison count. No accuracy is calculated from synthetic click tests.

The generated artifact includes frames from Prashanth et al., Mendeley Data v3, DOI 10.17632/kgbb3yn47p.3 (CC BY 4.0). No raw videos or private user footage are committed. The source footage is bodyweight squat, not IPF competition. The browser logic was exercised using a DOM simulation with synthetic clicks (27 cases/135 images, frame selection, enlarged view, marks, evidence and export); all 40 existing Node unit tests passed. No production change or official judging validation.
