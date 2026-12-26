/** 試合の打球のしあげ：バットに当たったあと、どんな打球になるか（CPU の打者も、人の打者も、同じ計算） */
import type { BatSpec } from "../bats";
import { BEST_DY } from "../config";
import { reachY, solidSpeed } from "../contact";
import type { SwingSpec } from "../swings";
import type { Contact, Hand } from "../types";

/** バットのはし（当たる広さの何倍か）。ここから外は、ファウルチップ */
const TIP = 0.62;
export type Driver = { /** 投げた球の速さ（km/h） */ speed: number; hand: Hand; bat: BatSpec; swing: SwingSpec; /** タイミングのずれ（秒） */ err: number; /** 飛ばす力（0〜1） */ power: number };

/** r は 0〜1 の数を返すもの（はしに当たったファウルの、飛びちりかただけに使う） */
export function drive(hit: Contact, d: Driver, r: () => number): Contact {
  // バットのはしに当たった球は、うしろや横へのファウルになる
  const edge = (hit.dy - BEST_DY) / (reachY(d.bat, d.swing) - BEST_DY);
  if (Math.abs(edge) > TIP) {
    const side = (d.hand === "right" ? 1 : -1) * (d.err < 0 ? -1 : 1);
    const launch = { ev: 78 + 30 * r(), la: edge > 0 ? 38 + 30 * r() : -6, spray: side * (edge > 0 ? 100 + 65 * r() : 58 + 20 * r()), spin: 900, side: 0 };
    return { ...hit, just: false, launch };
  }
  // 試合の打球は、すこし外れた当たりでも、そこそこの速さで飛ぶ（ほんものの野球と同じくらい、ヒットになるように）。
  // もとになるのは、この球をしんで打ったときの速さ。だから、速い球ほど打球も速い
  const full = solidSpeed(d.speed);
  const ev = full * (0.55 + 0.47 * Math.min(1.06 * Math.max(1, d.bat.power), hit.launch.ev / full)) * (0.814 + 0.16 * d.power);
  return { ...hit, launch: { ...hit.launch, ev } };
}
