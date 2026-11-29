"""Fingerprints of every skill icon for reading the game's Skill screen (src/lib/screens/skills.ts).

Each icon is sampled at the same points the reader samples a slot on screen: a 16x16 grid over the
icon's circle, leaving out the bottom (where the game prints "Lv. 109") and the top left (the grade
star). Charms are drawn inside a frame, so their circle is smaller. Writes public/data/skillicons.json.
Run after adding skill art: python3 scripts/skill-icons.py
"""
import base64, json, os
from PIL import Image

N = 16
POINTS = []
for j in range(N):
    for i in range(N):
        u = (i + 0.5) / N * 2 - 1
        v = (j + 0.5) / N * 2 - 1
        if u * u + v * v < 0.9 and v < 0.3 and not (u < -0.4 and v < -0.35):
            POINTS.append((round(u, 4), round(v, 4)))

data = json.load(open("public/data/gamedata.json"))["loadout"]["skills"]
items = list(data.values()) if isinstance(data, dict) else data
out = {}
for s in items:
    path = f"public/art/skills/skill_{s['id']}.webp"
    if not os.path.exists(path) or s.get("type") not in ("active", "charm"):
        continue
    im = Image.open(path).convert("RGBA")
    bg = Image.new("RGBA", im.size, (0, 0, 0, 255))
    bg.alpha_composite(im)
    im = bg.convert("RGB").resize((100, 100), Image.LANCZOS)
    px = im.load()
    r = 50 * (0.74 if s["type"] == "charm" else 0.97)
    raw = bytearray()
    for u, v in POINTS:
        raw += bytes(px[min(99, int(50 + u * r)), min(99, int(50 + v * r))][:3])
    out[str(s["id"])] = ("c" if s["type"] == "charm" else "a") + base64.b64encode(bytes(raw)).decode()

json.dump({"points": POINTS, "icons": out}, open("public/data/skillicons.json", "w"), separators=(",", ":"))
print(len(out), "icons,", len(POINTS), "points,", os.path.getsize("public/data/skillicons.json"), "bytes")
