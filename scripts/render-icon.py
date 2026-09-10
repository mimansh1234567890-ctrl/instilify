"""
Render the Instilify seal into the app icon assets.

The seal lives in web/src/app/icon.svg on a 40-unit viewBox. No SVG rasteriser
is installed on this machine, and the mark is only circles plus one
rounded-bottom rectangle — so it is drawn here from the SAME geometry rather
than by hand, which is what stopped the old Logomark assets from drifting away
from the component that drew them.

Everything is drawn at 8x and downsampled with LANCZOS: Pillow has no
antialiasing of its own, and a 1024px icon with hard-edged circles looks
cheap on a phone at exactly the sizes people see it.

    python3 scripts/render-icon.py

Regenerate whenever web/src/app/icon.svg changes. If the two ever disagree,
the SVG is the source of truth.
"""

from math import cos, pi, sin
from PIL import Image, ImageDraw

def _from_theme(const: str) -> tuple:
    """Read a colour out of constants/theme.ts rather than repeating it here.

    The assets and the palette drifting apart is not hypothetical: there is a
    test — `brand identity › matches the mark the icon and splash are drawn in`
    — that exists because they did, and it caught exactly that the day the app
    moved from orange to green while these PNGs were still red. Reading the
    source is the only version of "they cannot drift" that survives someone
    changing one and forgetting the other.
    """
    import re
    from pathlib import Path
    src = (Path(__file__).parent.parent / 'constants' / 'theme.ts').read_text()
    m = re.search(rf"const {const} = '(#[0-9A-Fa-f]{{6}})'", src)
    if not m:
        raise SystemExit(f"{const} not found in constants/theme.ts")
    h = m.group(1).lstrip('#')
    return (*(int(h[i:i + 2], 16) for i in (0, 2, 4)), 255)


INK = _from_theme('GROUND')   # the ground the mark is stamped on
SEAL = _from_theme('SEAL')    # the mark itself
WHITE = (255, 255, 255, 255)

SS = 8            # supersample factor
VB = 40           # the SVG's viewBox

# The mark's outermost point is a serration dot at DOT_ORBIT + DOT_R = 21.2
# units from centre — 1.2 units PAST the edge of the 40-unit viewBox. The SVG
# lets the browser clip that; at favicon size nobody sees it. Drawn onto a
# 40-unit canvas at 1024px it becomes four flat, squared-off bites out of the
# coin at north, south, east and west, which reads as a broken shape rather
# than a design.
#
# Measured, not guessed: sampling the centre line of the first render showed red
# stopping dead at 15.59 units where the dot should have carried it to 16.54.
#
# So the mark is drawn on a frame wide enough to hold it, and every coordinate
# is offset into that frame. Internal proportions are untouched.
FRAME = 2 * (DOT_ORBIT + DOT_R) + 1.6 if False else 44.0
OFFSET = (FRAME - VB) / 2
DOTS = 16         # the serration: a struck coin's milled edge
DOT_R = 2.6
DOT_ORBIT = 18.6  # centre-to-dot-centre, from the SVG's own coordinates
DISC_R = 17.4
RING_R = 13.6
RING_W = 1.4
PUPIL_R = 2.5
PUPIL_CY = 13.4


def seal(px: int, ground, mark, ring_visible: bool = True, punch: bool = False):
    """The mark alone, on a transparent or solid ground, at `px` square."""
    n = px * SS
    u = n / FRAME                                # SVG units -> supersampled px
    im = Image.new('RGBA', (n, n), ground)
    d = ImageDraw.Draw(im)

    def circle(draw, cx, cy, r, fill=None, outline=None, width=0):
        cx, cy = cx + OFFSET, cy + OFFSET
        draw.ellipse(
            [(cx - r) * u, (cy - r) * u, (cx + r) * u, (cy + r) * u],
            fill=fill, outline=outline, width=int(width * u) or 1,
        )

    # Serration. The SVG lists sixteen dots explicitly; they are one orbit at
    # even angles, so they are computed rather than transcribed.
    for i in range(DOTS):
        a = 2 * pi * i / DOTS
        circle(d, 20 + DOT_ORBIT * cos(a), 20 + DOT_ORBIT * sin(a), DOT_R, fill=mark)

    circle(d, 20, 20, DISC_R, fill=mark)

    if ring_visible:
        # The inner ring is stroked in the ground colour at 50% in the SVG.
        # Composited here rather than alpha-blended so it survives flattening.
        ring = tuple(round(g * 0.5 + m * 0.5) for g, m in zip(INK, mark))
        circle(d, 20, 20, RING_R, outline=ring, width=RING_W)

    def eye(draw, fill):
        """A pupil and a lid — what makes the mark read as looking DOWN.

        path: M17.6 18.4 h4.8 v9.6 a2.4 2.4 0 0 1 -4.8 0 z — a bar with a
        semicircular foot.
        """
        circle(draw, 20, PUPIL_CY, PUPIL_R, fill=fill)
        draw.rounded_rectangle(
            [(17.6 + OFFSET) * u, (18.4 + OFFSET) * u,
             (22.4 + OFFSET) * u, (28.0 + OFFSET) * u],
            radius=2.4 * u, fill=fill, corners=(False, False, True, True),
        )

    # Two ways to take the eye out of the disc.
    #
    # Painting it in the ground colour is right for the app icon and for
    # Android's adaptive FOREGROUND, which is composited over an ink background
    # layer — the eye is ink either way.
    #
    # It is wrong for the themed MONOCHROME asset, which Android tints and masks
    # flat: there the eye has to be an actual HOLE, or the result is a white
    # disc with an ink `i` floating on it, and the disc vanishes the moment the
    # system paints its own colour behind. The first render of this file did
    # exactly that — the monochrome asset came out as a lone `i` on white.
    if punch:
        hole = Image.new('L', (n, n), 0)
        eye(ImageDraw.Draw(hole), 255)
        alpha = im.getchannel('A')
        im.putalpha(Image.composite(Image.new('L', (n, n), 0), alpha, hole))
    else:
        eye(d, ground if ground[3] else INK)

    return im.resize((px, px), Image.LANCZOS)


def inset(px: int, ratio: float, **kw) -> Image.Image:
    """The mark centred inside a `px` square at `ratio` of its width.

    It renders the seal straight at the inner size rather than rendering big and
    resizing again — two LANCZOS passes over the same pixels leave visible
    artifacts at icon size.
    """
    inner = int(px * ratio)
    out = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    out.alpha_composite(seal(inner, (0, 0, 0, 0), **kw), ((px - inner) // 2,) * 2)
    return out


TILE_INSET = 0.86


def tile(px: int) -> Image.Image:
    """The seal on its ink tile, corners rounded like the SVG's rx=9."""
    n = px * SS
    u = n / VB  # the tile is the viewBox; only the MARK needs the wider frame
    base = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(base).rounded_rectangle([0, 0, n - 1, n - 1], radius=9 * u, fill=INK)
    base = base.resize((px, px), Image.LANCZOS)
    base.alpha_composite(inset(px, TILE_INSET, mark=SEAL))
    return base


if __name__ == '__main__':
    out = 'assets/images'

    tile(1024).save(f'{out}/icon.png')
    tile(64).save(f'{out}/favicon.png')
    tile(1024).save(f'{out}/splash-icon.png')

    Image.new('RGB', (1024, 1024), INK[:3]).save(f'{out}/android-icon-background.png')

    # 0.62 keeps the mark inside Android's 66/108 safe circle with room to spare.
    inset(1024, 0.62, mark=SEAL).save(f'{out}/android-icon-foreground.png')

    # Monochrome: a solid white silhouette, no ring — a themed icon is masked
    # flat, so an inner stroke at 50% just muddies the shape.
    inset(1024, 0.62, mark=WHITE, ring_visible=False, punch=True).save(
        f'{out}/android-icon-monochrome.png')

    print('rendered 6 assets from web/src/app/icon.svg geometry')
