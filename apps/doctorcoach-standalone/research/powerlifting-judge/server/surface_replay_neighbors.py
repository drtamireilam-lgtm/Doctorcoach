"""Describe local replay interference around a fixed cue. No landmark transport."""
import math

from surface_replay_obstruction import screen
from surface_vision_bridge import rgb_digest

RADIUS = .1


def inspect_neighbors(pixels, times, window):
    """Use every presentation timestamp within +/- 100 ms, never a replacement cue."""
    result = dict(status='no-inset', frames=[], visibilityVerified=False,
                  anatomicalDepthVerified=False, officialJudgment=None,
                  releaseEligible=False)
    cue = window.get('cue')
    box = (window.get('inset') or {}).get('crop')
    if not cue or not box:
        return result
    i = cue['frameIndex']
    if (type(i) is not int or not 0 <= i < len(times) or i not in pixels or
            times[i] != cue['timestamp'] or not all(math.isfinite(t) for t in times) or
            any(b <= a for a,b in zip(times,times[1:]))):
        raise ValueError('Invalid presentation timeline')
    if screen(pixels[i], i, window) != window.get('screen'):
        raise ValueError('Mismatched cue screen')
    indexes = [j for j,t in enumerate(times) if abs(t-times[i]) <= RADIUS+1e-6]
    if (i-indexes[0] < 2 or indexes[-1]-i < 2 or len(indexes)>21 or
            not all(j in pixels for j in indexes) or
            max(times[j+1]-times[j] for j in indexes[:-1]) > .051):
        return dict(result, status='insufficient-context')
    frames = []
    for j in indexes:
        im = pixels[j]
        if im.size != pixels[i].size:
            raise ValueError('Inconsistent image dimensions')
        # Fixed image region only. Do not move any annotation across frames.
        frame = dict(frameIndex=j, timestamp=times[j], sourceFrameRgbSha256=rgb_digest(im))
        inset = dict(method='motion-only',crop=box,cropRgbSha256=rgb_digest(im.crop(box)))
        checked = screen(im,j,dict(cue=frame,inset=inset))
        frames.append(dict(**frame,cropRgbSha256=inset['cropRgbSha256'],
                           warnings=checked['warnings'], selected=j==i))
    count = sum(bool(f['warnings']) for f in frames)
    status = ('persistent-warning' if count==len(frames) else
              'intermittent-warning' if count else 'unverified')
    return dict(result, status=status, frames=frames, warningFrames=count,
                firstTime=times[indexes[0]],lastTime=times[indexes[-1]], crop=box)


def comparison(pixels, times, window):
    """Return native RGB crops at the nearest frame on each edge plus the cue."""
    report = inspect_neighbors(pixels,times,window)
    if report != window.get('neighbors'):
        raise ValueError('Changed neighboring pixels or warnings')
    frames = report['frames']
    if not frames:
        return []
    cue = next(f for f in frames if f['selected'])
    return [(f['timestamp'],pixels[f['frameIndex']].crop(report['crop']))
            for f in (frames[0],cue,frames[-1])]
