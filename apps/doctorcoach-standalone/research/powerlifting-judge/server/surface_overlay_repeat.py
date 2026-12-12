"""Private, same-recording overlay experiment. No anatomy or depth output."""
from dataclasses import dataclass

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from surface_vision_bridge import rgb_digest

KEYS = ('green', 'red')


@dataclass(frozen=True)
class Sample:
    source: str
    repetition: str
    index: int
    image: object


def luminance(image):
    return np.log1p(np.asarray(image.convert('L'), dtype=np.float64) / 16)


def sums(arr, h, w):
    a = np.pad(arr.cumsum(axis=0).cumsum(axis=1), ((1, 0), (1, 0)))
    return a[h:, w:] - a[:-h, w:] - a[h:, :-w] + a[:-h, :-w]


def align(src, points, dst):
    # Keep joint context to locate the search area. Never return this rigid
    # translation as a measurement: it preserves the reference separation.
    radius = round(np.linalg.norm(points[0] - points[1]) * .55)
    x, y = points.min(axis=0) - radius
    right, bottom = points.max(axis=0) + radius + 1
    if x < 0 or y < 0 or bottom > len(src) or right > src.shape[1] or radius < 15:
        return None, 'bounds'
    patch = src[y:bottom, x:right]
    h, w = patch.shape
    centered = patch - patch.mean()
    energy = np.maximum(0, sums(dst**2, h, w) - sums(dst, h, w)**2 / patch.size)
    norm = np.sqrt((centered**2).sum() * energy)
    if norm.max() < 1:
        return None, 'uniform'
    # Only valid shifts are needed, so wraparound never contributes.
    cov = np.fft.irfft2(np.fft.rfft2(dst) *
                        np.fft.rfft2(centered, s=dst.shape, axes=(0, 1)).conj(),
                        s=dst.shape, axes=(0, 1))[:norm.shape[0], :norm.shape[1]]
    score = np.divide(cov, norm, out=np.full_like(norm, -1.), where=norm >= 1)
    a, b = np.unravel_index(np.argmax(score), score.shape)
    peak = score[a, b]
    if peak < .78:
        return None, 'weak'
    score[max(0, a-radius):a+radius+1, max(0, b-radius):b+radius+1] = -1
    if peak - score.max() < .05:
        return None, 'ambiguous'
    return points + np.array([b-x, a-y]), None


def refine(src, point, dst, initial):
    x, y = point
    u, v = initial
    if min(x, y, src.shape[1]-x-1, src.shape[0]-y-1) < 21:
        return None
    template = src[y-21:y+22, x-21:x+22]
    region = dst[v-31:v+32, u-31:u+32]
    if region.shape != (63, 63):
        return None
    diff = abs(sliding_window_view(region, template.shape) - template)
    cost = np.minimum(diff, .3).mean(axis=(2, 3))
    a, b = np.unravel_index(np.argmin(cost), cost.shape)
    if a in (0, 20) or b in (0, 20) or cost[a, b] > .16:
        return None
    return initial + np.array([b-10, a-10])


def visible_texture(src, point, dst, candidate):
    x, y = point
    u, v = candidate
    a = src[y-8:y+9, x-8:x+9]
    b = dst[v-8:v+9, u-8:u+9]
    return b.shape == (17, 17) and b.std() >= .025 and np.median(abs(a-b)) <= .24


def compare(target, guides):
    """Two distinct development repetitions supplied by a trusted local caller.

    Each guide is a (Sample, accepted visual points) pair. No target points are
    consumed. IDs, pixels and feedback must be source-verified before calling.
    """
    if len(guides) != 2:
        raise ValueError('Expected two guides')
    samples = [target] + [s for s, _ in guides]
    if (not target.source or any(s.source != target.source or not s.repetition or
            s.image.size != target.image.size or type(s.index) is not int or s.index < 0
            for s in samples) or len({s.repetition for s in samples}) != 3 or
            len({s.index for s in samples}) != 3 or
            len({rgb_digest(s.image) for s in samples}) != 3):
        raise ValueError('Expected distinct repetitions in one recording')
    if max(target.image.size) > 2048:
        raise ValueError('Unsupported development image size')
    votes = []
    dst = luminance(target.image)
    for guide, marks in guides:
        if not isinstance(marks, dict) or set(marks) != set(KEYS) or any(
                not isinstance(marks[k], list) or len(marks[k]) != 2 or
                any(type(v) is not int or not 0 <= v < bound
                    for v, bound in zip(marks[k], target.image.size)) for k in KEYS):
            raise ValueError('Expected two original-pixel guide positions')
        points = np.array([marks[k] for k in KEYS])
        src = luminance(guide.image)
        initial, reason = align(src, points, dst)
        if reason:
            return None, reason
        adjusted = []
        for k, point, seed in zip(KEYS, points, initial):
            u, v = seed
            if dst[v-8:v+9, u-8:u+9].std() < .025:
                return None, 'core-' + k
            q = refine(src, point, dst, seed)
            if q is None or not visible_texture(src, point, dst, q):
                return None, 'local-' + k
            adjusted.append(q)
        votes.append(np.array(adjusted))
    if np.linalg.norm(votes[0]-votes[1], axis=1).max() > 6:
        return None, 'disagree'
    return dict(zip(KEYS, np.mean(votes, axis=0).tolist())), None
