"""Prints the frame of a PNG strip to show when an emote stands still: the first frame
with at least 80% of the most visible frame's pixels (some strips start blank).

    python scripts/strip_still.py <strip.png> <frameW>
"""
import sys

from PIL import Image

im = Image.open(sys.argv[1]).convert("RGBA")
fw = int(sys.argv[2])
n = max(1, im.width // fw)
alpha = im.getchannel("A")
counts = []
for i in range(n):
    hist = alpha.crop((i * fw, 0, i * fw + fw, im.height)).histogram()
    counts.append(sum(hist[21:]))
best = max(counts) or 1
print(next(i for i, c in enumerate(counts) if c >= 0.8 * best))
