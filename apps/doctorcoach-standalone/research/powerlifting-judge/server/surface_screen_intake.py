"""Offline screening only. No review writes, training, or depth inference."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import re

from PIL import Image
from surface_dataset import sha, SCHEMA


def require(ok):
    if not ok:
        raise ValueError('Invalid or mismatched development screening data')


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs))
    return result


def read(path):
    return json.loads(Path(path).read_text(), object_pairs_hook=unique)


def frame_map(root, rows):
    """Use the operator's original stop map and blind kit, never the returned export."""
    manifest = read(root / 'manifest.json')
    require(manifest['schema'] == SCHEMA and isinstance(rows, list) and 0 < len(rows) <= 28)
    frames = {f['frameId']: f for f in manifest['frames']}
    require(len(frames) == len(manifest['frames']))
    index, seen = {}, set()
    for n, row in enumerate(rows, 1):
        triple = row['frames']
        require(row['id'] == f'{n:02d}' and isinstance(triple, list) and len(triple) == 3)
        center = triple[1]
        previous = -1
        for f, delta in zip(triple, (-100, 0, 100)):
            key = f['frameId']
            require(isinstance(key, str) and re.fullmatch('[0-9a-f]{32}', key)
                    and key in frames and key not in index)
            ref = frames[key]
            require(ref['developmentOnly'] is True and ref['split'] == 'unassigned'
                    and ref['reviews'] == [] and ref['image'] == f'frames/{key}.png')
            for field in ('frameIndex', 'timestamp', 'sourceSha256', 'imageSha256', 'width', 'height'):
                require(f[field] == ref[field] and type(f[field]) is type(ref[field]))
            i, t, source = f['frameIndex'], f['timestamp'], f['sourceSha256']
            require(type(i) is int and previous < i and source == center['sourceSha256']
                    and (source, i) not in seen and type(t) in (int, float) and math.isfinite(t)
                    and math.floor((t-center['timestamp'])*1000+.5) == delta)
            previous = i
            seen.add((source, i))
            path = root / ref['image']
            require(sha(path) == ref['imageSha256'])
            with Image.open(path) as image:
                require(image.size == (ref['width'], ref['height']))
            index[key] = (ref, row['id'], delta)
    require(len(index) == len(frames))
    return index


def audit(root, rows, export):
    require(isinstance(export, dict) and set(export) == {
        'schema', 'dataset', 'independent', 'anatomicalDepthVerified', 'releaseEligible', 'items'})
    require(export['schema'] == 'dc-private-frame-screen-v1' and
            all(export[k] is False for k in ('independent', 'anatomicalDepthVerified', 'releaseEligible')))
    index = frame_map(Path(root), rows)
    require(export['dataset'] == 'doctorcoach-screen-333-' + rows[0]['frames'][1]['frameId'])
    items = export['items']
    require(isinstance(items, list) and len(items) <= len(index))
    seen, stops, clips = set(), set(), set()
    counts = Counter()
    marks = Counter()
    for item in items:
        require(isinstance(item, dict) and set(item) == {
            'stopId', 'frameId', 'frameIndex', 'timestamp', 'sourceSha256', 'imageSha256',
            'offsetMs', 'status', 'hipCreasePx', 'topOfKneePx'})
        key = item['frameId']
        require(isinstance(key, str) and key in index and key not in seen)
        ref, stop, delta = index[key]
        require(item['stopId'] == stop and type(item['offsetMs']) is int and item['offsetMs'] == delta)
        for field in ('frameIndex', 'timestamp', 'sourceSha256', 'imageSha256'):
            require(item[field] == ref[field] and type(item[field]) is not bool)
        require(type(item['frameIndex']) is int)
        status = item['status']
        require(status in ('hip', 'knee', 'both', 'neither', 'timing', 'uncertain'))
        for kind, field in [('hip', 'hipCreasePx'), ('knee', 'topOfKneePx')]:
            p = item[field]
            if p is not None:
                require(status in ('both', kind) and isinstance(p, list) and len(p) == 2
                        and all(type(v) is int for v in p)
                        and 0 <= p[0] < ref['width'] and 0 <= p[1] < ref['height'])
                marks[kind] += 1
        seen.add(key)
        stops.add(stop)
        clips.add(ref['sourceSha256'])
        counts[status] += 1
    return dict(schema='dc-screen-summary-v1', screens=len(seen), stops=len(stops),
                recordings=len(clips), statuses=dict(counts), optionalMarks=dict(marks),
                independentReviews=0, anatomicalDepthVerified=False, releaseEligible=False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('kit', 'stop_map', 'export'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.kit, read(args.stop_map), read(args.export)), sort_keys=True))
    except (ValueError, TypeError, KeyError, OSError, OverflowError):
        parser.error('Rejected screening data or invalid local kit')
