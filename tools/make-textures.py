#!/usr/bin/env python3
"""ROUND 89 texture pipeline: seamless tileable PBR-ish textures.

Sources (provenance in public/textures/manifest.json):
  - asphalt/brick/rooftile/leaf: AI-generated test images (built-in media
    generation, 1600x1600) supplied via --src DIR (files named *<kind>*).
    A Runway (nano-banana-pro, free plan) asphalt candidate was generated
    and REJECTED: visible 2x2 internal repeat, lower aggregate detail.
  - plaster/soil/dirt/fabric/bark: procedural, periodic value-noise fbm
    (lattice wraps, so seamless by construction), deterministic seeds.
Processing for every kind: resize, toroidal crossfade seam fix (generated
kinds), height derived from blurred luminance packed into the alpha
channel (shader bump + roughness variation; normal-gradient stats in the
manifest), WebP encode. No external/free-photo assets: licence-clear by
construction. Re-running without --src regenerates only procedural kinds
and leaves generated-kind files untouched.
"""
import argparse, glob, hashlib, json, os, sys
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'textures')
# kind: (size, tile metres [w,h], strength, source)
KINDS = {
    'asphalt':  (768, [7.0, 7.0], 0.85, 'generated'),
    'plaster':  (512,  [4.0, 4.0], 0.55, 'procedural'),
    'brick':    (768, [1.3, 1.1], 0.80, 'generated'),
    'soil':     (512,  [6.0, 6.0], 0.70, 'procedural'),
    'rooftile': (768, [1.5, 1.9], 0.75, 'generated'),
    'dirt':     (512,  [5.0, 5.0], 0.70, 'procedural'),
    'fabric':   (512,  [1.2, 1.2], 0.50, 'procedural'),
    'bark':     (512,  [1.6, 3.2], 0.80, 'procedural'),
    'leaf':     (768, [5.0, 5.0], 0.65, 'generated'),
}

def periodic_noise(n, cells, rng, stretch_y=1):
    """Value noise on a wrapping lattice (seamless), bilinear-smooth."""
    lat = rng.random((cells * stretch_y, cells))
    y = np.linspace(0, cells * stretch_y, n, endpoint=False)
    x = np.linspace(0, cells, n, endpoint=False)
    yi, xi = np.floor(y).astype(int), np.floor(x).astype(int)
    yf, xf = y - yi, x - xi
    yu = (yf * yf * (3 - 2 * yf))[:, None]; xu = (xf * xf * (3 - 2 * xf))[None, :]
    y1, x1 = (yi + 1) % (cells * stretch_y), (xi + 1) % cells
    a = lat[np.ix_(yi, xi)]; b = lat[np.ix_(yi, x1)]
    c = lat[np.ix_(y1, xi)]; d = lat[np.ix_(y1, x1)]
    return (a * (1 - xu) + b * xu) * (1 - yu) + (c * (1 - xu) + d * xu) * yu

def fbm(n, seed, octaves=(4, 8, 16, 32, 64), stretch_y=1):
    rng = np.random.default_rng(seed)
    out, amp, tot = np.zeros((n, n)), 0.5, 0.0
    for cells in octaves:
        out += amp * periodic_noise(n, cells, rng, stretch_y)
        tot += amp; amp *= 0.55
    return out / tot

def speckle(n, seed, cells, thresh):
    rng = np.random.default_rng(seed)
    return (periodic_noise(n, cells, rng) > thresh).astype(float)

def tint(base, var):
    base = np.array(base, float)
    return np.clip(base[None, None, :] * var[:, :, None], 0, 255)

def procedural(kind, n):
    if kind == 'plaster':
        v = 0.82 + 0.36 * fbm(n, 11) + 0.10 * (fbm(n, 12, (64, 128)) - 0.5)
        crack = np.clip(1 - np.abs(fbm(n, 13, (8, 16)) - 0.5) * 22, 0, 1) ** 3
        img = tint([214, 202, 182], v) * (1 - 0.25 * crack[:, :, None])
    elif kind == 'soil':
        v = 0.62 + 0.75 * fbm(n, 21) + 0.35 * speckle(n, 22, 160, 0.93)
        crack = np.clip(1 - np.abs(fbm(n, 23, (6, 12)) - 0.5) * 16, 0, 1) ** 2
        img = tint([122, 96, 66], v) * (1 - 0.35 * crack[:, :, None])
    elif kind == 'dirt':
        v = 0.72 + 0.55 * fbm(n, 31) + 0.30 * speckle(n, 32, 200, 0.95) \
            - 0.18 * speckle(n, 33, 140, 0.94)
        img = tint([166, 140, 104], v)
    elif kind == 'fabric':
        yy, xx = np.mgrid[0:n, 0:n]
        weave = 0.5 + 0.5 * np.cos(xx * 2 * np.pi * 64 / n) * np.cos(yy * 2 * np.pi * 64 / n)
        v = 0.80 + 0.28 * weave + 0.16 * (fbm(n, 41, (8, 16)) - 0.5)
        img = tint([196, 188, 172], v)
    elif kind == 'bark':
        fiss = np.clip(1 - np.abs(fbm(n, 51, (6, 12, 24), stretch_y=4) - 0.5) * 5.5, 0, 1)
        v = 0.55 + 0.65 * fbm(n, 52, (16, 32, 64), stretch_y=3)
        img = tint([108, 82, 58], v) * (1 - 0.55 * fiss[:, :, None] ** 2)
        moss = np.clip(fbm(n, 53, (4, 8)) - 0.62, 0, 1) * 2.2
        img = img * (1 - moss[:, :, None] * 0.5) + np.array([70, 96, 52]) * moss[:, :, None] * 0.5
    else:
        raise ValueError(kind)
    return img

def seam_metric(a):
    seam = (np.abs(a[:, 0] - a[:, -1]).mean() + np.abs(a[0] - a[-1]).mean()) / 2
    adj = (np.abs(np.diff(a, axis=1)).mean() + np.abs(np.diff(a, axis=0)).mean()) / 2
    return float(seam / max(adj, 1e-6))  # ratio vs interior adjacent-pixel diff; ~1 = seamless

def make_seamless(a, band=0.16):
    """Toroidal crossfade: blend toward the half-rolled copy near edges so
    opposite edges become neighbours in the rolled image (continuous)."""
    h, w = a.shape[:2]
    rolled = np.roll(a, (h // 2, w // 2), axis=(0, 1))
    def wgt(n):
        d = np.minimum(np.arange(n), n - 1 - np.arange(n)) / (band * n)
        t = np.clip(d, 0, 1)
        return (1 - t * t * (3 - 2 * t))  # 1 at edge, 0 inside
    alpha = np.maximum(wgt(h)[:, None], wgt(w)[None, :])[:, :, None]
    return a * (1 - alpha) + rolled * alpha

def finish(kind, img, source_desc, generated=False, ao_path=None):
    size, tile, strength, _ = KINDS[kind]
    before = seam_metric(img)
    img = make_seamless(img) if generated else img
    after = seam_metric(img)
    if ao_path:
        # ROUND 89 Blender Cycles AO bake (tools/blender-asphalt-ao.py):
        # crevice darkening aligned with the height displacement.
        ao = np.asarray(Image.open(ao_path).convert('L').resize(
            (img.shape[1], img.shape[0]), Image.LANCZOS), float) / 255.0
        img = img * (0.80 + 0.20 * ao[:, :, None])
        img = make_seamless(img)
    lum = img @ np.array([0.299, 0.587, 0.114])
    height = np.asarray(Image.fromarray(lum.astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(3)), float)
    lo, hi = np.percentile(height, [2, 98])
    height = np.round(np.clip((height - lo) / max(hi - lo, 1e-6), 0, 1) * 31) / 31
    gy, gx = np.gradient(height)
    rgba = np.dstack([np.clip(img, 0, 255), height * 255]).astype(np.uint8)
    path = os.path.join(OUT, f'{kind}.webp')
    Image.fromarray(rgba, 'RGBA').save(path, 'WEBP', quality=70, alpha_quality=50, method=6)
    return {
        'file': f'textures/{kind}.webp', 'size': size, 'tileMetres': tile,
        'strength': strength, 'source': source_desc,
        'bytes': os.path.getsize(path),
        'mean': [round(float(x) / 255, 4) for x in img.reshape(-1, 3).mean(0)],
        'seamBefore': round(before, 2), 'seamAfter': round(after, 2),
        'normalGradMean': round(float(np.hypot(gx, gy).mean()), 4),
        'sha256': hashlib.sha256(open(path, 'rb').read()).hexdigest()[:16],
    }

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', help='dir with generated *<kind>* source images')
    ap.add_argument('--asphalt-ao', help='Blender-baked AO png for asphalt')
    ap.add_argument('--only', help='regenerate only this kind')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    manifest_path = os.path.join(OUT, 'manifest.json')
    manifest = {}
    if os.path.exists(manifest_path):
        manifest = json.load(open(manifest_path)).get('textures', {})
    for kind, (size, _t, _s, src_kind) in KINDS.items():
        if args.only and kind != args.only:
            continue
        if src_kind == 'procedural':
            img = procedural(kind, size)
            manifest[kind] = finish(kind, img, 'procedural periodic fbm (tools/make-textures.py)')
        elif args.src:
            hits = [p for p in glob.glob(os.path.join(args.src, f'*{kind}*'))
                    if p.rsplit('.', 1)[-1].lower() in ('webp', 'png', 'jpg', 'jpeg')]
            if not hits:
                print(f'skip {kind}: no source in {args.src}', file=sys.stderr); continue
            im = Image.open(hits[0]).convert('RGB').resize((size, size), Image.LANCZOS)
            manifest[kind] = finish(kind, np.asarray(im, float),
                                    'built-in media generation 1600x1600, seam-fixed/resized/height-packed'
                                    + (' + Blender 4.5.3 Cycles AO bake' if kind == 'asphalt' and args.asphalt_ao else ''),
                                    generated=True,
                                    ao_path=args.asphalt_ao if kind == 'asphalt' else None)
        print(kind, manifest.get(kind, {}).get('bytes'), manifest.get(kind, {}).get('seamBefore'),
              '->', manifest.get(kind, {}).get('seamAfter'))
    doc = {
        'round': 89,
        'note': 'RGB albedo + height in alpha (bump/roughness in shader). '
                'Generated kinds: built-in media generation; Runway asphalt candidate rejected '
                '(visible 2x2 repeat). Procedural kinds: periodic fbm, seamless by construction. '
                'No Higgsfield/Claude/Anthropic connector exists; none claimed.',
        'textures': manifest,
        'totalBytes': sum(v['bytes'] for v in manifest.values()),
    }
    json.dump(doc, open(manifest_path, 'w'), indent=1)
    print('total', doc['totalBytes'])

if __name__ == '__main__':
    main()
