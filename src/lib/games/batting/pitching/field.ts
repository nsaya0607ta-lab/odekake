/** 守る場所・塁・走る人の数字（m・秒） */

export type PosId = "p" | "c" | "1b" | "2b" | "3b" | "ss" | "lf" | "cf" | "rf";
export type Spot = { x: number; z: number };

/** 塁と塁のあいだ */
export const BASE = 27.43;
const D = BASE * Math.SQRT1_2;
/** 0 はホーム、1〜3 は塁、4 はホーム（1周して） */
export const BASES: readonly Spot[] = [{ x: 0, z: 0 }, { x: D, z: -D }, { x: 0, z: -2 * D }, { x: -D, z: -D }, { x: 0, z: 0 }];

export type Fielder = {
  id: PosId;
  /** 「ショートゴロ」のように、結果の名前に使う */
  name: string;
  home: Spot;
  /** 走る速さ（m/s）・動きだすまで（秒）・手のとどく広さ（m）・送球の速さ（m/s） */
  speed: number;
  react: number;
  reach: number;
  arm: number;
};

export const POSITIONS: readonly PosId[] = ["p", "c", "1b", "2b", "3b", "ss", "lf", "cf", "rf"];

const man = (id: PosId, name: string, x: number, z: number, speed: number, react: number, reach: number, arm: number): Fielder => ({ id, name, home: { x, z }, speed, react, reach, arm });

/** フレブル組の守り。あとで、守る人やチームごとに差しかえられる */
export const NINE: Record<PosId, Fielder> = {
  p: man("p", "ピッチャー", 0, -17.3, 5.4, 0.5, 0.95, 31),
  c: man("c", "キャッチャー", 0, 1.35, 5.4, 0.45, 0.9, 33),
  "1b": man("1b", "ファースト", 17, -24.5, 6.2, 0.3, 1.15, 31),
  "2b": man("2b", "セカンド", 9.6, -37.5, 6.8, 0.27, 1.15, 32),
  "3b": man("3b", "サード", -17, -24.5, 6.4, 0.27, 1.15, 34),
  ss: man("ss", "ショート", -9.8, -37.5, 6.9, 0.27, 1.15, 34),
  lf: man("lf", "レフト", -36, -65, 7, 0.45, 1.2, 30),
  cf: man("cf", "センター", 0, -78, 7.3, 0.45, 1.2, 30),
  rf: man("rf", "ライト", 36, -65, 7, 0.45, 1.2, 31),
};

/** 走りだしてから、いちばん速くなるまでの勢い（m/s²） */
const ACCEL = 5.2;
/** 止まっているところから d だけ走るのにかかる時間（秒）。はじめは、まだ速くない */
export function sprint(d: number, speed: number): number {
  const ramp = (speed * speed) / (2 * ACCEL);
  return d < ramp ? Math.sqrt((2 * d) / ACCEL) : d / speed + speed / (2 * ACCEL);
}

/** 走りだしてから t 秒で、どこまで行けるか（m）。sprint の反対 */
export function covered(t: number, speed: number): number {
  if (t <= 0) return 0;
  return t < speed / ACCEL ? (ACCEL * t * t) / 2 : speed * t - (speed * speed) / (2 * ACCEL);
}

/** ランナーの速さ（m/s）。legs は 0〜1 */
export const runSpeed = (legs: number): number => 6.25 + 1.55 * legs;
/** 打ってから走りだすまで・塁に出ているランナーのリード（m） */
export const START = 0.38;
export const LEAD = 3.4;
/** 捕ってから投げるまで：内野・外野・中継・ダブルプレーの2つめ */
export const EXCHANGE = { infield: 0.62, outfield: 1.05, relay: 0.75, turn: 0.55 } as const;
/** これより遠い送球は、中継をはさむ（m） */
export const LONG_THROW = 50;
