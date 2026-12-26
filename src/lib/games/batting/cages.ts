/** 打席（ケージ）。球の速さ・球種・景色が、打席ごとにちがう */
import { GOLD_BALLS, ZONE } from "./config";
import type { Pitch, PitchKind } from "./types";

export type ThemeId = "hiru" | "yuyake" | "sakura" | "matsuri" | "yuki" | "hoshi" | "momiji";
export type CageId = "c70" | "c90" | "cmix" | "c110" | "c130" | "c150" | "cany";

type Mix = readonly (readonly [PitchKind, number])[];
/** 球速（km/h）と、そのときのタイミングの広さ。あいだは、なめらかにつなぐ */
type SpeedWindow = readonly (readonly [number, number])[];

export type Cage = {
  id: CageId;
  /** カードに大きく出す文字 */
  label: string;
  unit: string;
  name: string;
  lead: string;
  theme: ThemeId;
  /** いちばんおそい・いちばん速い球速（km/h） */
  speed: readonly [number, number];
  mix: Mix;
  /** 球の散らばり（0 はいつもど真ん中、1 はストライクゾーンいっぱい） */
  spread: number;
  /** タイミングの広さ（FAIR_WINDOW にかける）。表なら、1球ごとに球速で決まる */
  window: number | SpeedWindow;
  /** 速さを、球がマシンをはなれるまでかくす */
  secret?: boolean;
  /** 銅・銀・金のメダルの点 */
  medals: readonly [number, number, number];
  /** むずかしさ（星の数 1〜5） */
  level: number;
};

export const CAGES: readonly Cage[] = [
  { id: "c70", label: "70", unit: "km/h", name: "ひだまり打席", lead: "ゆっくり、ど真ん中。はじめての人に", theme: "hiru", speed: [66, 74], mix: [["straight", 3], ["slow", 1]], spread: 0.4, window: 1.35, medals: [11000, 32000, 78000], level: 1 },
  { id: "c90", label: "90", unit: "km/h", name: "夕やけ打席", lead: "学校がえりの、あの速さ", theme: "yuyake", speed: [86, 95], mix: [["straight", 6], ["change", 1]], spread: 0.65, window: 1.16, medals: [8500, 28000, 72000], level: 2 },
  { id: "cmix", label: "変化球", unit: "80〜105", name: "さくら打席", lead: "カーブ、スライダー、フォーク。よく見て", theme: "sakura", speed: [82, 104], mix: [["straight", 2], ["curve", 2], ["slider", 2], ["fork", 2], ["shoot", 1], ["change", 1]], spread: 0.85, window: 1.06, medals: [4000, 16000, 54000], level: 3 },
  { id: "c110", label: "110", unit: "km/h", name: "夏まつり打席", lead: "ちょうちんの下で、ときどき変化球", theme: "matsuri", speed: [105, 115], mix: [["straight", 4], ["shoot", 1], ["slider", 1], ["curve", 1]], spread: 0.85, window: 1, medals: [5500, 21000, 60000], level: 3 },
  { id: "c130", label: "130", unit: "km/h", name: "雪あかり打席", lead: "息が白い夜の、するどい球", theme: "yuki", speed: [125, 135], mix: [["straight", 4], ["slider", 1], ["fork", 1], ["change", 1]], spread: 0.95, window: 0.94, medals: [4000, 14500, 47000], level: 4 },
  { id: "c150", label: "150", unit: "km/h", name: "満天の星打席", lead: "見えたときには、もう遅い", theme: "hoshi", speed: [145, 158], mix: [["straight", 5], ["fork", 1], ["slider", 1]], spread: 1, window: 0.88, medals: [3500, 12000, 43000], level: 5 },
  // 球種も速さも、1球ごとにくじ引き。タイミングの広さは、その速さの打席と同じにする
  { id: "cany", label: "ランダム", unit: "60〜155", name: "もみじ打席", lead: "球種も速さも、秋の空みたいに気まぐれ", theme: "momiji", speed: [72, 155], mix: [["straight", 10], ["curve", 3], ["slider", 3], ["fork", 3], ["shoot", 3], ["change", 3]], spread: 0.85, window: [[70, 1.35], [90, 1.16], [110, 1], [130, 0.94], [150, 0.88]], secret: true, medals: [4500, 16000, 50000], level: 5 },
];

export const cageOf = (id: CageId): Cage => CAGES.find((c) => c.id === id) ?? CAGES[0]!;

/** この球の、タイミングの広さ */
export function windowOf(cage: Cage, pitch: Pick<Pitch, "speed">): number {
  const w = cage.window;
  if (typeof w === "number") return w;
  const i = w.findIndex(([speed]) => speed >= pitch.speed);
  if (i === 0) return w[0]![1];
  if (i < 0) return w[w.length - 1]![1];
  const [from, a] = w[i - 1]!;
  const [to, b] = w[i]!;
  return a + ((b - a) * (pitch.speed - from)) / (to - from);
}

/* ---------- 乱数と、配球 ---------- */

export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const ZONE_MID = (ZONE.low + ZONE.high) / 2;
const ZONE_HALF = (ZONE.high - ZONE.low) / 2;

function pick(mix: Mix, r: number): PitchKind {
  const total = mix.reduce((n, [, w]) => n + w, 0);
  let left = r * total;
  for (const [kind, w] of mix) if ((left -= w) < 0) return kind;
  return mix[0]![0];
}

type Recipe = { speed: readonly [number, number]; mix: Mix; spread: number };

function makePitch(c: Recipe, rng: () => number, gold: boolean): Pitch {
  const kind = pick(c.mix, rng());
  // まんなかに集まりやすい散らばり
  const near = () => (rng() + rng() - 1) * c.spread;
  const slow = kind === "slow" ? 0.93 : kind === "change" ? 0.84 : kind === "curve" ? 0.88 : 1;
  const speed = Math.round((c.speed[0] + (c.speed[1] - c.speed[0]) * rng()) * slow);
  const low = kind === "fork" ? -0.12 : 0;
  return { kind, speed, x: near() * (ZONE.x + 0.02), y: ZONE_MID + near() * ZONE_HALF + low * c.spread, gold };
}

/** 打席の配球。同じ seed なら、いつも同じ球が来る */
export function cagePitches(cage: Cage, seed: number, count: number): Pitch[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, (_, i) => makePitch(cage, rng, (GOLD_BALLS as readonly number[]).includes(i + 1)));
}

/* ---------- ホームランダービー ---------- */

/** ダービーの i 球め（0 から）。ホームランを打つほど速くなり、変化球がまじる */
export function derbyPitch(seed: number, i: number, homers: number): Pitch {
  const rng = createRng(hashText(`${seed}:${i}`));
  const fast = Math.min(62, homers * 2.6);
  const mix: Mix = homers < 4 ? [["straight", 1]] : homers < 10 ? [["straight", 5], ["slider", 1], ["change", 1]] : [["straight", 4], ["slider", 1], ["shoot", 1], ["fork", 1], ["curve", 1]];
  return makePitch({ speed: [80 + fast, 86 + fast], mix, spread: Math.min(0.85, 0.35 + homers * 0.04) }, rng, false);
}
/** ダービーのタイミングの広さ（速くなるほど、せまい） */
export const derbyWindow = (homers: number): number => Math.max(0.88, 1.2 - homers * 0.02);
/** ダービーのメダルの本数（銅・銀・金） */
export const DERBY_MEDALS = [1, 3, 8] as const;

/* ---------- きょうの20球 ---------- */

export type Daily = { date: string; cage: Cage; pitches: Pitch[]; wind: { x: number; z: number }; windText: string };

/** ランダムの打席（もみじ打席）が、きょうの20球にも出てくる日。それより前の日の球は、変えない */
const DAILY_ALL_FROM = "2027-01-01";
const WINDS = ["追い風", "向かい風", "左へ", "右へ"] as const;

/** きょうの20球：みんな同じ打席・同じ配球・同じ風 */
export function dailyOf(date: string, count: number): Daily {
  const rng = createRng(hashText(`batting:${date}`));
  const pool = date < DAILY_ALL_FROM ? CAGES.filter((c) => c.id !== "cany") : CAGES;
  const cage = pool[Math.floor(rng() * pool.length)]!;
  const seed = Math.floor(rng() * 2 ** 32);
  const way = Math.floor(rng() * 4);
  const power = 1 + Math.floor(rng() * 4);
  const wind = way === 0 ? { x: 0, z: -power } : way === 1 ? { x: 0, z: power } : { x: way === 2 ? -power : power, z: 0 };
  return { date, cage, pitches: cagePitches(cage, seed, count), wind, windText: `${WINDS[way]} ${power}m` };
}
