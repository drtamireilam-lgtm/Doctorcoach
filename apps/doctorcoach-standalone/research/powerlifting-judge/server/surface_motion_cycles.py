"""Private, offline replay scout. Motion cycles never authorize anatomical calls."""
import argparse
import json
import os
from pathlib import Path
import subprocess

import numpy as np

from surface_auto_review import automatic_plan
from surface_dataset import frame_times, sha
from surface_replay_neighbors import inspect_neighbors
from surface_replay_obstruction import screen
from surface_replay_rail import stationary_warning
from surface_replay_timing import choose, FLAGS, replay
from surface_replay_zoom import auto_inset
from surface_transfer_video import read_frames
from surface_vision_bridge import rgb_digest


def shifts(frames):
    """Upper field phase correlation, with a separate near-stationary peak."""
    if frames.ndim != 3 or frames.shape[1:] != (192, 112):
        raise ValueError('Expected portrait motion samples')
    taper = np.sqrt(np.outer(np.hanning(144), np.hanning(112))).astype('float32')
    for start in range(0, len(frames)-1, 40):
        a = frames[start:start+41, :144].astype('float32')
        spectrum = np.fft.rfft2((a-a.mean(axis=(1, 2), keepdims=True))*taper)
        cross = spectrum[1:]*np.conj(spectrum[:-1])
        field = np.fft.irfft2(cross/(np.abs(cross)+1))
        for corr in np.roll(field, (18, 6), axis=(1, 2))[:, :37, :13]:
            fixed = float(corr[17:20].max())
            corr[17:20] = 0
            y, x = np.unravel_index(corr.argmax(), corr.shape)
            yield int(x)-6, int(y)-18, float(corr[y, x]), fixed


def cycles(samples):
    """Group sustained downward then upward motion. Reject likely camera pans."""
    runs = []
    for i, (x, y, peak, fixed) in enumerate(samples):
        if peak <= .055 or abs(y) < max(2, abs(x)):
            continue
        if not runs or i-runs[-1][-1][0] > 3 or runs[-1][-1][1]*y < 0:
            runs.append([])
        runs[-1].append((i, y, fixed))
    centers = []
    for down, up in zip(runs, runs[1:]):
        if down[0][1] < 0 or up[0][0]-down[-1][0] > 4:
            continue
        if any(len(r) < 4 or r[-1][0]-r[0][0] > 24 or
               np.median([p[2] for p in r]) < .10 for r in (down, up)):
            continue
        a, b = sum(p[1] for p in down), -sum(p[1] for p in up)
        if min(a, b) < max(32, .32*max(a, b)):
            continue
        # At 10 Hz each displacement spans two successive sampled time bins.
        centers.append((down[-1][0]+up[0][0]+2)/20)
    return centers


def scan(video):
    raw = subprocess.check_output([
        'ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-i', str(video), '-map', '0:v:0', '-vf', 'fps=10,scale=112:192',
        '-frames:v', '601', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], timeout=90)
    frames = np.frombuffer(raw, np.uint8).reshape(-1, 192, 112)
    if not 0 < len(frames) <= 600:
        raise ValueError('Invalid motion sample count')
    return cycles(shifts(frames))


def additional(centers, existing):
    """Keep prior decisions including abstentions. Drop conflicting new windows."""
    anchors = [w['coarseTime'] for w in existing]
    return [t for i, t in enumerate(centers)
            if all(abs(t-a) > 1.1 for a in anchors)
            and all(abs(t-b) > 1.1 for j, b in enumerate(centers) if i != j)]


def refine(video, times, width, height, center):
    indices = [i for i, t in enumerate(times) if abs(t-center) <= .550001]
    row = dict(coarseTime=center, timingSource='vertical-cycle', cue=None, decoded=0, **FLAGS)
    pixels = {}
    if not indices or len(indices) > 90 or len(indices)*width*height > 50_000_000:
        row['reason'] = 'resource-bound'
    else:
        pixels = read_frames(video, indices, width, height)
        row['decoded'] = len(pixels)
        result = choose(list(pixels.values()), [times[i] for i in indices], center)
        row['reason'] = result['reason']
        if result['index'] is not None:
            i = indices[result['index']]
            row['cue'] = dict(frameIndex=i, timestamp=times[i],
                              sourceFrameRgbSha256=rgb_digest(pixels[i]),
                              votes=[indices[j] for j in result['votes']])
    row['inset'] = auto_inset(pixels, times, row['cue'])
    index = row['cue']['frameIndex'] if row['cue'] else None
    row['screen'] = screen(pixels.get(index), index, row)
    row['neighbors'] = inspect_neighbors(pixels, times, row)
    row['rail'] = stationary_warning(pixels, times, row)
    return row


def supplement(video, plan):
    original = replay(video, plan, neighbors=True)
    rows = [dict(row, timingSource='plate') for row in original['windows']]
    w, h = plan['width'], plan['height']
    times = frame_times(video)
    for row in rows:
        frames = {}
        if row['cue'] and row['inset']['crop']:
            ids = [row['cue']['frameIndex']] + row['inset']['contextFrames']
            frames = read_frames(video, ids, w, h)
        row['rail'] = stationary_warning(frames, times, row)
    status = 'scanned'
    centers = []
    if not .45 <= w/h <= .84:
        status = 'unsupported-view'
    elif abs(times[0]) > 1e-6 or times[-1] > 60:
        status = 'unsupported-timeline'
    else:
        centers = scan(video)
        extras = additional(centers, rows)
        if len(extras) + len(rows) > 24:
            status = 'too-many-windows'
        else:
            for center in extras:
                row = refine(video, times, w, h, center)
                row['candidateIndex'] = len(rows)+1
                rows.append(row)
    if sha(video) != original['sourceSha256']:
        raise ValueError('Source changed during motion scan')
    return dict(schema='dc-private-cycle-replay-v1', timingOnly=True,
                sourceSha256=original['sourceSha256'], cycleScan=status,
                cycleCenters=centers, windows=sorted(rows, key=lambda r: r['coarseTime']),
                **FLAGS)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('output')
    args = parser.parse_args()
    path = args.video.resolve(strict=True)
    result = supplement(path, automatic_plan(path))
    with open(args.output, 'x', opener=lambda p, flags: os.open(p, flags, 0o600)) as out:
        json.dump(result, out, allow_nan=False, indent=2)
