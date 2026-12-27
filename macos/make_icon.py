"""Draw the JSON View & Plot icon (curly braces around a small data tree) -> AppIcon.icns.
   python make_icon.py OUT.icns   |   python make_icon.py --png OUT.png [size]   (needs Pillow)"""
import os, subprocess, sys, tempfile
from PIL import Image, ImageDraw


def bezier(a, b, c, d, n=24):
    return [tuple((1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k] for k in (0, 1)) for t in (i / n for i in range(n + 1))]


def draw(size):
    s = size * 4; u = s / 64
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0)); tile = Image.new("RGBA", (s, s)); td = ImageDraw.Draw(tile)
    a, b = (18, 134, 119), (6, 74, 66)
    for i in range(2 * s):
        t = i / (2 * s); td.line((i, 0, 0, i), fill=tuple(int(a[k] + (b[k] - a[k]) * t) for k in range(3)) + (255,), width=2)
    mask = Image.new("L", (s, s), 0); ImageDraw.Draw(mask).rounded_rectangle((3 * u, 3 * u, 61 * u, 61 * u), radius=int(13.5 * u), fill=255)
    img.paste(tile, (0, 0), mask); d = ImageDraw.Draw(img)

    def stroke(points, width, fill):
        p = [(x * u, y * u) for x, y in points]; r = width * u / 2
        for q, w in zip(p, p[1:]): d.line((q, w), fill=fill, width=int(width * u))
        for x, y in p: d.ellipse((x - r, y - r, x + r, y + r), fill=fill)

    top = bezier((24, 14), (17, 14), (17, 17), (17, 22)) + bezier((17, 22), (17, 29), (16, 32), (11, 32))
    left = top + [(x, 64 - y) for x, y in reversed(top)]
    for side in (left, [(64 - x, y) for x, y in left]): stroke(side, 3.6, (255, 255, 255, 255))
    for y in (24, 40): stroke(bezier((26, 32), (33, 32), (32, y), (39, y)), 2.2, (190, 236, 227, 255))
    for x, y, r, c in ((25, 32, 3.8, (255, 255, 255, 255)), (39.5, 24, 3.8, (255, 198, 92, 255)), (39.5, 40, 3.8, (127, 240, 220, 255))):
        d.ellipse(((x - r) * u, (y - r) * u, (x + r) * u, (y + r) * u), fill=c)
    return img.resize((size, size), Image.LANCZOS)


def main(out):
    with tempfile.TemporaryDirectory() as tmp:
        iconset = os.path.join(tmp, "AppIcon.iconset"); os.mkdir(iconset)
        for base in (16, 32, 128, 256, 512):
            draw(base).save(os.path.join(iconset, f"icon_{base}x{base}.png")); draw(base * 2).save(os.path.join(iconset, f"icon_{base}x{base}@2x.png"))
        subprocess.run(["iconutil", "-c", "icns", iconset, "-o", out], check=True)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--png": draw(int(sys.argv[3]) if len(sys.argv) > 3 else 512).save(sys.argv[2])
    else: main(sys.argv[1] if len(sys.argv) > 1 else "AppIcon.icns")
