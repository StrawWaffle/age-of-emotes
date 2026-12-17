"""Cuts the part of each frame that destiny.gg shows out of a strip and writes a plain
strip of just those parts (see windowOf in scripts/build-content.ts).

    python scripts/cut_strip.py <src.png> <dst.png> <cell> <x> <w> <frames>

Frame i of the output is src[i*cell + x : i*cell + x + w].
"""
import sys

from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
cell, x, w, n = (int(a) for a in sys.argv[3:7])
im = Image.open(src).convert("RGBA")
out = Image.new("RGBA", (w * n, im.height))
for i in range(n):
    out.paste(im.crop((i * cell + x, 0, i * cell + x + w, im.height)), (i * w, 0))
out.save(dst, optimize=True)
