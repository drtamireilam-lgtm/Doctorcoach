"""Offline replay warning only. No anatomy, visibility certification or verdict."""
import numpy as np
from PIL import Image, ImageFilter

from surface_vision_bridge import rgb_digest


def _components(mask):
    """Four-connected regions at bounded preview resolution."""
    h, w = mask.shape
    seen = np.zeros_like(mask)
    for y, x in zip(*np.nonzero(mask)):
        if seen[y, x]:
            continue
        todo = [(int(y), int(x))]
        seen[y, x] = True
        for a, b in todo:
            for i, j in ((a-1,b), (a+1,b), (a,b-1), (a,b+1)):
                if 0 <= i < h and 0 <= j < w and mask[i,j] and not seen[i,j]:
                    seen[i,j] = True
                    todo.append((i,j))
        if len(todo) > .008 * w * h:
            yield np.array(todo).T


def _discs(frame, box):
    w, h = frame.size
    scale = min(1., 280/max(w,h))
    dims = round(w*scale), round(h*scale)
    a = np.asarray(frame.convert('RGB').resize(dims,Image.Resampling.BOX), dtype=np.float32)
    r, g, b = a.transpose(2,0,1)
    masks = {
        'red': (r>70)&(r>g*1.35)&(r>b*1.18)&(r-g>30),
        'blue': (b>80)&(b>r*1.45)&(b>g*1.18)&(b-r>38),
        'yellow': (r>95)&(g>90)&(r>g*.83)&(r<g*1.65)&(g>b*1.35)&(r>b*1.35),
    }
    x0,y0,x1,y1 = np.array(box)*np.array([dims[0]/w,dims[1]/h]*2)
    for color, mask in masks.items():
        # Close small breaks in a rim without filling all central holes.
        closed = Image.fromarray(mask.astype('uint8')).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
        for ys, xs in _components(np.asarray(closed) > 0):
            dx, dy = np.ptp(xs)+1, np.ptp(ys)+1
            if (min(dx,dy) < .23*(x1-x0) or not .72 < dx/dy < 1.32
                    or len(xs) < .24*dx*dy):
                continue
            cx, cy = xs.min()+dx/2, ys.min()+dy/2
            u, v = (xs+.5-cx)*2/dx, (ys+.5-cy)*2/dy
            radius = np.hypot(u,v)
            if np.mean(radius > 1.075) > .045:
                continue
            rim = (radius > .80) & (radius < 1.065)
            angles = np.arctan2(v[rim],u[rim])
            if np.count_nonzero(np.histogram(angles,16,(-np.pi,np.pi))[0] >= 2) < 12:
                continue
            # Count only observed coloured pixels, never complete a hidden arc.
            inside = ((xs+.5 >= x0) & (xs+.5 < x1) &
                      (ys+.5 >= y0) & (ys+.5 < y1) & mask[ys,xs])
            lower = inside & (ys+.5 >= (y0+y1)/2)
            area = (x1-x0)*(y1-y0)
            if inside.sum()/area >= .17 and lower.sum()/(area*.5) >= .12:
                yield dict(kind='disc-overlap', color=color,
                           patchFraction=round(float(inside.sum()/area),4),
                           lowerHalfFraction=round(float(lower.sum()/(area*.5)),4))


def _barrier(patch):
    """Possible long straight equipment edge. Does not determine foreground order."""
    a = np.asarray(patch.convert('RGB').resize((160,80),Image.Resampling.BOX),dtype=np.float32)
    for orientation, view in [('vertical', a),('horizontal',a.transpose(1,0,2))]:
        # Require bilateral contrast against a continuous neutral strip.
        h,w,_ = view.shape
        gray = view.mean(2)
        for width in range(max(3,round(.04*w)),round(.16*w)+1):
            xs = np.arange(round(.12*w),round(.88*w)-width)
            mid = xs+width//2
            core = gray[:,mid]
            solid = ((np.ptp(view[:,mid],axis=2)<36) &
                     (np.abs(gray[:,xs]-core)<25) & (np.abs(gray[:,xs+width-1]-core)<25))
            d1 = gray[:,xs-2]-core
            d2 = gray[:,xs+width+1]-core
            contrast = ((d1>30)&(d2>30)) | ((d1<-30)&(d2<-30))
            if np.any((solid&contrast).mean(axis=0) >= .68):
                return dict(kind='straight-strip-overlap',orientation=orientation)
    return None


def screen(frame, index, window):
    """Return a warning about visual interference in the *selected* crop only."""
    cue = window.get('cue')
    inset = window.get('inset') or {}
    box = inset.get('crop')
    result = dict(status='no-inset', warnings=[], visibilityVerified=False,
                  hipCrease=None, topOfKnee=None, officialJudgment=None,
                  anatomicalDepthVerified=False, releaseEligible=False)
    if not cue or index != cue['frameIndex'] or box is None:
        return result
    if (inset.get('method') != 'motion-only' or not isinstance(box,list) or len(box)!=4
            or not all(type(v) is int for v in box)
            or not 0 <= box[0] < box[2] <= frame.width
            or not 0 <= box[1] < box[3] <= frame.height
            or rgb_digest(frame) != cue['sourceFrameRgbSha256']):
        raise ValueError('Replay source mismatch')
    patch = frame.crop(box)
    if rgb_digest(patch) != inset['cropRgbSha256']:
        raise ValueError('Replay crop mismatch')
    warnings = list(_discs(frame,box))
    strip = _barrier(patch)
    if strip:
        warnings.append(strip)
    return dict(result,status='possible-obstruction' if warnings else 'unverified',
                warnings=warnings)


def replay_caption(frame, index, window):
    """Recompute the warning from the pixels displayed. Never imply a pass."""
    actual = screen(frame, index, window)
    if actual['status'] == 'no-inset':
        return None
    if actual != window.get('screen'):
        raise ValueError('Stored obstruction evidence differs from replay')
    if any(w['kind']=='disc-overlap' for w in actual['warnings']):
        return ('ייתכן שהפלטה מסתירה את אזור המדידה',
                'נסו לצלם מהצד כך שהירך והברך ייראו יחד')
    if actual['warnings']:
        return ('ייתכן שהמתקן מסתיר את אזור המדידה',
                'נסו זווית שבה המתקן מחוץ לאזור הירך והברך')
    return ('העצירה מבוססת על תנועה בלבד', 'מיקום קפל הירך וקו הברך טרם אומת')
