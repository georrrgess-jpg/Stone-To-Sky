# Draws every map (roads, build spots, gate, camera) over its era background for visual checks.
# usage: python3 -I tools/art/mapsheet.py maps.json assets/bg outdir [mask]
import json, sys
from PIL import Image, ImageDraw
data = json.load(open(sys.argv[1])); bgdir = sys.argv[2]; out = sys.argv[3]; mask = len(sys.argv) > 4
S = 0.5
by = {}
for m in data['maps']:
    bg = Image.open(f"{bgdir}/{m['era']}.webp").convert('RGB').resize((800, 450))
    d = ImageDraw.Draw(bg, 'RGBA')
    if mask and m['era'] in data['grid']:
        for j, row in enumerate(data['grid'][m['era']]):
            for i, c in enumerate(row):
                if c == '0': d.rectangle([i*10, j*10, i*10+9, j*10+9], fill=(255, 0, 0, 70))
    cols = [(255, 240, 120, 255), (255, 150, 60, 255), (240, 120, 255, 255)]
    for k, r in enumerate(m['routes']):
        pts = [(p[0]*S, p[1]*S) for p in r['pts']]
        d.line(pts, fill=(60, 40, 20, 220), width=9); d.line(pts, fill=cols[k % 3], width=5)
        for a, b in r['water']:
            w = [(p[0]*S, p[1]*S) for i, p in enumerate(r['pts']) if a <= i*10 <= b]
            if len(w) > 1: d.line(w, fill=(80, 160, 255, 255), width=5)
    for s in m['sites']:
        d.ellipse([s['x']*S-9, s['y']*S-6, s['x']*S+9, s['y']*S+6], fill=(255, 255, 255, 230), outline=(0, 0, 0, 255))
        d.text((s['x']*S-6, s['y']*S-5), s['id'][1:], fill=(0, 0, 0, 255))
    for s in m['projectSites']:
        d.ellipse([s['x']*S-9, s['y']*S-6, s['x']*S+9, s['y']*S+6], fill=(120, 255, 160, 230), outline=(0, 0, 0, 255))
    for p in m['projects']:
        d.rectangle([p['x']*S-6, p['y']*S-6, p['x']*S+6, p['y']*S+6], outline=(255, 0, 255, 255), width=2)
    g = m['gate']; d.rectangle([g['x']*S-7, g['y']*S-12, g['x']*S+7, g['y']*S+4], outline=(255, 0, 0, 255), width=3)
    c = m['cam']; d.rectangle([c['x']*S, c['y']*S, (c['x']+c['w'])*S-1, (c['y']+c['h'])*S-1], outline=(255, 255, 255, 255), width=2)
    d.rectangle([0, 0, 260, 16], fill=(0, 0, 0, 170)); d.text((4, 2), f"{m['id']} {m['rule']} sites {len(m['sites'])}+{len(m['projectSites'])}", fill=(255, 255, 255, 255))
    by.setdefault(m['era'], []).append(bg)
for era, imgs in by.items():
    sheet = Image.new('RGB', (1600, 1350))
    for i, im in enumerate(imgs): sheet.paste(im, ((i % 2) * 800, (i // 2) * 450))
    sheet.save(f"{out}/maps_{era}.jpg", quality=80)
