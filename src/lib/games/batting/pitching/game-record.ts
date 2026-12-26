/**
 * CPU との試合の記録（わんこバッティングセンターの記録の中に、いっしょに保存する）
 * =============================================================
 * 相手ごとの勝ち・負け・引き分けと、いちばんいい勝ちかた、スタンプ、つづけて勝っている数。
 */
import type { Turn } from "./match";
import { type Game, score } from "./game";
import { TEAMS, type TeamId } from "./teams";

export type Versus = { win: number; lose: number; draw: number; /** いちばん差をつけた試合 */ us: number; foe: number };
export type GameSave = {
  teams: Partial<Record<TeamId, Versus>>;
  stamps: string[];
  /** つづけて勝っている数・いちばん長かった数 */
  row: number;
  longest: number;
  innings: 1 | 3;
  seen: boolean;
};
export const emptyGames = (): GameSave => ({ teams: {}, stamps: [], row: 0, longest: 0, innings: 3, seen: false });

export type GameStamp = { id: string; group: "win" | "feat"; name: string; lead: string };
export const GAME_STAMPS: readonly GameStamp[] = [
  { id: "g-first", group: "feat", name: "はじめての勝利", lead: "試合に、はじめて勝つ" },
  { id: "g-come", group: "feat", name: "逆転勝ち", lead: "負けているところから、ひっくり返して勝つ" },
  { id: "g-walk", group: "feat", name: "サヨナラ勝ち", lead: "さいごの回の裏に、勝ちこしの点を取る" },
  { id: "g-shut", group: "feat", name: "完封勝ち", lead: "3回の試合で、1点もやらずに勝つ" },
  { id: "g-close", group: "feat", name: "にげきり", lead: "1点のリードを、さいごの回の表で守りきる" },
  { id: "g-extra", group: "feat", name: "延長戦", lead: "延長になった試合に勝つ" },
  { id: "g-mercy", group: "feat", name: "コールド勝ち", lead: "10点の差をつけて勝つ" },
  { id: "g-grand", group: "feat", name: "満塁ホームラン", lead: "試合で、満塁ホームランを打つ" },
  { id: "g-hr3", group: "feat", name: "花火大会", lead: "1試合で、ホームランを3本" },
  { id: "g-two", group: "feat", name: "二刀流", lead: "1試合で、三振を3つ取って、ホームランも打つ" },
  { id: "g-big", group: "feat", name: "ビッグイニング", lead: "1つの回に、4点取る" },
  { id: "g-row3", group: "feat", name: "3連勝", lead: "3試合つづけて勝つ" },
  { id: "g-all", group: "feat", name: "天下統一", lead: "5つのチームぜんぶに勝つ" },
  ...TEAMS.map((t) => ({ id: `gw-${t.id}`, group: "win" as const, name: `${t.short}に勝利`, lead: `${t.name}に勝つ` })),
];
export const gameStampOf = (id: string): GameStamp | undefined => GAME_STAMPS.find((s) => s.id === id);

/* ---------- 試合のあいだの、おぼえ書き ---------- */

export type AtBat = { half: "top" | "bottom"; inning: number; name: string; what: string; good: boolean; scored: number };
export type GameDiary = { /** 負けていたことがあるか */ behind: boolean; grand: boolean; homers: number; ks: number; /** 打ったヒット */ hits: number; far: number; big: boolean; book: AtBat[] };
export const newGameDiary = (): GameDiary => ({ behind: false, grand: false, homers: 0, ks: 0, hits: 0, far: 0, big: false, book: [] });

const WHAT = { strikeout: "空振り三振", looking: "見のがし三振", walk: "フォアボール" } as const;

/** g は、この球のまえの試合、next は、あとの試合 */
export function noteGame(d: GameDiary, g: Game, turn: Turn, next: Game): GameDiary {
  const n = { ...d, book: [...d.book] };
  const ours = g.half === "bottom";
  const { us, foe } = score(next);
  if (foe > us) n.behind = true;
  if (ours && turn.finish === "hit") n.hits += 1;
  if (ours && turn.play?.hit === 4) {
    n.homers += 1;
    n.far = Math.max(n.far, turn.flight?.carry ?? 0);
    if (turn.before.bases.every(Boolean)) n.grand = true;
  }
  if (!ours && (turn.finish === "strikeout" || turn.finish === "looking")) n.ks += 1;
  if (ours && (next.bottom.line[g.inning - 1] ?? 0) >= 4) n.big = true;
  if (turn.finish) {
    const safe = turn.finish === "hit" || turn.finish === "walk";
    n.book.push({ half: g.half, inning: g.inning, name: turn.batter.name, what: turn.finish === "hit" || turn.finish === "out" ? turn.play!.name : WHAT[turn.finish], good: ours ? safe || turn.scored > 0 : !safe, scored: turn.scored });
  }
  return n;
}

/* ---------- 1試合の記録 ---------- */

export type GameReport = { save: GameSave; newStamps: GameStamp[]; firstWin: boolean };

export function recordGameEnd(save: GameSave, g: Game, d: GameDiary): GameReport {
  const { us, foe } = score(g);
  const won = g.end?.winner === "us";
  const old = save.teams[g.foe] ?? { win: 0, lose: 0, draw: 0, us: 0, foe: 0 };
  const best = won && (old.win === 0 || us - foe > old.us - old.foe);
  const next: GameSave = {
    ...save,
    teams: { ...save.teams, [g.foe]: { win: old.win + (won ? 1 : 0), lose: old.lose + (g.end?.winner === "foe" ? 1 : 0), draw: old.draw + (g.end?.winner === "draw" ? 1 : 0), us: best ? us : old.us, foe: best ? foe : old.foe } },
    row: won ? save.row + 1 : g.end?.winner === "draw" ? save.row : 0,
  };
  next.longest = Math.max(save.longest, next.row);
  const got = new Set(save.stamps);
  const add = (id: string, ok: boolean) => ok && got.add(id);
  add("g-first", won);
  add("g-come", won && d.behind);
  add("g-walk", won && g.end?.how === "walkoff");
  add("g-shut", won && foe === 0 && g.innings === 3);
  add("g-close", won && g.half === "top" && us - foe === 1);
  add("g-extra", won && g.inning > g.innings);
  add("g-mercy", won && us - foe >= 10);
  add("g-grand", d.grand);
  add("g-hr3", d.homers >= 3);
  add("g-two", d.ks >= 3 && d.homers >= 1);
  add("g-big", d.big);
  add("g-row3", next.row >= 3);
  add("g-all", TEAMS.every((t) => (next.teams[t.id]?.win ?? 0) > 0));
  add(`gw-${g.foe}`, won);
  next.stamps = GAME_STAMPS.map((s) => s.id).filter((id) => got.has(id));
  return { save: next, newStamps: GAME_STAMPS.filter((s) => got.has(s.id) && !save.stamps.includes(s.id)), firstWin: won && old.win === 0 };
}

/* ---------- 読みこみ ---------- */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown, max: number): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : 0);

export function parseGames(raw: unknown): GameSave {
  const save = emptyGames();
  if (!isObject(raw)) return save;
  if (isObject(raw.teams)) for (const t of TEAMS) {
    const r = raw.teams[t.id];
    if (!isObject(r)) continue;
    const v = { win: count(r.win, 1e6), lose: count(r.lose, 1e6), draw: count(r.draw, 1e6), us: count(r.us, 999), foe: count(r.foe, 999) };
    if (v.win + v.lose + v.draw > 0) save.teams[t.id] = v;
  }
  if (Array.isArray(raw.stamps)) save.stamps = GAME_STAMPS.map((s) => s.id).filter((id) => (raw.stamps as unknown[]).includes(id));
  save.row = count(raw.row, 1e6);
  save.longest = Math.max(save.row, count(raw.longest, 1e6));
  if (raw.innings === 1) save.innings = 1;
  save.seen = raw.seen === true;
  return save;
}
