/** 点数：飛んだ距離がそのまま点になる。柵をこえた先は、1m の点がぐんと大きい。的・ホームラン・つづけて打つと、もっとふえる */
import { EASY_RATE, fenceAt, targetOf } from "./config";
import type { AimMode, BallResult, Contact, Flight, Pitch, ResultKind, Way } from "./types";

export const POINTS = {
  /** 1m ごと */
  meter: 10,
  /** ホームランで、柵をこえたぶんの 1m ごと（柵までは、meter のまま） */
  over: 150,
  homer: 1000,
  just: 200,
  catch: 300,
  /** 左・まんなか・右の3つの向きへ、ホームランがそろったとき（広角打法） */
  wide: 3000,
  /** フェアなら、かならずもらえる */
  least: 50,
} as const;

/** つづけてフェアに打つと、1球ごとに ＋0.1倍（2倍まで） */
export const streakRate = (streak: number): number => Math.min(2, 1 + Math.max(0, streak - 1) * 0.1);

/** 落ちた場所の向き。まんなかは、左右に WAY_DEG 度まで */
export const WAY_DEG = 12;
export function wayOf(land: { x: number; z: number }): Way {
  const deg = (Math.atan2(land.x, -land.z) * 180) / Math.PI;
  return deg < -WAY_DEG ? "left" : deg > WAY_DEG ? "right" : "center";
}

/** 柵をこえた長さ（m）。柵は、球が落ちた向きのところではかる */
export const overFence = (land: { x: number; z: number }, carry: number): number => Math.max(0, carry - fenceAt(Math.atan2(land.x, -land.z)));

/** 球から球へ、つづいていくもの */
export type Run = {
  /** つづけてフェアに打った数 */
  streak: number;
  /** ホームランを打った向き。3つそろうと、ボーナスが出て、はじめにもどる */
  ways: readonly Way[];
};
export const NEW_RUN: Run = { streak: 0, ways: [] };

/** 特大ホームランになる飛距離（m） */
export const GRAND_CARRY = 125;
/** とくべつなホームラン（特大・広角打法・金のボール）。いちばん豪華な曲が鳴る */
export const isGrand = (b: BallResult): boolean => b.kind === "homer" && (b.carry >= GRAND_CARRY || b.wide || b.gold);

/** いま、ホームランのしるしがついている向き */
export const waysOf = (balls: readonly BallResult[]): readonly Way[] => balls.reduce<Way[]>((w, b) => (b.wide ? [] : b.kind === "homer" && b.way && !w.includes(b.way) ? [...w, b.way] : w), []);

/** ダービーのはずれの数。広角打法で、1つもどる */
export const derbyOuts = (balls: readonly BallResult[]): number => balls.reduce((n, b) => (b.kind !== "homer" ? n + 1 : b.wide ? Math.max(0, n - 1) : n), 0);

function kindOf(f: Flight): ResultKind {
  if (!f.fair) return "foul";
  if (f.homer) return "homer";
  if (f.carry >= 72 || f.events.some((e) => e.type === "fence" && e.t < 6)) return "long";
  if (f.carry < 24) return "ground";
  if (f.apex > 11 + f.carry * 0.24) return "fly";
  return "hit";
}

export type ScoredBall = { result: BallResult; run: Run };

/** 打った球の点。run は、この球の前まで */
export function scoreHit(pitch: Pitch, contact: Contact, flight: Flight, err: number, run: Run, mode: AimMode): ScoredBall {
  const kind = kindOf(flight);
  const base = { ev: contact.launch.ev, la: contact.launch.la, spray: contact.launch.spray, err, just: contact.just, gold: pitch.gold, caught: flight.caught, hits: flight.hits, land: { x: flight.land.x, z: flight.land.z }, carry: flight.carry, apex: flight.apex, wide: false };
  const bonus = flight.hits.reduce((sum, id) => sum + targetOf(id).points, 0);
  const easy = mode === "auto" ? EASY_RATE : 1;
  if (kind === "foul") {
    // ファウルでも、的に当てれば的の点だけは入る
    return { result: { ...base, kind, way: null, streak: 1, points: round(bonus * easy) }, run: { ...run, streak: 0 } };
  }
  const way = wayOf(flight.land);
  const next = run.streak + 1;
  let ways = run.ways;
  if (kind === "homer" && !ways.includes(way)) ways = [...ways, way];
  const wide = ways.length === 3;
  if (wide) ways = [];
  const rate = streakRate(next);
  let points = Math.max(POINTS.least, flight.carry * POINTS.meter) + bonus;
  if (kind === "homer") points += POINTS.homer + overFence(flight.land, flight.carry) * (POINTS.over - POINTS.meter);
  if (contact.just) points += POINTS.just;
  if (flight.caught) points += POINTS.catch;
  points *= rate * (pitch.gold ? 2 : 1) * easy;
  // 広角打法のボーナスは、れんぞくや金のボールの倍率をかけない
  if (wide) points += POINTS.wide * easy;
  return { result: { ...base, kind, way, wide, streak: rate, points: round(points) }, run: { streak: next, ways } };
}

export function scoreMiss(pitch: Pitch, err: number | null, run: Run): ScoredBall {
  return { result: { kind: err === null ? "take" : "miss", points: 0, carry: 0, ev: 0, la: 0, spray: 0, err, just: false, gold: pitch.gold, caught: false, hits: [], streak: 1, apex: 0, way: null, wide: false, land: null }, run: { ...run, streak: 0 } };
}

const round = (v: number) => Math.round(v / 10) * 10;

export const formatPoints = (n: number): string => n.toLocaleString("ja-JP");
