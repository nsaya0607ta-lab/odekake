/** 体の形（Pose）と、その動かしかた。three を使わない、ただの数字の計算 */

/** Pose の中の、それぞれの数字の場所 */
export const P = { hip: 0, hipTurn: 3, chestTurn: 6, headTurn: 9, handL: 12, handR: 15, footL: 18, footR: 21, toeL: 24, toeR: 25, tipL: 26, tipR: 27 } as const;
const SIZE = 28;
export type Pose = readonly number[];
type V3 = readonly [number, number, number];

/** 前は ＋z、左手は ＋x。turn は [前へたおす, 左へ向く, かたむける]（ラジアン） */
type Shape = { hip?: V3; hipTurn?: V3; chest?: V3; head?: V3; handL?: V3; handR?: V3; footL?: V3; footR?: V3; toe?: readonly [number, number]; tip?: readonly [number, number] };

export function pose(s: Shape): Pose {
  return [...(s.hip ?? [0, 0.56, 0]), ...(s.hipTurn ?? [0, 0, 0]), ...(s.chest ?? [0, 0, 0]), ...(s.head ?? [0, 0, 0]), ...(s.handL ?? [0.42, 0.62, 0.12]), ...(s.handR ?? [-0.42, 0.62, 0.12]), ...(s.footL ?? [0.15, 0.06, 0]), ...(s.footR ?? [-0.15, 0.06, 0]), ...(s.toe ?? [0.15, -0.15]), ...(s.tip ?? [0, 0])];
}

export const mix = (a: Pose, b: Pose, k: number): Pose => a.map((v, i) => v + (b[i]! - v) * k);
const ease = (k: number) => k * k * (3 - 2 * k);
const clamp01 = (k: number) => Math.max(0, Math.min(1, k));

/** 左右をひっくり返す（左投げ・左打ち） */
export function mirror(p: Pose): Pose {
  const o = [...p];
  o[0] = -p[0]!;
  for (const t of [P.hipTurn, P.chestTurn, P.headTurn]) {
    o[t + 1] = -p[t + 1]!;
    o[t + 2] = -p[t + 2]!;
  }
  for (const [a, b] of [[P.handL, P.handR], [P.footL, P.footR]] as const) for (const [m, n] of [[a, b], [b, a]] as const) {
    o[m] = -p[n]!;
    o[m + 1] = p[n + 1]!;
    o[m + 2] = p[n + 2]!;
  }
  o[P.toeL] = -p[P.toeR]!;
  o[P.toeR] = -p[P.toeL]!;
  o[P.tipL] = p[P.tipR]!;
  o[P.tipR] = p[P.tipL]!;
  return o;
}

/** 時刻つきの Pose を、なめらかにつなぐ */
export function play(keys: readonly (readonly [number, Pose])[], t: number): Pose {
  if (t <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i += 1) {
    const [t1, b] = keys[i]!;
    if (t > t1) continue;
    const [t0, a] = keys[i - 1]!;
    // 前後の形も見て、とまらずに流れるようにする（Catmull-Rom）
    const u = clamp01((t - t0) / (t1 - t0));
    const [tp, before] = keys[i - 2] ?? keys[i - 1]!;
    const [tn, after] = keys[i + 1] ?? keys[i]!;
    const span = t1 - t0;
    const u2 = u * u;
    const u3 = u2 * u;
    return a.map((x, k) => {
      const y = b[k]!;
      const m0 = t0 > tp ? ((y - before[k]!) / (t1 - tp)) * span : 0;
      const m1 = tn > t1 ? ((after[k]! - x) / (tn - t0)) * span : 0;
      return (2 * u3 - 3 * u2 + 1) * x + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * y + (u3 - u2) * m1;
    });
  }
  return keys[keys.length - 1]![1];
}

/* ---------- ピッチャー（右投げ。ホームのほうが ＋z） ---------- */

const H = Math.PI / 2;
const SET = pose({ hip: [0, 0.56, 0.16], hipTurn: [0, -H, 0], chest: [0.05, 0, 0], head: [0.02, 1.35, 0], handL: [-0.3, 1.02, 0.2], handR: [-0.27, 0.96, 0.13], footL: [0.02, 0.06, 0.34], footR: [0.02, 0.06, -0.02], toe: [-H + 0.2, -H] });
const LIFT = pose({ hip: [0.02, 0.6, 0.06], hipTurn: [0, -H - 0.25, 0.05], chest: [-0.02, -0.05, 0.1], head: [0.02, 1.5, 0], handL: [-0.24, 1.2, 0.18], handR: [-0.2, 1.15, 0.09], footL: [-0.3, 0.6, 0.2], footR: [0.02, 0.06, -0.02], toe: [-H - 0.1, -H], tip: [0.5, 0] });
const DROP = pose({ hip: [0.01, 0.5, 0.36], hipTurn: [0, -H + 0.1, 0.06], chest: [0.02, -0.1, 0.12], head: [0.05, 1.5, 0], handL: [-0.08, 1.12, 0.92], handR: [-0.2, 0.78, -0.3], footL: [-0.04, 0.24, 0.86], footR: [0.02, 0.07, 0], toe: [-H + 0.5, -H], tip: [0.1, 0.1] });
const COCK = pose({ hip: [0.02, 0.47, 0.72], hipTurn: [0.04, -0.55, 0.02], chest: [-0.12, -0.85, 0.1], head: [0.05, 1.25, 0], handL: [0.22, 1.05, 1.22], handR: [-0.32, 1.42, 0.2], footL: [0.08, 0.06, 1.2], footR: [0, 0.13, 0.04], toe: [-0.12, -H + 0.3], tip: [0, 0.5] });
const FIRE = pose({ hip: [0.03, 0.48, 0.86], hipTurn: [0.16, -0.05, 0.02], chest: [0.26, 0.12, 0.16], head: [-0.2, 0.02, -0.1], handL: [0.3, 0.86, 0.94], handR: [-0.42, 1.74, 1.09], footL: [0.08, 0.06, 1.2], footR: [-0.08, 0.18, 0.16], toe: [0, -0.7], tip: [0, 0.9] });
const DOWN = pose({ hip: [0.06, 0.5, 1.02], hipTurn: [0.42, 0.3, 0.02], chest: [0.62, 0.32, -0.05], head: [-0.72, -0.35, 0], handL: [0.38, 0.62, 0.74], handR: [0.3, 0.5, 1.5], footL: [0.1, 0.06, 1.2], footR: [-0.3, 0.42, 0.44], toe: [0.05, -0.3], tip: [0, 0.9] });
export const GUARD = pose({ hip: [0, 0.46, 1.12], hipTurn: [0.24, 0, 0], chest: [0.22, 0, 0], head: [-0.34, 0, 0], handL: [0.28, 0.64, 1.5], handR: [-0.24, 0.6, 1.46], footL: [0.27, 0.06, 1.16], footR: [-0.27, 0.06, 1.12], toe: [0.25, -0.25] });

/* サイドスロー：うでを横に、地面と平行に振る */
const SIDE_DROP = pose({ hip: [0.01, 0.47, 0.36], hipTurn: [0.1, -H + 0.05, 0.1], chest: [0.16, -0.2, 0.14], head: [0.02, 1.5, 0], handL: [-0.02, 1.0, 0.94], handR: [-0.26, 0.62, -0.34], footL: [-0.02, 0.2, 0.86], footR: [0.02, 0.07, 0], toe: [-H + 0.5, -H], tip: [0.1, 0.1] });
const SIDE_COCK = pose({ hip: [0.03, 0.44, 0.72], hipTurn: [0.1, -0.6, 0.12], chest: [0.06, -0.95, 0.24], head: [0, 1.3, -0.18], handL: [0.34, 0.92, 1.2], handR: [-0.52, 0.98, 0.02], footL: [0.12, 0.06, 1.2], footR: [0, 0.12, 0.04], toe: [-0.05, -H + 0.3], tip: [0, 0.5] });
const SIDE_FIRE = pose({ hip: [0.04, 0.45, 0.86], hipTurn: [0.2, 0.02, 0.14], chest: [0.24, 0.2, 0.34], head: [-0.24, -0.1, -0.38], handL: [0.36, 0.8, 0.9], handR: [-0.86, 1.08, 1.14], footL: [0.12, 0.06, 1.2], footR: [-0.1, 0.16, 0.16], toe: [0.05, -0.7], tip: [0, 0.9] });
const SIDE_DOWN = pose({ hip: [0.08, 0.48, 1.0], hipTurn: [0.34, 0.5, 0.06], chest: [0.4, 0.66, 0.1], head: [-0.5, -0.8, -0.1], handL: [0.4, 0.66, 0.66], handR: [0.5, 0.74, 1.46], footL: [0.14, 0.06, 1.2], footR: [-0.36, 0.3, 0.6], toe: [0.1, -0.2], tip: [0, 0.8] });
/* アンダースロー：ひざをふかく曲げて、地面すれすれから */
const UNDER_LIFT = pose({ hip: [0.02, 0.58, 0.06], hipTurn: [0.1, -H - 0.2, 0.05], chest: [0.24, -0.05, 0.06], head: [-0.2, 1.5, 0], handL: [-0.26, 0.98, 0.26], handR: [-0.22, 0.92, 0.17], footL: [-0.3, 0.5, 0.2], footR: [0.02, 0.06, -0.02], toe: [-H - 0.1, -H], tip: [0.5, 0] });
const UNDER_DROP = pose({ hip: [0.01, 0.42, 0.36], hipTurn: [0.24, -H + 0.05, 0.16], chest: [0.5, -0.15, 0.2], head: [-0.4, 1.4, 0], handL: [0.02, 0.8, 0.98], handR: [-0.42, 0.92, -0.42], footL: [-0.02, 0.16, 0.88], footR: [0.02, 0.07, 0], toe: [-H + 0.5, -H], tip: [0.1, 0.1] });
const UNDER_COCK = pose({ hip: [0.04, 0.36, 0.76], hipTurn: [0.24, -0.6, 0.26], chest: [0.32, -0.75, 0.46], head: [-0.3, 1.2, -0.5], handL: [0.44, 0.68, 1.22], handR: [-0.66, 0.6, 0.1], footL: [0.14, 0.06, 1.26], footR: [0, 0.1, 0.04], toe: [-0.05, -H + 0.3], tip: [0, 0.5] });
const UNDER_FIRE = pose({ hip: [0.05, 0.36, 0.92], hipTurn: [0.28, 0.02, 0.3], chest: [0.4, 0.2, 0.62], head: [-0.42, -0.1, -0.8], handL: [0.48, 0.66, 0.92], handR: [-0.62, 0.4, 1.24], footL: [0.14, 0.06, 1.26], footR: [-0.12, 0.14, 0.14], toe: [0.05, -0.7], tip: [0, 0.9] });
const UNDER_DOWN = pose({ hip: [0.08, 0.48, 1.02], hipTurn: [0.2, 0.4, 0.1], chest: [0.16, 0.5, 0.16], head: [-0.24, -0.6, -0.2], handL: [0.42, 0.66, 0.72], handR: [0.12, 1.24, 1.56], footL: [0.14, 0.06, 1.26], footR: [-0.34, 0.24, 0.56], toe: [0.1, -0.2], tip: [0, 0.8] });

const MOTIONS = {
  over: [LIFT, DROP, COCK, FIRE, DOWN],
  side: [LIFT, SIDE_DROP, SIDE_COCK, SIDE_FIRE, SIDE_DOWN],
  under: [UNDER_LIFT, UNDER_DROP, UNDER_COCK, UNDER_FIRE, UNDER_DOWN],
} as const;

/** t はふりかぶってからの秒、dur ははなすまでの長さ */
export function pitching(t: number, dur: number, form: keyof typeof MOTIONS = "over"): Pose {
  const [lift, drop, cock, fire, down] = MOTIONS[form];
  return play([[0, SET], [dur * 0.4, lift], [dur * 0.68, drop], [dur * 0.86, cock], [dur, fire], [dur + 0.13, down], [dur + 0.32, down], [dur + 0.62, GUARD]], t);
}
/** 投げる前。いきをして、すこしゆれる。glance（0〜1）は、ランナーを気にして、ちらっと見る */
export function setting(time: number, glance = 0): Pose {
  const o = [...SET];
  const look = Math.max(0, Math.sin(time * 1.15) - 0.62) / 0.38;
  o[P.headTurn + 1]! -= Math.min(1, look * 2.2) * 1.15 * glance;
  o[1]! += Math.sin(time * 1.9) * 0.006;
  o[P.handL + 1]! += Math.sin(time * 1.9) * 0.012;
  o[P.handR + 1]! += Math.sin(time * 1.9) * 0.012;
  return o;
}

/* ---------- 守る・走る ---------- */

const READY = pose({ hip: [0, 0.47, -0.06], hipTurn: [0.28, 0, 0], chest: [0.2, 0, 0], head: [-0.36, 0, 0], handL: [0.26, 0.6, 0.36], handR: [-0.24, 0.58, 0.34], footL: [0.27, 0.06, 0], footR: [-0.27, 0.06, 0], toe: [0.3, -0.3] });
export function ready(time: number, phase: number): Pose {
  const o = [...READY];
  const s = Math.sin(time * 2.3 + phase * 6.28);
  o[0]! += s * 0.025;
  o[1]! += Math.abs(s) * 0.014;
  return o;
}

/** 走る。step は、いままでに走った長さ（m） */
export function running(step: number, power = 1): Pose {
  const a = (step / 1.35) * Math.PI;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const leg = (k: number, d: number): V3 => [0, 0.07 + Math.max(0, d) * 0.3 * power, k * 0.4 * power];
  const L = leg(s, c);
  const R = leg(-s, -c);
  return pose({
    hip: [0, 0.55 + Math.abs(c) * 0.05, 0],
    hipTurn: [0.22, s * 0.16, 0],
    chest: [0.12, -s * 0.34, 0],
    head: [-0.24, s * 0.16, 0],
    handL: [0.33, 0.88 - s * 0.06, 0.12 - s * 0.34],
    handR: [-0.33, 0.88 + s * 0.06, 0.12 + s * 0.34],
    footL: [0.1, L[1], L[2]],
    footR: [-0.1, R[1], R[2]],
    toe: [0, 0],
    tip: [c > 0 ? 0.6 : -0.1, c < 0 ? 0.6 : -0.1],
  });
}

/** 捕る：グラブを、体から見た場所 at へのばす */
export function catching(at: V3, k: number): Pose {
  const low = clamp01((0.75 - at[1]) / 0.6);
  const y = 0.52 - low * 0.16 * k;
  return mix(READY, pose({ hip: [at[0] * 0.25, y, at[2] * 0.2], hipTurn: [0.2 + low * 0.3, 0, 0], chest: [low * 0.35 - (at[1] > 1.2 ? 0.2 : 0), at[0] * -0.2, 0], head: [at[1] > 1.2 ? -0.45 : -0.2, 0, 0], handL: at, handR: [at[0] - 0.16, at[1] + 0.03, at[2] - 0.05], footL: [0.27, 0.06, 0.05], footR: [-0.27, 0.06, -0.05], toe: [0.3, -0.3] }), ease(clamp01(k)));
}

const WIND = pose({ hip: [0, 0.53, -0.05], hipTurn: [0, -1, 0], chest: [-0.05, -0.45, 0.06], head: [0, 1.35, 0], handL: [0.18, 1.1, 0.5], handR: [-0.3, 1.38, -0.42], footL: [0.08, 0.1, 0.32], footR: [-0.05, 0.06, -0.26], toe: [-0.2, -H] });
const TOSS = pose({ hip: [0, 0.5, 0.2], hipTurn: [0.15, 0.1, 0], chest: [0.3, 0.3, 0], head: [-0.3, -0.25, 0], handL: [0.36, 0.7, 0.2], handR: [-0.2, 1.42, 0.66], footL: [0.1, 0.06, 0.5], footR: [-0.12, 0.14, -0.16], toe: [0, -0.5], tip: [0, 0.8] });
const THROWN = pose({ hip: [0, 0.5, 0.26], hipTurn: [0.3, 0.3, 0], chest: [0.42, 0.3, 0], head: [-0.5, -0.4, 0], handL: [0.36, 0.6, 0.1], handR: [0.18, 0.62, 0.72], footL: [0.12, 0.06, 0.5], footR: [-0.16, 0.2, 0], toe: [0, -0.2], tip: [0, 0.7] });
/** 送球。t は、はなす瞬間が 0 */
export const throwing = (t: number): Pose => play([[-0.5, READY], [-0.22, WIND], [-0.1, WIND], [0, TOSS], [0.14, THROWN], [0.4, READY]], t);

/** しゃがんで構えるキャッチャー。mitt は、体から見たミットの場所 */
export function squat(mitt: V3, time: number, rise = 0): Pose {
  const s = Math.sin(time * 1.8) * 0.006;
  return pose({
    hip: [mitt[0] * 0.18, 0.31 + rise * 0.24 + s, -0.08], hipTurn: [0.12, 0, 0], chest: [0.1 + clamp01((0.6 - mitt[1]) / 0.4) * 0.25, mitt[0] * 0.5, 0], head: [-0.16, 0, 0],
    handL: mitt, handR: [-0.3, 0.45 + rise * 0.2, 0.12], footL: [0.3, 0.06, 0.06], footR: [-0.3, 0.06, 0.06], toe: [0.75, -0.75],
  });
}

/* ---------- 打者の足と腰（手は、バットに合わせて batter-view.ts が決める） ---------- */

/** turn は 0（かまえ）〜1（振りきった）。load は、球を待つときのひねり（0〜1）。前（＋z）はホームベース。投手は左手のほう（右打ち） */
export function hitting(turn: number, load: number, time: number, handL: V3, handR: V3): Pose {
  const w = clamp01(turn);
  const breath = Math.sin(time * 2.1) * 0.006;
  return pose({
    hip: [-0.06 * load + w * 0.12, 0.5 - load * 0.03 + breath, 0],
    hipTurn: [0.04, w * 1.25 - load * 0.18, 0],
    chest: [0.12, w * 0.6 - load * 0.2, 0],
    // 顔は、いつも投手のほう
    head: [0.05, 1.25 - w * 1.75 + load * 0.36, 0],
    handL, handR,
    footL: [0.34 - load * 0.06 * (1 - w) + w * 0.06, 0.06 + load * 0.05 * (1 - w) * (w > 0 ? 0 : 1), 0.02],
    footR: [-0.3, 0.06 + w * 0.05, -0.02 + w * 0.05],
    toe: [0.35 + w * 0.7, -0.05 + w * 1.1],
    tip: [0, w * 0.7],
  });
}

/* ---------- 気もち ---------- */

/** ロビーで、にらみあう。投手は、胸の前でグラブをかまえる */
export function facing(time: number): Pose {
  const s = Math.sin(time * 1.9);
  return pose({ hip: [s * 0.012, 0.56 + Math.abs(s) * 0.008, 0], hipTurn: [0, 0.06, 0], chest: [-0.03, 0.05, 0], head: [-0.05, 0.1 + Math.sin(time * 0.7) * 0.1, 0.03], handL: [0.12, 0.98 + s * 0.012, 0.34], handR: [-0.1, 0.95 + s * 0.012, 0.32], footL: [0.17, 0.06, 0.02], footR: [-0.17, 0.06, -0.02], toe: [0.35, -0.3] });
}
/** 相手は、こしに手をあてて、どっしり */
export function boasting(time: number): Pose {
  const s = Math.sin(time * 1.7 + 1);
  return pose({ hip: [0, 0.57, 0], chest: [-0.08 + s * 0.012, 0, 0], head: [-0.08, Math.sin(time * 0.9 + 2) * 0.12, Math.sin(time * 1.3) * 0.05], handL: [0.31, 0.68 + s * 0.006, 0.05], handR: [-0.31, 0.68 + s * 0.006, 0.05], footL: [0.21, 0.06, 0], footR: [-0.21, 0.06, 0], toe: [0.4, -0.4] });
}
/** よろこぶ（ぴょんとはねて、右手をつきあげる） */
export function cheer(time: number, phase = 0, both = false): Pose {
  const a = Math.abs(Math.sin(time * 6.2 + phase));
  return pose({ hip: [0, 0.53 + a * 0.16, 0], hipTurn: [0, Math.sin(time * 3.1 + phase) * 0.12, 0], chest: [-0.12, 0, 0], head: [-0.18, 0, Math.sin(time * 6.2 + phase) * 0.08], handL: both ? [0.36, 1.62 + a * 0.12, 0.08] : [0.36, 0.86, 0.22], handR: [-0.3, 1.66 + a * 0.14, 0.1], footL: [0.17, 0.06 + a * 0.12, 0], footR: [-0.17, 0.06 + a * 0.12, 0], tip: [a * 0.5, a * 0.5] });
}
/** こぶしをにぎって、ガッツポーズ */
export function gutsy(t: number): Pose {
  const pump = Math.max(0, Math.sin(Math.min(1, t / 0.5) * Math.PI * 2.5)) * 0.08;
  return play([
    [0, READY],
    [0.22, pose({ hip: [0, 0.55, 0], chest: [-0.1, 0, 0], head: [-0.15, 0, 0], handL: [0.36, 0.8, 0.2], handR: [-0.32, 1.45, 0.2], footL: [0.2, 0.06, 0.05], footR: [-0.2, 0.06, -0.04] })],
    [0.42, pose({ hip: [0, 0.46, 0], hipTurn: [0.1, 0.2, 0], chest: [0.18, 0.2, 0], head: [-0.1, -0.2, 0.06], handL: [0.36, 0.72, 0.2], handR: [-0.24, 0.86 + pump, 0.4], footL: [0.26, 0.06, 0.06], footR: [-0.26, 0.06, -0.06], toe: [0.3, -0.3] })],
    [2.2, pose({ hip: [0, 0.5, 0], hipTurn: [0.05, 0.15, 0], chest: [0.05, 0.1, 0], head: [-0.12, -0.15, 0.06], handL: [0.36, 0.72, 0.2], handR: [-0.26, 0.98, 0.38], footL: [0.24, 0.06, 0.05], footR: [-0.24, 0.06, -0.05], toe: [0.3, -0.3] })],
  ], t);
}
/** がっくり（ひざに手をつく） */
export function sorry(t: number, time: number): Pose {
  const s = Math.sin(time * 2.4) * 0.008;
  return mix(READY, pose({ hip: [0, 0.48 + s, -0.1], hipTurn: [0.45, 0, 0], chest: [0.5, 0, 0], head: [0.42, 0, Math.sin(time * 1.4) * 0.05], handL: [0.2, 0.38, 0.2], handR: [-0.2, 0.38, 0.2], footL: [0.22, 0.06, 0.04], footR: [-0.22, 0.06, 0.04] }), ease(clamp01(t / 0.45)));
}
/** 審判：strike は 0〜1（右手をつきあげる） */
export function judging(strike: number, out: number, time: number): Pose {
  const base = pose({ hip: [0, 0.47 + Math.sin(time * 1.7) * 0.004, 0], hipTurn: [0.25, 0, 0], chest: [0.25, 0, 0], head: [-0.4, 0, 0], handL: [0.24, 0.55, 0.28], handR: [-0.24, 0.55, 0.28], footL: [0.24, 0.06, 0], footR: [-0.24, 0.06, 0], toe: [0.3, -0.3] });
  if (out > 0) return mix(base, pose({ hip: [0, 0.54, 0], hipTurn: [0, 0.55, 0], chest: [-0.05, 0.45, 0], head: [-0.05, -0.8, 0], handL: [0.5, 1.06, 0.5], handR: [-0.2, 1.3, 0.46], footL: [0.3, 0.06, 0.16], footR: [-0.26, 0.06, -0.12] }), ease(clamp01(out)));
  return mix(base, pose({ hip: [0, 0.56, 0], hipTurn: [0, 0.1, 0], chest: [-0.02, 0, 0], head: [-0.05, 0, 0], handL: [0.36, 0.66, 0.14], handR: [-0.38, 1.5, 0.2], footL: [0.22, 0.06, 0.02], footR: [-0.22, 0.06, -0.02] }), ease(clamp01(strike)));
}
/** 塁に立つランナー */
export function leading(time: number, lead: number): Pose {
  const s = Math.sin(time * 3 + 1) * lead;
  return pose({ hip: [s * 0.03, 0.5 - lead * 0.05, 0], hipTurn: [0.15 + lead * 0.15, 0, 0], chest: [0.12, 0, 0], head: [-0.2, 0, 0], handL: [0.3, 0.64, 0.26], handR: [-0.3, 0.64, 0.26], footL: [0.24, 0.06, 0], footR: [-0.24, 0.06, 0], toe: [0.3, -0.3] });
}
export { SIZE as POSE_SIZE };
