"""Detect a possible stationary strip across part of a replay inset."""
import numpy as np
from PIL import Image

from surface_replay_zoom import auto_inset
from surface_vision_bridge import rgb_digest


def _strip(patch):
    """Search for paired edges enclosing a neutral band entering from a side."""
    rgb = np.asarray(patch.convert('RGB').resize((160, 80), Image.Resampling.BOX),
                     dtype=np.float32)
    gray = rgb.mean(2)
    neutral = np.ptp(rgb, axis=2) < 38
    best = (0,)
    x = np.arange(64)
    for side, cols in [('left', x), ('right', 159-x)]:
        for drift in range(-10, 11, 2):
            shift = np.rint((x-31.5)*drift/63).astype(int)
            rows = np.arange(6, 74)[:, None] + shift
            v, ok = gray[rows, cols], neutral[rows, cols]
            for height in range(7, 18):
                n = len(v)-height
                mid = height//2
                top, bottom = v[2:2+n], v[height-2:-2]
                good = (ok[2:2+n] & ok[height-2:-2] & ok[mid:mid+n] &
                        (abs(top-bottom) < 32) & (abs(top-v[mid:mid+n]) < 29) &
                        (abs(v[:n]-top) > 24) & (abs(v[height:]-bottom) > 19))
                support = good.sum(axis=1)
                spans = (good[:, :20].sum(axis=1) >= 5) & (good[:, -14:].sum(axis=1) >= 5)
                support[(support < 40) & ~spans] = 0
                k = int(support.argmax())
                best = max(best, (int(support[k]), side, k+6, drift, height))
    return best if best[0] >= 28 else None


def stationary_warning(pixels, times, window):
    """Only warn when a matching strip persists before AND after the same cue."""
    result = dict(status='no-inset', evidence=[], visibilityVerified=False,
                  anatomicalDepthVerified=False, releaseEligible=False, officialJudgment=None)
    cue, inset = window['cue'], window['inset']
    if not cue or not inset['crop']:
        return result
    if auto_inset(pixels, times, cue) != inset:
        raise ValueError('Unbound replay crop or context')
    index = cue['frameIndex']
    matches = []
    anchor = None
    for i in [index] + inset['contextFrames']:
        crop = pixels[i].crop(inset['crop'])
        strip = _strip(crop)
        if i == index:
            anchor = strip
        if not anchor or not strip:
            continue
        if (strip[1] == anchor[1] and abs(strip[2]-anchor[2]) <= 2 and
                abs(strip[3]-anchor[3]) <= 4 and abs(strip[4]-anchor[4]) <= 3):
            matches.append(dict(frameIndex=i, timestamp=times[i],
                                cropRgbSha256=rgb_digest(crop), side=strip[1]))
    # Context contains two distinct observations per side of the cue.
    warn = (len(matches) >= 4 and any(m['frameIndex'] < index for m in matches)
            and any(m['frameIndex'] > index for m in matches))
    return dict(result, status='possible-fixed-strip' if warn else 'unverified',
                evidence=matches)
