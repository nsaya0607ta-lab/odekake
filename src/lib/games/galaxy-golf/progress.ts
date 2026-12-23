/**
 * 記録（この端末の localStorage に、利用者ごとに保存する）
 * =============================================================
 * ベストは「打ち方」ごと覚える。読むときに物理で計算しなおせるので、こわれた記録はそのまま捨てられる。
 */
import { CHAPTERS, STAGES_PER_CHAPTER, type ChapterId } from "./chapters";
import { decodeShots, encodeShots } from "./code";
import { STAGES } from "./stages";
import type { Shot } from "./types";

export type BestRecord = { score: number; shots: Shot[] };

export type BallId = "tennis" | "bidama" | "kendama" | "fusen" | "yoyo" | "hotaru" | "hanabi" | "tsuki";

export type BallSkin = { id: BallId; name: string; lead: string; need: number; trail: [string, string] };

/** 花丸の数で増えていくボール（強さは同じ。見た目と、しっぽの色だけがちがう） */
export const BALLS: BallSkin[] = [
  { id: "tennis", name: "テニスボール", lead: "フレブルのお気に入り", need: 0, trail: ["#eaff8f", "#8fd16a"] },
  { id: "bidama", name: "ビー玉", lead: "ラムネのびんから出てきた", need: 6, trail: ["#c9f4ff", "#58b7e8"] },
  { id: "kendama", name: "けん玉の玉", lead: "赤くて、つやつや", need: 14, trail: ["#ffc2b0", "#e2523d"] },
  { id: "fusen", name: "紙ふうせん", lead: "ぽんぽん、かるい音がしそう", need: 24, trail: ["#ffe6f0", "#ff9cc2"] },
  { id: "yoyo", name: "水ヨーヨー", lead: "お祭りの帰り道", need: 36, trail: ["#b9f3ee", "#3fb8c9"] },
  { id: "hotaru", name: "ほたる玉", lead: "夜の川べりのあかり", need: 50, trail: ["#f4ffb0", "#a8e05a"] },
  { id: "hanabi", name: "線香花火", lead: "ぱちぱち、火花が落ちる", need: 66, trail: ["#fff0b8", "#ff8a3c"] },
  { id: "tsuki", name: "お月さま", lead: "ぜんぶの銀河をてらす", need: 84, trail: ["#fffbe0", "#f2cf6b"] },
];

export type SaveData = {
  v: 1;
  best: Record<string, BestRecord>;
  /** きょうの銀河（日付 → 記録。新しい40日ぶん） */
  daily: Record<string, BestRecord & { par: number }>;
  /** 銀河番号（番号 → 記録。新しい30個） */
  numbers: Record<string, BestRecord & { par: number }>;
  ball: BallId;
  /** 説明カードを見たもの */
  seen: string[];
  /** 打った数の合計 */
  strokes: number;
};

export function emptySave(): SaveData {
  return { v: 1, best: {}, daily: {}, numbers: {}, ball: "tennis", seen: [], strokes: 0 };
}

export const saveKey = (userId: string): string => `odekake_galaxy_golf_v1:${userId}`;

type Packed = { s: number; k: string; p?: number };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function unpack(raw: unknown): (BestRecord & { par: number }) | null {
  if (!isObject(raw) || typeof raw.s !== "number" || !Number.isInteger(raw.s) || raw.s < 1 || raw.s > 999 || typeof raw.k !== "string") return null;
  const shots = raw.k === "" ? [] : decodeShots(raw.k);
  if (!shots) return null;
  return { score: raw.s, shots, par: typeof raw.p === "number" && raw.p >= 2 && raw.p <= 9 ? raw.p : 3 };
}

const pack = (r: BestRecord & { par?: number }): Packed => ({ s: r.score, k: r.shots.length <= 12 ? encodeShots(r.shots) : "", ...(r.par ? { p: r.par } : {}) });

export function parseSave(text: string | null): SaveData {
  const save = emptySave();
  if (!text) return save;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return save;
  }
  if (!isObject(raw) || raw.v !== 1) return save;
  const ids = new Set(STAGES.map((s) => s.id));
  if (isObject(raw.best)) for (const [id, r] of Object.entries(raw.best)) {
    const rec = ids.has(id) ? unpack(r) : null;
    if (rec) save.best[id] = { score: rec.score, shots: rec.shots };
  }
  if (isObject(raw.daily)) for (const [date, r] of Object.entries(raw.daily)) {
    const rec = /^20\d\d-\d\d-\d\d$/.test(date) ? unpack(r) : null;
    if (rec) save.daily[date] = rec;
  }
  if (isObject(raw.numbers)) for (const [no, r] of Object.entries(raw.numbers)) {
    const rec = /^[1-9]\d{0,5}$/.test(no) ? unpack(r) : null;
    if (rec) save.numbers[no] = rec;
  }
  if (BALLS.some((b) => b.id === raw.ball)) save.ball = raw.ball as BallId;
  if (Array.isArray(raw.seen)) save.seen = raw.seen.filter((s): s is string => typeof s === "string" && s.length < 24).slice(0, 40);
  if (typeof raw.strokes === "number" && raw.strokes >= 0) save.strokes = Math.floor(raw.strokes);
  if (BALLS.find((b) => b.id === save.ball)!.need > hanamaruTotal(save)) save.ball = "tennis";
  return save;
}

export function stringifySave(save: SaveData): string {
  const newest = (rec: SaveData["daily"], keep: number, order: (a: string, b: string) => number) =>
    Object.fromEntries(Object.keys(rec).sort(order).slice(0, keep).map((k) => [k, pack(rec[k]!)]));
  return JSON.stringify({
    v: 1,
    best: Object.fromEntries(Object.entries(save.best).map(([k, r]) => [k, pack(r)])),
    daily: newest(save.daily, 40, (a, b) => (a < b ? 1 : -1)),
    // 数字のキーは小さい順に並ぶので、番号は多すぎたら大きいほうから消える
    numbers: newest(save.numbers, 30, (a, b) => Number(a) - Number(b)),
    ball: save.ball,
    seen: save.seen,
    strokes: save.strokes,
  });
}

/** 花丸の数：クリアで1つ、パー以内で2つ、スコア1（一筆書き）で3つ */
export function hanamaruOf(score: number | undefined, par: number): 0 | 1 | 2 | 3 {
  if (score === undefined) return 0;
  return score === 1 ? 3 : score <= par ? 2 : 1;
}

export function hanamaruTotal(save: SaveData): number {
  return STAGES.reduce((sum, s) => sum + hanamaruOf(save.best[s.id]?.score, s.course.par), 0);
}

export const MAX_HANAMARU = STAGES.length * 3;
/** つぎの銀河がひらくのに必要な、前の銀河のクリア数 */
export const OPEN_NEXT_AT = 3;

export function clearedIn(save: SaveData, chapter: ChapterId): number {
  return STAGES.filter((s) => s.chapter === chapter && save.best[s.id]).length;
}

export function isChapterOpen(save: SaveData, index: number): boolean {
  if (index <= 0) return true;
  const prev = CHAPTERS[index - 1];
  return Boolean(prev) && clearedIn(save, prev!.id) >= Math.min(OPEN_NEXT_AT, STAGES_PER_CHAPTER);
}

/** つぎに遊ぶステージ：ひらいている中で、まだクリアしていない最初のもの。なければ、花丸が3つでない最初のもの */
export function nextStageId(save: SaveData): string {
  const open = STAGES.filter((s) => isChapterOpen(save, CHAPTERS.findIndex((c) => c.id === s.chapter)));
  return (open.find((s) => !save.best[s.id]) ?? open.find((s) => save.best[s.id]!.score > 1) ?? STAGES[0]!).id;
}

/** きょうまで何日つづけて「きょうの銀河」をクリアしたか（きょうがまだなら、きのうまで） */
export function dailyStreak(save: SaveData, today: string): number {
  const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) - offset * 86400000).toISOString().slice(0, 10);
  let n = 0;
  for (let i = save.daily[today] ? 0 : 1; save.daily[day(i)]; i += 1) n += 1;
  return n;
}

const better = <T extends BestRecord>(old: T | undefined, next: T): T => (!old || next.score < old.score ? next : old);

export function recordStage(save: SaveData, id: string, rec: BestRecord): SaveData {
  return { ...save, best: { ...save.best, [id]: better(save.best[id], rec) } };
}
export function recordDaily(save: SaveData, date: string, rec: BestRecord & { par: number }): SaveData {
  return { ...save, daily: { ...save.daily, [date]: better(save.daily[date], rec) } };
}
export function recordNumber(save: SaveData, no: number, rec: BestRecord & { par: number }): SaveData {
  return { ...save, numbers: { ...save.numbers, [no]: better(save.numbers[no], rec) } };
}
