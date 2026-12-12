"""Overlay decoded WATER_MASK on backgrounds to verify the masks (dev check)."""
import base64, re, sys
import numpy as np
from PIL import Image
root, out = sys.argv[1], sys.argv[2]
src = open(f"{root}/src/gen/masks.ts").read()
tiles = []
for era in sys.argv[3:]:
    b64 = re.search(era + r': "([^"]+)"', src).group(1)
    bits = np.unpackbits(np.frombuffer(base64.b64decode(b64), dtype=np.uint8))[:200 * 113].reshape(113, 200)
    im = Image.open(f"{root}/assets/bg/{era}.webp").convert("RGB").resize((800, 450))
    m = Image.fromarray((bits * 255).astype(np.uint8)).resize((800, 450), Image.NEAREST)
    red = Image.new("RGB", (800, 450), (255, 40, 200))
    tiles.append(Image.composite(Image.blend(im, red, 0.55), im, m))
sheet = Image.new("RGB", (800 * len(tiles), 450))
for i, t in enumerate(tiles):
    sheet.paste(t, (800 * i, 0))
sheet.save(out, quality=80)
