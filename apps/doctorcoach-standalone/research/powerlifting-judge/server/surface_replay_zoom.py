"""Conservative motion-based replay inset. No anatomical point estimates."""
import math

import numpy as np
from PIL import Image

from surface_vision_bridge import rgb_digest


def _region(change):
    """Estimate a lower active band, not the location of any specific body part."""
    h, w = change.shape
    weight = np.clip(change - 26, 0, 54)
    if np.mean(weight > 0) > .42:
        return None
    weight[:round(.08*h)] = 0
    weight[round(.90*h):] = 0
    border = round(.07*w)
    weight[:, :border] = weight[:, -border:] = 0
    rows = weight.sum(axis=1)
    if rows.sum() < w*h*.12 or rows.max() < w*1.5:
        return None
    smooth = np.convolve(rows, np.ones(5)/5, mode='same')
    rows[smooth < rows.max()*.10] = 0
    if not rows.sum():
        return None
    bottom = int(np.searchsorted(rows.cumsum(), .965*rows.sum()))
    cy = bottom - .10*w
    if not .22*h < cy < .85*h:
        return None
    cols = weight[round(cy-.10*w):round(cy+.125*w)].sum(axis=0)
    if cols.sum() < rows.sum()*.035:
        return None
    left, right = np.searchsorted(cols.cumsum(), [.05*cols.sum(), .95*cols.sum()])
    if not .12*w < right-left < .79*w:
        return None
    return (left+right+1)/2, cy, right-left


def auto_inset(pixels, times, cue):
    """Use the exact cue and two symmetric pairs; no fixed source coordinates."""
    def omit(reason):
        return dict(crop=None, reason=reason)

    if cue is None:
        return omit('no-replay-cue')
    i = cue['frameIndex']
    if (i not in pixels or times[i] != cue['timestamp'] or
            rgb_digest(pixels[i]) != cue['sourceFrameRgbSha256']):
        raise ValueError('Replay frame mismatch')
    w, h = pixels[i].size
    if not .45 <= w/h <= .84 or w < 128:
        return omit('unsupported-view')
    size = (144, round(144*h/w))

    def sample(j):
        if pixels[j].size != (w, h):
            raise ValueError('Frame size changed')
        return np.asarray(pixels[j].convert('RGB').resize(size, Image.Resampling.BICUBIC),
                          dtype=np.float32)

    center = sample(i)
    regions = []
    used = []
    for offset in (.27, .33):
        diffs = []
        for sign in (-1, 1):
            target = times[i] + sign*offset
            j = min(pixels, key=lambda k: abs(times[k]-target))
            if j == i or j in used or abs(times[j]-target) > .026:
                return omit('missing-context')
            used.append(j)
            diffs.append(np.abs(sample(j)-center).mean(axis=2))
        region = _region(np.minimum(*diffs))
        if region is None:
            return omit('insufficient-local-motion')
        regions.append(region)
    if math.dist(regions[0][:2], regions[1][:2]) > .075*size[0]:
        return omit('unstable-motion-region')
    x, y, span = np.mean(regions, axis=0)/size[0]
    # Keep some context around an off-centre moving region. Bounds are in
    # source pixels, half-open. The enlarged copy never changes the source.
    width = round(w * min(.72, max(.62, span+.10)))
    height = round(width*308/650)
    x0 = max(0, min(w-width, round((.75*x+.125)*w-width/2)))
    y0 = round(y*w-height/2)
    if y0 < 0 or y0+height > h:
        return omit('clipped-region')
    return dict(crop=[x0, y0, x0+width, y0+height], reason=None, contextFrames=used,
                method='motion-only', cropRgbSha256=rgb_digest(
                    pixels[i].crop((x0, y0, x0+width, y0+height))))


def render_inset(frame, index, window):
    """Make a brightened preview only on the selected source presentation frame."""
    cue = window.get('cue')
    inset = window.get('inset') or {}
    box = inset.get('crop')
    if not cue or index != cue['frameIndex'] or box is None:
        return None
    if (inset.get('method') != 'motion-only' or not isinstance(box, list) or
            len(box) != 4 or not all(type(v) is int for v in box) or
            not 0 <= box[0] < box[2] <= frame.width or
            not 0 <= box[1] < box[3] <= frame.height or
            rgb_digest(frame) != cue['sourceFrameRgbSha256']):
        raise ValueError('Invalid inset or source frame')
    patch = frame.convert('RGB').crop(box)
    if rgb_digest(patch) != inset['cropRgbSha256']:
        raise ValueError('Inset differs from selected pixels')
    return patch.resize((650, 308), Image.Resampling.LANCZOS).point(
        lambda value: 255*(value/255)**.74)
