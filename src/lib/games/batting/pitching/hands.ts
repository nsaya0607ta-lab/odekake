/** 人の打者の1振りから、結果を出す（試合で打つとき）。CPU の打者とまったく同じ計算で、当たりにくじ引きはない */
import type { BatSpec } from "../bats";
import { windowAt } from "../cages";
import { fairWindow, meet, reachY } from "../contact";
import { swingOf } from "../swings";
import type { AimMode, Hand, Pitch } from "../types";
import type { Reaction, Swing } from "./batter-ai";
import { drive } from "./drive";
import type { Batter } from "./teams";

export type Hands = { hand: Hand; mode: AimMode; bat: BatSpec };

/** タイミングの広さ：球速と、その選手の当てるうまさで決まる */
export const matchWindow = (pitch: Pick<Pitch, "speed">, batter: Batter): number => windowAt(pitch.speed) * (0.93 + 0.16 * batter.stats.contact);

/** 見のがしたら null を入れる */
export function swung(pitch: Pitch, s: Swing | null, batter: Batter, h: Hands): Reaction {
  if (!s) return { swing: null, contact: null };
  const swing = swingOf(s.swing);
  const window = matchWindow(pitch, batter);
  const hit = meet({ pitch, err: s.err, mode: h.mode, aim: s.aim, hand: h.hand, bat: h.bat, swing, window });
  if (!hit) return { swing: s, contact: null };
  // はしに当たったファウルの飛びかたも、ずれだけで決まる
  const off = [Math.abs(hit.dy) / reachY(h.bat, swing), Math.min(1, Math.abs(s.err) / (fairWindow(window, h.bat, swing) * 1.65))];
  let i = 0;
  return { swing: s, contact: drive(hit, { speed: pitch.speed, hand: h.hand, bat: h.bat, swing, err: s.err, power: batter.stats.power }, () => Math.min(1, off[i++ % 2]!)) };
}
