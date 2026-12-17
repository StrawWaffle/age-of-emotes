"""Builds the catalogue for the versions sorter (/versions.html in dev): every picture
destiny.gg has served for an emote, so each can be judged the same emote (a variant)
or an emote of its own (a separate unit in the era it was uploaded).

Reads emotegate's research (every picture with its theme and upload date, and the
yee/pepe sort) and dgg-dvr's emote history (the pictures and the CSS for frame widths).
Writes .cache/versions/<img>.png (first frame of each picture, dev only, not committed)
and content/emote-versions.catalog.json. Needs Pillow.

  python scripts/versions_catalog.py
"""
import json
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WS = ROOT.parent
HIST = WS / "dgg-dvr" / "site" / "data" / "emote-history"
GATE = WS / "emotegate" / "research" / "data"
THUMBS = ROOT / ".cache" / "versions"
OUT = ROOT / "content" / "emote-versions.catalog.json"

# Era starts by upload date, as the game's ages (README).
ERAS = [("2020-10-01", 1), ("2023-04-16", 2), ("2025-06-03", 3)]
THEMES = {"1": "normal", "2": "christmas", "3": "halloween", "4": "pride"}


def era_of(day: str) -> int:
    e = 0
    for start, n in ERAS:
        if day >= start:
            e = n
    return e


def frame_widths() -> dict:
    """image file id -> narrowest frame width any CSS gave the emote while it used that image."""
    index = json.loads((HIST / "index.json").read_text(encoding="utf8"))
    out = {}
    for v in index["files"]["emotes/emotes.css"]:
        css = (HIST / v["file"]).read_text(encoding="utf8", errors="replace")
        widths, images = {}, {}
        for m in re.finditer(r"(?<![\w.:-])\.emote\.([A-Za-z0-9_\-]+)\s*\{([^}]*)\}", css):
            w = re.search(r"(?<![-\w])width:\s*(\d+)px", m.group(2))
            if w and int(w.group(1)) >= 8:
                widths[m.group(1)] = min(widths.get(m.group(1), 10**6), int(w.group(1)))
            img = re.search(r'background-image:\s*url\("?\.\./img/emotes/([0-9a-f]{13})', m.group(2))
            if img:
                images[m.group(1)] = img.group(1)
        for name, img in images.items():
            if name in widths:
                out[img] = min(out.get(img, 10**6), widths[name])
    return out


def first_frame(path: Path, width) -> Image.Image:
    """The most visible of the picture's first ten frames (some start blank)."""
    im = Image.open(path)
    frames = []
    for n in range(min(10, getattr(im, "n_frames", 1))):
        im.seek(n)
        frames.append(im.convert("RGBA"))
    strip = frames[0]
    if len(frames) == 1:
        fw = width if width and strip.width > width * 1.5 else (strip.height if not width and strip.width > strip.height * 2.5 else None)
        if fw:
            frames = [strip.crop((i * fw, 0, (i + 1) * fw, strip.height)) for i in range(min(10, strip.width // fw))]
    return max(frames, key=lambda f: sum(1 for a in f.getchannel("A").getdata() if a > 0))


def features(im: Image.Image):
    """A small picture of the drawing itself (cropped to what's visible) for comparing."""
    box = im.getchannel("A").getbbox() or (0, 0, im.width, im.height)
    im = im.crop(box)
    bg = Image.new("RGBA", im.size, (128, 128, 128, 255))
    bg.alpha_composite(im)
    return list(bg.convert("RGB").resize((12, 12), Image.BILINEAR).getdata())


def distance(a, b) -> float:
    return sum(abs(x - y) for p, q in zip(a, b) for x, y in zip(p, q)) / (len(a) * 3 * 255)


def main():
    images = json.loads((GATE / "images.json").read_text(encoding="utf8"))
    sort = json.loads((GATE / "yee-pepe-sort.json").read_text(encoding="utf8"))
    sprites = json.loads((ROOT / "src" / "client" / "sprites.generated.json").read_text(encoding="utf8"))
    in_game = set(sprites)
    # Emotes in the VOD draft (content/vod-abilities.md tables) count as the game's too.
    draft = ROOT / "content" / "vod-abilities.md"
    if draft.exists():
        for line in draft.read_text(encoding="utf8").splitlines():
            m = re.match(r"\| (\w+) \| (?:melee|ranged|tank) \|", line)
            if m:
                in_game.add(m.group(1))
    files = {p.stem: p for p in (HIST / "img" / "emotes").iterdir()}
    widths = frame_widths()
    THUMBS.mkdir(parents=True, exist_ok=True)

    # Renames that only changed capitals (the capitals night, Jun 2026) are one emote:
    # the game's spelling, else the newest picture's.
    newest = {}
    for i in sorted(images, key=lambda i: i["up"]):
        newest[i["emote"].lower()] = i["emote"]
    for name in in_game:
        newest[name.lower()] = name
    by_emote = {}
    for i in images:
        if i["img"] in files:
            by_emote.setdefault(newest[i["emote"].lower()], []).append(i)

    catalog = []
    for emote, pics in sorted(by_emote.items(), key=lambda kv: kv[0].lower()):
        pics.sort(key=lambda i: (i["up"], i["img"]))
        normal = [i for i in pics if str(i["theme"]) == "1"]
        # The reference: the normal picture the game draws, else the newest normal one.
        game_file = sprites.get(emote, {}).get("1", {}).get("file", "")[:13]
        ref = next((i for i in pics if i["img"] == game_file), None) or (normal[-1] if normal else pics[-1])
        feats = {}
        for i in pics:
            im = first_frame(files[i["img"]], widths.get(i["img"]))
            thumb = THUMBS / f"{i['img']}.png"
            im.save(thumb)
            feats[i["img"]] = features(im)
        team = sort.get(emote) or next((v for k, v in sort.items() if k.lower() == emote.lower()), "neither")
        entry = {"emote": emote, "inGame": emote in in_game, "ref": ref["img"], "team": team, "pictures": []}
        for i in pics:
            d = 0.0 if i is ref else distance(feats[i["img"]], feats[ref["img"]])
            entry["pictures"].append({
                "img": i["img"], "theme": THEMES.get(str(i["theme"]), str(i["theme"])), "up": i["up"],
                "era": era_of(i["up"]), "dist": round(d, 3),
            })
        catalog.append(entry)

    notes = sort.get("_versions", {})
    OUT.write_text(json.dumps({"versionNotes": notes, "emotes": catalog}, indent=1) + "\n", encoding="utf8")
    n = sum(len(e["pictures"]) for e in catalog)
    print(f"{len(catalog)} emotes, {n} pictures, {sum(e['inGame'] for e in catalog)} in the game")


if __name__ == "__main__":
    main()
