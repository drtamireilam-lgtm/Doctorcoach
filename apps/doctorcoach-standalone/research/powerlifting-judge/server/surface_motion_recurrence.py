"""Private replay timing diagnostic, with no landmark or depth inference."""
import argparse
import json
import os
from pathlib import Path
import subprocess

import numpy as np

from surface_dataset import frame_times, sha
from surface_replay_timing import FLAGS
from surface_transfer_video import read_frames
from surface_vision_bridge import rgb_digest


def _validate(frames, times, guides):
    n = len(frames)
    if (not 120 <= n <= 1800 or frames.shape != (n, 84, 48)
            or frames.dtype != np.uint8 or len(times) != n
            or not all(type(t) in (float, int) and np.isfinite(t) for t in times)
            or np.max(np.abs(np.diff(times)-1/30)) > .000005):
        raise ValueError('Expected 4-60 seconds of 30 Hz presentation frames')
    if (not 2 <= len(guides) <= 12 or
            any(type(i) is not int or i < 15 or i >= n-15 for i in guides)
            or min(np.diff(sorted(guides))) <= 45):
        raise ValueError('Expected separate interior automatic cues')


def _signature(x, centers, offsets):
    chunk = x[centers[:, None]+offsets]
    chunk -= chunk.mean(axis=1, keepdims=True)
    return np.clip(chunk, -50, 50, out=chunk)


def _turn(x, i, offsets):
    # A shared change from both sides at two scales rejects stills and ramps.
    for d in offsets[3:]:
        left = x[i-d]-x[i]
        right = x[i+d]-x[i]
        a, b = np.linalg.norm(left), np.linalg.norm(right)
        if min(a, b) < 3*np.sqrt(left.size) or np.sum(left*right) < .5*a*b:
            return False
    return True


def _score(z, templates):
    energy = np.square(z).sum(axis=1)
    integ = np.pad(energy.cumsum(1).cumsum(2), ((0, 0), (1, 0), (1, 0)))
    norm = np.sqrt(np.maximum(1., integ[:, 62:, 40:] + integ[:, :-62, :-40]
                              - integ[:, :-62, 40:] - integ[:, 62:, :-40]))
    best = np.zeros((len(z), len(templates)), dtype=np.float32)
    for y in range(4, 9):
        for x in range(2, 7):
            patch = z[:, :, y:y+62, x:x+40].reshape(len(z), -1)
            score = (patch @ templates.T) / norm[:, y, x, None]
            np.maximum(best, score, out=best)
    return best


def _scores(frames, guides, offsets):
    x = frames[:, 5:79].astype('float32')
    x -= x.mean(axis=(1, 2), keepdims=True)
    standard = np.array([-12, -6, 0, 6, 12])
    base = _signature(x, np.asarray(guides), standard)[:, :, 6:-6, 4:-4]
    templates = base.reshape(len(guides), -1)
    templates /= np.maximum(1., np.linalg.norm(templates, axis=1, keepdims=True))
    for j, i in enumerate(guides):
        if not _turn(x, i, standard):
            templates[j] = 0
    # Use the same temporal offsets for all guides in each comparison.
    out = np.zeros((len(x), len(guides)), dtype=np.float32)
    candidates = [i for i in range(15, len(x)-15) if _turn(x, i, offsets)]
    for start in range(0, len(candidates), 96):
        indices = np.array(candidates[start:start+96])
        out[indices] = _score(_signature(x, indices, offsets), templates)
    return out


def _intervals(scores, guides):
    # Second highest score: at least two different references must support a cue.
    support = np.partition(scores, -2, axis=1)[:, -2].copy()
    for g in guides:
        support[max(0, g-45):g+46] = 0
    out = []
    while support.max() >= .60:
        i = int(support.argmax())
        support[max(0, i-15):i+16] = 0
        if i < 21 or i >= len(scores)-21 or any(abs(i-g) <= 51 for g in guides):
            continue
        peaks = []
        for j in np.flatnonzero(scores[i] >= .60):
            local = scores[i-6:i+7, j]
            maxima = np.flatnonzero(local == local.max())
            if len(maxima) == 1 and abs(maxima[0]-6) <= 3:
                peaks.append(i+int(maxima[0])-6)
        if len(peaks) >= 2 and max(peaks)-min(peaks) <= 3:
            out.append((min([i]+peaks), max([i]+peaks)))
    return sorted(out)


def predict(frames, times, guides):
    """Use only automatic motion anchors, never accepted contour positions."""
    _validate(frames, times, guides)
    return _intervals(_scores(frames, guides, np.array([-12, -6, 0, 6, 12])), guides)


def diagnose(video, report):
    # Original replay reports are inputs, never modified by this diagnostic.
    digest = sha(video)
    if (report.get('schema') != 'dc-private-cycle-replay-v1'
            or report.get('sourceSha256') != digest or report.get('timingOnly') is not True
            or any(report.get(k, 'missing') is not v for k, v in FLAGS.items())):
        raise ValueError('Expected a matching motion-only replay')
    times = frame_times(video)
    if not 120 <= len(times) <= 1800:
        raise ValueError('Unsupported duration')
    cues = sorted([w['cue'] for w in report['windows'] if w['cue']],
                  key=lambda c: c['frameIndex'])
    if not 3 <= len(cues) <= 12:
        raise ValueError('At least three automatic cues needed for withholding')
    raw = subprocess.check_output([
        'ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-i', str(video), '-map', '0:v:0', '-vf', 'scale=48:84:flags=area',
        '-fps_mode', 'passthrough', '-frames:v', '1801', '-pix_fmt', 'gray',
        '-f', 'rawvideo', '-'], timeout=90)
    frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 84, 48)
    ids = [c['frameIndex'] for c in cues]
    _validate(frames, times, ids)
    # Development corpus only. Never substitute a resized or rotated source.
    dims = subprocess.check_output([
        'ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json',
        str(video)], timeout=15)
    stream = json.loads(dims)['streams'][0]
    if ((stream['width'], stream['height']) != (512, 910) or
            any(s.get('rotation', 0) for s in stream.get('side_data_list', []))):
        raise ValueError('Unsupported source geometry')
    originals = read_frames(video, ids, 512, 910)
    if any(c['timestamp'] != times[i] or
           c['sourceFrameRgbSha256'] != rgb_digest(originals[i])
           for c, i in zip(cues, ids)) or sha(video) != digest:
        raise ValueError('Source or cue mismatch')
    folds = []
    for i in ids:
        remaining = [j for j in ids if j != i]
        intervals = predict(frames, times, remaining)
        folds.append(dict(withheld=i, intervals=intervals))
    return dict(schema='dc-private-recurrence-v1', sourceSha256=digest,
                frameCount=len(times), folds=folds, firstTwo=ids[:2],
                fromFirstTwo=predict(frames, times, ids[:2]), timingOnly=True,
                independentValidation=False, **FLAGS)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('video', 'replay', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    result = diagnose(args.video, json.loads(args.replay.read_text()))
    with open(args.output, 'x', opener=lambda p, flags: os.open(p, flags, 0o600)) as out:
        json.dump(result, out, indent=2, allow_nan=False)
