"""Shared source, grouping and decoded-pixel checks for research datasets."""
from pathlib import Path
from unicodedata import normalize
from PIL import Image

from surface_dataset import sha
from surface_vision_bridge import rgb_digest, is_digest


def alias(value):
    return normalize('NFKC', value).strip().casefold() if isinstance(value, str) else ''


def development_exclusions(frames, registry):
    """Collect exposure before filtering pending rows or looking at reviews."""
    if not isinstance(registry, list) or not all(is_digest(src) for src in registry):
        raise ValueError('Invalid development source registry')
    sources = set(registry)
    for f in frames:
        flag = f.get('developmentOnly', False)
        if type(flag) is not bool:
            raise ValueError('Invalid development flag')
        if flag or f.get('previousEstimate') is not None:
            if not is_digest(f.get('sourceSha256')):
                raise ValueError('Invalid development source')
            sources.add(f['sourceSha256'])
    sessions = {alias(f.get('sessionId')) for f in frames
                if is_digest(f.get('sourceSha256')) and f['sourceSha256'] in sources}
    return sources, sessions - {'', 'unassigned', 'unverified-group'}


def verified_pixels(root, f):
    path = (root/f['image']).resolve()
    if not path.is_relative_to(root) or not path.is_file() or sha(path) != f.get('imageSha256'):
        raise ValueError('Reviewed image digest mismatch')
    with Image.open(path) as image:
        if image.size != (f['width'], f['height']):
            raise ValueError('Reviewed dimensions mismatch')
        return rgb_digest(image)


def check_assignments(frames, root, *, development_sources):
    """Check all assigned frames before counting reviews, including pending ones.

    RGB equality catches lossless encodings. Different pixels or file digests
    are not proof of distinct sessions. Run the source recording audit too.
    """
    root = Path(root).resolve()
    excluded, exposed_sessions = development_exclusions(frames, development_sources)
    holdout_pixels = set()
    seen, pixels, sources, sessions = set(), set(), {}, {}
    for f in frames:
        split = f.get('split', 'unassigned')
        if split == 'unassigned':
            continue
        if split not in ('train', 'holdout'):
            raise ValueError('Unknown dataset split')
        session = alias(f.get('sessionId'))
        src, i = f.get('sourceSha256'), f.get('frameIndex')
        if (not is_digest(src) or not session or session in ('unassigned', 'unverified-group')
                or type(i) is not int or i < 0):
            raise ValueError('Invalid source grouping')
        if split == 'holdout' and (src in excluded or session in exposed_sessions):
            raise ValueError('Development footage or session cannot enter holdout')
        if sessions.setdefault(session, split) != split:
            raise ValueError('Train/holdout leakage')
        if sources.setdefault(src, (session, split)) != (session, split):
            raise ValueError('Conflicting source group or train/holdout leakage')
        if (src, i) in seen:
            raise ValueError('Duplicate source frame')
        seen.add((src, i))
        digest = verified_pixels(root, f)
        if digest in pixels:
            raise ValueError('Duplicate RGB frame or train/holdout leakage')
        pixels.add(digest)
        if split == 'holdout':
            holdout_pixels.add(digest)

    # A pending development row can expose identical pixels under another
    # source ID. Compare only against holdout so training remains possible.
    if holdout_pixels:
        for f in frames:
            if (f.get('split', 'unassigned') == 'unassigned'
                    and (f.get('sourceSha256') in excluded
                         or alias(f.get('sessionId')) in exposed_sessions)
                    and verified_pixels(root, f) in holdout_pixels):
                raise ValueError('Development footage duplicates holdout pixels')
