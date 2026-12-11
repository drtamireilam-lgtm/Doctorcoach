"""Shared source, grouping and decoded-pixel checks for research datasets."""
from pathlib import Path
from unicodedata import normalize
from PIL import Image

from surface_dataset import sha
from surface_vision_bridge import rgb_digest, is_digest


def alias(value):
    return normalize('NFKC', value).strip().casefold() if isinstance(value, str) else ''


def check_assignments(frames, root):
    """Check all assigned frames before counting reviews, including pending ones.

    RGB equality catches lossless encodings. Different pixels or file digests
    are not proof of distinct sessions. Run the source recording audit too.
    """
    root = Path(root).resolve()
    seen, pixels, sources, sessions = set(), set(), {}, {}
    for f in frames:
        split = f.get('split', 'unassigned')
        if split == 'unassigned':
            continue
        if split == 'holdout' and f.get('developmentOnly') is True:
            raise ValueError('Development footage cannot enter holdout')
        if split not in ('train', 'holdout'):
            raise ValueError('Unknown dataset split')
        session = alias(f.get('sessionId'))
        src, i = f.get('sourceSha256'), f.get('frameIndex')
        if (not is_digest(src) or not session or session in ('unassigned', 'unverified-group')
                or type(i) is not int or i < 0):
            raise ValueError('Invalid source grouping')
        if sessions.setdefault(session, split) != split:
            raise ValueError('Train/holdout leakage')
        if sources.setdefault(src, (session, split)) != (session, split):
            raise ValueError('Conflicting source group or train/holdout leakage')
        if (src, i) in seen:
            raise ValueError('Duplicate source frame')
        seen.add((src, i))
        path = (root/f['image']).resolve()
        if not path.is_relative_to(root) or not path.is_file() or sha(path) != f.get('imageSha256'):
            raise ValueError('Reviewed image digest mismatch')
        with Image.open(path) as image:
            if image.size != (f['width'], f['height']):
                raise ValueError('Reviewed dimensions mismatch')
            digest = rgb_digest(image)
        if digest in pixels:
            raise ValueError('Duplicate RGB frame or train/holdout leakage')
        pixels.add(digest)
