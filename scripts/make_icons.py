"""Draw the Cosmic Tales app icons (PWA + Apple touch icon) - a ringed planet among stars.

    python3 scripts/make_icons.py      # -> public/icons/*.png

Drawn at 4x and scaled down for smooth edges. The "maskable" icon keeps the planet inside the
central safe circle (80 % of the width) so Android can crop it to any shape.
"""
import math, os, random
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public/icons')
BG_IN, BG_OUT = (11, 22, 54), (1, 2, 10)          # the loading screen's gradient (#0b1636 -> #01020a)


def draw(size, scale_planet, rounded):
    S = size * 4
    img = Image.new('RGBA', (S, S))
    px = img.load()
    cx, cy = S * 0.5, S * 0.42
    for y in range(S):                              # radial background
        for x in range(S):
            t = min(1, math.hypot(x - cx, y - cy) / (S * 0.75))
            px[x, y] = tuple(int(BG_IN[i] + (BG_OUT[i] - BG_IN[i]) * t) for i in range(3)) + (255,)
    d = ImageDraw.Draw(img)
    rnd = random.Random(7)
    for _ in range(int(60 * (size / 192) ** 0.5)):   # stars
        x, y, r = rnd.random() * S, rnd.random() * S, rnd.choice([1, 1, 1.5, 2, 3]) * S / 512
        a = rnd.randint(120, 255)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(220, 235, 255, a))

    R = S * 0.24 * scale_planet                    # planet radius
    pc = (S * 0.5, S * 0.5)
    tilt = math.radians(-22)
    ring_a, ring_b = R * 1.95, R * 0.55

    def ring(front):                                # ring drawn as many thin ellipse points
        layer = Image.new('RGBA', (S, S)); ld = ImageDraw.Draw(layer)
        for k, (rr, col, w) in enumerate([(1.0, (255, 214, 140), 0.07), (0.86, (255, 236, 190), 0.05), (0.74, (230, 170, 110), 0.04)]):
            a, b = ring_a * rr, ring_b * rr
            for i in range(720):
                th = i / 720 * 2 * math.pi
                if (math.sin(th) > 0) != front: continue      # front half = lower half of the ellipse
                x0, y0 = a * math.cos(th), b * math.sin(th)
                x = pc[0] + x0 * math.cos(tilt) - y0 * math.sin(tilt)
                y = pc[1] + x0 * math.sin(tilt) + y0 * math.cos(tilt)
                r = R * w
                ld.ellipse([x - r, y - r, x + r, y + r], fill=col + (235,))
        return layer

    img.alpha_composite(ring(False))
    planet = Image.new('RGBA', (S, S)); pp = planet.load()
    lx, ly = -0.55, -0.6                            # light from the top left
    for y in range(int(pc[1] - R), int(pc[1] + R) + 1):
        for x in range(int(pc[0] - R), int(pc[0] + R) + 1):
            nx, ny = (x - pc[0]) / R, (y - pc[1]) / R
            q = nx * nx + ny * ny
            if q > 1: continue
            nz = math.sqrt(1 - q)
            shade = max(0, nx * lx + ny * ly + nz * 0.6) * 0.85 + 0.18
            band = math.sin((ny * math.cos(tilt) - nx * math.sin(tilt)) * 11) * 0.07
            base = (124 + 70 * band * 10, 92 + 40 * band * 10, 255)      # violet-blue planet
            col = tuple(int(min(255, max(0, c * (shade + band)))) for c in base)
            pp[x, y] = col + (255,)
    img.alpha_composite(planet)
    img.alpha_composite(ring(True))
    glow = Image.new('RGBA', (S, S)); gd = ImageDraw.Draw(glow)       # soft cyan halo behind the rim
    gd.ellipse([pc[0] - R * 1.08, pc[1] - R * 1.08, pc[0] + R * 1.08, pc[1] + R * 1.08], outline=(125, 249, 255, 90), width=int(R * 0.05))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(R * 0.04)))

    img = img.resize((size, size), Image.LANCZOS)
    if rounded:                                      # plain "any" icons get rounded corners
        mask = Image.new('L', (size * 4, size * 4), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=size * 4 * 0.22, fill=255)
        img.putalpha(mask.resize((size, size), Image.LANCZOS))
    return img


def main():
    os.makedirs(OUT, exist_ok=True)
    specs = [('icon-192.png', 192, 0.86, True), ('icon-512.png', 512, 0.86, True),
             ('icon-maskable-512.png', 512, 0.78, False),   # full-bleed background, planet inside the safe zone
             ('apple-touch-icon.png', 180, 0.86, False)]    # iOS rounds the corners itself; no transparency
    for name, size, k, rounded in specs:
        im = draw(size, k, rounded)
        if name == 'apple-touch-icon.png': im = im.convert('RGB')
        im.save(os.path.join(OUT, name), optimize=True)
        print(name, size, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB')


if __name__ == '__main__':
    main()
