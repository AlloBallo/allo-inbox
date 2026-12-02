"""App icons in the alloresearch style: near-black tile, faint grid, silver proportional-to mark."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "server", "public", "icons")
DESK = os.path.join(ROOT, "desktop", "assets")
os.makedirs(PUB, exist_ok=True)
os.makedirs(DESK, exist_ok=True)

BG = (13, 15, 18)
GRID = (24, 27, 32)
FG = (231, 233, 236)
MATH = r"C:\Windows\Fonts\cambria.ttc"


def mark_layer(size, scale, color):
    """The glyph alone on a transparent canvas, optically centred."""
    big = size * 4
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(MATH, int(big * scale), index=1)
    x0, y0, x1, y1 = d.textbbox((0, 0), "\u221d", font=f)
    d.text(((big - (x1 - x0)) / 2 - x0, (big - (y1 - y0)) / 2 - y0), "\u221d", font=f, fill=color)
    return img.resize((size, size), Image.LANCZOS)


def tile(size, scale=0.62, grid=True, round_=False):
    S = 4
    big = size * S
    img = Image.new("RGB", (big, big), BG)
    d = ImageDraw.Draw(img)
    if grid and size >= 128:
        step = big // 8
        for i in range(step // 2, big, step):
            d.line([(i, 0), (i, big)], fill=GRID, width=S)
            d.line([(0, i), (big, i)], fill=GRID, width=S)
    # soft light from the top, like the site's lit cards
    yy, xx = np.mgrid[0:big, 0:big]
    r = np.sqrt(((xx - big / 2) / (big * 0.8)) ** 2 + ((yy + big * 0.15) / (big * 0.95)) ** 2)
    glow = np.clip(1.0 - r, 0, 1) ** 2 * 26
    arr = np.asarray(img).astype(np.float32) + glow[..., None]
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).resize((size, size), Image.LANCZOS).convert("RGBA")
    img.alpha_composite(mark_layer(size, scale, FG + (255,)))
    if round_:
        m = Image.new("L", (big, big), 0)
        ImageDraw.Draw(m).rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.22), fill=255)
        img.putalpha(m.resize((size, size), Image.LANCZOS))
    return img


tile(512).convert("RGB").save(os.path.join(PUB, "icon-512.png"))
tile(192).convert("RGB").save(os.path.join(PUB, "icon-192.png"))
tile(180).convert("RGB").save(os.path.join(PUB, "apple-touch-icon.png"))
tile(512, scale=0.46).convert("RGB").save(os.path.join(PUB, "maskable-512.png"))
tile(64, grid=False, round_=True).save(os.path.join(PUB, "favicon.png"))

# desktop: rounded app icon (.ico + png) and a plain white tray glyph
rounded = tile(256, round_=True)
rounded.save(os.path.join(DESK, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
tile(512, round_=True).save(os.path.join(DESK, "icon.png"))
mark_layer(32, 0.95, (255, 255, 255, 255)).save(os.path.join(DESK, "tray.png"))
mark_layer(64, 0.95, (255, 255, 255, 255)).save(os.path.join(DESK, "tray@2x.png"))
print("icons written")
