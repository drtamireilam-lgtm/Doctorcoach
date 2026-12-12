"""Offline consistency check for exposed development proposals and explicit replies."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import subprocess

from surface_dataset import frame_times, sha
from surface_screen_intake import unique
from surface_transfer_video import read_frames
from surface_vision_bridge import rgb_digest

FORMATS = {
    '3.34': ('dc-visual-proposals-v1', 'dc-suggested-feedback-v1'),
    '3.35': ('dc-visual-proposals-v2', 'dc-suggested-feedback-v2'),
    '3.36': ('dc-timing-options-v1', 'dc-timing-feedback-v1'),
}
FLAGS = dict(independent=False, releaseEligible=False, anatomicalDepthVerified=False)


def check(ok):
    if not ok:
        raise ValueError('Inconsistent development feedback or source')


def canonical(value):
    return json.dumps(value, sort_keys=True, allow_nan=False, separators=(',', ':'))


def load(path):
    with Path(path).open('rb') as stream:
        raw = stream.read(4_000_001)
    check(len(raw) <= 4_000_000)
    doc = json.loads(raw, object_pairs_hook=unique)
    check(isinstance(doc, dict) and all(doc[k] is False for k in FLAGS))
    canonical(doc)  # reject non-finite numbers even in nested metadata
    return doc, sha256(raw).hexdigest()


def points_valid(points, box, original):
    check(isinstance(points, dict) and set(points) == {'red', 'green'})
    for key, point in points.items():
        check(isinstance(point, list) and len(point) == 2)
        for axis, number in enumerate(point):
            check(type(number) in (int, float) and math.isfinite(number)
                  and box[axis] <= number < box[axis] + box[axis+2])
        # The UI snaps edits to pixels. An unchanged suggestion may be subpixel.
        check(point == original[key] or all(type(n) is int for n in point))


def index_proposals(doc, sources, inventory):
    version = doc['version']
    timing = version == '3.36'
    check(doc['schema'] == FORMATS[version][0] and doc['developmentOnly'] is True
          and doc['feedback' if timing else 'userResponses'] == []
          and doc.get('timingVerified', False) is False
          and doc.get('stopTimingVerified', False) is False)
    stops, ids = {}, set()
    check(isinstance(doc['stops'], list) and 1 <= len(doc['stops']) <= 28)
    for row in doc['stops']:
        sid, frames = row['stopId'], row['frames']
        check(re.fullmatch(r'[0-9]{2}', sid) and sid not in stops)
        check(isinstance(frames, list) and 1 <= len(frames) <= 90)
        source = frames[0]['sourceSha256']
        check(source in sources)
        by_id, previous = {}, -1
        for frame in frames:
            fid, i = frame['frameId'], frame['frameIndex']
            check(re.fullmatch('[0-9a-f]{32}', fid) and fid not in ids)
            ids.add(fid)
            check(frame['sourceSha256'] == source and type(i) is int and previous < i
                  and type(frame['timestamp']) in (int, float))
            previous = i
            by_id[fid] = frame
            w, h = frame['width'], frame['height']
            check(type(w) is int and type(h) is int and 0 < w <= 4096 and 0 < h <= 4096)
            # Frame IDs and encoded PNG bytes can differ across galleries.
            inventory[source][i].append(frame)
        if timing:
            anchor = row['suggestedFrameId']
            check(row['hipCreasePx'] is None and row['patellaSuperiorPx'] is None
                  and type(row['suggested']) is int and by_id[anchor]['frameIndex'] == row['suggested'])
            original = None
        else:
            p = row['proposal']
            anchor = p['frameId']
            initial = row.get('initial', 1)
            check(type(initial) is int and 0 <= initial < len(frames)
                  and frames[initial]['frameId'] == anchor
                  and p['patellaSuperiorPx'] is None and p['anatomicalHipCreasePx'] is None)
            original = dict(red=p['redFoldPx'], green=p['greenKneeContourPx'])
            x, y, bw, bh = row['box']
            check(all(type(n) is int for n in row['box']) and 0 <= x < x+bw <= w
                  and 0 <= y < y+bh <= h)
            points_valid(original, row['box'], original)
        stops[sid] = (row, by_id, anchor, original)
    return stops


def verify_sources(inventory, sources):
    for key, indices in inventory.items():
        path = sources[key]
        pts = frame_times(path)
        ref = next(iter(indices.values()))[0]
        w, h = ref['width'], ref['height']
        probe = subprocess.check_output([
            'ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json',
            str(path)], timeout=15)
        stream = json.loads(probe)['streams'][0]
        check((w, h) == (stream['width'], stream['height'])
              and not any(d.get('rotation', 0) for d in stream.get('side_data_list', [])))
        check(max(indices) < len(pts) and len(indices) <= 90 and w*h*len(indices) <= 100_000_000)
        decoded = read_frames(path, list(indices), w, h)
        for i, copies in indices.items():
            digest = rgb_digest(decoded[i])
            for frame in copies:
                check(frame['width'] == w and frame['height'] == h
                      and frame['timestamp'] == pts[i] and digest == frame['rgbSha256'])
        check(sha(path) == key)


def event_target(event, stop, version):
    row, by_id, anchor, original = stop
    action, at = event['action'], event['at']
    check(action in ('accept', 'correct', 'reject', 'uncertain', 'time'))
    check(at.endswith('Z') and 'T' in at and datetime.fromisoformat(at[:-1] + '+00:00'))
    keys = {'stopId', 'action', 'at'}
    if version == '3.36':
        check(set(event) == keys | {'proposalFrameId', 'chosenFrameId', 'index'})
        check(action != 'time' and event['proposalFrameId'] == anchor)
        fid = event['chosenFrameId']
        if action in ('reject', 'uncertain'):
            check(fid is None and event['index'] is None)
            return 'timing', None
        check(fid in by_id and (action == 'accept') == (fid == anchor)
              and type(event['index']) is int and event['index'] == by_id[fid]['frameIndex'])
        return 'timing', by_id[fid]
    check(set(event) == keys | {'frameId', 'points'})
    fid, points = event['frameId'], event['points']
    check(fid in by_id and (version == '3.34' or fid == anchor or action == 'time'))
    if action in ('accept', 'correct'):
        points_valid(points, row['box'], original)
        check((action == 'accept') == (fid == anchor and points == original))
        if fid != anchor:
            check(points != original and all(type(n) is int for pair in points.values() for n in pair))
    else:
        check(points is None and (action != 'reject' or fid == anchor))
    return ('timing' if action == 'time' else 'appearance'), by_id[fid]


def check_export(doc, digest, feedback, stops):
    timing = doc['version'] == '3.36'
    fields = set(FLAGS) | {'schema', 'proposalSha256', 'history'}
    check(feedback['schema'] == FORMATS[doc['version']][1] and feedback['proposalSha256'] == digest)
    if timing:
        check(set(feedback) == fields | {'developmentOnly'} and feedback['developmentOnly'] is True)
    else:
        fields.add('stops')
        if 'provenance' in feedback:
            meta = feedback['provenance']
            check(doc['version'] == '3.34' and meta['developmentOnly'] is True
                  and meta['exposedToProposals'] is True and meta['stopTimingConfirmed'] is None
                  and meta['depthDecision'] is None)
            fields.add('provenance')
        check(set(feedback) == fields and canonical(feedback['stops']) == canonical(doc['stops']))
    history = feedback['history']
    check(isinstance(history, list) and len(history) <= 4096)
    for position, event in enumerate(history):
        sid = event['stopId']
        check(sid in stops)
        channel, frame = event_target(event, stops[sid], doc['version'])
        yield dict(position=position, stopId=sid, channel=channel, action=event['action'],
                   target=None if frame is None else [frame['sourceSha256'], frame['frameIndex']],
                   eventSha256=sha256(canonical([digest, event]).encode()).hexdigest())


def audit(batches, videos):
    """Supply pinned original hashes and development videos separately from responses."""
    sources = {sha(p): Path(p).resolve(strict=True) for p in videos}
    inventory = defaultdict(lambda: defaultdict(list))
    links, seen, histories = [], set(), {}
    for pinned, proposal, response in batches:
        doc, digest = load(proposal)
        check(digest == pinned)
        stops = index_proposals(doc, sources, inventory)
        if response == '-':
            continue
        feedback, file_id = load(response)
        events = list(check_export(doc, digest, feedback, stops))
        # Cumulative exports must share the entire shorter prefix. Never choose a fork.
        previous = histories.get(digest, [])
        overlap = min(len(previous), len(events))
        check(previous[:overlap] == events[:overlap])
        histories[digest] = max(previous, events, key=len)
        for link in events:
            if link['eventSha256'] not in seen:
                seen.add(link['eventSha256'])
                links.append(dict(link, proposalSha256=digest, feedbackSha256=file_id))
    check(inventory and set(inventory) == set(sources))
    verify_sources(inventory, sources)
    rows = sum(len(group) for src in inventory.values() for group in src.values())
    count = sum(map(len, inventory.values()))
    return dict(schema='dc-development-feedback-audit-v1', developmentOnly=True, **FLAGS,
                authenticated=False, trainingEligible=False, timingVerified=False,
                sources=len(sources), frameReferences=rows, uniqueSourceFrames=count,
                repeatedFrameReferences=rows-count, linkedEvents=links,
                channels=dict(Counter(e['channel'] for e in links)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--batch', nargs=3, action='append', required=True,
                        metavar=('PIN', 'PROPOSALS', 'FEEDBACK_OR_DASH'))
    parser.add_argument('--video', action='append', required=True, type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.batch, args.video), indent=2))
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, OverflowError,
            OSError, subprocess.SubprocessError, RecursionError):
        parser.exit(1, 'Invalid development batch or media. No feedback accepted.\n')
