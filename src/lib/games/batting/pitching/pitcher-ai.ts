/**
 * CPU のピッチャーの考えかた（配球）
 * =============================================================
 * 1球ごとに「何を・どこへ・どのくらい正確に」投げるかを決める。投げたあとは、人が投げるときとまったく同じ計算
 * （throwing.ts の throwBall）にかける。まよいは、試合の種（seed）と何球めかだけで決まる乱数から出すので、
 * 同じ試合・同じ打ちかたなら、いつも同じ配球になる。
 */
import { createRng, hashText } from "../cages";
import type { PitchKind } from "../types";
import { type Pace, paceOf } from "./batter-ai";
import type { Match, ThrowInput, Turn } from "./match";
import type { Ace } from "./teams";
import { FRAME, TOO_LATE } from "./throwing";

/** つぎの1球。tell は、つぎの球の速さが顔に出ているとき */
export type Sign = ThrowInput & { tell: Pace | null };

const bell = (r: () => number) => (r() + r() + r() - 1.5) * 2;

/** 打者が、どちらにずれているか（プラスは、速い球に振りおくれている・おそい球に待ちきれない → その球がきく） */
function weak(turns: readonly Turn[], pace: Pace): number {
  const seen = turns.slice(-10).filter((t) => t.reaction.swing && paceOf(t.pitch.kind) === pace);
  if (!seen.length) return 0;
  const err = seen.reduce((n, t) => n + t.reaction.swing!.err, 0) / seen.length;
  return Math.max(-1, Math.min(1, (pace === "fast" ? err : -err) / 0.05));
}

/** m は、いま打っているほうの試合の状況。turns は、この試合でここまでに投げた球（新しいものが後ろ） */
export function callPitch(ace: Ace, m: Match, turns: readonly Turn[]): Sign {
  const r = createRng(hashText(`${m.seed}:${m.tally.pitches}:ace`));
  const two = m.strikes === 2 && m.balls < 3;
  const behind = m.balls === 3 || m.balls - m.strikes >= 2;
  const last = m.past[m.past.length - 1];
  const chasing = two && r() < ace.chase;

  /* ---- 何を投げるか ---- */
  const weights = ace.kinds.map(([kind, many]) => {
    let w: number = many;
    if (behind) w *= kind === "straight" ? 2.4 : kind === "fork" || kind === "change" ? 0.35 : 0.8;
    if (chasing) w *= kind === "straight" ? 0.45 : 1.8;
    // 読む力：うまく打たれた球はへらし、打者が合っていない速さの球をふやす。同じ球はつづけない
    if (last?.now && last.kind === kind) w *= 1 - 0.55 * ace.read;
    w *= 1 + ace.read * 0.9 * weak(turns, paceOf(kind));
    const hit = turns.slice(-14).filter((t) => t.finish === "hit" && t.pitch.kind === kind).length;
    return Math.max(0.05, w * (1 - 0.4 * ace.read) ** hit);
  });
  let left = r() * weights.reduce((a, b) => a + b, 0);
  let kind: PitchKind = ace.kinds[0]![0];
  for (let i = 0; i < weights.length; i += 1) {
    if ((left -= weights[i]!) < 0) {
      kind = ace.kinds[i]![0];
      break;
    }
  }

  /* ---- どこへ投げるか ---- */
  const arm = ace.hand === "right" ? 1 : -1;
  let side = r() < 0.5 ? -1 : 1;
  let x: number;
  let y: number;
  if (chasing) {
    // ストライクからにげていく球で、つる
    if (kind === "fork") [x, y] = [side * 0.1, 0.32];
    else if (kind === "curve" || kind === "change") [x, y] = [arm * (kind === "curve" ? 0.16 : -0.12), 0.34];
    else if (kind === "slider") [x, y] = [arm * 0.37, 0.52];
    else if (kind === "shoot") [x, y] = [-arm * 0.36, 0.55];
    else [x, y] = [side * 0.12, 1.2];
  } else {
    // 曲がる球は、曲がっていくほうのコースへ
    if (kind === "slider" || kind === "curve") side = r() < 0.7 ? arm : -arm;
    if (kind === "shoot") side = r() < 0.7 ? -arm : arm;
    const edge = ace.edge * (behind ? 0.45 : 1);
    x = side * (0.05 + 0.2 * edge) * (0.75 + 0.35 * r());
    const low = kind === "straight" ? r() < 0.55 : r() < 0.8;
    y = 0.77 + (low ? -1 : 1) * (0.05 + 0.24 * edge) * (0.75 + 0.35 * r());
    // ときどき、わくの外へ（見おくれば、フォアボールのチャンス）。3ボールからは、へらす
    const [often, far] = ace.stray;
    if (r() < often * (m.balls === 3 ? 0.55 : 1)) {
      const out = far * (0.7 + 0.6 * r());
      if (r() < 0.5) x = (x < 0 ? -1 : 1) * (FRAME.x + out);
      else y = low ? FRAME.low - out : FRAME.high + out;
    }
  }
  const err = bell(r) * ace.sigma;
  return { kind, aim: { x, y }, err: Math.abs(err) > TOO_LATE ? null : err, tell: r() < ace.honest ? paceOf(kind) : null };
}
