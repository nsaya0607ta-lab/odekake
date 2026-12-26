/**
 * CPU との試合：表は相手の攻撃（こちらが投げる）・裏はこちらの攻撃（相手のエースが投げる）
 * =============================================================
 * 片方の攻撃は、match.ts の Match そのもの。ここでは、表と裏の入れかえ・延長・試合のおわりだけを決める。
 * 画面や時計は使わない。いまの試合（Game）に1球ぶんの結果を足すと、つぎの試合が返る（もとは変えない）。
 */
import type { Hand, PitchKind } from "../types";
import { batterOf, type Match, newMatch, type Turn } from "./match";
import { type Ace, type Batter, HOME, teamOf, type TeamId } from "./teams";
import type { FormId } from "./throwing";

/** 1つの回に、これだけ点が入ったらチェンジ（長くなりすぎないように） */
export const CAP = 7;
/** 裏がおわったときに、これだけ差がついていたら、コールド */
export const GAP = 10;
/** 延長は、ここまで（それでも同じなら、引き分け） */
export const EXTRA = 2;
/** おわりは game.ts が決めるので、Match のほうでは、おわらせない */
const FOREVER = 99;

export type Half = "top" | "bottom";
export type End = { winner: "us" | "foe" | "draw"; how: "full" | "walkoff" | "mercy" };

export type Game = {
  foe: TeamId;
  seed: number;
  /** 何回までか */
  innings: number;
  inning: number;
  half: Half;
  /** 相手の攻撃（こちらが投げる） */
  top: Match;
  /** こちらの攻撃（エースが投げる） */
  bottom: Match;
  end: End | null;
};

export type Setup = { foe: TeamId; seed: number; innings: number; hand: Hand; form: FormId; kinds: readonly PitchKind[] };

export function newGame(s: Setup): Game {
  const rules = { innings: FOREVER, mercy: FOREVER, cap: CAP };
  const ace = teamOf(s.foe).ace;
  return {
    foe: s.foe, seed: s.seed, innings: s.innings, inning: 1, half: "top", end: null,
    top: newMatch(s.foe, s.seed, s.hand, s.kinds, { ...rules, form: s.form }),
    bottom: newMatch(HOME.id, s.seed + 7001, ace.hand, ace.kinds.map(([k]) => k), { ...rules, form: ace.form, arm: ace.arm }),
  };
}

export const aceOf = (g: Game): Ace => teamOf(g.foe).ace;
/** いま攻撃しているほうの状況 */
export const nowOf = (g: Game): Match => g[g.half];
export const score = (g: Game): { us: number; foe: number } => ({ us: g.bottom.runs, foe: g.top.runs });
export const isExtra = (g: Game): boolean => g.inning > g.innings;
/** つぎに打つ人 */
export const upNext = (g: Game, half: Half, after = 0): Batter => {
  const m = g[half];
  return batterOf({ ...m, order: (m.order + after) % 9 });
};

/** 延長は、ランナー2塁から（前の回の、さいごの打者） */
function tieBreak(m: Match): Match {
  const id = (m.order + 8) % 9;
  return { ...m, bases: [null, { id, legs: teamOf(m.team).lineup[id]!.stats.legs }, null] };
}

/** 1球ぶんの結果を足す。match・turn は、nowOf(g) に throwPitch したもの */
export function advance(g: Game, match: Match, turn: Turn): Game {
  const n: Game = { ...g, [g.half]: match };
  const { us, foe } = score(n);
  const last = g.inning >= g.innings;
  const over = (winner: End["winner"], how: End["how"]): Game => ({ ...n, end: { winner, how } });
  if (g.half === "bottom") {
    if (last && us > foe) return over("us", "walkoff");
    if (us - foe >= GAP) return over("us", "mercy");
  }
  if (!turn.change) return n;
  if (g.half === "top") {
    // さいごの回の裏は、勝っていたら、やらない
    if (last && us > foe) return over("us", "full");
    n.half = "bottom";
  } else {
    if (foe - us >= GAP) return over("foe", "mercy");
    if (last && us < foe) return over("foe", "full");
    if (g.inning >= g.innings + EXTRA) return over("draw", "full");
    n.half = "top";
    n.inning += 1;
  }
  if (isExtra(n)) n[n.half] = tieBreak(n[n.half]);
  return n;
}

/** スコアボードの1行。まだやっていない回は null */
export function lineOf(g: Game, half: Half): (number | null)[] {
  const m = g[half];
  const done = g.inning - 1 + (half === "top" || g.half === "bottom" ? 1 : 0);
  return Array.from({ length: Math.max(g.innings, g.inning) }, (_, i) => (i < done ? (m.line[i] ?? 0) : null));
}
/** 裏をやらずに勝ったか（スコアボードに × を出す） */
export const skipped = (g: Game): boolean => g.end !== null && g.half === "top";
