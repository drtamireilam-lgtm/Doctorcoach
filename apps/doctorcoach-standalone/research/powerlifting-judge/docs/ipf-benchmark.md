# IPF competition calibration checkpoint — 2026-12-01

The baseline is a research tool, not a trained judge. No production thresholds or verdict logic changed.

## Candidate index
100 timestamped attempts from public IPF broadcast indexes (2024–2025), not 100 downloaded files. 34 squat, 33 bench, 33 deadlift; 70 development and 30 holdout; 61 athletes, 18 broadcasts, 6 events. Athlete IDs are disjoint across splits. The index favors heavier attempts and has no verified outcome or failure-reason labels, so it is not yet a representative or balanced ground-truth dataset. Public index: https://powerliftiq.com/tv/lifts?fed=IPF

For each attempt obtain a permitted local video clip, inspect candidate start/end and camera cuts, confirm final referee/jury decision against official results, annotate failure reason only when actually available, and record the camera angle and visibility. Do not train from ranking or assumed pass/fail. Holdout athletes must not be used in threshold tuning. Reserve additional entire events for external validation. Track pass sensitivity, fail sensitivity, abstention, adjudication reason, and motion detection separately.

## Reproducible offline baseline
Python 3.12, mediapipe==0.10.32; use the same pinned model as the browser, IMAGE mode, 512-pixel maximum dimension, 5Hz, 2 poses, .6 detection/presence. Browser and Python decoders may differ. No network calls in extraction.
```sh
python -m pip install mediapipe==0.10.32 opencv-contrib-python
python scripts/extract-pose.py clip.mp4 --model /path/to/model.task --out traces/clip.json --start 0 --duration 30
node scripts/evaluate-competition.mjs manifest.json report.json
```
Manifest rows: unique id, lift (squat/bench/deadlift), group (athlete ID), split (development/holdout/integration), optional trace (local path), officialResult (independently verified or null). Missing traces are explicitly reported, not treated as failed lifts. The existing JS pose analyzer produces candidate motion geometry only, not official judge decisions.

## Executed baseline
Five actual non-IPF videos (two private test clips and three openly licensed demonstration clips), 728 frames, all processed. Coverage depended strongly on view and visibility: 42.807%, 71.667%, 100%, 88.889%, 97.297%. No verified judge labels, no claim of judging accuracy. Actual IPF clips processed: 0/100 because no usable authorized media files were obtained. The 100-index scan therefore produces 100 missing traces and null accuracy. Do not report training or performance improvement until actual data are obtained and validated.

Open demonstration sources (not judging reference):
- Squat: Your Move, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Barbell_back_squat_exercise_demonstration.webm
- Bench: FitnessScape, CC BY 3.0, https://commons.wikimedia.org/wiki/File:Bench_press_-_exercise_demonstration_video.webm
- Deadlift: https://commons.wikimedia.org/wiki/File:Deadlift_-_exercise_demonstration_video.webm (CC BY 3.0; author on file page)

No media or private pose trace is committed.

## Broadcast slicing
Given authorized local files for one or more full broadcasts, create a JSON map from each index row's `video_id` to its local file path. A single broadcast can contain many attempts. Then run:
```sh
python scripts/slice-competition.py fixtures/ipf-candidate-index.json broadcasts.json --model /path/to/model.task --out benchmark-output
node scripts/evaluate-competition.mjs benchmark-output/manifest-local.json benchmark-output/report.json
```
This uses FFmpeg to create individual MP4 windows (8 seconds before the indexed timestamp, 25 seconds after by default, clipped to the media length). Supply reviewed `start_seconds` and `end_seconds` for precise bounds. Automatic windows are provisional, not established attempt boundaries. Every successfully cut clip is passed to the pinned pose extractor; missing media remains missing. No web downloading, recording or publishing is performed. A real offline smoke run on the three open demonstration clips produced three MP4 files and 143 pose frames; one intentionally missing source was correctly withheld. No actual IPF judging accuracy has been established.
