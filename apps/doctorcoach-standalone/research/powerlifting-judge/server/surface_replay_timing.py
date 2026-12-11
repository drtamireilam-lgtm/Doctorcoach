"""Offline motion replay only. Never infer anatomy or alter model inputs."""
import argparse
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

from surface_auto_review import automatic_plan
from surface_dataset import frame_times, sha
from surface_multi_window_vision import iter_windows
from surface_transfer_video import read_frames
from surface_vision_bridge import rgb_digest

FLAGS = dict(anatomicalDepthVerified=False, officialJudgment=None, releaseEligible=False)


def choose(frames, times, center):
    """Seek temporal symmetry in two regions at three scales.
    The result is a replay cue, not evidence of anatomical depth.
    """
    def reject(reason):
        return dict(reason=reason, index=None)

    t = np.asarray(times, dtype=float)
    if (t.ndim != 1 or len(t) != len(frames) or len(t) < 17 or
            not np.isfinite(t).all() or not np.isfinite(center)):
        return reject("insufficient-frames")
    dt = np.diff(t)
    step = float(np.median(dt))
    if not 1/90.1 <= step <= 1/19.9 or np.max(abs(dt-step)) > step*.1:
        return reject("irregular-cadence")
    trial = np.flatnonzero(abs(t-center) <= .200001)
    offsets = [round(sec/step) for sec in (2/30, 3/30, 4/30)]
    if (len(trial) < 7 or len(set(offsets)) != 3 or trial[0] < max(offsets)
            or trial[-1]+max(offsets) >= len(t)):
        return reject("incomplete-window")
    a = np.stack([np.asarray(f.convert('L').resize((112, 192), Image.Resampling.BOX),
                             dtype=np.float32) for f in frames])
    votes = []
    for region in [a, a[:, 67:137, 12:100]]:
        for d in offsets:
            diff = np.abs(region[trial+d] - region[trial-d])
            cost = np.minimum(diff, 40).mean(axis=(1, 2))
            pos = int(cost.argmin())
            if pos < 2 or pos >= len(cost)-2:
                return reject("edge-minimum")
            flank = min(cost[:2].mean(), cost[-2:].mean())
            if flank < 1 or cost[pos] > .9 * flank:
                return reject("weak-motion")
            close = np.flatnonzero(cost <= cost[pos] + .05 * (flank-cost[pos]))
            if close[-1]-close[0] > 1:
                return reject("ambiguous-motion")
            votes.append(int(trial[pos]))
    if max(votes)-min(votes) > 1 or votes.count(int(np.median(votes))) < 4:
        return reject("disagreement")
    return dict(index=int(np.median(votes)), reason=None, votes=votes)


def replay(video, plan, *, auto_zoom=False, check_obstructions=False, neighbors=False):
    if neighbors:
        from surface_replay_neighbors import inspect_neighbors
        check_obstructions = True
    if check_obstructions:
        from surface_replay_obstruction import screen
        auto_zoom = True
    times = frame_times(video)
    results = []
    for group in iter_windows(video, plan):
        sparse = group['frames']
        lo, hi = sparse[0]['frameIndex'], sparse[-1]['frameIndex']
        center = group['barWindow']['bottomAt']
        row = dict(candidateIndex=group['candidateIndex'], coarseTime=center,
                   coarseFrame=sparse[4]['frameIndex'], cue=None, decoded=0, **FLAGS)
        if auto_zoom:
            row['inset'] = dict(crop=None, reason='resource-bound')
        if check_obstructions:
            row['screen'] = screen(None, None, row)
        results.append(row)
        if hi-lo+1 > 90 or (hi-lo+1)*plan['width']*plan['height'] > 50000000:
            row['reason'] = 'resource-bound'
            if neighbors:
                row['neighbors'] = inspect_neighbors({}, times, row)
            continue
        pixels = read_frames(video, range(lo, hi+1), plan['width'], plan['height'])
        if any(rgb_digest(pixels[f['frameIndex']]) != f['sourceFrameRgbSha256'] for f in sparse):
            raise ValueError('Dense samples differ from original window')
        row['decoded'] = len(pixels)
        choice = choose(list(pixels.values()), times[lo:hi+1], center)
        row['reason'] = choice['reason']
        if choice['index'] is not None:
            i = lo + choice['index']
            row['cue'] = dict(frameIndex=i, timestamp=times[i],
                              sourceFrameRgbSha256=rgb_digest(pixels[i]),
                              votes=[lo+j for j in choice['votes']])
        if auto_zoom:
            from surface_replay_zoom import auto_inset
            row['inset'] = auto_inset(pixels, times, row['cue'])
        if check_obstructions and row['cue']:
            idx = row['cue']['frameIndex']
            row['screen'] = screen(pixels[idx], idx, row)
        if neighbors:
            row['neighbors'] = inspect_neighbors(pixels, times, row)
    if sha(video) != plan['sha256']:
        raise ValueError('Video changed while selecting replay')
    schema = 'dc-private-motion-replay-zoom-v1' if auto_zoom else 'dc-private-motion-replay-v1'
    if check_obstructions:
        schema = 'dc-private-motion-obstruction-v1'
    if neighbors:
        schema = 'dc-private-motion-neighbors-v1'
    return dict(schema=schema, sourceSha256=plan['sha256'],
                timingOnly=True, windows=results, **FLAGS)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('output')
    parser.add_argument('--auto-zoom', action='store_true')
    parser.add_argument('--check-obstructions', action='store_true')
    parser.add_argument('--neighbors', action='store_true')
    args = parser.parse_args()
    result = replay(args.video, automatic_plan(args.video), auto_zoom=args.auto_zoom,
                    check_obstructions=args.check_obstructions, neighbors=args.neighbors)
    with open(args.output, 'x', opener=lambda p, flags: os.open(p, flags, 0o600)) as out:
        json.dump(result, out, allow_nan=False, indent=2)
