/**
 * 当たりの計算：タイミングのずれと、ミートの場所から、打球を決める
 * =============================================================
 * くじ引きはない。同じ球を、同じように振れば、かならず同じ打球になる。
 * ・早く振ると引っぱり（右打ちなら左へ）、おそいと流し。ずれすぎるとファウル、もっとずれると空振り
 * ・球の少し下をたたくと上がり、上をたたくとゴロになる
 */
import type { BatSpec } from "./bats";
import { BEST_DY, FAIR_WINDOW, JUST_RATIO, MEET_X, MEET_Y, TOUCH_RATIO } from "./config";
import type { AimMode, Contact, Hand, Pitch } from "./types";

export type SwingInput = {
  pitch: Pitch;
  /** 当たる瞬間のずれ（秒。プラスはおそい） */
  err: number;
  mode: AimMode;
  /** ミートカーソルの場所（m）。おまかせのときは使わない */
  aim: { x: number; y: number };
  hand: Hand;
  bat: BatSpec;
  /** 打席ごとの、タイミングの広さ */
  window: number;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** この打席・このバットで、ファウルラインに飛ぶずれ（秒） */
export const fairWindow = (window: number, bat: BatSpec): number => FAIR_WINDOW * window * bat.timing;

/** 空振りなら null */
export function meet(s: SwingInput): Contact | null {
  const n = s.err / fairWindow(s.window, s.bat);
  if (Math.abs(n) > TOUCH_RATIO) return null;
  const side = s.hand === "right" ? 1 : -1;

  let dx = 0;
  let dy = BEST_DY - 0.004;
  if (s.mode === "self") {
    dy = s.pitch.y - s.aim.y;
    // バットの根もとがマイナス、先がプラス
    dx = (s.pitch.x - s.aim.x) * side;
    if (Math.abs(dy) > MEET_Y * s.bat.meet || Math.abs(dx) > MEET_X * s.bat.meet) return null;
  } else {
    // おまかせでも、高い球は上がりやすく、低い球はころがりやすい
    dy += (s.pitch.y - 0.77) * 0.1;
  }
  // バットは、下からすくい上げるように回る。早いほど上がり、おそいほど低くなる
  const rise = -n * (s.mode === "self" ? 6 : 12);

  const la = clamp(6.5 + 600 * dy + rise, -38, 78);
  // すこしのずれでも、左右にはしっかり散る
  const spray = side * Math.sign(n) * Math.abs(n) ** 0.82 * 45 + clamp(dx * side * 26, -6, 6);

  const qt = 1 - 0.5 * Math.abs(n) ** 1.6;
  const qx = 1 - 0.5 * (dx / (MEET_X * s.bat.meet)) ** 2;
  const qy = 1 - 0.62 * ((dy - 0.018) / (MEET_Y * s.bat.meet)) ** 2;
  const quality = clamp(qt * qx * qy, 0.12, 1);
  // しんの、まんまんなかで打つと、ぐんと伸びる
  const sweet = 0.12 * Math.exp(-((n / 0.12) ** 2) - ((dy - BEST_DY) / 0.03) ** 2 - (dx / 0.09) ** 2);
  const ev = (142 + 0.07 * s.pitch.speed) * s.bat.power * quality * (1 + sweet);

  // 下をたたくほどバックスピン。流した球・引っぱった球は、ファウルのほうへ切れていく
  const spin = clamp(900 + la * 62, -2200, 4200);
  const turn = clamp(spray / 45, -1.5, 1.5) * 900;

  const just = Math.abs(n) <= JUST_RATIO && Math.abs(dy - BEST_DY) <= 0.03 && Math.abs(dx) <= 0.11 * s.bat.meet;
  return { launch: { ev, la, spray, spin, side: turn }, quality, just, dy, dx };
}
