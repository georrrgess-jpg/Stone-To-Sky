"""Post-process generated art into game-ready assets.

Usage: python3 -I tools/art/process.py <gen-dir> <repo-root>

Inputs in <gen-dir>:  bg_<era>.png, sheet_<era>.png, items_<pair>.png (optional)
Outputs: assets/bg/*.webp, assets/towers/*.webp, assets/items/*.webp,
         src/gen/sprites.ts, src/gen/masks.ts, and review contact sheets in <gen-dir>.
"""
import base64
import os
import sys
from collections import deque

import numpy as np
from PIL import Image

GEN, ROOT = sys.argv[1], sys.argv[2]
ASSETS = os.path.join(ROOT, "assets")
SRCGEN = os.path.join(ROOT, "src", "gen")
ERAS = ["stone", "bronze", "ancient", "norse", "middle", "renaissance", "sail", "steam", "jazz", "modern", "future"]
TOWERS = {
    "stone": ["sling", "lookout", "thorns", "rockdrop", "workshop"],
    "bronze": ["bow", "reedtrap", "firepot", "canal", "storehouse"],
    "ancient": ["roadguard", "shieldwall", "bolt", "flag", "guardpost"],
    "middle": ["archer", "gatehouse", "tarpit", "catapult", "watermill"],
    "sail": ["dockguard", "volley", "cannon", "chaingate", "dockcrane"],
    "steam": ["crewhouse", "steampress", "railcart", "signalbox", "trainshed"],
    "modern": ["patrolcar", "spotlight", "skyguard", "radio", "controlroom"],
    "future": ["drone", "pulse", "laser", "rail", "powerhub"],
    "norse": ["axethrower", "shieldring", "longship", "beacon", "longhouse"],
    "renaissance": ["loggia", "pikesquare", "sunmirror", "fireworks", "printhouse"],
    "jazz": ["hangar", "klaxon", "fireengine", "mooringmast", "garage"],
}
ITEM_PAIRS = [("stone", "bronze"), ("ancient", "middle"), ("sail", "steam"), ("modern", "future"), ("norse", "renaissance")]
ITEM_SINGLES = ["jazz"]  # one era per sheet, 6 x 2 grid
ENEMY_ROLES = ["runner", "guard", "scout", "heavy", "courier", "boss", "boat", "runner2"]  # 4 x 2 grid per era
ENEMY_MAX = {"boss": 300, "boat": 260}  # longest side in the atlas; people use ENEMY_PERSON
ENEMY_PERSON = 200
W, H = 2048, 1152
MASK_W, MASK_H = 200, 113
Q = 4  # labelling runs on a 1/4-scale occupancy grid


def label_components(occ):
    """8-connected labelling of a small boolean grid. Returns (labels, n)."""
    h, w = occ.shape
    labels = np.zeros((h, w), dtype=np.int32)
    n = 0
    ys, xs = np.nonzero(occ)
    for y0, x0 in zip(ys.tolist(), xs.tolist()):
        if labels[y0, x0]:
            continue
        n += 1
        labels[y0, x0] = n
        dq = deque([(y0, x0)])
        while dq:
            y, x = dq.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and occ[yy, xx] and not labels[yy, xx]:
                        labels[yy, xx] = n
                        dq.append((yy, xx))
    return labels, n


def dilate(mask, r=1):
    out = mask.copy()
    for _ in range(r):
        m = out.copy()
        m[1:, :] |= out[:-1, :]
        m[:-1, :] |= out[1:, :]
        m[:, 1:] |= out[:, :-1]
        m[:, :-1] |= out[:, 1:]
        m[1:, 1:] |= out[:-1, :-1]
        m[:-1, :-1] |= out[1:, 1:]
        m[1:, :-1] |= out[:-1, 1:]
        m[:-1, 1:] |= out[1:, :-1]
        out = m
    return out


def erode(mask, r=1):
    return ~dilate(~mask, r)


def slice_sheet(path, cols, rows, keys):
    """Returns list of (key, RGBA crop) with each crop holding only its own components."""
    im = Image.open(path).convert("RGBA").resize((W, H), Image.LANCZOS)
    arr = np.array(im)
    alpha = arr[:, :, 3]
    gh, gw = H // Q, W // Q
    occ = (alpha > 28).reshape(gh, Q, gw, Q).max(axis=(1, 3))
    labels, n = label_components(occ)
    comps = []
    for i in range(1, n + 1):
        ys, xs = np.nonzero(labels == i)
        comps.append(dict(id=i, area=len(ys), cx=xs.mean(), cy=ys.mean(),
                          x0=xs.min(), x1=xs.max(), y0=ys.min(), y1=ys.max()))
    comps = [c for c in comps if c["area"] >= 5]
    cw, ch = gw / cols, gh / rows
    mains = {}
    for c in comps:
        cell = (min(rows - 1, int(c["cy"] // ch)), min(cols - 1, int(c["cx"] // cw)))
        if cell not in mains or c["area"] > mains[cell]["area"]:
            mains[cell] = c
    main_ids = {m["id"]: cell for cell, m in mains.items()}
    owner = {}
    for c in comps:
        if c["id"] in main_ids:
            owner[c["id"]] = main_ids[c["id"]]
            continue
        best, bd = None, 1e9
        for cell, m in mains.items():
            dx = max(m["x0"] - c["x1"], c["x0"] - m["x1"], 0)
            dy = max(m["y0"] - c["y1"], c["y0"] - m["y1"], 0)
            d = (dx * dx + dy * dy) ** 0.5
            if d < bd:
                best, bd = cell, d
        # stray specks far from any sprite are dropped
        if bd <= 14 or c["area"] >= 40:
            owner[c["id"]] = best
    out = []
    missing = []
    for r in range(rows):
        for cidx in range(cols):
            key = keys[r * cols + cidx]
            ids = [i for i, cell in owner.items() if cell == (r, cidx)]
            if not ids or key is None:
                if key is not None:
                    missing.append(key)
                continue
            m = dilate(np.isin(labels, ids), 1)
            full = np.repeat(np.repeat(m, Q, axis=0), Q, axis=1)
            a = np.where(full, alpha, 0)
            a = np.where(a < 10, 0, a)
            ys, xs = np.nonzero(a > 10)
            x0, x1 = max(0, xs.min() - 2), min(W, xs.max() + 3)
            y0, y1 = max(0, ys.min() - 2), min(H, ys.max() + 3)
            crop = arr[y0:y1, x0:x1].copy()
            crop[:, :, 3] = a[y0:y1, x0:x1]
            crop[crop[:, :, 3] == 0] = 0
            out.append((key, Image.fromarray(crop, "RGBA")))
    return out, missing, n


def pack(sprites, sheet_rel):
    """Shelf-pack sprites into a 2048-wide atlas. Returns (image, rect entries)."""
    gap = 6
    x = y = gap
    shelf_h = 0
    places = []
    for key, im in sprites:
        w, h = im.size
        if x + w + gap > W:
            x = gap
            y += shelf_h + gap
            shelf_h = 0
        places.append((key, im, x, y))
        x += w + gap
        shelf_h = max(shelf_h, h)
    total_h = y + shelf_h + gap
    total_h += (-total_h) % 4
    atlas = Image.new("RGBA", (W, total_h), (0, 0, 0, 0))
    rects = {}
    for key, im, px, py in places:
        atlas.paste(im, (px, py))
        rects[key] = dict(sheet=sheet_rel, x=px, y=py, w=im.size[0], h=im.size[1])
    return atlas, rects


def water_mask(path):
    im = Image.open(path).convert("RGB").resize((MASK_W, MASK_H), Image.BOX)
    hsv = np.array(im.convert("HSV")).astype(np.float32)
    hue = hsv[:, :, 0] * 360.0 / 255.0
    sat = hsv[:, :, 1] / 255.0
    val = hsv[:, :, 2] / 255.0
    m = (hue > 158) & (hue < 196) & (sat > 0.42) & (val > 0.32)
    m[: int(MASK_H * 0.05), :] = False  # sky band
    m = erode(dilate(m, 1), 1)  # close foam gaps
    return m


def mask_b64(m):
    return base64.b64encode(np.packbits(m.reshape(-1).astype(np.uint8)).tobytes()).decode("ascii")


def on_green(im):
    bg = Image.new("RGBA", im.size, (104, 150, 70, 255))
    bg.alpha_composite(im)
    return bg.convert("RGB")


def contact(images, dst, tile_w=1000):
    tiles = [im.resize((tile_w, round(im.size[1] * tile_w / im.size[0])), Image.LANCZOS) for im in images]
    th = max(t.size[1] for t in tiles)
    rows = (len(tiles) + 1) // 2
    sheet = Image.new("RGB", (tile_w * 2, th * rows), (40, 30, 40))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % 2) * tile_w, (i // 2) * th))
    sheet.save(dst, quality=82)


def main():
    for d in ("bg", "towers", "items", "enemies"):
        os.makedirs(os.path.join(ASSETS, d), exist_ok=True)
    os.makedirs(SRCGEN, exist_ok=True)
    rects = {}
    sheets = []
    review_t, review_b, review_i = [], [], []

    masks = {}
    for era in ERAS:
        src = os.path.join(GEN, f"bg_{era}.png")
        if not os.path.exists(src):
            print("MISSING bg", era)
            continue
        im = Image.open(src).convert("RGB").resize((W, H), Image.LANCZOS)
        im.save(os.path.join(ASSETS, "bg", f"{era}.webp"), "WEBP", quality=84, method=6)
        review_b.append(im)
        masks[era] = water_mask(src)
    ref = masks.get("middle")
    for era, m in masks.items():
        iou = (m & ref).sum() / max(1, (m | ref).sum())
        print(f"water IoU {era}: {iou:.3f}  (cells {int(m.sum())})")

    for era in ERAS:
        src = os.path.join(GEN, f"sheet_{era}.png")
        if not os.path.exists(src):
            print("MISSING sheet", era)
            continue
        t = TOWERS[era]
        keys = t + [f"{k}_a" for k in t[:4]] + [f"gate_{era}"] + [f"{k}_b" for k in t[:4]] + [f"legend_{era}"]
        sprites, missing, n = slice_sheet(src, 5, 3, keys)
        rel = f"towers/{era}.webp"
        atlas, r = pack(sprites, rel)
        atlas.save(os.path.join(ASSETS, rel), "WEBP", quality=88, alpha_quality=100, method=6)
        rects.update(r)
        sheets.append(rel)
        review_t.append(on_green(atlas))
        print(f"sheet {era}: {len(sprites)}/15 sprites, {n} raw components, atlas {atlas.size}, missing {missing}")

    for a, b in ITEM_PAIRS:
        src = os.path.join(GEN, f"items_{a}_{b}.png")
        if not os.path.exists(src):
            continue
        keys = [f"item_{a}_{i}" for i in range(12)] + [f"item_{b}_{i}" for i in range(12)]
        sprites, missing, n = slice_sheet(src, 6, 4, keys)
        rel = f"items/{a}_{b}.webp"
        atlas, r = pack(sprites, rel)
        atlas.save(os.path.join(ASSETS, rel), "WEBP", quality=88, alpha_quality=100, method=6)
        rects.update(r)
        sheets.append(rel)
        review_i.append(on_green(atlas))
        print(f"items {a}+{b}: {len(sprites)}/24 sprites, {n} raw components, atlas {atlas.size}, missing {missing}")

    for a in ITEM_SINGLES:
        src = os.path.join(GEN, f"items_{a}.png")
        if not os.path.exists(src):
            continue
        keys = [f"item_{a}_{i}" for i in range(12)]
        sprites, missing, n = slice_sheet(src, 6, 2, keys)
        rel = f"items/{a}.webp"
        atlas, r = pack(sprites, rel)
        atlas.save(os.path.join(ASSETS, rel), "WEBP", quality=88, alpha_quality=100, method=6)
        rects.update(r)
        sheets.append(rel)
        review_i.append(on_green(atlas))
        print(f"items {a}: {len(sprites)}/12 sprites, {n} raw components, atlas {atlas.size}, missing {missing}")

    review_e = []
    for era in ERAS:
        src = os.path.join(GEN, f"enemy_{era}.png")
        if not os.path.exists(src):
            continue
        keys = [f"enemy_{era}_{r}" for r in ENEMY_ROLES]
        sprites, missing, n = slice_sheet(src, 4, 2, keys)
        small = []
        for key, im in sprites:
            role = key.split("_")[-1]
            lim = ENEMY_MAX.get(role, ENEMY_PERSON)
            k = min(1.0, lim / max(im.size))
            small.append((key, im.resize((max(1, round(im.size[0] * k)), max(1, round(im.size[1] * k))), Image.LANCZOS)))
        rel = f"enemies/{era}.webp"
        atlas, r = pack(small, rel)
        atlas.save(os.path.join(ASSETS, rel), "WEBP", quality=88, alpha_quality=100, method=6)
        rects.update(r)
        sheets.append(rel)
        review_e.append(on_green(atlas))
        print(f"enemies {era}: {len(sprites)}/8 sprites, {n} raw components, atlas {atlas.size}, missing {missing}")
    if review_e:
        contact(review_e, os.path.join(GEN, "review_enemies.jpg"))

    lines = [
        "// GENERATED by tools/art/process.py — do not edit by hand.",
        "export interface SpriteRect { sheet: string; x: number; y: number; w: number; h: number }",
        "",
        "export const SPRITE_SHEETS: string[] = [",
    ]
    lines += [f'  "{s}",' for s in sheets]
    lines += ["];", "", "export const SPRITES: Record<string, SpriteRect> = {"]
    for k, r in rects.items():
        lines.append(f'  {k}: {{ sheet: "{r["sheet"]}", x: {r["x"]}, y: {r["y"]}, w: {r["w"]}, h: {r["h"]} }},')
    lines += ["};", ""]
    with open(os.path.join(SRCGEN, "sprites.ts"), "w") as f:
        f.write("\n".join(lines))

    lines = [
        "// GENERATED by tools/art/process.py — do not edit by hand.",
        "// Per-era water bitmask: row-major, 1 bit per cell, MSB first, base64.",
        f"export const MASK_W = {MASK_W}, MASK_H = {MASK_H};",
        "",
        "export const WATER_MASK: Record<string, string> = {",
    ]
    for era, m in masks.items():
        lines.append(f'  {era}: "{mask_b64(m)}",')
    lines += ["};", ""]
    with open(os.path.join(SRCGEN, "masks.ts"), "w") as f:
        f.write("\n".join(lines))

    if review_t:
        contact(review_t, os.path.join(GEN, "review_towers.jpg"))
    if review_b:
        contact(review_b, os.path.join(GEN, "review_bg.jpg"))
    if review_i:
        contact(review_i, os.path.join(GEN, "review_items.jpg"))
    print("sprites:", len(rects), "sheets:", len(sheets))


main()
