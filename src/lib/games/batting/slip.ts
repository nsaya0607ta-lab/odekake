/** 当たらなかった・飛ばなかったわけを、1つだけ言う（画面のひとこと用） */
import type { BatSpec } from "./bats";
import { BEST_DY, TOUCH_RATIO } from "./config";
import { bestTiming, fairWindow, gapOf, reachY } from "./contact";
import type { SwingSpec } from "./swings";
import type { AimMode, Contact, Hand, Pitch } from "./types";

/** n はタイミングのずれ、best はこのコースでいちばん飛ぶタイミング（どちらもファウルまでの何倍か）。under・over は、バットが球の下・上を通った（level は、まんなかに近くて、上がりきらない）。tip・grip は、先っぽ・根もと */
export type Slip = { n: number; best: number; why: "early" | "late" | "under" | "over" | "level" | "tip" | "grip" | null };

type Swung = { pitch: Pitch; err: number; mode: AimMode; aim: { x: number; y: number }; hand: Hand; bat: BatSpec; swing: SwingSpec; window: number };

export function slipOf(s: Swung, c: Contact | null): Slip {
  const n = s.err / fairWindow(s.window, s.bat, s.swing);
  const best = bestTiming(s.pitch, s.hand);
  return { n, best, why: whyOf(s, n, best, c) };
}

/** いちばん大きな理由を1つだけ */
function whyOf(s: Swung, n: number, best: number, c: Contact | null): Slip["why"] {
  // 空振りするほど、またはファウルになるほど、ずれていた
  if (Math.abs(n) > TOUCH_RATIO || (c && Math.abs(n) > 1)) return n < 0 ? "early" : "late";
  // 当たったときは、このコースでいちばん飛ぶタイミングから、どれだけずれたかで言う
  const off = n - best;
  const time = off < 0 ? "early" : "late";
  if (c && Math.abs(off) > 0.75) return time;
  if (s.mode === "self") {
    const { dx, dy } = gapOf(s.pitch, s.aim, s.hand);
    if (!c) return Math.abs(dy) > reachY(s.bat, s.swing) ? (dy > 0 ? "under" : "over") : dx > 0 ? "tip" : "grip";
    if (dy > BEST_DY + 0.032) return "under";
    if (dy < BEST_DY - 0.034) return "over";
    if (dx > 0.17) return "tip";
    if (dx < -0.22) return "grip";
    if (dy < BEST_DY - 0.016) return "level";
  }
  return Math.abs(off) > 0.3 ? time : null;
}
