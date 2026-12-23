/**
 * 点数（高いほどいい）
 * =============================================================
 * 画面に出す点は、ゴール 700 ＋ 金平糖1つ 100 − 2打めからの1打ごとに 100（ヒントも1打ぶん）。
 * 1打で金平糖をぜんぶ取ってゴール（一筆書き）なら、さらに ＋500。何回打っても、ゴールすれば 100 は残る。
 * それに、コースの難しさ（rate。×1.1〜×4.4 くらい）をかける。
 *
 * 計算の中・記録・花丸では「手数」（打った数＋ヒント＋取りのこした金平糖。少ないほどいい）を使う。
 * 金平糖1つと1打を同じ 100 点にしてあるので、点は手数だけで決まり、順番もぴったり逆になる
 * （解析・パー・ヒント・前の記録・挑戦状が、点数とくいちがわない）。どちらかだけ変えないこと。
 */
import { STAR_COUNT } from "./config";
import type { Level } from "./types";

export const GOAL_POINTS = 700;
export const KONPEITO_POINTS = 100;
export const STROKE_COST = 100;
export const ACE_BONUS = 500;
export const LEAST_POINTS = 100;

/** 手数（打った数＋ヒント＋取りのこし）から、点数 */
export function pointsOf(count: number, rate: number): number {
  const base = count <= 1 ? GOAL_POINTS + KONPEITO_POINTS * STAR_COUNT + ACE_BONUS : Math.max(LEAST_POINTS, GOAL_POINTS + KONPEITO_POINTS * STAR_COUNT - STROKE_COST * (count - 1));
  return Math.round(base * rate);
}

/**
 * コースの難しさ。手が少しぶれる人が「一筆書き・2打ぶん以内・3打ぶん以内」で決められる見込み（solver.ts）が、低いほど大きい。
 * 「むずかしい」は、いちばん簡単なものでも「ふつう」のほとんどより大きい。
 */
export function rateOf(level: Level, sure: { aceSure: number; sure2: number; sure3: number }): number {
  const hard = 3 - sure.aceSure - sure.sure2 - sure.sure3;
  return Math.round((level === "hard" ? 2 + hard : 1 + hard * 0.8) * 10) / 10;
}

export const formatPoints = (points: number): string => points.toLocaleString("ja-JP");
export const formatRate = (rate: number): string => `×${rate.toFixed(1)}`;
