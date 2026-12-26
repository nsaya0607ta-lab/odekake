/**
 * 当たりの計算：タイミングのずれと、ミートの場所から、打球を決める
 * =============================================================
 * くじ引きはない。同じ球を、同じように振れば、かならず同じ打球になる。
 * ・早く振ると引っぱり（右打ちなら左へ）、おそいと流し。ずれすぎるとファウル、もっとずれると空振り
 * ・いちばん飛ぶタイミングは、コースで変わる（bestTiming）。内角は早め、外角はおそめ
 * ・球の少し下をたたくと上がり、上をたたくとゴロになる
 * ・打球の速さは、ほんものの野球と同じ式（solidSpeed）。同じ当たりなら、速い球ほど遠くへ飛ぶ
 */
import type { BatSpec } from "./bats";
import { BALL_TOUCH, BAT_SPEED, BAT_TILT, BEST_DY, BOUNCE, COURSE_SHIFT, EVEN_SPEED, FAIR_WINDOW, GRIP_REACH, JUST_RATIO, PLATE_RATE, TIP_REACH, TOUCH_RATIO, ZONE } from "./config";
import type { SwingSpec } from "./swings";
import type { AimMode, Contact, Hand, Pitch } from "./types";

export type SwingInput = {
  pitch: Pitch;
  /** 当たる瞬間のずれ（秒。プラスはおそい） */
  err: number;
  mode: AimMode;
  /** バットのしんを通す場所（m）。「かんたん」のときは使わない */
  aim: { x: number; y: number };
  hand: Hand;
  bat: BatSpec;
  swing: SwingSpec;
  /** 打席ごとの、タイミングの広さ */
  window: number;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** この打席・このバット・この振りかたで、ファウルラインに飛ぶずれ（秒） */
export const fairWindow = (window: number, bat: BatSpec, swing: SwingSpec): number => FAIR_WINDOW * window * bat.timing * swing.timing;

/** このバット・この振りかたで、球に当たる上下のずれ（m） */
export const reachY = (bat: BatSpec, swing: SwingSpec): number => bat.thick * swing.thick + BALL_TOUCH;

/** この球を、いちばん強く打てるタイミング（fairWindow の何倍か。マイナスは早い）。内角ほど早く、外角ほどおそい */
export const bestTiming = (pitch: Pitch, hand: Hand): number => clamp(pitch.x / ZONE.x, -1, 1) * (hand === "right" ? 1 : -1) * COURSE_SHIFT;

/** しんで打ったときの、打球の速さ（km/h）。球が速いほど、はねかえりも速い（BOUNCE の式） */
export const solidSpeed = (speed: number): number => BOUNCE * PLATE_RATE * speed + (1 + BOUNCE) * BAT_SPEED;

/**
 * このバットのしんで打ったときの、打球の速さ（km/h）。はねかえり（bounce）のいいバットは、そのぶん重くて、振るのがおそい
 * （バットの速さを、EVEN_SPEED の球でほかのバットとそろうように決めると、solidSpeed の式はこの形になる）。
 * だから、はねかえりのいいバットは速い球に、かるくて速く振れるバットはおそい球に強い
 */
export const batSpeed = (speed: number, bat: BatSpec): number => (solidSpeed(speed) + (bat.bounce - BOUNCE) * PLATE_RATE * (speed - EVEN_SPEED)) * bat.power;

/** 球が、バットのしんからどれだけ先（dx）・バットの軸からどれだけ上（dy）を通るか（m） */
export function gapOf(pitch: Pitch, aim: { x: number; y: number }, hand: Hand): { dx: number; dy: number } {
  const dx = (pitch.x - aim.x) * (hand === "right" ? 1 : -1);
  return { dx, dy: pitch.y - (aim.y - BAT_TILT * dx) };
}

/** 空振りなら null */
export function meet(s: SwingInput): Contact | null {
  const n = s.err / fairWindow(s.window, s.bat, s.swing);
  if (Math.abs(n) > TOUCH_RATIO) return null;
  const side = s.hand === "right" ? 1 : -1;
  const off = n - bestTiming(s.pitch, s.hand);
  const wide = s.bat.meet * s.swing.meet;

  let dx = 0;
  let dy = BEST_DY - 0.005;
  if (s.mode === "self") {
    ({ dx, dy } = gapOf(s.pitch, s.aim, s.hand));
    if (Math.abs(dy) > reachY(s.bat, s.swing) || dx > TIP_REACH || dx < -GRIP_REACH) return null;
  } else {
    // 「かんたん」でも、高い球は上がりやすく、低い球はころがりやすい
    dy += (s.pitch.y - 0.77) * 0.125;
  }
  // バットは、下からすくい上げるように回る。早いほど上がり、おそいほど低くなる
  const rise = -n * (s.mode === "self" ? 6 : 12);

  const la = clamp(26.92 + 480 * (dy - BEST_DY) + rise + s.swing.lift + s.bat.lift, -38, 78);
  // すこしのずれでも、左右にはしっかり散る
  const spray = side * Math.sign(n) * Math.abs(n) ** 0.82 * 45 + clamp(dx * side * 26, -6, 6);

  // コースに合ったタイミングの近くなら、左右どちらへ飛んでも、力はあまり落ちない
  const qt = Math.max(0, 1 - 0.5 * Math.abs(off) ** 2.5);
  // 先っぽや根もとに当たると、つまって飛ばない。しんの広いバットほど、がまんがきく
  const qx = 1 - 0.55 * (dx / ((dx > 0 ? TIP_REACH : GRIP_REACH) * wide)) ** 2;
  const [mid, deep] = s.mode === "self" ? [BEST_DY - 0.012, 0.0855] : [BEST_DY - 0.02, 0.14];
  const qy = 1 - 0.5 * ((dy - mid) / (deep * wide)) ** 2;
  const quality = clamp(qt * qx * qy, 0.12, 1);
  // しんの、まんまんなかで打つと、ぐんと伸びる
  // 「かんたん」は、いつもいい高さで打てるので、まんなかを外したときの力を、すこし下げる
  const [base, extra] = s.mode === "self" ? [1, 0.12] : [0.95, 0.18];
  const sweet = extra * Math.exp(-((off / 0.12) ** 2) - ((dy - BEST_DY) / 0.03) ** 2 - (dx / 0.09) ** 2);
  const ev = batSpeed(s.pitch.speed, s.bat) * base * s.swing.power * quality * (1 + sweet);

  // 下をたたくほどバックスピン。流した球・引っぱった球は、ファウルのほうへ切れていく
  const spin = clamp(900 + la * 62, -2200, 4200);
  const turn = clamp(spray / 45, -1.5, 1.5) * 900;

  const just = Math.abs(off) <= JUST_RATIO && Math.abs(dy - BEST_DY) <= (s.mode === "self" ? 0.026 * wide : 0.03) && Math.abs(dx) <= 0.12 * wide;
  return { launch: { ev, la, spray, spin, side: turn }, quality, just, dy, dx };
}
