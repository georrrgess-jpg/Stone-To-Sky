# Draws every map (roads, build spots, gate, camera, HUD) over its era background for visual checks.
# usage: node tools/run.mjs tools/placement.ts maps.json
#        python3 -I tools/art/mapsheet.py maps.json assets/bg outdir [mask]
# One sheet per era (maps_<era>.jpg, two maps per row at half scale). Spots are white discs with their id;
# spots held for a "sites" project are green; a spot that fails a hard rule has a thick red ring. Magenta squares
# are project buildings. The white frame is the map's camera; dashed frames are what the 844x390 phone (cyan) and
# the 1024x768 tablet (orange) and the 667x260 artifact phone (pink) show, and their HUD controls are shaded. With `mask`, ground the generator treats
# as unbuildable is tinted red, water blue, and the avoid zones are outlined.
import json, sys
from PIL import Image, ImageDraw

data = json.load(open(sys.argv[1])); bgdir = sys.argv[2]; out = sys.argv[3]; mask = len(sys.argv) > 4
S = 0.5
VIEW_COL = {'844x390': (0, 230, 255, 255), '667x375': (120, 255, 120, 255), '1024x768': (255, 160, 40, 255), '667x260': (255, 70, 200, 255)}


def dashed_rect(d, box, col, dash=8):
    x0, y0, x1, y1 = box
    for (ax, ay, bx, by) in ((x0, y0, x1, y0), (x1, y0, x1, y1), (x1, y1, x0, y1), (x0, y1, x0, y0)):
        n = max(1, int(max(abs(bx - ax), abs(by - ay)) / dash))
        for i in range(0, n, 2):
            d.line([(ax + (bx - ax) * i / n, ay + (by - ay) * i / n), (ax + (bx - ax) * min(n, i + 1) / n, ay + (by - ay) * min(n, i + 1) / n)], fill=col, width=2)


by = {}
for m in data['maps']:
    bg = Image.open(f"{bgdir}/{m['era']}.webp").convert('RGB').resize((800, 450))
    d = ImageDraw.Draw(bg, 'RGBA')
    if mask and m['era'] in data['grid']:
        for j, row in enumerate(data['grid'][m['era']]):
            for i, c in enumerate(row):
                if c == '0': d.rectangle([i * 4, j * 4, i * 4 + 3, j * 4 + 3], fill=(255, 0, 0, 95))
                elif c == 'w': d.rectangle([i * 4, j * 4, i * 4 + 3, j * 4 + 3], fill=(0, 60, 255, 80))
        for key in ('all', m['era']):
            for (x, y, rx, ry) in data['avoid'].get(key, []):
                d.ellipse([(x - rx) * S, (y - ry) * S, (x + rx) * S, (y + ry) * S], outline=(255, 0, 0, 200), width=2)
        for poly in data.get('avoidPoly', {}).get(m['era'], []):
            d.polygon([(x * S, y * S) for x, y in poly], outline=(255, 0, 0, 220), width=2)
    for v in m['views']:
        if v['name'] == '667x375' or v['name'] not in VIEW_COL: continue
        col = VIEW_COL[v['name']]
        for b in v['boxes']:
            d.rectangle([b[0] * S, b[1] * S, b[2] * S, b[3] * S], fill=col[:3] + (45,))
        dashed_rect(d, (v['x'] * S + 1, v['y'] * S + 1, (v['x'] + v['w']) * S - 2, (v['y'] + v['h']) * S - 2), col)
    for (x, y) in m.get('free', []):
        d.rectangle([x * S - 1, y * S - 1, x * S + 1, y * S + 1], fill=(40, 255, 90, 200))
    cols = [(255, 240, 120, 255), (255, 150, 60, 255), (240, 120, 255, 255)]
    for k, r in enumerate(m['routes']):
        pts = [(p[0] * S, p[1] * S) for p in r['pts']]
        d.line(pts, fill=(60, 40, 20, 220), width=9); d.line(pts, fill=cols[k % 3], width=5)
        for a, b in r['water']:
            w = [(p[0] * S, p[1] * S) for i, p in enumerate(r['pts']) if a <= i * 10 <= b]
            if len(w) > 1: d.line(w, fill=(80, 160, 255, 255), width=5)
    fx, fy = data['foot']['rx'] * S, data['foot']['ry'] * S
    for group, fill in (('sites', (255, 255, 255, 235)), ('projectSites', (120, 255, 160, 235))):
        for s in m[group]:
            x, y = s['x'] * S, s['y'] * S
            d.ellipse([x - fx, y - fy, x + fx, y + fy], fill=fill, outline=(0, 0, 0, 255))
            if s.get('bad'): d.ellipse([x - fx - 3, y - fy - 3, x + fx + 3, y + fy + 3], outline=(255, 0, 0, 255), width=3)
            d.text((x - 5, y - 6), s['id'][1:], fill=(0, 0, 0, 255))
    for p in m['projects']:
        if p['type'] in ('range', 'supply', 'wall', 'link'):
            d.rectangle([p['x'] * S - 7, p['y'] * S - 7, p['x'] * S + 7, p['y'] * S + 7], outline=(255, 0, 255, 255), width=3)
            d.text((p['x'] * S - 3, p['y'] * S - 6), p['type'][0].upper(), fill=(255, 0, 255, 255))
    g = m['gate']; d.rectangle([g['x'] * S - 7, g['y'] * S - 12, g['x'] * S + 7, g['y'] * S + 4], outline=(255, 0, 0, 255), width=3)
    c = m['cam']; d.rectangle([c['x'] * S, c['y'] * S, (c['x'] + c['w']) * S - 1, (c['y'] + c['h']) * S - 1], outline=(255, 255, 255, 255), width=2)
    title = f"{m['id']} {m['rule']} sites {len(m['sites'])}+{len(m['projectSites'])}" + ('  FAIL' if m['hard'] else '')
    d.rectangle([0, 0, 330, 16], fill=(0, 0, 0, 190)); d.text((4, 2), title, fill=(255, 120, 120, 255) if m['hard'] else (255, 255, 255, 255))
    by.setdefault(m['era'], []).append(bg)
for era, imgs in by.items():
    sheet = Image.new('RGB', (1600, 1350))
    for i, im in enumerate(imgs): sheet.paste(im, ((i % 2) * 800, (i // 2) * 450))
    sheet.save(f"{out}/maps_{era}.jpg", quality=82)
