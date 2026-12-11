"""Offline falsification tests for three-panel landmark proposals. No placement."""
from math import hypot
from PIL import Image, ImageOps

from surface_replay_timing import FLAGS
from surface_vision_bridge import rgb_digest
from surface_vision_evaluate import TOLERANCE


def panels(crops):
    """Earlier, target and later, all using the same source rectangle."""
    if len(crops) != 3 or len({im.size for im in crops}) != 1:
        raise ValueError('Expected three matched crops')
    target = Image.new('RGB', (384, 576), (22, 22, 22))
    for i, crop in enumerate(crops):
        target.paste(crop.resize((384, 182), Image.Resampling.LANCZOS), (0, i*192+5))
    mask = target.copy()
    mask.paste((110, 110, 110), (0, 197, 384, 379))
    return dict(target=target, mask=mask, mirror=ImageOps.mirror(target))


def _point(xy, reflected, crop_size):
    if (type(xy) is not list or len(xy) != 2 or
            any(type(x) is not int or not 0 <= x <= 1000 for x in xy)):
        raise ValueError('Invalid coordinate')
    x, y = xy[0]/1000, xy[1]*576/1000
    if not 197 <= y < 379:
        return None
    w, h = crop_size
    return ((1-x if reflected else x)*w, (y-197)*h/182)


def inspect_probe(crops, source_size, outputs):
    """Check diagnostic responses against exact transformed pixels, never score depth.

    Callers must independently bind the source frames, model, and prompt. A
    repeatable response can still be wrong, including a constant central point.
    """
    views = panels(crops)
    if (len(source_size) != 2 or any(type(x) is not int or x < d
                                     for x, d in zip(source_size, crops[1].size))):
        raise ValueError('Invalid source dimensions')
    if set(outputs) != set(views):
        raise ValueError('Incomplete controls')
    values = {}
    for mode, image in views.items():
        row = outputs[mode]
        if row['composite'] != rgb_digest(image) or row['mode'] != mode:
            raise ValueError('Mismatched panel evidence')
        values[mode] = row['rawModelOnly']
        if set(values[mode]) != {'knee', 'hip'}:
            raise ValueError('Unexpected response')
    result = dict(**FLAGS, outputPoints=None, diagnostic={})
    if any(xy is not None for xy in values['mask'].values()):
        return dict(result, reason='masked-control-failed')
    for key in ('knee', 'hip'):
        a, b = values['target'][key], values['mirror'][key]
        if a is None or b is None:
            state = 'abstain' if a is b is None else 'one-sided-proposal'
        else:
            p = _point(a, False, crops[1].size)
            q = _point(b, True, crops[1].size)
            if p is None or q is None:
                state = 'outside-target'
            elif hypot(p[0]-q[0], p[1]-q[1]) > TOLERANCE*hypot(*source_size):
                state = 'reflection-disagreement'
            else:
                state = 'repeatable-proposal-only'
        result['diagnostic'][key] = state
    return result
