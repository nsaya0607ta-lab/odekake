/**
 * 指をはなすときの、いらない動きを消す
 * =============================================================
 * 打つには指をはなす。そのとき、ふれている面がすこしずれたり、指をはらうように上げたりすると、
 * その動きまで「すべらせた」ことになって、ねらいがずれてしまう。はなす直前の動きを見て、動くまえのねらいにもどす。
 */

/** ある時刻の、指の場所（px）と、そのときのねらい */
export type FingerStep = { at: number; x: number; y: number; aimX: number; aimY: number };

/** ずれ：止まっていた指（still ms のあいだに 2px より動いていない）が、はなす前の time ms に、slip px までだけ動いた */
export const LIFT = { time: 40, still: 70, slip: 6 };
/**
 * はらい：はなした瞬間に、speed px/秒 より速い。その速さの calm 倍よりおそかったところまでもどり、それが within ms のうちなら、はらったと見なす。
 * しるしを追って動かしている（ずっと同じくらいの速さ）・ねらいを合わせて止めた（おわりはゆっくり）は、そのまま
 */
export const FLICK = { speed: 200, calm: 0.4, within: 90 };
/** おぼえておく長さ（ms） */
export const KEEP = 180;

const far = (a: FingerStep, b: FingerStep) => Math.hypot(a.x - b.x, a.y - b.y);

/** i ばんめの動きの速さ（px/秒）。span ms くらいをならす */
function speedAt(steps: readonly FingerStep[], i: number, span: number): number {
  let j = i - 1;
  while (j > 0 && steps[i]!.at - steps[j]!.at < span) j -= 1;
  return (far(steps[i]!, steps[j]!) / Math.max(1, steps[i]!.at - steps[j]!.at)) * 1000;
}

/** 指をはなしたとき、もどすねらい。もどさなくていいなら null。steps は古い順で、さいごがいまの指 */
export function aimBeforeLift(steps: readonly FingerStep[], stamp: number): { x: number; y: number } | null {
  const last = steps[steps.length - 1];
  if (!last || steps.length < 2 || last.at <= stamp - LIFT.time) return null;
  const aim = (s: FingerStep) => ({ x: s.aimX, y: s.aimY });

  const speed = speedAt(steps, steps.length - 1, 15);
  if (speed > FLICK.speed) {
    let i = steps.length - 1;
    while (i > 0 && speedAt(steps, i, 7) >= speed * FLICK.calm) i -= 1;
    // ふれてからずっと同じいきおい（すべらせて、そのまま打つ）なら、もどさない
    if (i === 0 || stamp - steps[i]!.at > FLICK.within) return null;
    // 止まっていた指が動きだしたところなら、その1つまえ
    return aim(steps[i]!.at - steps[i - 1]!.at > 30 ? steps[i - 1]! : steps[i]!);
  }

  const back = (ms: number) => steps.findLast((s) => s.at <= stamp - ms) ?? steps[0]!;
  const before = back(LIFT.time);
  return far(before, back(LIFT.time + LIFT.still)) <= 2 && far(last, before) <= LIFT.slip ? aim(before) : null;
}
