/** 点数：飛んだ距離がそのまま点になる。的・ホームラン・つづけて打つと、もっとふえる */
import { SELF_AIM_RATE, targetOf } from "./config";
import type { AimMode, BallResult, Contact, Flight, Pitch, ResultKind } from "./types";

export const POINTS = {
  /** 1m ごと */
  meter: 10,
  homer: 1000,
  just: 200,
  catch: 300,
  /** フェアなら、かならずもらえる */
  least: 50,
} as const;

/** つづけてフェアに打つと、1球ごとに ＋0.1倍（2倍まで） */
export const streakRate = (streak: number): number => Math.min(2, 1 + Math.max(0, streak - 1) * 0.1);

function kindOf(f: Flight): ResultKind {
  if (!f.fair) return "foul";
  if (f.homer) return "homer";
  if (f.carry >= 72 || f.events.some((e) => e.type === "fence" && e.t < 6)) return "long";
  if (f.carry < 24) return "ground";
  if (f.apex > 11 + f.carry * 0.24) return "fly";
  return "hit";
}

export type ScoredBall = { result: BallResult; streak: number };

/** 打った球の点。streak は、この球の前までつづいていた数 */
export function scoreHit(pitch: Pitch, contact: Contact, flight: Flight, err: number, streak: number, mode: AimMode): ScoredBall {
  const kind = kindOf(flight);
  const base = { ev: contact.launch.ev, la: contact.launch.la, spray: contact.launch.spray, err, just: contact.just, gold: pitch.gold, caught: flight.caught, hits: flight.hits, land: { x: flight.land.x, z: flight.land.z }, carry: flight.carry };
  const bonus = flight.hits.reduce((sum, id) => sum + targetOf(id).points, 0);
  if (kind === "foul") {
    // ファウルでも、的に当てれば的の点だけは入る
    return { result: { ...base, kind, streak: 1, points: round(bonus * (mode === "self" ? SELF_AIM_RATE : 1)) }, streak: 0 };
  }
  const next = streak + 1;
  const rate = streakRate(next);
  let points = Math.max(POINTS.least, flight.carry * POINTS.meter) + bonus;
  if (kind === "homer") points += POINTS.homer;
  if (contact.just) points += POINTS.just;
  if (flight.caught) points += POINTS.catch;
  points *= rate * (pitch.gold ? 2 : 1) * (mode === "self" ? SELF_AIM_RATE : 1);
  return { result: { ...base, kind, streak: rate, points: round(points) }, streak: next };
}

export function scoreMiss(pitch: Pitch, err: number | null): ScoredBall {
  return { result: { kind: err === null ? "take" : "miss", points: 0, carry: 0, ev: 0, la: 0, spray: 0, err, just: false, gold: pitch.gold, caught: false, hits: [], streak: 1, land: null }, streak: 0 };
}

const round = (v: number) => Math.round(v / 10) * 10;

export const formatPoints = (n: number): string => n.toLocaleString("ja-JP");
