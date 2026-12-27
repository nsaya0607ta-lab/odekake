#!/usr/bin/env python3
"""わんこバッティングセンターの打者の絵（2D）の道具。Pillow と numpy がいる。

  python3 scripts/batting-hero.py bones 出力.png
      いまの絵（hero.webp）に、hero-art.ts の関節と骨をかさねて描く。関節の場所を直したら、これで見る。
  python3 scripts/batting-hero.py pack フォルダ
      フォルダの PNG（背景がすけた、ポーズ1つに1まい。名前は stand.png など）を1まいにまとめて hero.webp を作り、
      hero-art.ts に書く rect と SHEET の数字を出す。
  python3 scripts/batting-hero.py back
      hero.webp と hero-bust.webp から、「右打ちを、キャッチャーのうしろから見た上半身」4まい（hero-back.webp）を作り、BACK の数字を出す。
      もとの絵は「左打ちを、せなかから見た絵」なので、左右をひっくり返し、頭をうしろ向き（ヘルメットの後ろ半分から作る）にかえる。
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SHEET = ROOT / "public/games/batting-center/hero.webp"
BUST = SHEET.with_name("hero-bust.webp")
BACK = SHEET.with_name("hero-back.webp")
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


# ---- うしろから見た上半身 ----
# 名前：もとの絵, 消すところ（頭と首）, 新しい頭（まんなか x, 上 y, 倍率, かたむき）, すその線。数字は、もとの絵の中のピクセル
UPPERS = {
    "wait": ("stand", [(157, -9), (157, 70), (162, 84), (160, 92), (166, 107), (180, 108), (200, 107), (222, 109), (250, 110), (300, 112), (300, -9)], (193, 5, 0.312, 0), ((100, 256), (166, 266), (230, 262))),
    "cock": ("load", [(236, -9), (238, 70), (236, 92), (243, 108), (252, 121), (262, 130), (300, 133), (335, 132), (405, 134), (405, -9)], (272, 4, 0.402, -3), ((150, 286), (224, 303), (300, 302))),
    "reach": ("top", [(128, -9), (128, 95), (140, 112), (152, 128), (172, 134), (196, 131), (222, 119), (236, 113), (252, 107), (290, 102), (290, -9)], (192, 5, 0.402, -6), ((170, 287), (240, 289), (305, 281))),
    "wrap": ("finish", [(60, -9), (60, 80), (76, 104), (94, 118), (112, 121), (136, 111), (152, 102), (172, 91), (190, 84), (190, -9)], (124, 9, 0.312, -9), ((128, 252), (188, 252), (250, 246))),
}


def back_head() -> tuple[Image.Image, Image.Image]:
    """大きい上半身の絵のヘルメットと、えりあしの髪から、うしろから見た頭（ヘルメットと髪・首）を作る。横は 300〜680、まんなかは 485"""
    k, mid = 2, 485
    im = np.array(Image.open(BUST).convert("RGBA").resize((768 * k, 1080 * k), Image.LANCZOS)).astype(np.float32)
    im[..., :3] *= im[..., 3:] / 255
    h, w = 372 * k, 768 * k

    def take(x, y):
        x = np.clip(x * k, 0, w - 1.01)
        y = np.clip(y * k, 0, 1080 * k - 1.01)
        a, b = x.astype(int), y.astype(int)
        f, g = (x - a)[..., None], (y - b)[..., None]
        return (im[b, a] * (1 - f) + im[b, a + 1] * f) * (1 - g) + (im[b + 1, a] * (1 - f) + im[b + 1, a + 1] * f) * g

    def over(a, b):
        return a + b * (1 - a[..., 3:] / 255)

    def soft(d):
        return np.clip(d * k + 0.5, 0, 1)[..., None]

    def cool(p):
        # 右がわは、金色のふちを青いふちに
        q = p.copy()
        m = p[..., :3].max(-1)
        warm = np.clip((p[..., 0] - p[..., 2]) / 40, 0, 1)[..., None]
        q[..., :3] = p[..., :3] * (1 - warm) + np.stack([m * 0.5, m * 0.66, m], -1) * warm
        return q

    yy, xx = np.mgrid[0:h, 0:w]
    x, y = (xx + 0.5) / k, (yy + 0.5) / k
    left = np.where(x > mid, 2 * mid - x, x)
    right = x > mid
    # ヘルメット：上半分はそのまま。下半分は、うしろのふちを横にのばして、耳あてを消す
    lim = np.interp(y, [0, 96, 128, 142, 150, 165, 182, 205, 222, 236, 250], [485, 485, 466, 430, 412, 396, 388, 385, 388, 390, 390])
    edge = np.interp(y, [0, 96, 140, 180, 215, 237, 260], [332, 340, 333, 341, 357, 363, 364])
    u = np.clip((left - edge) / (mid - edge), 0, 1)
    low = take(np.where(left < edge, left, edge + (lim - edge) * u), y)
    low = np.where(right[..., None], cool(low), low)
    lum = low[..., :3].max(-1)
    spot = right & (lum > 120) & (left > edge + 16)
    low[..., :3] = np.where(spot[..., None], low[..., :3] * (90 / np.maximum(lum, 1))[..., None], low[..., :3])
    t = np.clip((y - 62) / 46, 0, 1)[..., None]
    t = t * t * (3 - 2 * t)
    shell = take(x, y) * (1 - t) + low * t
    rim = np.interp(left, [330, 363, 372, 385, 400, 430, 485], [250, 239, 233, 229, 228, 229, 230])
    shell *= soft(rim - y)
    shell *= np.where(y > 150, np.clip((left - edge + 3) * k, 0, 1), 1)[..., None]
    lip = np.clip(1 - np.abs(y - (rim - 2.2)) / 2.4, 0, 1)[..., None] * (left > 366)[..., None]
    solid = shell[..., 3:] > 200
    shell = np.where(solid, shell * (1 - lip * 0.55) + np.array([92, 112, 190, 255.0]) * lip * 0.55, shell)
    shell[..., :3] *= 1 - np.clip(1 - (rim - y) / 16, 0, 1)[..., None] * solid * 0.35 * (1 - lip)

    def hair(dx, flip, dy=0):
        a, b = (2 * mid - x if flip else x) - dx, y - dy
        p = take(a, b)
        r = np.maximum(p[..., 0], 1)
        skin = (p[..., 0] > 125) & (p[..., 1] / r < 0.74) & (p[..., 2] / r < 0.62) & (p[..., 1] / r > 0.45)
        cloth = (p[..., 2] > p[..., 0] * 1.35) & (p[..., 2] > 60)
        inside = (b > 229) & (b < 318) & (a > np.interp(b, [225, 240, 320], [372, 340, 356])) & (a < np.interp(b, [225, 258, 275, 300, 322], [470, 476, 476, 440, 395]))
        q = p * (inside & ~skin & ~cloth)[..., None]
        return cool(q) * np.array([0.85, 0.85, 0.9, 1]) if flip else q

    base = np.zeros((h, w, 4), np.float32)
    base[(np.abs(x - mid) < np.interp(y, [225, 262, 285], [104, 92, 40])) & (y > 222) & (y < 283 + 6 * np.sin(x / 7))] = [26, 24, 30, 255]
    locks = hair(0, False)
    for layer in (hair(0, True), hair(46, False, 4), hair(46, True, 3), hair(82, False, -3), base):
        locks = over(locks, layer)
    half = np.interp(y, [230, 280, 322, 345], [70, 66, 80, 92])
    m = soft(half - np.abs(x - mid)) * (y > 235)[..., None]
    side = np.clip((x - mid) / 80, -1, 1)[..., None]
    shade = np.clip((330 - y) / 70, 0, 1)[..., None]
    neck = np.zeros_like(base)
    neck[..., :3] = np.array([236, 152, 92]) * (1 - 0.16 * np.clip(side, 0, 1) - 0.1 * side * side) * (1 - 0.3 * shade)
    neck[..., 3] = 255
    neck *= m
    line = np.clip(1 - np.abs(x - (mid - half + 2.5)) / 3, 0, 1)[..., None] * m * 0.6
    neck = neck * (1 - line) + np.array([255, 214, 130, 255]) * line

    def image(a):
        o = a.copy()
        o[..., :3] = np.where(a[..., 3:] > 0, a[..., :3] * 255 / np.maximum(a[..., 3:], 1), 0)
        return Image.fromarray(np.clip(o, 0, 255).astype(np.uint8)).crop((300 * k, 0, 680 * k, h))

    return image(over(shell, locks)), image(neck)


def back() -> None:
    helmet, neck = back_head()
    text = ART.read_text(encoding="utf-8")
    sheet = Image.open(SHEET).convert("RGBA")
    done = []
    for name, (pose, cut, (cx, top, scale, lean), hem) in UPPERS.items():
        x0, y0, w, h = map(int, re.search(rf"^  {pose}: \{{\s*rect: \[(\d+), (\d+), (\d+), (\d+)\]", text, re.M).groups())
        a = np.array(sheet.crop((x0, y0, x0 + w, y0 + h)))
        q = 4
        mask = Image.new("L", (w * q, h * q), 255)
        draw = ImageDraw.Draw(mask)
        draw.polygon([(x * q, y * q) for x, y in cut], fill=0)
        line = [(-9, hem[0][1]), *hem, (w + 9, hem[2][1])]
        draw.polygon([(x * q, (y + 3) * q) for x, y in line] + [(w * q + 36, h * q), (-36, h * q)], fill=0)
        a[..., 3] = (a[..., 3].astype(int) * np.array(mask.resize((w, h), Image.LANCZOS)) // 255).astype(np.uint8)
        body = Image.fromarray(a).transpose(Image.FLIP_LEFT_RIGHT)

        def put(layer):
            # 首のつけねを中心に、かたむけて置く
            s = scale / 2 * q
            c, n = np.cos(np.radians(lean)) / s, np.sin(np.radians(lean)) / s
            px, py, ox, oy = (485 - 300) * 2, 300 * 2, (w - cx) * q, (top + 300 * scale) * q
            big = layer.convert("RGBa").transform((w * q, h * q), Image.AFFINE, (c, n, px - c * ox - n * oy, -n, c, py + n * ox - c * oy), Image.BICUBIC)
            return big.resize((w, h), Image.BOX).convert("RGBA")

        out = Image.new("RGBA", (w, h))
        for layer in (put(neck), body, put(helmet)):
            out.alpha_composite(layer)
        done.append((name, out.crop((0, 0, w, max(y for _, y in hem) + 6))))
    place, x = [], GAP
    for name, im in done:
        place.append((name, x, im))
        x += im.width + GAP
    board = np.zeros((max(im.height for _, _, im in place) + GAP * 2, x, 4), np.uint8)
    for name, x, im in place:
        board[GAP:GAP + im.height, x:x + im.width] = np.array(im)
        print(f"  {name}: rect: [{x}, {GAP}, {im.width}, {im.height}]")
    Image.fromarray(bleed(board), "RGBA").save(BACK, quality=90, alpha_quality=95, method=6, exact=True)
    print(f"BACK_SHEET = {{ w: {board.shape[1]}, h: {board.shape[0]} }}（{BACK.stat().st_size // 1024}KB）")


if sys.argv[1:] == ["back"]:
    back()
elif len(sys.argv) == 3 and sys.argv[1] == "bones":
    bones(sys.argv[2])
elif len(sys.argv) == 3 and sys.argv[1] == "pack":
    pack(sys.argv[2])
else:
    sys.exit(__doc__)
