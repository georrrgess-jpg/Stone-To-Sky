"""Make a 1376 px wide review JPEG; transparent sheets are composited on mid-green."""
import sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
info = f"{im.size} {im.mode}"
if im.mode == "RGBA":
    import numpy as np
    a = np.array(im)[:, :, 3]
    info += f" transparent={(a < 10).mean():.2f}"
    bg = Image.new("RGBA", im.size, (104, 150, 70, 255))
    bg.alpha_composite(im)
    im = bg
w = 1376
h = round(im.size[1] * w / im.size[0])
im.convert("RGB").resize((w, h), Image.LANCZOS).save(dst, quality=85)
print(info)
