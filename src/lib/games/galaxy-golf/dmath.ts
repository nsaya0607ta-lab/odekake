/**
 * まんまる銀河ゴルフの「どの端末でも1ビットも違わない」計算の道具
 * =============================================================
 * Math.sin / Math.cos は、ブラウザ（Chrome・Safari・Firefox）や Node で最後のけたが違うことがある。
 * 重力のゲームは、ほんの少しの違いが大きな違いになるので、それだと「きょうの銀河」や「挑戦状」の
 * 結果が端末ごとに変わってしまう。そこで、IEEE 754 で結果が決まっている ＋ − × ÷ √ だけで作る。
 * 物理・解析・銀河づくりでは Math.sin / Math.cos / Math.atan2 などを使わないこと（描画だけは使ってよい）。
 */

export const TAU = 6.283185307179586;
export const PI = 3.141592653589793;
const HALF_PI = 1.5707963267948966;

/** sin。角度を ±π/2 にもどしてから、テイラー展開（15次まで。誤差は 1e-11 以下） */
export function dsin(angle: number): number {
  let x = angle - Math.floor(angle / TAU) * TAU;
  if (x > PI) x -= TAU;
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const z = x * x;
  return x * (1 + z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 + z * (-1 / 1307674368000))))))));
}

export function dcos(angle: number): number {
  return dsin(angle + HALF_PI);
}

/** atan2。半分の角の公式で2回小さくしてから、テイラー展開 */
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ay = y < 0 ? -y : y;
  const ax = x < 0 ? -x : x;
  const swap = ay > ax;
  let z = swap ? ax / ay : ay / ax;
  z = z / (1 + Math.sqrt(1 + z * z));
  z = z / (1 + Math.sqrt(1 + z * z));
  const q = z * z;
  let a = 4 * z * (1 + q * (-1 / 3 + q * (1 / 5 + q * (-1 / 7 + q * (1 / 9 + q * (-1 / 11 + q * (1 / 13 + q * (-1 / 15))))))));
  if (swap) a = HALF_PI - a;
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

/** 整数だけで動く乱数（mulberry32）。同じ種なら、どの端末でも同じ並びになる */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 文字列から種を作る（FNV-1a） */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
