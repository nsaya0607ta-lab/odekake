#!/usr/bin/env python3
"""
わんこバッティングセンターの、お祝いの音楽を作る道具
=============================================================
ほんものの楽器の録音（VSCO 2 Community Edition。CC0）を、下の楽譜のとおりに並べて、オーケストラの演奏にする。
曲はすべて、このゲームのために作ったもの。できた MP3 は public/audio/batting/ に入れてある（録音のほうは、リポジトリに入れない）。

  git clone --depth 1 https://github.com/sgossner/vsco-2-ce <録音の場所>
  python3 scripts/batting-music.py <録音の場所> [出力の場所(public/audio/batting)] [曲の名前…]

numpy と ffmpeg が必要。乱数のたねは決まっているので、何度作っても同じ演奏になる。
"""
import os, re, subprocess, sys, wave
from multiprocessing import Pool
import numpy as np

SR = 44100

# ---------- 楽器 ----------
# 録音のフォルダ / 音量 / 左右（-1〜1） / のばす音で、音の出だしをどれだけ待つか（秒） / 音を切ったあとの、のこり（秒）
INST = {
    "tp": dict(short="Brass/Trumpet/stac", long="Brass/Trumpet/sus", gain=0.50, pan=0.22, wait=0.07, rel=0.09, players=2),
    "hn": dict(short="Brass/F Horn/stac", long="Brass/F Horn/sus", gain=0.50, pan=-0.38, wait=0.10, rel=0.14, players=2),
    "tb": dict(short="Brass/Tenor Trombone/stac", long="Brass/Tenor Trombone/sus", gain=0.46, pan=0.42, wait=0.09, rel=0.10, players=2),
    "tu": dict(short="Brass/Tuba/stac", long="Brass/Tuba/sus", gain=0.60, pan=0.18, wait=0.09, rel=0.12, players=1),
    "vn": dict(short="Strings/Violin Section/Spic", long="Strings/Violin Section/susVib", gain=0.42, pan=-0.45, wait=0.14, rel=0.22, players=2),
    "vt": dict(short="Strings/Violin Section/Trem", long="Strings/Violin Section/Trem", gain=0.34, pan=-0.35, wait=0.10, rel=0.20, players=1),
    "va": dict(short="Strings/Viola Section/susvib", long="Strings/Viola Section/susvib", gain=0.32, pan=0.10, wait=0.14, rel=0.22, players=1),
    "vc": dict(short="Strings/Cello Section/spic", long="Strings/Cello Section/susvib", gain=0.46, pan=0.36, wait=0.13, rel=0.20, players=1),
    "cb": dict(short="Strings/Solo Contrabass/SusVib", long="Strings/Solo Contrabass/SusVib", gain=0.36, pan=0.48, wait=0.12, rel=0.20, players=1),
    "fl": dict(short="Woodwinds/Flute/stac", long="Woodwinds/Flute/susvib", gain=0.22, pan=-0.12, wait=0.07, rel=0.10, players=1),
    "pc": dict(short="Woodwinds/Piccolo/Sus", long="Woodwinds/Piccolo/Sus", gain=0.10, pan=-0.05, wait=0.06, rel=0.08, players=1),
    "hp": dict(short="Strings/Harp", long="Strings/Harp", gain=0.30, pan=-0.55, wait=0.02, rel=0.9, players=1),
    "gl": dict(short="Percussion/Glock", long="Percussion/Glock", gain=0.13, pan=-0.28, wait=0.01, rel=1.2, players=1),
}
# 録音の名前の「C3」は、ほんとうの C4（ハープだけは、そのまま）
SHIFT = {"hp": 0}
# グロッケンは倍音が強くて高さを測れないので、名前のとおりとする
TRUST_NAME = {"gl"}
# ティンパニの、ほんとうの高さ（測った値。はじめの山と、その1.5倍の山が並ぶ音）。ロールは、すこしちがう高さで録音されている
TIMPANI = {1: 41.5, 2: 46.8, 3: 49.5, 4: 52.4, 5: 54.6}
TIMPANI_ROLL = {1: 41.7, 2: 47.5}
DRUMS = {
    "crash": (["Percussion/cymbal-crash1_ff_rr1.wav", "Percussion/cymbal-crash1_ff_rr2.wav"], 0.42, 0.12),
    "splash": (["Percussion/cymbal-crash1_mf_rr1.wav"], 0.28, 0.2),
    "bass": (["Percussion/BDrumNewhit_v7_rr1_Sum.wav", "Percussion/BDrumNewhit_v7_rr2_Sum.wav"], 0.80, 0.0),
    "snare": (["Percussion/Snare2-HitSN_v7_rr1_Sum.wav", "Percussion/Snare2-HitSN_v7_rr2_Sum.wav", "Percussion/Snare2-HitSN_v5_rr1_Sum.wav", "Percussion/Snare2-HitSN_v5_rr2_Sum.wav"], 0.62, -0.12),
    "gong": (["Percussion/gongHit_f.wav"], 0.20, 0.3),
    "tri": (["Percussion/Triangle6-Hit_v2_rr1_Sum.wav"], 0.12, 0.35),
    "tamb": (["Percussion/Tamb1-Hit_v2_rr1_Sum.wav", "Percussion/Tamb1-Hit_v2_rr2_Sum.wav"], 0.14, -0.3),
    "belltree": (["Percussion/BellTree_Stroke1_v1_Sum.wav"], 0.12, 0.3),
}
SWELL = "Percussion/susCymb1-cresc-Short_v1.wav"
ROLL = "Percussion/Snare2-rollSN_v5_rr1_Sum.wav"

NAMES = {"C": 0, "Db": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "Gb": 6, "G": 7, "Ab": 8, "A": 9, "Bb": 10, "B": 11, "C#": 1, "D#": 3, "F#": 6, "G#": 8, "A#": 10}


def midi(name):
    m = re.fullmatch(r"([A-G][b#]?)(-?\d)", name)
    return NAMES[m[1]] + 12 * (int(m[2]) + 1)


# ---------- 録音を読む ----------


def read(path):
    with wave.open(path) as w:
        n, c, b, r = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate()
        raw = w.readframes(n)
    if b == 2:
        x = np.frombuffer(raw, "<i2").astype("f8") / 32768
    else:
        a = np.frombuffer(raw, "u1").reshape(-1, 3).astype("i4")
        x = ((a[:, 0] << 8 | a[:, 1] << 16 | a[:, 2] << 24) >> 8).astype("f8") / 8388608
    x = x.reshape(-1, c)
    if c == 1:
        x = np.repeat(x, 2, 1)
    return (x[:, :2], r) if r == SR else (warp(x[:, :2], r / SR), SR)


def warp(x, ratio):
    """長さと高さを ratio 倍に（3次の補間）"""
    if abs(ratio - 1) < 1e-6:
        return x
    n = int((len(x) - 3) / ratio)
    p = np.arange(n) * ratio
    i = p.astype(int)
    f = (p - i)[:, None]
    a, b, c, d = x[np.maximum(i - 1, 0)], x[i], x[i + 1], x[i + 2]
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))


def pitch_of(x, lo, hi):
    """音の高さ（YIN）"""
    n = len(x) // 2
    big = np.fft.rfft(x, 2 * len(x))
    e = np.concatenate([[0], np.cumsum(x**2)])
    d = e[n] + e[np.arange(n) + n] - e[np.arange(n)] - 2 * np.fft.irfft(np.conj(np.fft.rfft(x[:n], 2 * len(x))) * big)[:n]
    cm = np.ones(n)
    cm[1:] = d[1:] * np.arange(1, n) / np.maximum(np.cumsum(d[1:]), 1e-12)
    a, b = max(2, int(SR / hi)), min(n - 2, int(SR / lo) + 2)
    k = a + int(cm[a:b].argmin())
    u, v, w = cm[k - 1 : k + 2]
    bend = u - 2 * v + w
    return SR / (k + (0.5 * (u - w) / bend if bend else 0))


def steady(x, n):
    """録音のふくらみをならす倍率。弦の長い音が、出だしからしっかり鳴るように（強弱は、楽譜のほうでつける）"""
    w = int(0.05 * SR)
    e = np.sqrt(np.convolve(np.pad((x**2).mean(1), (0, w)), np.ones(w) / w)[w - 1 : w - 1 + len(x)] + 1e-12)
    goal = np.median(e[: max(n, w)])
    return np.clip(goal / e, 0.6, 5)


class Sample:
    """1つの録音と、測った高さ・出だし・大きさ"""

    def __init__(self, path, name=None, trust=False):
        self.x, _ = read(path)
        m = self.x.mean(1)
        h = int(SR * 0.003)
        env = np.sqrt(np.add.reduceat(m * m, np.arange(0, len(m) - h, h)) / h + 1e-14)
        peak = env[: int(1.2 / 0.003)].max()
        self.on = int(np.argmax(env > peak * 0.03)) * h
        self.top = int(np.argmax(env > peak * 0.7)) * h
        body = m[self.top : self.top + SR // 4]
        self.level = float(np.sqrt((body**2).mean()))
        self.key = float(name or 0)
        if name and not trust:
            long = len(m) / SR > 1.2
            seg = m[self.top + int(SR * (0.15 if long else 0.03)) :][: int(SR * (0.5 if long else 0.16))]
            want = 440 * 2 ** ((name - 69) / 12)
            if len(seg) > SR * 0.06:
                got = 69 + 12 * np.log2(pitch_of(seg, want / 1.09, want * 1.09) / 440)
                if abs(got - name) < 0.7:
                    self.key = got


class Library:
    def __init__(self, root):
        self.root = root
        self.sets, self.files = {}, {}

    def one(self, file):
        if file not in self.files:
            self.files[file] = Sample(os.path.join(self.root, file))
        return self.files[file]

    def set(self, inst, kind):
        folder = INST[inst][kind]
        if (inst, folder) not in self.sets:
            rows = []
            for f in sorted(os.listdir(os.path.join(self.root, folder))):
                m = re.search(r"_([A-G]#?)(\d)[_.]", f)
                if not m or not f.endswith(".wav"):
                    continue
                v = re.search(r"_v(\d)", f)
                rows.append((NAMES[m[1]] + 12 * (int(m[2]) + 1 + SHIFT.get(inst, 1)), int(v[1]) if v else 1, os.path.join(folder, f)))
            self.sets[inst, folder] = rows
        return self.sets[inst, folder]

    def pick(self, inst, kind, key, loud, rng, avoid):
        """高さが近くて、強さの合う録音を1つ。同じ録音がかさなると機械っぽくなるので、使ったばかりのもの（avoid）はさける"""
        rows = self.set(inst, kind)
        top = max(r[1] for r in rows)
        want = max(1, round(1 + (top - 1) * loud))
        # 高さのちがい・強さのちがいが小さい順。使ったばかりのものは、うしろへ
        cost = [abs(r[0] - key) + 2.5 * abs(r[1] - want) + (6 if r[2] in avoid else 0) + rng.random() * 0.9 for r in rows]
        name, _, file = rows[int(np.argmin(cost))]
        avoid.add(file)
        if file not in self.files:
            self.files[file] = Sample(os.path.join(self.root, file), name, inst in TRUST_NAME)
        return self.files[file]


# ---------- 演奏する ----------


class Stage:
    """1曲ぶんの録音テープ。時間は拍で書く"""

    def __init__(self, lib, bpm, seconds, seed, lead=1.0):
        self.lib, self.beat, self.lead = lib, 60 / bpm, lead
        self.dry = np.zeros((int(SR * (seconds + 4)), 2))
        self.rng = np.random.default_rng(seed)
        self.avoid = {}

    def at(self, b):
        return (b + self.lead) * self.beat + 0.06

    def put(self, x, start, gain, pan):
        """x を start 秒に足す。pan は左右"""
        i = int(start * SR)
        if i < 0:
            x, i = x[-i:], 0
        n = min(len(x), len(self.dry) - i)
        a = (pan + 1) * np.pi / 4
        self.dry[i : i + n] += x[:n] * gain * np.array([np.cos(a), np.sin(a)]) * np.sqrt(2)

    def note(self, inst, key, b, beats, vel=0.9, shape=None, players=None, pan=None):
        """音を1つ。長い音は、出だしに短い音をかさねて、はっきりさせる"""
        d = INST[inst]
        dur = beats * self.beat
        long = dur > 0.27 or inst in ("hp", "gl")
        used = self.avoid.setdefault((inst, key), set())
        if len(used) > 3:
            used.clear()
        count = players or d["players"]
        for p in range(count):
            for kind in ["long", "short"] if long and inst in ("tp", "tb", "hn", "tu") else ["long" if long else "short"]:
                s = self.lib.pick(inst, kind, key, vel, self.rng, used)
                cents = 0 if count == 1 else self.rng.normal(0, 4)
                ratio = 2 ** ((key - s.key + cents / 100) / 12)
                wait = min((s.top - s.on) / ratio / SR, d["wait"] if kind == "long" else 0.05)
                first = max(0, int(s.top - (wait + 0.012) * SR * ratio))
                x = warp(s.x[first:], ratio)
                n = int((wait + (dur if kind == "long" else min(dur, 0.5)) + d["rel"] * 5) * SR)
                x = x[:n].copy()
                bowed = kind == "long" and inst in ("vn", "vt", "va", "vc", "cb")
                if bowed:
                    x *= steady(x, int((wait + dur) * SR))[:, None]
                fade = min(len(x), int(0.010 * SR))
                x[:fade] *= np.linspace(0, 1, fade)[:, None]
                off = int((wait + dur * (0.94 if long else 0.8)) * SR)
                if inst not in ("hp", "gl") and off < len(x):
                    x[off:] *= np.exp(-np.arange(len(x) - off) / (d["rel"] * SR))[:, None]
                if shape is not None and kind == "long":
                    t = np.clip((np.arange(len(x)) / SR - wait) / dur, 0, 1)
                    x *= np.interp(t, *shape)[:, None]
                tail = min(len(x), int(0.02 * SR))
                x[-tail:] *= np.linspace(1, 0, tail)[:, None]
                late = 0 if count == 1 else abs(self.rng.normal(0, 0.006))
                gain = d["gain"] * (0.12 / max(s.level, 1e-4)) * (0.25 + 0.75 * vel**1.5) / count**0.6 * (0.6 if kind == "short" and long else 1)
                side = (d["pan"] if pan is None else pan) + (p - (count - 1) / 2) * 0.16
                self.put(x, self.at(b) - wait * (0.22 if bowed else 0.75) + late, gain, float(np.clip(side, -0.9, 0.9)))

    def line(self, inst, text, b=0.0, vel=0.9, **more):
        """「F5/1.5」のように書いた、メロディ。-/1 は休み。「!」は強く、「,」は弱く、「.」は短く"""
        for word in text.split():
            m = re.fullmatch(r"(-|[A-G][b#]?\d(?:\+[A-G][b#]?\d)*)/([\d.]*\d)([!,.]*)", word)
            beats, mark = float(m[2]), m[3]
            v = vel + (0.1 if "!" in mark else -0.2 if "," in mark else 0)
            if m[1] != "-":
                for name in m[1].split("+"):
                    self.note(inst, midi(name), b, beats * (0.5 if "." in mark else 1), min(1, v), **more)
            b += beats
        return b

    def drum(self, kind, b, vel=1.0):
        files, gain, pan = DRUMS[kind]
        s = self.lib.one(files[self.rng.integers(len(files))])
        x = s.x[max(0, s.on - 40) :] / np.abs(s.x).max()
        self.put(x, self.at(b) - 0.004, gain * vel, pan)

    def drums(self, kind, text, b=0.0, step=0.25, vel=1.0):
        """x は強く、o はふつう、. は弱く、- は休み"""
        for i, c in enumerate(text.replace(" ", "")):
            if c != "-":
                self.drum(kind, b + i * step, vel * {"x": 1, "o": 0.62, ".": 0.32}[c])

    def timp(self, name, b, vel=1.0):
        key = midi(name)
        n = min(TIMPANI, key=lambda k: abs(TIMPANI[k] - key))
        s = self.lib.one(f"Percussion/Timpani/Timpani{n}_Hit_v3_rr{self.rng.integers(2) + 1}_Sum.wav")
        x = warp(s.x[max(0, s.on - 60) :], 2 ** ((key - TIMPANI[n]) / 12))
        self.put(x / np.abs(x).max(), self.at(b) - 0.005, 0.8 * vel, -0.08)

    def timp_roll(self, name, b, beats, start, end):
        key = midi(name)
        n = min(TIMPANI_ROLL, key=lambda k: abs(TIMPANI_ROLL[k] - key))
        s = self.lib.one(f"Percussion/Timpani/Rolls/Timpani{n}_Roll_v3_rr1_Sum.wav")
        self.sweep(warp(s.x[s.top :], 2 ** ((key - TIMPANI_ROLL[n]) / 12)), b, beats, start * 0.8, end * 0.8, -0.08, 0.25)

    def roll(self, b, beats, start, end):
        s = self.lib.one(ROLL)
        self.sweep(s.x[s.top :], b, beats, start * 0.7, end * 0.7, -0.12, 0.05)

    def sweep(self, x, b, beats, start, end, pan, rel):
        """だんだん強く（弱く）なる音"""
        n = min(len(x), int((beats * self.beat + rel * 4) * SR))
        t = np.arange(n) / (beats * self.beat * SR)
        env = np.exp(np.interp(t, [0, 1], np.log([max(start, 1e-3), max(end, 1e-3)])))
        over = t > 1
        env[over] *= np.exp(-(t[over] - 1) * beats * self.beat / rel)
        env[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))
        self.put(x[:n] / np.abs(x[:n]).max() * env[:, None], self.at(b), 1, pan)

    def swell(self, b, vel=1.0):
        """シンバルが、b の拍へ向かって大きくなる"""
        s = self.lib.one(SWELL)
        m = np.abs(s.x).max(1)
        k = int(np.argmax(np.convolve(m, np.ones(2000) / 2000, "same")))
        x = s.x[: k + int(0.5 * SR)] / m.max()
        x = x * np.concatenate([np.ones(k), np.exp(-np.arange(len(x) - k) / (0.12 * SR))])[:, None]
        cut = min(k, int(1.3 * SR))
        x = x[k - cut :].copy()
        x[: SR // 5] *= np.linspace(0, 1, SR // 5)[:, None]
        self.put(x, self.at(b) - cut / SR, 0.27 * vel, 0.25)

    def gliss(self, b, beats, low, high, vel=0.8, scale=(0, 2, 3, 5, 7, 9, 10)):
        """ハープのかけ上がり（変ロ長調の音階）"""
        keys = [k for k in range(midi(low), midi(high) + 1) if k % 12 in scale]
        for i, k in enumerate(keys):
            self.note("hp", k, b + beats * (i / len(keys)) ** 0.9, 2, vel * (0.55 + 0.45 * i / len(keys)))

    # ---------- 仕上げ ----------

    def master(self, seconds, wet=0.30, loud=-14.0):
        x = self.dry[: int((seconds + 1.5) * SR)]
        r = hall(self.rng)
        n = 1 << int(np.ceil(np.log2(len(x) + len(r))))
        w = np.fft.irfft(np.fft.rfft(x, n, axis=0) * np.fft.rfft(r, n, axis=0), n, axis=0)[: len(x)]
        k = np.sqrt((x**2).mean() / max((w**2).mean(), 1e-12))
        y = eq(x + w * k * wet)
        y = squeeze(y)
        y *= 10 ** ((loud - loudness(y)) / 20)
        y = limit(y, 0.89)
        n = int(seconds * SR)
        y = y[:n]
        tail = int(0.9 * SR)
        y[-tail:] *= (np.cos(np.linspace(0, np.pi, tail)) * 0.5 + 0.5)[:, None]
        return y


def band(n, f):
    return np.interp(np.fft.rfftfreq(n, 1 / SR), *f)


def eq(x):
    """低すぎる音を切り、こもりを取って、高い音をすこし明るく"""
    n = 1 << int(np.ceil(np.log2(len(x) + 4096)))
    db = band(n, ([0, 28, 45, 150, 350, 900, 2500, 6000, 12000, 22050], [-60, -30, 0, 0.5, -2.0, 0, 1.0, 2.2, 2.5, 0]))
    return np.fft.irfft(np.fft.rfft(x, n, axis=0) * (10 ** (db / 20))[:, None], n, axis=0)[: len(x)]


def hall(rng):
    """大きなホールのひびき。低い音は長く、高い音は早く消える"""
    n = int(2.6 * SR)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    spec = np.fft.rfft(rng.normal(size=(n, 2)), axis=0)
    f = np.fft.rfftfreq(n, 1 / SR)
    edges = [160, 320, 640, 1280, 2560, 5120, 10240, 18000]
    for lo, hi, rt in zip(edges, edges[1:], [2.1, 2.1, 1.95, 1.7, 1.35, 0.95, 0.6]):
        mask = np.clip((np.log2(np.maximum(f, 1) / lo) + 0.25) / 0.5, 0, 1) * np.clip((np.log2(hi / np.maximum(f, 1)) + 0.25) / 0.5, 0, 1)
        out += np.fft.irfft(spec * mask[:, None], n, axis=0) * (10 ** (-3 * t / rt))[:, None]
    out *= np.minimum(1, t / 0.03)[:, None]
    out /= np.abs(out).max()
    out = np.concatenate([np.zeros((int(0.018 * SR), 2)), out])
    for ms, g in [(11, 0.8), (17, 0.7), (23, 0.62), (31, 0.55), (43, 0.45), (59, 0.36)]:
        for c in (0, 1):
            out[int((ms + c * 3.7) * SR / 1000), c] += g * (1 if rng.random() < 0.5 else -1)
    return out


def squeeze(x):
    """全体を、まとまった音にする（ゆるいコンプレッサー）"""
    x = x / np.abs(x).max()
    h = 64
    e = np.sqrt(np.add.reduceat((x**2).mean(1), np.arange(0, len(x), h)) / h)
    db = 20 * np.log10(e + 1e-6)
    over = np.maximum(0, db - (db.max() - 9)) * 0.42
    g = np.zeros_like(over)
    up, down = np.exp(-h / SR / 0.012), np.exp(-h / SR / 0.18)
    s = 0.0
    for i, v in enumerate(over):
        c = up if v > s else down
        s = c * s + (1 - c) * v
        g[i] = s
    return x * (10 ** (-np.interp(np.arange(len(x)), np.arange(len(g)) * h, g) / 20))[:, None]


def limit(x, top):
    """音割れしないように、とび出た山だけをおさえる"""
    need = np.minimum(1, top / np.maximum(np.abs(x).max(1), 1e-9))
    w = int(0.004 * SR)
    pad = np.pad(need, (w, w), constant_values=1)
    low = np.min(np.lib.stride_tricks.sliding_window_view(pad, 2 * w + 1)[:, ::8], axis=1)
    k = np.hanning(w) / np.hanning(w).sum()
    g = np.convolve(np.pad(low, (w // 2, w - w // 2 - 1), constant_values=1), k, "valid")
    return np.clip(x * g[:, None], -top, top)


def loudness(x):
    """耳で感じる大きさ（LUFS の、だいたいの値）。いちばん大きいあたりを測る"""
    n = len(x)
    f = band(n, ([0, 40, 100, 1000, 2000, 4000, 22050], [-30, -9, -1, 0, 2.5, 4, 4]))
    y = np.fft.irfft(np.fft.rfft(x, axis=0) * (10 ** (f / 20))[:, None], n, axis=0)
    w, h = int(0.4 * SR), int(0.1 * SR)
    p = np.array([(y[i : i + w] ** 2).mean(0).sum() for i in range(0, max(1, n - w), h)])
    p = np.sort(p)[-max(3, len(p) // 3) :]
    return -0.691 + 10 * np.log10(p.mean())


# ---------- 楽譜（すべて変ロ長調。0拍めが、はじめの1拍め） ----------

# のばす音の強さの形：出だしは強く、すっと引いて、もりあがる
BLAZE = ([0, 0.12, 0.35, 0.85, 1], [1, 0.92, 0.72, 1.05, 1.0])
FADE = ([0, 0.15, 1], [1, 0.9, 0.55])


def final(s, b, beats, high=True, shape=BLAZE):
    """さいごの、変ロ長調の大きな和音"""
    s.line("tp", f"Bb5/{beats}!", b, 1, shape=shape, players=2)
    s.line("tp", f"F5/{beats}", b, 0.95, shape=shape, players=2)
    s.line("tp", f"D5/{beats}", b, 0.95, shape=shape, players=1)
    s.line("hn", f"D4+F4+Bb4/{beats}", b, 0.95, shape=shape)
    s.line("tb", f"Bb2+F3+Bb3+D4/{beats}", b, 0.95, shape=shape, players=1)
    s.line("tu", f"Bb1/{beats}!", b, 1, shape=shape)
    s.line("cb", f"Bb1/{beats}", b, 0.9, shape=shape)
    s.line("vc", f"Bb2+F3/{beats}", b, 0.9, shape=shape)
    s.line("va", f"D4+Bb4/{beats}", b, 0.9, shape=shape)
    s.line("vt", f"F5+Bb5/{beats}", b, 0.95, shape=shape)
    if high:
        s.line("vn", f"D6/{beats}", b, 0.95, shape=shape)
        s.line("pc", f"Bb6/{beats}", b, 0.8, shape=shape)


def homer1(lib):
    """ホームラン1：まっすぐ上がっていく、勇ましいファンファーレ"""
    s = Stage(lib, 146, 6, 11)
    s.line("tp", "Bb4/.5 D5/.5 F5/1.5! D5/.5 G5/.5 F5/.5 G5/.5 A5/.5!", -1, 0.95)
    s.line("tp", "F4/.5 Bb4/.5 D5/1.5 Bb4/.5 Eb5/.5 D5/.5 Eb5/.5 F5/.5", -1, 0.88)
    s.line("tp", "D4/.5 F4/.5 Bb4/1.5 F4/.5 Bb4/.5 Bb4/.5 C5/.5 C5/.5", -1, 0.85, players=1)
    s.line("hn", "F4+D4/2! Eb4+G4/1 Eb4+G4/.5 F4+C4/.5!", 0, 0.9)
    s.line("tb", "Bb2+F3+D4/.5! -/1 Bb2+F3+D4/.5 Eb3+Bb3+G3/.5! Eb3+Bb3/.5 C3+G3+Eb4/.5 F3+A3+C4/.5!", 0, 0.92, players=1)
    s.line("tu", "Bb1/.5! -/1 Bb1/.5 Eb2/.5! Eb2/.5 C2/.5 F1/.5!", 0, 0.95)
    s.line("cb", "Bb1/2 Eb2/1 C2/.5 F1/.5", 0, 0.8)
    s.line("vt", "Bb4+D5/2", 0, 0.85)
    s.line("vc", "Bb2/.5 Bb2/.5 Bb2/.5 Bb2/.5 Eb3/.5 Eb3/.5 C3/.5 F3/.5", 0, 0.9)
    run = "G4/.25 A4/.25 Bb4/.25 C5/.25 D5/.25 Eb5/.25 F5/.25 A5/.25"
    s.line("vn", run, 2, 0.95)
    s.line("fl", "G5/.25 A5/.25 Bb5/.25 C6/.25 D6/.25 Eb6/.25 F6/.25 A6/.25", 2, 0.9)
    final(s, 4, 4)
    # トランペットがのばすあいだに、ホルンがこたえる
    s.line("hn", "F4/.5 Bb4/.5 C5/.5 D5/2!", 4.5, 1, pan=-0.2)
    s.timp("F2", -0.5, 0.5); s.timp("F2", -0.25, 0.6)
    for b, k, v in [(0, "Bb2", 1), (1.5, "F2", 0.8), (2, "Bb2", 0.8), (3, "F2", 0.6), (3.25, "F2", 0.7), (3.5, "F2", 0.8), (3.75, "F2", 0.9), (4, "Bb2", 1)]:
        s.timp(k, b, v)
    s.timp_roll("Bb2", 4.2, 3.4, 0.35, 0.7)
    s.drums("snare", "..oo x-.. o-x- x-.o", -1)
    s.roll(3, 1, 0.25, 1)
    for b in (0, 4):
        s.drum("crash", b); s.drum("bass", b)
    s.drum("bass", 2, 0.6); s.drum("snare", 4)
    s.swell(4)
    s.gliss(3, 1, "F4", "Bb6", 0.7)
    s.line("gl", "Bb5/.25 D6/.25 F6/.25 Bb6/2", 4, 0.9)
    s.timp("Bb2", 8, 0.9); s.drum("bass", 8, 0.8)
    s.line("tp", "Bb5+F5+D5/.5!.", 8, 1, players=1); s.line("tb", "Bb2+F3+D4/.5!.", 8, 1, players=1); s.line("tu", "Bb1/.5!.", 8, 1)
    return s.master(5.6)


def homer2(lib):
    """ホームラン2：小だいこがはずむ、応援団のマーチ"""
    s = Stage(lib, 164, 6.4, 22)
    top = "F4/.25 G4/.25 A4/.5 Bb4/.75! C5/.25 D5/.5 F5/1! D5/.5 F5/1 G5/.75! F5/.25 Eb5/.5 G5/.5 F5/.5 G5/.5 A5/.5! C6/.5!"
    low = "D4/.25 Eb4/.25 F4/.5 F4/.75 A4/.25 Bb4/.5 D5/1 Bb4/.5 D5/1 Eb5/.75 D5/.25 Bb4/.5 Eb5/.5 C5/.5 Eb5/.5 F5/.5 F5/.5"
    s.line("tp", top, -1, 0.95)
    s.line("tp", low, -1, 0.88)
    s.line("vn", top.replace("C6/.5!", "A5/.5"), -1, 0.8, players=1)
    s.line("fl", "F5/.25 G5/.25 A5/.5 Bb5/.75 C6/.25 D6/.5 F6/1 D6/.5 F6/1 G6/.75 F6/.25 Eb6/.5 G6/.5 F6/.5 G6/.5 A6/.5 C7/.5", -1, 0.85)
    # うしろ打ち
    off = [("Bb3+D4+F4", 0), ("Bb3+D4+F4", 1), ("Bb3+D4+G4", 2), ("Bb3+D4+G4", 3), ("Bb3+Eb4+G4", 4), ("Bb3+Eb4+G4", 5), ("A3+C4+Eb4", 6), ("A3+C4+F4", 7)]
    for ch, b in off:
        s.line("hn", f"{ch}/.5.", b + 0.5, 0.85, players=1)
        s.line("tb", f"{'+'.join(ch.split('+')[:2])}/.5.", b + 0.5, 0.75, players=1)
    bass = "Bb1/.5 -/.5 F2/.5 -/.5 G1/.5 -/.5 D2/.5 -/.5 Eb2/.5 -/.5 Bb1/.5 -/.5 F1/.5 -/.5 F2/.5 F1/.5"
    s.line("tu", bass.replace("G1", "G2"), 0, 0.95)
    s.line("vc", "Bb2/.5 -/.5 F3/.5 -/.5 G2/.5 -/.5 D3/.5 -/.5 Eb3/.5 -/.5 Bb2/.5 -/.5 F2/.5 -/.5 F3/.5 F2/.5", 0, 0.9)
    s.line("tb", "D3/.5 Eb3/.5 F3/.5 A3/.5", 6, 0.95, players=2)
    final(s, 8, 3)
    s.line("hn", "D4/.5 F4/.5 Bb4/1.5!", 8.5, 1, pan=-0.2)
    s.drums("snare", "--.o xo.o x.xo x-.o x.xx xo.o x.xo x.xx oxox", -1, 0.25, 0.9)
    s.roll(7, 1, 0.3, 1)
    for b in range(0, 8, 2):
        s.drum("bass", b, 0.75); s.timp("Bb2" if b != 6 else "F2", b, 0.7)
    for b, k in [(7, "F2"), (7.5, "F2")]:
        s.timp(k, b, 0.8)
    s.drums("tamb", "-x-x-x-x-x-x-x-x", 0, 0.5, 0.8)
    s.drum("crash", 0, 0.8); s.drum("splash", 4, 0.8); s.drum("crash", 8); s.drum("bass", 8); s.timp("Bb2", 8); s.drum("snare", 8)
    s.timp_roll("Bb2", 8.2, 2.4, 0.35, 0.75)
    s.swell(8)
    s.gliss(7, 1, "F4", "Bb6", 0.6)
    s.line("gl", "Bb5/.33 D6/.33 F6/.34 Bb6/2", 8, 0.9)
    s.line("tp", "Bb5+F5+D5/.5!.", 11, 1, players=1); s.line("tb", "Bb2+F3+D4/.5!.", 11, 1, players=1); s.line("tu", "Bb1/.5!.", 11, 1)
    s.timp("Bb2", 11, 0.9); s.drum("bass", 11, 0.8); s.drum("splash", 11, 0.8)
    return s.master(6.0)


def homer3(lib):
    """ホームラン3：3連ぷのラッパから、広々としたホルンの歌へ"""
    s = Stage(lib, 132, 6, 33)
    s.line("tp", "F4/.33 Bb4/.33 C5/.34 D5/1! F5/.67 Eb5/.33 F5/1! Bb5/.67 A5/.33", -1, 0.95)
    s.line("tp", "D4/.33 F4/.33 F4/.34 Bb4/1 D5/.67 Bb4/.33 D5/1 F5/.67 F5/.33", -1, 0.88)
    s.line("tp", "Bb3/.33 D4/.33 Eb4/.34 F4/1 Bb4/.67 G4/.33 Bb4/1 D5/.67 C5/.33", -1, 0.85, players=1)
    s.line("hn", "F4/1! Bb4/.67 C5/.33 D5/1! D5/.67 Eb5/.33", 0, 1, players=3)
    s.line("tb", "Bb2+F3+D4/.67! Bb2+D4/.33 G2+D4/.67 A2+C4/.33 Bb2+F3+D4/1! G2+G3+D4/.67 F2+A3+C4/.33!", 0, 0.92, players=1)
    s.line("tu", "Bb1/1! G2/.67 A2/.33 Bb1/1 G2/.67 F1/.33!", 0, 0.95)
    s.line("cb", "Bb1/1 G1/1 Bb1/1 G1/.67 F1/.33", 0, 0.8)
    trip = lambda a, c: f"{a}/.33 {a}/.33 {c}/.34 "
    s.line("vc", trip("Bb2", "F3") + trip("G2", "D3") + trip("Bb2", "F3") + trip("G2", "F3"), 0, 0.95)
    s.line("vt", "D5+F5/1 D5+G5/1 F5+Bb5/2", 0, 0.88)
    s.line("vn", "F5/.167 G5/.167 A5/.166 Bb5/.167 C6/.167 A5/.166", 3, 0.95)
    s.line("fl", "F6/.167 G6/.167 A6/.166 Bb6/.167 C7/.167 A6/.166", 3, 0.9)
    final(s, 4, 3.6)
    s.line("hn", "Bb4/.67 C5/.33 D5/.67 Eb5/.33 F5/1.4!", 4.33, 1, pan=-0.2)
    for b, k, v in [(-1, "F2", 0.5), (-0.67, "F2", 0.6), (-0.33, "F2", 0.7), (0, "Bb2", 1), (1, "F2", 0.7), (2, "Bb2", 0.9), (3, "F2", 0.7), (3.33, "F2", 0.8), (3.67, "F2", 0.9), (4, "Bb2", 1)]:
        s.timp(k, b, v)
    s.timp_roll("Bb2", 4.2, 3, 0.35, 0.7)
    s.drums("snare", "..o x-o o.o x-o xxx", -1, 1 / 3, 0.9)
    s.roll(3, 1, 0.3, 1)
    for b in (0, 4):
        s.drum("crash", b); s.drum("bass", b)
    s.drum("bass", 2, 0.7); s.drum("splash", 2, 0.7); s.drum("snare", 4)
    s.swell(4)
    s.gliss(3, 1, "F4", "Bb6", 0.7)
    s.line("gl", "F6/.33 D6/.33 F6/.34 Bb6/2", 4, 0.9)
    s.line("tp", "Bb5+F5+D5/.5!.", 7.6, 1, players=1); s.line("tb", "Bb2+F3+D4/.5!.", 7.6, 1, players=1); s.line("tu", "Bb1/.5!.", 7.6, 1)
    s.timp("Bb2", 7.6, 0.9); s.drum("bass", 7.6, 0.8)
    return s.master(5.8)


def big(lib):
    """特大ホームラン・広角打法：和音ごと、ぐいぐいのぼっていく"""
    s = Stage(lib, 126, 7.5, 44)
    s.line("tp", "F4/.25 Bb4/.25 D5/.25 F5/.25 Bb5/1! F5/.33 G5/.33 Ab5/.34 Gb5/.75! Gb5/.25 Ab5/.75! Ab5/.25", -1, 1)
    s.line("tp", "D4/.25 F4/.25 Bb4/.25 D5/.25 F5/1 D5/.33 Eb5/.33 F5/.34 Db5/.75 Db5/.25 Eb5/.75 Eb5/.25", -1, 0.95)
    s.line("tp", "Bb3/.25 D4/.25 F4/.25 Bb4/.25 D5/1 Bb4/.33 Bb4/.33 C5/.34 Bb4/.75 Bb4/.25 C5/.75 C5/.25", -1, 0.92)
    s.line("hn", "D4+F4+Bb4/1! D4+F4/1 Db4+Gb4+Bb4/1! Eb4+Ab4+C5/1!", 0, 1)
    s.line("tb", "Bb2+F3+Bb3+D4/1! Bb2+F3+D4/1 Gb2+Db3+Gb3+Bb3/1! Ab2+Eb3+Ab3+C4/1!", 0, 1, players=1)
    s.line("tu", "Bb1/1! Bb1/1 Gb1/1! Ab1/1!", 0, 1)
    s.line("cb", "Bb1/2 Gb1/1 Ab1/1", 0, 0.9)
    s.line("vc", "Bb2/.25 Bb2/.25 F3/.25 Bb2/.25 Bb2/.25 Bb2/.25 F3/.25 Bb2/.25 Gb2/.25 Gb2/.25 Db3/.25 Gb2/.25 Ab2/.25 Ab2/.25 Eb3/.25 Ab2/.25", 0, 1)
    s.line("vt", "D5+Bb5/2 Db5+Bb5/1 Eb5+C6/1", 0, 0.95)
    s.line("vn", "Bb5/.25 C6/.25 Db6/.25 C6/.25 C6/.25 Db6/.25 Eb6/.25 C6/.25", 2, 0.95)
    s.line("fl", "Bb5/.25 C6/.25 Db6/.25 Eb6/.25 Eb6/.25 F6/.25 G6/.25 Ab6/.25", 2, 0.95)
    s.line("pc", "Bb6/1 C7/1", 2, 0.7)
    final(s, 4, 5.4)
    s.line("hn", "F4/.5 Bb4/.5 C5/.33 D5/.33 Eb5/.34 F5/2.4!", 4.5, 1, pan=-0.2, players=3)
    s.line("vn", "F6/5.4", 4, 0.9, shape=BLAZE)
    for i, b in enumerate(np.arange(-1, 0, 0.25)):
        s.timp("F2", b, 0.45 + 0.13 * i)
    for b, k, v in [(0, "Bb2", 1), (1, "F2", 0.8), (1.5, "F2", 0.8), (2, "Gb2", 1), (2.75, "Gb2", 0.7), (3, "Ab2", 1), (3.5, "Ab2", 0.8), (3.75, "Ab2", 0.9), (4, "Bb2", 1), (4.02, "Bb2", 0.6)]:
        s.timp(k, b, v)
    s.timp_roll("Bb2", 4.3, 4.6, 0.3, 0.9)
    s.drums("snare", ".ooo x-oo x.oo x-oo xoxx", -1, 0.25, 0.9)
    s.roll(3, 1, 0.4, 1); s.roll(7.4, 2, 0.12, 0.9)
    for b in (0, 2, 3, 4):
        s.drum("crash", b, 1 if b in (0, 4) else 0.75); s.drum("bass", b)
    s.drum("gong", 4); s.drum("snare", 4)
    s.swell(4, 1.1); s.swell(9.4, 0.8)
    s.gliss(3, 1, "Eb4", "C7", 0.75, scale=(8, 10, 0, 3, 5))
    s.gliss(4.4, 1.4, "Bb4", "F7", 0.55)
    s.line("gl", "Bb5/.25 D6/.25 F6/.25 Bb6/1.25 F6/.25 Bb6/.25 D7/2", 4, 0.9)
    s.line("tp", "Bb5+F5+D5/.5!.", 9.4, 1, players=2); s.line("tb", "Bb2+F3+D4/.5!.", 9.4, 1); s.line("tu", "Bb1/.5!.", 9.4, 1); s.line("vn", "D6+Bb5/.5", 9.4, 1)
    s.timp("Bb2", 9.4); s.drum("bass", 9.4); s.drum("crash", 9.4, 0.8)
    return s.master(7.4)


def hit1(lib):
    """的に当たった：「ジャ・ジャーン！」"""
    s = Stage(lib, 150, 3, 55, lead=0.25)
    s.line("tp", "A4+C5+F5/.5!. Bb4+D5+Bb5/2!", 0, 1, shape=FADE, players=1)
    s.line("hn", "F4+C4/.5!. D4+F4/2!", 0, 0.95, shape=FADE)
    s.line("tb", "F2+C4+A3/.5!. Bb2+F3+D4/2!", 0, 1, shape=FADE, players=1)
    s.line("tu", "F1/.5!. Bb1/2!", 0, 1, shape=FADE)
    s.line("vt", "C5+F5/.5 D5+Bb5/2", 0, 0.9, shape=FADE)
    s.line("vc", "F2/.5 Bb2/2", 0, 0.9, shape=FADE)
    s.timp("F2", 0, 0.8); s.timp("Bb2", 0.5); s.drum("bass", 0.5, 0.8); s.drum("splash", 0.5); s.drum("snare", 0, 0.7); s.drum("snare", 0.5, 0.9)
    s.line("gl", "F6/.25 Bb6/.25 D7/2", 0.5, 0.9)
    return s.master(2.5, loud=-14.5)


def hit2(lib):
    """いい的に当たった：和音が3つのぼる「ダッ・ダッ・ダーン！」"""
    s = Stage(lib, 152, 3.6, 66, lead=0.25)
    s.line("tp", "Bb4+Db5+Gb5/.5!. C5+Eb5+Ab5/.5!. D5+F5+Bb5/2.6!", 0, 1, shape=FADE, players=1)
    s.line("hn", "Db4+Gb4/.5!. Eb4+Ab4/.5!. D4+F4+Bb4/2.6!", 0, 0.95, shape=FADE)
    s.line("tb", "Gb2+Db3+Bb3/.5!. Ab2+Eb3+C4/.5!. Bb2+F3+D4/2.6!", 0, 1, shape=FADE, players=1)
    s.line("tu", "Gb1/.5!. Ab1/.5!. Bb1/2.6!", 0, 1, shape=FADE)
    s.line("vt", "Db5+Gb5/.5 Eb5+Ab5/.5 F5+Bb5/2.6", 0, 0.92, shape=FADE)
    s.line("vn", "D6/2.6", 1, 0.9, shape=FADE)
    s.line("vc", "Gb2/.5 Ab2/.5 Bb2/2.6", 0, 0.92, shape=FADE)
    s.timp("Gb2", 0, 0.8); s.timp("Ab2", 0.5, 0.9); s.timp("Bb2", 1); s.drum("bass", 1); s.drum("crash", 1, 0.85)
    for b, v in [(0, 0.7), (0.5, 0.8), (1, 1)]:
        s.drum("snare", b, v)
    s.gliss(1, 0.9, "Bb4", "F7", 0.6)
    s.line("gl", "Bb5/.25 D6/.25 F6/.25 Bb6/2", 1, 0.9)
    return s.master(3.1, loud=-14.5)


def catch(lib):
    """フレブルがキャッチ：木管とハープの、かわいいひとふし"""
    s = Stage(lib, 138, 2.6, 77, lead=0.1)
    s.line("fl", "F5/.25 Bb5/.25 D6/.25 C6/.25 D6/.25 F6/1", 0, 0.8)
    s.line("pc", "F6/1", 1.25, 0.55, shape=FADE)
    s.line("hp", "Bb3+F4/.5 F4+Bb4/.75 D5/.25 F5/.25 Bb5/1", 0, 0.8)
    s.line("gl", "D6/.25 C6/.25 D6/.25 F6/1", 0.5, 0.7)
    s.line("vc", "Bb2/.25 -/.5 F2/.25 -/.25 Bb2/.25", 0, 0.7)
    s.line("vn", "D5/.25 -/.25 F5/.25 -/.5 D5+Bb5/.25", 0, 0.6, players=1)
    s.drum("tri", 1.25)
    return s.master(2.1, loud=-18)


def sparkle(lib):
    """きらきら（ほかの曲にかさねて鳴らす）"""
    s = Stage(lib, 120, 3, 88, lead=0.1)
    s.gliss(0, 0.9, "Bb3", "F7", 0.85, scale=(10, 0, 2, 5, 7))
    s.line("gl", "Bb5/.25 D6/.25 F6/.25 Bb6/.25 D7/2", 0.1, 0.95)
    s.drum("belltree", 0.2); s.drum("tri", 1, 0.8)
    return s.master(2.6, wet=0.36, loud=-18)


def medal(lib):
    """メダルの点にとどいた：短く、ほこらしく"""
    s = Stage(lib, 138, 4, 99, lead=0.1)
    s.line("tp", "F4/.33 Bb4/.33 D5/.34 F5/.67! D5/.33 Bb5/3!", 0, 0.95, shape=FADE)
    s.line("tp", "D4/.33 F4/.33 Bb4/.34 D5/.67 Bb4/.33 F5+D5/3", 0, 0.88, shape=FADE, players=1)
    s.line("hn", "-/1 Bb3+F4/.67 C4+Eb4/.33 D4+F4+Bb4/3!", 0, 0.92, shape=FADE)
    s.line("tb", "-/1 Bb2+F3+D4/.67 F2+A3+C4/.33 Bb2+F3+D4/3!", 0, 0.92, shape=FADE, players=1)
    s.line("tu", "-/1 Bb1/.67 F1/.33 Bb1/3", 0, 0.95, shape=FADE)
    s.line("vt", "Bb4+F5/1 D5+F5/1 F5+Bb5/3", 0, 0.88, shape=FADE)
    s.line("vn", "D6/3", 2, 0.9, shape=FADE)
    s.line("vc", "Bb2/1 Bb2/.67 F2/.33 Bb2/3", 0, 0.88, shape=FADE)
    s.timp("Bb2", 1, 0.8); s.timp("F2", 1.67, 0.7); s.timp("Bb2", 2)
    s.roll(1, 1, 0.2, 0.8); s.drum("snare", 2); s.drum("bass", 2, 0.9); s.drum("crash", 2, 0.85)
    s.gliss(1.2, 0.8, "F4", "Bb6", 0.6)
    s.line("gl", "Bb5/.33 D6/.33 F6/.34 Bb6/2", 2, 0.95)
    return s.master(3.7, loud=-14.5)


def result(lib):
    """結果：メダルやベストのとき。もり上がって、メダルが出る瞬間（1.35秒）に全員の音がそろう"""
    s = Stage(lib, 112, 11, 110, lead=2.41)
    # 出だし：小だいことティンパニ、弦のかけ上がり
    s.roll(-2.3, 2.3, 0.08, 0.9)
    s.timp_roll("F2", -2.3, 2.3, 0.12, 0.9)
    s.swell(0)
    s.line("vn", "F4/.25 G4/.25 A4/.25 Bb4/.25 C5/.25 D5/.25 Eb5/.25 A5/.25", -2, 0.85)
    s.line("fl", "F5/.25 G5/.25 A5/.25 Bb5/.25 C6/.25 D6/.25 Eb6/.25 A6/.25", -2, 0.8)
    s.line("hn", "F4+C4/1.25 F4+A4/.75!", -2, 0.8, shape=([0, 1], [0.5, 1.1]))
    s.line("tb", "F2+C4/2", -2, 0.75, shape=([0, 1], [0.4, 1.1]), players=1)
    s.gliss(-1, 1, "F4", "Bb6", 0.7)
    s.line("tp", "F5/.33 F5/.33 F5/.34", -1, 0.9)
    # 歌
    song = "D5/1.5! Eb5/.5 F5/1 Bb5/1! G5/1 F5/.5 Eb5/.5 F5/1 A5/1!"
    s.line("tp", song, 0, 0.97)
    s.line("tp", "Bb4/1.5 C5/.5 D5/1 F5/1 Eb5/1 D5/.5 C5/.5 C5/1 F5/1", 0, 0.88)
    s.line("vn", song, 0, 0.9, players=1)
    s.line("vn", "Bb5/1.5 C6/.5 D6/1 F6/1 Eb6/1 D6/.5 C6/.5 D6/1 F6/1", 0, 0.85, players=1)
    s.line("vt", "F5/2 D5+F5/2 Bb4+G5/2 A4+F5/2", 0, 0.8)
    s.line("hn", "F4+Bb4/.5 F4/.5 Bb4/.5 C5/.5 D5/1.5! F4/.5 G4/.5 Bb4/.5 Eb5/1 C5/1 C5+Eb4/1!", 0, 0.92)
    s.line("va", "D4+F4/2 D4+G4/2 Eb4+G4/2 C4+F4/2", 0, 0.8)
    s.line("tb", "Bb2+F3+D4/2! G2+D3+Bb3/2 Eb3+G3+Bb3/2 F2+C4+F3/1 F2+C4+A3/1!", 0, 0.9, players=1)
    s.line("tu", "Bb1/2! G2/2 Eb2/2 F1/2", 0, 0.92)
    s.line("cb", "Bb1/2 G1/2 Eb2/2 F1/2", 0, 0.8)
    s.line("vc", "Bb2/.5 F3/.5 Bb3/.5 F3/.5 G2/.5 D3/.5 G3/.5 D3/.5 Eb3/.5 Bb2/.5 Eb3/.5 G3/.5 F3/.5 C3/.5 F3/.5 A3/.5", 0, 0.9)
    for b, ch in [(0, "Bb3 F4 Bb4 D5 F5 D5 Bb4 F4"), (4, "Eb4 G4 Bb4 Eb5 F4 A4 C5 F5")]:
        s.line("hp", " ".join(f"{n}/.5" for n in ch.split()), b, 0.75)
    for b, k, v in [(0, "Bb2", 1), (2, "Bb2", 0.6), (3.5, "Bb2", 0.5), (4, "Bb2", 0.7), (6, "F2", 0.8), (7, "F2", 0.7), (7.5, "F2", 0.8)]:
        s.timp(k, b, v)
    s.drum("crash", 0); s.drum("bass", 0); s.drum("snare", 0); s.drum("splash", 4, 0.8); s.drum("bass", 4, 0.7)
    s.drums("snare", "o-.o o-oo", 2, 0.25, 0.5); s.roll(6, 2, 0.12, 1); s.swell(8)
    s.gliss(7, 1, "F4", "Bb6", 0.7)
    final(s, 8, 4.5)
    s.line("hn", "F4/.5 Bb4/.5 C5/.5 D5/2.5!", 8.5, 1, pan=-0.2)
    s.timp("Bb2", 8); s.timp_roll("Bb2", 8.2, 4, 0.3, 0.8); s.drum("crash", 8); s.drum("bass", 8); s.drum("snare", 8)
    s.line("gl", "Bb5/.5 D6/.5 F6/.5 Bb6/2", 8, 0.95)
    s.line("tp", "Bb5+F5+D5/.5!.", 12.5, 1, players=1); s.line("tb", "Bb2+F3+D4/.5!.", 12.5, 1, players=1); s.line("tu", "Bb1/.5!.", 12.5, 1)
    s.timp("Bb2", 12.5, 0.9); s.drum("bass", 12.5, 0.9); s.drum("splash", 12.5)
    return s.master(9.8, loud=-14.5)


def close(lib):
    """結果：いつものおわり。やさしく、おつかれさま"""
    s = Stage(lib, 100, 7, 121, lead=0.1)
    s.line("vn", "F5/1 D5/.5 Eb5/.5 F5/1 G5/.5 A5/.5 Bb5/3", 0, 0.6, shape=None)
    s.line("fl", "F5/1 D5/.5 Eb5/.5 F5/1 G5/.5 A5/.5 Bb5/3", 0, 0.6)
    s.line("hn", "Bb3+D4/2 C4+Eb4/2 D4+F4/3", 0, 0.5, players=1)
    s.line("va", "D4+F4/2 Eb4+G4/1 C4+F4/1 D4+F4/3", 0, 0.6)
    s.line("vc", "Bb2/2 Eb3/1 F2/1 Bb2/3", 0, 0.65)
    s.line("cb", "Bb1/2 Eb2/1 F1/1 Bb1/3", 0, 0.55)
    s.line("hp", "Bb3/.5 F4/.5 Bb4/.5 D5/.5 Eb4/.5 G4/.5 F4/.5 C5/.5 Bb3/.25 F4/.25 Bb4/.25 D5/.25 F5/.25 Bb5/2", 0, 0.75)
    s.line("gl", "F6/.5 Bb6/2", 4.5, 0.6)
    s.drum("tri", 4, 0.8)
    return s.master(5.4, wet=0.36, loud=-18.5)


SONGS = {"homer-1": homer1, "homer-2": homer2, "homer-3": homer3, "big": big, "hit-1": hit1, "hit-2": hit2, "catch": catch, "sparkle": sparkle, "medal": medal, "result": result, "close": close}


def make(job):
    root, out, name = job
    x = SONGS[name](Library(root))
    raw = os.path.join(out, name + ".wav")
    with wave.open(raw, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())
    if not os.environ.get("KEEP_WAV"):
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", raw, "-codec:a", "libmp3lame", "-b:a", "112k", "-map_metadata", "-1", os.path.join(out, name + ".mp3")], check=True)
        os.remove(raw)
    return f"{name:8s} {len(x) / SR:5.2f}秒 大きさ {loudness(x):6.1f} 山 {np.abs(x).max():.2f}"


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    root = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "public", "audio", "batting")
    os.makedirs(out, exist_ok=True)
    with Pool(min(4, os.cpu_count() or 1)) as pool:
        for line in pool.imap(make, [(root, out, n) for n in sys.argv[3:] or SONGS]):
            print(line)
