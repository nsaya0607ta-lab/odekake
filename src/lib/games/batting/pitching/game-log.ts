/**
 * 試合の、したことの記録（投げた球と、振ったバットだけ）
 * =============================================================
 * くじ引きがないので、はじめの設定と、した順番だけをとっておけば、いつでも同じ試合をやりなおせる。
 * 「つづきから」と、テスト（同じ記録なら同じ試合）に使う。1球は {kind, aim, err}、1振りは {err, aim, swing}（見のがしは null）。
 */
import { batOf } from "../bats";
import { SWINGS } from "../swings";
import type { AimMode, BatId, Hand } from "../types";
import type { Swing } from "./batter-ai";
import { advance, aceOf, type Game, newGame, nowOf, type Setup } from "./game";
import { type GameDiary, newGameDiary, noteGame } from "./game-record";
import { swung } from "./hands";
import { batterOf, throwPitch, type ThrowInput, type Turn } from "./match";
import { callPitch } from "./pitcher-ai";
import { TEAMS } from "./teams";
import { FORMS, THROWS } from "./throwing";

/** 物理や配球の決まりを変えたら、1つふやす（前の記録では、同じ試合にならないため） */
export const LOG_VERSION = 2;

/** 打つほうの、試合のあいだ変わらないもの */
export type Bats = { mode: AimMode; hand: Hand; bat: BatId };
export type GameLog = { v: number; setup: Setup; bats: Bats; /** 表は投げた球、裏は1振り（見のがしは null） */ moves: (ThrowInput | Swing | null)[] };

/** 1球進める。表では投げた球、裏では振ったバット（見のがしは null） */
export function play(g: Game, move: ThrowInput | Swing | null, bats: Bats, seen: readonly Turn[]): { game: Game; turn: Turn } {
  const m = nowOf(g);
  const { match, turn } =
    g.half === "top"
      ? throwPitch(m, move as ThrowInput)
      : throwPitch(m, callPitch(aceOf(g), m, seen), (p) => swung(p, move as Swing | null, batterOf(m), { hand: bats.hand, mode: bats.mode, bat: batOf(bats.bat) }));
  return { game: advance(g, match, turn), turn };
}

export type Played = { game: Game; diary: GameDiary; /** 投げた球・打った球 */ top: Turn[]; bottom: Turn[] };

/** 記録のとおりに、はじめからやりなおす。つじつまの合わない記録なら null */
export function replay(log: GameLog): Played | null {
  const p: Played = { game: newGame(log.setup), diary: newGameDiary(), top: [], bottom: [] };
  for (const move of log.moves) {
    if (p.game.end || (p.game.half === "top") !== (move !== null && "kind" in move)) return null;
    const { game, turn } = play(p.game, move, log.bats, p.bottom);
    p.diary = noteGame(p.diary, p.game, turn, game);
    p[p.game.half].push(turn);
    p.game = game;
  }
  return p;
}

/* ---------- 読みこみ ---------- */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;
const spot = (v: unknown): { x: number; y: number } | null => (isObject(v) && num(v.x, 3) && num(v.y, 3) ? { x: v.x, y: v.y } : null);

/** こわれていたり、前の決まりのものだったりしたら null */
export function parseLog(text: string | null): GameLog | null {
  if (!text) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (!isObject(raw) || raw.v !== LOG_VERSION || !isObject(raw.setup) || !isObject(raw.bats) || !Array.isArray(raw.moves)) return null;
    const { setup: s, bats: b } = raw;
    const foe = TEAMS.find((t) => t.id === s.foe)?.id;
    const form = FORMS.find((f) => f.id === s.form)?.id;
    const hand = (v: unknown): v is Hand => v === "right" || v === "left";
    if (!foe || !form || !num(s.seed, 2 ** 32) || (s.innings !== 1 && s.innings !== 3) || !hand(s.hand) || !hand(b.hand) || !Array.isArray(s.kinds)) return null;
    const kinds = THROWS.map((t) => t.id).filter((k) => (s.kinds as unknown[]).includes(k));
    if (!kinds.length || (b.mode !== "self" && b.mode !== "auto") || typeof b.bat !== "string") return null;
    const moves: GameLog["moves"] = [];
    for (const m of raw.moves.slice(0, 2000)) {
      if (m === null) {
        moves.push(null);
        continue;
      }
      const aim = isObject(m) ? spot(m.aim) : null;
      if (!isObject(m) || !aim) return null;
      const swing = SWINGS.find((w) => w.id === m.swing);
      const kind = kinds.find((k) => k === m.kind);
      if (swing && num(m.err, 9)) moves.push({ err: m.err, aim, swing: swing.id });
      else if (kind && (m.err === null || num(m.err, 9))) moves.push({ kind, aim, err: m.err });
      else return null;
    }
    return { v: LOG_VERSION, setup: { foe, form, seed: s.seed, innings: s.innings, hand: s.hand, kinds }, bats: { mode: b.mode, hand: b.hand, bat: batOf(b.bat as BatId).id }, moves };
  } catch {
    return null;
  }
}
