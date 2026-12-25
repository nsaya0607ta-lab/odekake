/**
 * 点数（高いほどいい）
 * =============================================================
 * 画面に出す点は、ゴール 700 ＋ 金平糖1つ 100 − 2打めからの1打ごとに 100（ヒントも1打ぶん）。
 * 1打で金平糖をぜんぶ取ってゴール（一筆書き）なら、さらに ＋500。何回打っても、ゴールすれば 100 は残る。
 * それに「飛行」の点をたす：ゴールした1打が飛んでいた時間、1秒ごとに 50。何秒でもふえる（ユーザー指定。上限なし）。
 * さいごに、コースの難しさ（rate。×1.3〜×4.5 くらい）をかける。
 *
 * 計算の中では「手数」（打った数＋ヒント＋取りのこした金平糖。少ないほどいい）を使う。
 * 金平糖1つと1打を同じ 100 点にしてあるので、飛行のほかの点は手数だけで決まる
 * （解析・パー・ヒントが、点数とくいちがわない）。どちらかだけ変えないこと。
 * 同じ時間飛んだなら、一筆書きがいちばん高い。でも、うんと長く飛べば、一筆書きより高い点にもなる
 * （そのときも、一筆書きで取った金の旗は消えない。progress.ts の flag）。
 */
import { STAR_COUNT } from "./config";
import type { Level } from "./types";

/** 着いたときの成績。score は手数、air はゴールした1打が飛んでいた時間（0.1秒きざみの整数。わからないときは 0） */
export type Outcome = { score: number; air: number };

export const GOAL_POINTS = 700;
export const KONPEITO_POINTS = 100;
export const STROKE_COST = 100;
export const ACE_BONUS = 500;
export const LEAST_POINTS = 100;
/** 飛行1秒の点（上限なし） */
export const AIR_POINTS = 50;

/** 秒 → 0.1秒きざみの整数（切りすて） */
export const airOf = (seconds: number): number => Math.floor(seconds * 10 + 1e-6);
/** 飛行の点。0.2秒ごとに 10 点ずつふえる */
export const airPoints = (air: number): number => Math.floor((air * AIR_POINTS) / 100) * 10;

/** 成績から、点数 */
export function pointsOf({ score, air }: Outcome, rate: number): number {
  const base = score <= 1 ? GOAL_POINTS + KONPEITO_POINTS * STAR_COUNT + ACE_BONUS : Math.max(LEAST_POINTS, GOAL_POINTS + KONPEITO_POINTS * STAR_COUNT - STROKE_COST * (score - 1));
  return Math.round((base + airPoints(air)) * rate);
}

/**
 * 花丸2つ・3つの点に入れておく飛行の時間（1.5秒・4.5秒）。
 * 2つは、手がぶれるボットが、飛行の点ができる前と同じくらいの割合で届くところ（0 だと、金平糖なしでまっすぐ入れるだけで
 * 届いてしまう銀河がある）。3つは、どの銀河でも、2打以上かけて届くところ（ユーザー指定。verify で確かめる）
 */
const TARGET_AIR = { 2: 15, 3: 45 };
/** 花丸が2つ・3つになる点：手数がパーで、飛行が 1.5秒・4.5秒のときの点。1打で入れなくてもいい */
export const targetOf = (par: number, rate: number, flowers: 2 | 3): number => pointsOf({ score: par, air: TARGET_AIR[flowers] }, rate);

/**
 * コースの難しさ。手が少しぶれる人が「一筆書き・2打ぶん以内・3打ぶん以内」で決められる見込み（solver.ts）が、低いほど大きい。
 * 「むずかしい」は、いちばん簡単なものでも「ふつう」のほとんどより大きい。
 */
export function rateOf(level: Level, sure: { aceSure: number; sure2: number; sure3: number }): number {
  const hard = 3 - sure.aceSure - sure.sure2 - sure.sure3;
  return Math.round((level === "hard" ? 2 + hard : 1 + hard * 0.8) * 10) / 10;
}

export const formatPoints = (points: number): string => points.toLocaleString("ja-JP");
export const formatAir = (air: number): string => `${(air / 10).toFixed(1)}秒`;
export const formatRate = (rate: number): string => `×${rate.toFixed(1)}`;
