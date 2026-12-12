"""Prepare private development frames without suggestions or inferred labels."""
import argparse
import json
import os
from pathlib import Path
import secrets

from surface_dataset import frame_times, sha
from surface_transfer_video import read_frames
from surface_vision_bridge import rgb_digest


def append_frames(root, video, report):
    """Import three source-bound samples from each complete replay comparison."""
    video = Path(video).resolve(strict=True)
    digest = sha(video)
    if (report.get('schema') != 'dc-private-cycle-replay-v1' or
            report.get('sourceSha256') != digest or report.get('timingOnly') is not True or
            report.get('anatomicalDepthVerified') is not False or
            report.get('releaseEligible') is not False or report.get('officialJudgment') is not None):
        raise ValueError('Expected a source-bound timing-only report')
    times = frame_times(video)
    requests = {}
    if len(report['windows']) > 24:
        raise ValueError('Excess windows')
    for row in report['windows']:
        cue, neighbors = row['cue'], row['neighbors']['frames']
        if not cue or not neighbors:
            continue
        center = cue['frameIndex']
        if type(center) is not int or not 0 <= center < len(times) or times[center] != cue['timestamp']:
            raise ValueError('Invalid cue identity')
        indices = [j for j, t in enumerate(times) if abs(t-times[center]) <= .100001]
        if ([a['frameIndex'] for a in neighbors] != indices or
                not indices[0] < center < indices[-1]):
            raise ValueError('Incomplete neighbor window')
        for j in (indices[0], center, indices[-1]):
            sample = neighbors[j-indices[0]]
            if (sample['timestamp'] != times[j] or j in requests or
                    (j == center and sample['sourceFrameRgbSha256'] != cue['sourceFrameRgbSha256'])):
                raise ValueError('Conflicting sample identity')
            requests[j] = sample['sourceFrameRgbSha256']
    if not requests:
        return []
    # Require the source dimensions from the local decoder, never from an inset.
    import subprocess
    probe = subprocess.check_output([
        'ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation',
        '-of', 'json', str(video)], timeout=15)
    stream = json.loads(probe)['streams'][0]
    w, h = stream['width'], stream['height']
    if any(abs(a.get('rotation', 0)) % 180 == 90 for a in stream.get('side_data_list', [])):
        w, h = h, w
    if min(w, h) < 32 or len(requests)*w*h > 50_000_000:
        raise ValueError('Unsupported decode size')
    frames = []
    for i, im in read_frames(video, requests, w, h).items():
        if rgb_digest(im) != requests[i]:
            raise ValueError('Changed source pixels')
        token = secrets.token_hex(16)
        path = Path(root)/'frames'/(token+'.png')
        with path.open('xb') as out:
            im.save(out, format='PNG', compress_level=1)
        frames.append(dict(frameId=token, sourceSha256=digest, frameIndex=i, timestamp=times[i],
                           image='frames/'+path.name, imageSha256=sha(path), width=w, height=h,
                           roi=dict(x=0, y=0, width=1, height=1), developmentOnly=True,
                           sessionId='unassigned', split='unassigned', reviews=[]))
    if sha(video) != digest:
        raise ValueError('Changed recording')
    return frames


def build(root, inputs):
    root = Path(root)
    root.mkdir(mode=0o700)
    (root/'frames').mkdir(mode=0o700)
    frames, seen = [], set()
    for video, report in inputs:
        key = report['sourceSha256']
        if key in seen:
            raise ValueError('Repeated input source')
        seen.add(key)
        frames.extend(append_frames(root, video, report))
    if not frames:
        raise ValueError('No complete replay comparisons')
    secrets.SystemRandom().shuffle(frames)
    doc = dict(schema='dc-surface-review-v1', frames=frames,
               developmentSourceSha256s=sorted(seen))
    with (root/'manifest.json').open('x') as out:
        json.dump(doc, out, allow_nan=False, indent=2)
    return doc


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--input', nargs=2, action='append', required=True,
                        metavar=('VIDEO', 'REPLAY_REPORT'))
    args = parser.parse_args()
    os.umask(0o077)
    build(args.output, ((video, json.loads(Path(report).read_text()))
                        for video, report in args.input))
