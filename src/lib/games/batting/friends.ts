/**
 * フレンドとくらべるベスト
 * =============================================================
 * ・板（board）は、6つの打席・ホームランダービー・きょうの20球（送るときは、その日の日付）
 * ・端末の記録（SaveData）から、送るベストを作る。送りそびれても、つぎに開いたときに、また送るのでなくならない
 * ・決まり（板の名前・点の上限）は、データベースの batting_scores と同じにする
 */
import { CAGES, cageOf, type CageId } from "./cages";
import { derbyMedal, medalOf, shownMedal, type GameMode, type Medal, type SaveData } from "./progress";

export type BoardId = CageId | "derby" | "daily";
export const BOARDS: readonly BoardId[] = [...CAGES.map((c) => c.id), "derby", "daily"];

/** これより大きい点は、受けとらない（20球ぜんぶ、特大ホームランで的にも当たりつづけても、とどかない点） */
export const MAX_POINTS = 1000000;
export const MAX_DERBY = 2000;

export const boardOf = (mode: GameMode, cage: CageId): BoardId => (mode === "cage" ? cage : mode);
export const boardName = (id: BoardId): string => (id === "derby" ? "ホームランダービー" : id === "daily" ? "きょうの20球" : cageOf(id).name);
/** ボタンに出す、みじかい名前 */
export const boardLabel = (id: BoardId): string => (id === "derby" ? "ダービー" : id === "daily" ? "きょう" : cageOf(id).label);
export const boardUnit = (id: BoardId): string => (id === "derby" ? "本" : "点");
export const boardMedal = (id: BoardId, score: number): Medal => (id === "daily" ? 0 : id === "derby" ? derbyMedal(score) : medalOf(id, score));

export type BoardScore = { score: number; homers: number; far: number };
/** 送るもの。daily は日付にする */
export type SentScore = BoardScore & { board: string };

const DAY = /^20\d\d-\d\d-\d\d$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

/** データベースが受けとる形か。だめなら null */
export function parseSent(raw: unknown): SentScore | null {
  if (!isObject(raw) || typeof raw.board !== "string") return null;
  const derby = raw.board === "derby";
  if (!derby && !DAY.test(raw.board) && !CAGES.some((c) => c.id === raw.board)) return null;
  const score = whole(raw.score, derby ? MAX_DERBY : MAX_POINTS);
  const homers = whole(raw.homers, derby ? MAX_DERBY : 20);
  const far = typeof raw.far === "number" && raw.far >= 0 && raw.far <= 250 ? Math.round(raw.far * 10) / 10 : null;
  if (!score || homers === null || far === null || (!derby && score % 10 !== 0)) return null;
  return { board: raw.board, score, homers, far };
}

/** 端末の記録から、送るベストをぜんぶ */
export function scoresToSend(save: SaveData, today: string): SentScore[] {
  const list: unknown[] = CAGES.map((c) => ({ board: c.id, ...save.cages[c.id] }));
  if (save.derby) list.push({ board: "derby", score: save.derby.homers, homers: save.derby.homers, far: save.derby.far });
  if (save.daily[today]) list.push({ board: today, score: save.daily[today], homers: 0, far: 0 });
  return list.map(parseSent).filter((s) => s !== null);
}

export type FriendRow = { id: string; name: string; avatar: string | null; me: boolean; scores: Partial<Record<BoardId, BoardScore>> };
/** medals は、自分がもう取ったメダル（点の決まりが変わって、いまの点ではとどかなくても、消えない） */
export type FriendBook = { day: string; people: FriendRow[]; medals?: Partial<Record<BoardId, Medal>> };

/** データベースの1行ぶんの点（きょうの20球は日付で入っている）を、板ごとに */
export function parseScores(raw: unknown, day: string): FriendRow["scores"] {
  const out: FriendRow["scores"] = {};
  if (!isObject(raw)) return out;
  for (const id of BOARDS) {
    const key = id === "daily" ? day : id;
    const s = parseSent({ ...(isObject(raw[key]) ? raw[key] : {}), board: key });
    if (s) out[id] = { score: s.score, homers: s.homers, far: s.far };
  }
  return out;
}

export function parseBook(raw: unknown): FriendBook | null {
  if (!isObject(raw) || typeof raw.day !== "string" || !Array.isArray(raw.people)) return null;
  const people: FriendRow[] = [];
  for (const p of raw.people as unknown[]) {
    if (!isObject(p) || typeof p.id !== "string" || typeof p.name !== "string" || !isObject(p.scores)) continue;
    const { daily, ...rest } = p.scores;
    people.push({ id: p.id, name: p.name, avatar: typeof p.avatar === "string" ? p.avatar : null, me: p.me === true, scores: parseScores({ ...rest, [raw.day]: daily }, raw.day) });
  }
  return { day: raw.day, people };
}

/** 端末のベストのほうがよければ、そちらを使う（送っているとちゅうや、つながらないときも、自分の点が古く見えない） */
export function withMine(book: FriendBook, save: SaveData): FriendBook {
  const mine = scoresToSend(save, book.day);
  return {
    ...book,
    medals: Object.fromEntries(BOARDS.map((id) => [id, id === "daily" ? 0 : shownMedal(save, id)])),
    people: book.people.map((p) => {
      if (!p.me) return p;
      const scores = { ...p.scores };
      for (const { board, ...s } of mine) {
        const id = (board === book.day ? "daily" : board) as BoardId;
        const old = scores[id];
        scores[id] = { score: Math.max(s.score, old?.score ?? 0), homers: Math.max(s.homers, old?.homers ?? 0), far: Math.max(s.far, old?.far ?? 0) };
      }
      return { ...p, scores };
    }),
  };
}

export type Ranked = BoardScore & { rank: number; medal: Medal; id: string; name: string; avatar: string | null; me: boolean };

/** 板の順位。同じ点は同じ順位（自分を先に出す） */
export function rankOf(book: FriendBook, board: BoardId): Ranked[] {
  const list = book.people.flatMap((p) => (p.scores[board] ? [{ id: p.id, name: p.name, avatar: p.avatar, me: p.me, ...p.scores[board] }] : []));
  list.sort((a, b) => b.score - a.score || Number(b.me) - Number(a.me) || (a.id < b.id ? -1 : 1));
  return list.map((r) => ({ ...r, rank: 1 + list.filter((o) => o.score > r.score).length, medal: Math.max(boardMedal(board, r.score), r.me ? (book.medals?.[board] ?? 0) : 0) as Medal }));
}

/** 自分と、すぐ上の人 */
export function standing(list: readonly Ranked[]): { me: Ranked | null; above: Ranked | null; friends: number } {
  const me = list.find((r) => r.me) ?? null;
  const above = me ? (list.filter((r) => r.score > me.score).at(-1) ?? null) : (list.at(-1) ?? null);
  return { me, above, friends: list.filter((r) => !r.me).length };
}

/** いまの点 now が自己ベストになったことで、ぬいたフレンド（点の高い順）。ほかの端末でもっと高い点を出していたら、だれもぬいていない */
export function passedBy(list: readonly Ranked[], before: number | null, now: number): Ranked[] {
  const me = list.find((r) => r.me);
  return me && me.score === now && now > (before ?? 0) ? list.filter((r) => !r.me && r.score < now && r.score >= (before ?? 0)) : [];
}
