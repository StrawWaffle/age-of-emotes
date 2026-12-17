"""Turns an animated GIF into a horizontal PNG strip, so the game can pick frames
(a GIF drawn on a canvas just plays on its own). Needs Pillow.
Usage: python scripts/gif_strip.py in.gif out.png
Prints {"frames", "frameW", "w", "h", "ms"} as JSON (ms: the average frame duration)."""
import json, sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
n = getattr(im, 'n_frames', 1)
w, h = im.size
strip = Image.new('RGBA', (w * n, h), (0, 0, 0, 0))
durations = []
for i in range(n):
    im.seek(i)  # Pillow composites each frame over the last as the GIF says
    durations.append(im.info.get('duration', 100) or 100)
    strip.paste(im.convert('RGBA'), (i * w, 0))
# GIF frames are 256 colours each; when the whole strip fits in 256 (with
# transparency) a palette PNG keeps every pixel exactly and is far smaller.
colors = strip.getcolors(256)
if colors is not None:
    palette = [c for _, c in colors]
    index = {c: i for i, c in enumerate(palette)}
    out = Image.new('P', strip.size)
    out.putpalette([v for c in palette for v in c[:3]])
    out.putdata([index[c] for c in strip.getdata()])
    out.save(dst, optimize=True, transparency=bytes(c[3] for c in palette))
else:
    strip.save(dst, optimize=True)
print(json.dumps({'frames': n, 'frameW': w, 'w': w * n, 'h': h, 'ms': round(sum(durations) / n)}))
