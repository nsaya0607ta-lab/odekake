#!/usr/bin/env python3
"""わんこバッティングセンターの打者の絵（2D）の道具。Pillow と numpy がいる。

  python3 scripts/batting-hero.py bones 出力.png
      いまの絵（hero.webp）に、hero-art.ts の関節と骨をかさねて描く。関節の場所を直したら、これで見る。
  python3 scripts/batting-hero.py pack フォルダ
      フォルダの PNG（背景がすけた、ポーズ1つに1まい。名前は stand.png など）を1まいにまとめて hero.webp を作り、
      hero-art.ts に書く rect と SHEET の数字を出す。
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SHEET = ROOT / "public/games/batting-center/hero.webp"
ART = ROOT / "src/components/games/batting/hero-art.ts"
GAP = 8
BONES = [("pelvis", "neck"), ("neck", "head"), ("neck", "s1"), ("s1", "e1"), ("e1", "hand"), ("neck", "s2"), ("s2", "e2"), ("e2", "hand"),
         ("pelvis", "hipB"), ("hipB", "kneeB"), ("kneeB", "ankleB"), ("ankleB", "toeB"), ("pelvis", "hipF"), ("hipF", "kneeF"), ("kneeF", "ankleF"), ("ankleF", "toeF")]


def bones(out: str) -> None:
    text = ART.read_text(encoding="utf-8")
    sheet = Image.open(SHEET).convert("RGBA")
    board = Image.new("RGBA", sheet.size, (86, 150, 116, 255))
    board.alpha_composite(sheet)
    draw = ImageDraw.Draw(board)
    found = re.findall(r"^  (\w+): \{\s*rect: \[(\d+), (\d+), \d+, \d+\], scale: \S+ ground: (\d+),\s*at: \{(.*?)\},$", text, re.M | re.S)
    for name, x0, y0, ground, body in found:
        x0, y0 = int(x0), int(y0)
        at = {k: (x0 + int(x), y0 + int(y)) for k, x, y in re.findall(r"(\w+): \[(\d+), (\d+)\]", body)}
        for a, b in BONES:
            back = a in ("s2", "e2") or b in ("s2", "e2") or a.endswith("F") or b.endswith("F")
            draw.line([at[a], at[b]], fill=(90, 220, 255, 255) if back else (255, 230, 60, 255), width=4)
        for p in at.values():
            draw.ellipse([p[0] - 6, p[1] - 6, p[0] + 6, p[1] + 6], fill=(255, 255, 255, 255), outline=(20, 20, 40, 255), width=2)
        draw.line([(x0, y0 + int(ground)), (x0 + 120, y0 + int(ground))], fill=(255, 90, 90, 255), width=2)
        draw.text((x0 + 4, y0 + 4), name, fill=(255, 255, 255, 255))
    board.convert("RGB").save(out)
    print(f"{len(found)}まいの骨を {out} に描きました")


def bleed(a: np.ndarray, times: int = 24) -> np.ndarray:
    """すけているところへ、近くの色をのばす（小さくうつしたときに、ふちが黒くならないように）"""
    rgb = a[..., :3].astype(np.float32)
    known = a[..., 3] > 250
    rgb[~known] = 0
    for _ in range(times):
        total = np.zeros_like(rgb)
        count = np.zeros(known.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            k = np.roll(known, (dy, dx), (0, 1))
            total += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            count += k
        new = ~known & (count > 0)
        rgb[new] = total[new] / count[new][:, None]
        known |= new
    out = a.copy()
    clear = a[..., 3] == 0
    out[clear, :3] = rgb[clear].round()
    return out


def pack(folder: str) -> None:
    files = sorted(Path(folder).glob("*.png"), key=lambda p: -Image.open(p).height)
    if not files:
        sys.exit("PNG がありません")
    width = 2204
    x = y = GAP
    row = 0
    place = {}
    for f in files:
        im = Image.open(f).convert("RGBA")
        if x + im.width + GAP > width:
            x, y, row = GAP, y + row + GAP, 0
        place[f.stem] = (x, y, im)
        x += im.width + GAP
        row = max(row, im.height)
    height = (y + row + GAP + 3) // 4 * 4
    sheet = np.zeros((height, width, 4), np.uint8)
    for px, py, im in place.values():
        sheet[py:py + im.height, px:px + im.width] = np.array(im)
    Image.fromarray(bleed(sheet), "RGBA").save(SHEET, quality=88, alpha_quality=95, method=6, exact=True)
    print(f"SHEET = {{ w: {width}, h: {height} }}  {SHEET.stat().st_size // 1024}KB")
    for name, (px, py, im) in place.items():
        print(f"  {name}: rect: [{px}, {py}, {im.width}, {im.height}]")


if len(sys.argv) == 3 and sys.argv[1] == "bones":
    bones(sys.argv[2])
elif len(sys.argv) == 3 and sys.argv[1] == "pack":
    pack(sys.argv[2])
else:
    sys.exit(__doc__)
