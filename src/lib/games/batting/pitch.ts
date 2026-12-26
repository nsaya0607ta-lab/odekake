/**
 * 投球：マシンのうでをはなれてから、ホームベースの上を通りすぎるまで
 * =============================================================
 * 球の場所は「はなれてからの時間」だけで決まる式なので、いつでも・何度でも同じ場所が出る。
 */
import { GRAVITY, PACE, RELEASE, ZONE } from "./config";
import type { Pitch, PitchKind, Vec } from "./types";

type KindSpec = {
  name: string;
  /** まっすぐとくらべて、ホームベースまでにどれだけ曲がるか（m。右・上がプラス） */
  bx: number;
  by: number;
  /** 曲がりはじめるおそさ（2 はずっと同じように、3 をこえると手もとで急に） */
  late: number;
  /** 重力で落ちるぶんを、回転がどれだけ持ち上げるか（0〜1） */
  lift: number;
  /** 球のまわる向き（見た目だけ）と、1秒に何回 */
  spin: [number, number, number];
};

export const PITCH_KINDS: Record<PitchKind, KindSpec> = {
  straight: { name: "ストレート", bx: 0, by: 0, late: 2, lift: 0.42, spin: [-1, 0, 0] },
  slow: { name: "山なり", bx: 0, by: 0, late: 2, lift: 0.1, spin: [-0.4, 0, 0] },
  curve: { name: "カーブ", bx: 0.3, by: -0.42, late: 2.3, lift: 0.1, spin: [1, 0.6, 0] },
  slider: { name: "スライダー", bx: 0.44, by: -0.08, late: 2.8, lift: 0.3, spin: [0.2, 1, 0.3] },
  fork: { name: "フォーク", bx: 0, by: -0.5, late: 3.6, lift: 0.35, spin: [-0.25, 0, 0] },
  shoot: { name: "シュート", bx: -0.38, by: -0.12, late: 2.8, lift: 0.35, spin: [-0.5, -1, 0] },
  change: { name: "チェンジアップ", bx: -0.12, by: -0.2, late: 2.6, lift: 0.3, spin: [-0.5, -0.2, 0] },
};

/** ほんものの速さで、ホームベースに届くまでの秒数 */
const realTime = (p: Pick<Pitch, "speed" | "from">): number => -(p.from ?? RELEASE).z / ((p.speed / 3.6) * 0.95);

/** 画面の中で、はなれてからホームベースの上に来るまでの秒数 */
export const pitchTime = (p: Pick<Pitch, "speed" | "from">): number => realTime(p) * PACE;

const STILL = { x: 1, y: 1 };

/** はなれてから t 秒の、球の場所。ホームベースを過ぎても、そのまま進む */
export function pitchAt(p: Pitch, t: number, out: Vec = { x: 0, y: 0, z: 0 }): Vec {
  const k = PITCH_KINDS[p.kind];
  const from = p.from ?? RELEASE;
  const u = t / pitchTime(p);
  const real = realTime(p);
  const side = p.bend ?? STILL;
  const bx = k.bx * side.x;
  const by = k.by * side.y;
  const drop = -0.5 * GRAVITY * real * real * (1 - k.lift);
  const bend = u ** k.late;
  // まっすぐの線＋重力で落ちるぶん＋曲がるぶん。ちょうど u = 1 で、ねらった場所を通る
  out.x = from.x + (p.x - bx - from.x) * u + bx * bend;
  out.y = Math.max(0.05, from.y + (p.y - by - drop - from.y) * u + drop * u * u + by * bend);
  // 空気で少しおそくなる
  out.z = from.z * (1 - u * (1.05 - 0.05 * u));
  return out;
}

/**
 * はなれてから t 秒に見せる、白い球のしるしの場所（ホームベースの上）。
 * 「いまの曲がりかたのまま進んだら、ここに来る」ところ。まっすぐの球は動かない。曲がる球は、曲がらなかったときの場所から
 * 曲がりに合わせて動き、届くときに、ほんとうの場所（p.x, p.y）に重なる
 */
export function markAt(p: Pitch, t: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const k = PITCH_KINDS[p.kind];
  const u = Math.min(1, Math.max(0, t / pitchTime(p)));
  // 曲がった量 u^late に、いまの曲がるいきおい × のこりの時間 を足す
  const left = 1 - u ** k.late - k.late * u ** (k.late - 1) * (1 - u);
  const side = p.bend ?? STILL;
  out.x = p.x - k.bx * side.x * left;
  out.y = p.y - k.by * side.y * left;
  return out;
}

/** どれだけ曲がったか（cm）。side は横、drop はたて（落ちるほうがプラス） */
export function bendOf(p: Pitch): { side: number; drop: number } {
  const at = markAt(p, 0);
  return { side: Math.round(Math.abs(p.x - at.x) * 100), drop: Math.round((at.y - p.y) * 100) };
}

/** ストライクゾーンの中か（すこし大きめに見る） */
export const inZone = (p: Pitch): boolean => Math.abs(p.x) <= ZONE.x + 0.04 && p.y >= ZONE.low - 0.04 && p.y <= ZONE.high + 0.04;
