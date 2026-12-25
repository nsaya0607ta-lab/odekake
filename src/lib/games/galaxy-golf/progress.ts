/**
 * 記録（この端末の localStorage に、利用者ごとに保存する）
 * =============================================================
 * ベストは「打ち方」ごと覚える。こわれた記録は、読むときに捨てる。
 * 銀河をひろくしたとき（v2）に、60ステージの形が全部変わった。前の記録（v1）からは、花丸・ボール・ひらいた銀河・
 * れんぞく日数だけを引きつぎ、点は新しい銀河で取りなおす。前の記録そのものは、端末に残しておく。
 */
import { CHAPTERS, STAGES_PER_CHAPTER, type ChapterId } from "./chapters";
import { decodeShots, encodeShots } from "./code";
import { MAX_FLIGHT } from "./config";
import { pointsOf, targetOf, type Outcome } from "./points";
import { findStage, stagesOf, type Stage } from "./stages";
import type { Level, Shot } from "./types";

/** score は手数（打った数＋ヒント＋取りのこし。少ないほどいい）、air は飛行の時間。画面には points.ts で点数にして出す */
export type BestRecord = Outcome & { shots: Shot[]; /** この記録より低い点の回で取った、1打ゴールの旗 */ flag?: 1 | 2 };
/** きょうの銀河・銀河番号の記録。rate は点数にかける難しさ */
export type FreeRecord = BestRecord & { par: number; rate: number };
export type Flowers = 0 | 1 | 2 | 3;
/** 1打ゴールの旗（花丸とは別）：1打で着くと 1、その1打で金平糖もぜんぶ取る（一筆書き）と、金の旗で 2 */
export type Flag = 0 | 1 | 2;

export type BallId = "tennis" | "bidama" | "kendama" | "fusen" | "yoyo" | "hotaru" | "hanabi" | "tsuki" | "ame" | "suisho" | "mirror" | "ginga";

export type BallSkin = { id: BallId; name: string; lead: string; need: number; trail: [string, string]; /** どちらの難易度の花丸でとどくか */ level: Level };

/** 花丸の数で増えていくボール（強さは同じ。見た目と、しっぽの色だけがちがう） */
const NORMAL_BALLS: Omit<BallSkin, "level">[] = [
  { id: "tennis", name: "テニスボール", lead: "フレブルのお気に入り", need: 0, trail: ["#eaff8f", "#8fd16a"] },
  { id: "bidama", name: "ビー玉", lead: "ラムネのびんから出てきた", need: 6, trail: ["#c9f4ff", "#58b7e8"] },
  { id: "kendama", name: "けん玉の玉", lead: "赤くて、つやつや", need: 14, trail: ["#ffc2b0", "#e2523d"] },
  { id: "fusen", name: "紙ふうせん", lead: "ぽんぽん、かるい音がしそう", need: 24, trail: ["#ffe6f0", "#ff9cc2"] },
  { id: "yoyo", name: "水ヨーヨー", lead: "お祭りの帰り道", need: 36, trail: ["#b9f3ee", "#3fb8c9"] },
  { id: "hotaru", name: "ほたる玉", lead: "夜の川べりのあかり", need: 50, trail: ["#f4ffb0", "#a8e05a"] },
  { id: "hanabi", name: "線香花火", lead: "ぱちぱち、火花が落ちる", need: 66, trail: ["#fff0b8", "#ff8a3c"] },
  { id: "tsuki", name: "お月さま", lead: "ぜんぶの銀河をてらす", need: 84, trail: ["#fffbe0", "#f2cf6b"] },
];

/** 「むずかしい」の花丸でとどくボール */
const HARD_BALLS: Omit<BallSkin, "level">[] = [
  { id: "ame", name: "うずまきあめ", lead: "なめても、なくならない", need: 6, trail: ["#ffd9ea", "#ff6f9f"] },
  { id: "suisho", name: "水晶玉", lead: "のぞくと、星がひとつ", need: 22, trail: ["#f0e6ff", "#a58bff"] },
  { id: "mirror", name: "ミラーボール", lead: "銀河じゅうがダンスホール", need: 42, trail: ["#ffffff", "#6fe3ff"] },
  { id: "ginga", name: "ちいさな銀河", lead: "むずかしいを、こえてきた証", need: 66, trail: ["#ffd6f7", "#8a6bff"] },
];

export const BALLS: BallSkin[] = [...NORMAL_BALLS.map((b) => ({ ...b, level: "normal" as const })), ...HARD_BALLS.map((b) => ({ ...b, level: "hard" as const }))];

export type SaveData = {
  v: 2;
  best: Record<string, BestRecord>;
  /** 銀河がひろくなる前（v1）に取った花丸。ステージの形は変わっても、花丸・ボール・ひらいた銀河はへらさない */
  kept: Record<string, Flowers>;
  /** ひろくなる前に「きょうの銀河」をクリアした日（れんぞく日数のため） */
  days: string[];
  /** きょうの銀河（日付 → 記録。新しい40日ぶん） */
  daily: Record<string, FreeRecord>;
  /** 銀河番号（番号 → 記録。新しい30個） */
  numbers: Record<string, FreeRecord>;
  /** 「むずかしい」の、きょうの銀河と銀河番号 */
  hardDaily: Record<string, FreeRecord>;
  hardNumbers: Record<string, FreeRecord>;
  /** ロビーでえらんでいる難易度 */
  level: Level;
  ball: BallId;
  /** 説明カードを見たもの */
  seen: string[];
  /** 打った数の合計 */
  strokes: number;
};

export function emptySave(): SaveData {
  return { v: 2, best: {}, kept: {}, days: [], daily: {}, numbers: {}, hardDaily: {}, hardNumbers: {}, level: "normal", ball: "tennis", seen: [], strokes: 0 };
}

export const saveKey = (userId: string): string => `odekake_galaxy_golf_v2:${userId}`;
/** 銀河がひろくなる前の記録。読むだけで、書きかえも消しもしない */
export const oldSaveKey = (userId: string): string => `odekake_galaxy_golf_v1:${userId}`;

type Packed = { s: number; k: string; f: number; p?: number; r?: number; g?: 1 | 2; /** 旗ができる前の「一筆書きをした」しるし（読むだけ） */ a?: 1 };
const DAY = /^20\d\d-\d\d-\d\d$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function unpack(raw: unknown): FreeRecord | null {
  if (!isObject(raw) || typeof raw.s !== "number" || !Number.isInteger(raw.s) || raw.s < 1 || raw.s > 999 || typeof raw.k !== "string") return null;
  const shots = raw.k === "" ? [] : decodeShots(raw.k);
  if (!shots) return null;
  const air = typeof raw.f === "number" && Number.isInteger(raw.f) && raw.f >= 0 && raw.f <= MAX_FLIGHT * 10 + 1 ? raw.f : 0;
  return { score: raw.s, air, shots, par: typeof raw.p === "number" && raw.p >= 2 && raw.p <= 9 ? raw.p : 3, rate: typeof raw.r === "number" && raw.r >= 1 && raw.r <= 9 ? raw.r : 1, ...(raw.g === 2 || raw.a === 1 ? { flag: 2 as const } : raw.g === 1 ? { flag: 1 as const } : {}) };
}

const pack = (r: BestRecord & { par?: number; rate?: number }): Packed => ({ s: r.score, k: r.shots.length <= 12 ? encodeShots(r.shots) : "", f: r.air, ...(r.par ? { p: r.par } : {}), ...(r.rate ? { r: r.rate } : {}), ...(r.flag ? { g: r.flag } : {}) });

function readJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const raw: unknown = JSON.parse(text);
    return isObject(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** ひろくなる前の60ステージのパー（ふつう30・むずかしい30。ステージの順） */
const OLD_PARS = "222222222322222233222222322334333333333433333333333334433333";

/**
 * ひろくなる前（v1）の記録から、いまも意味のあるものだけを引きつぐ。
 * 銀河の形が変わったので、打ち方と点は引きつがない（同じ打ち方でも、もう同じようには飛ばない）。
 */
function readOld(raw: Record<string, unknown>, save: SaveData): void {
  if (isObject(raw.best)) for (const [i, stage] of [...stagesOf("normal"), ...stagesOf("hard")].entries()) {
    const r = raw.best[stage.id];
    if (!isObject(r) || typeof r.s !== "number" || !Number.isInteger(r.s) || r.s < 1 || r.s > 999) continue;
    const par = Number(OLD_PARS[i]);
    // そのころの花丸は、一筆書きで3つ、「目標」の点（飛行の点ができる前の、f がない記録では、手数がパー以下）で2つ。飛行の点は10秒ぶんまで
    const two = typeof r.f === "number" ? pointsOf({ score: r.s, air: Math.min(100, r.f) }, 1) >= targetOf(par, 1, 2) : r.s <= par;
    save.kept[stage.id] = r.s === 1 ? 3 : two ? 2 : 1;
  }
  save.days = [...new Set([raw.daily, raw.hardDaily].flatMap((list) => (isObject(list) ? Object.keys(list) : [])))].filter((d) => DAY.test(d)).sort().slice(-60);
}

/** old は、ひろくなる前の記録（oldSaveKey）。新しい記録がまだないときだけ使う */
export function parseSave(text: string | null, old: string | null = null): SaveData {
  const save = emptySave();
  const now = readJson(text);
  const isNew = now?.v === 2;
  const raw = isNew ? now : readJson(old);
  if (!raw || (!isNew && raw.v !== 1)) return save;
  if (!isNew) readOld(raw, save);
  if (isNew && isObject(raw.best)) for (const [id, r] of Object.entries(raw.best)) {
    const rec = findStage(id) ? unpack(r) : null;
    if (rec) save.best[id] = { score: rec.score, air: rec.air, shots: rec.shots, ...(rec.flag ? { flag: rec.flag } : {}) };
  }
  if (isNew && isObject(raw.kept)) for (const [id, n] of Object.entries(raw.kept)) if (findStage(id) && (n === 1 || n === 2 || n === 3)) save.kept[id] = n;
  if (isNew && Array.isArray(raw.days)) save.days = raw.days.filter((d): d is string => typeof d === "string" && DAY.test(d)).slice(-60);
  if (isNew) for (const [name, key] of [["daily", DAY], ["hardDaily", DAY], ["numbers", /^[1-9]\d{0,5}$/], ["hardNumbers", /^[1-9]\d{0,5}$/]] as const) {
    const list = raw[name];
    if (isObject(list)) for (const [id, r] of Object.entries(list)) {
      const rec = key.test(id) ? unpack(r) : null;
      if (rec) save[name][id] = rec;
    }
  }
  if (raw.level === "hard") save.level = "hard";
  if (BALLS.some((b) => b.id === raw.ball)) save.ball = raw.ball as BallId;
  if (Array.isArray(raw.seen)) save.seen = raw.seen.filter((s): s is string => typeof s === "string" && s.length < 24).slice(0, 40);
  if (typeof raw.strokes === "number" && raw.strokes >= 0) save.strokes = Math.floor(raw.strokes);
  if (!hasBall(save, BALLS.find((b) => b.id === save.ball)!)) save.ball = "tennis";
  return save;
}

export function stringifySave(save: SaveData): string {
  const newest = (rec: SaveData["daily"], keep: number, order: (a: string, b: string) => number) =>
    Object.fromEntries(Object.keys(rec).sort(order).slice(0, keep).map((k) => [k, pack(rec[k]!)]));
  const newer = (a: string, b: string) => (a < b ? 1 : -1);
  const smaller = (a: string, b: string) => Number(a) - Number(b);
  return JSON.stringify({
    v: 2,
    best: Object.fromEntries(Object.entries(save.best).map(([k, r]) => [k, pack(r)])),
    kept: save.kept,
    days: save.days,
    daily: newest(save.daily, 40, newer),
    // 数字のキーは小さい順に並ぶので、番号は多すぎたら大きいほうから消える
    numbers: newest(save.numbers, 30, smaller),
    hardDaily: newest(save.hardDaily, 40, newer),
    hardNumbers: newest(save.hardNumbers, 30, smaller),
    level: save.level,
    ball: save.ball,
    seen: save.seen,
    strokes: save.strokes,
  });
}

/** 花丸の数：クリアで1つ。あとは点だけで決まり、何打かかってもいい（一筆書きなら、かならず3つに届く） */
export function hanamaruOf(rec: Outcome | undefined, par: number): Flowers {
  if (!rec) return 0;
  const points = pointsOf(rec, 1);
  return points >= targetOf(par, 1, 3) ? 3 : points >= targetOf(par, 1, 2) ? 2 : 1;
}

export function flagOf(rec: BestRecord | undefined): Flag {
  if (!rec) return 0;
  return rec.score === 1 || rec.flag === 2 ? 2 : rec.shots.length === 1 || rec.flag === 1 ? 1 : 0;
}

/** その難易度の30ステージのうち、1打ゴールの旗がある数 */
export function flagTotal(save: SaveData, level: Level): number {
  return stagesOf(level).filter((s) => flagOf(save.best[s.id])).length;
}

/** そのステージの花丸。前の広さで取った花丸より、へることはない */
export function flowersOf(save: SaveData, stage: Stage): Flowers {
  return Math.max(save.kept[stage.id] ?? 0, hanamaruOf(save.best[stage.id], stage.course.par)) as Flowers;
}

export function hanamaruTotal(save: SaveData, level: Level): number {
  return stagesOf(level).reduce((sum, s) => sum + flowersOf(save, s), 0);
}

/** その難易度の30ステージで、ベストの点をぜんぶたしたもの */
export function pointsTotal(save: SaveData, level: Level): number {
  return stagesOf(level).reduce((sum, s) => sum + (save.best[s.id] ? pointsOf(save.best[s.id]!, s.rate) : 0), 0);
}

/** 難易度ごとの、花丸のいちばん多い数 */
export const MAX_HANAMARU = CHAPTERS.length * STAGES_PER_CHAPTER * 3;

export const hasBall = (save: SaveData, ball: BallSkin): boolean => hanamaruTotal(save, ball.level) >= ball.need;

/** つぎの銀河がひらくのに必要な、前の銀河のクリア数 */
export const OPEN_NEXT_AT = 3;

export function clearedIn(save: SaveData, chapter: ChapterId, level: Level): number {
  return stagesOf(level).filter((s) => s.chapter === chapter && (save.best[s.id] || save.kept[s.id])).length;
}

export function isChapterOpen(save: SaveData, index: number, level: Level): boolean {
  if (index <= 0) return true;
  const prev = CHAPTERS[index - 1];
  return Boolean(prev) && clearedIn(save, prev!.id, level) >= Math.min(OPEN_NEXT_AT, STAGES_PER_CHAPTER);
}

/** つぎに遊ぶステージ：ひらいている中で、まだクリアしていない最初のもの。なければ、花丸が3つでないもの、金の旗がないもの */
export function nextStageId(save: SaveData, level: Level): string {
  const open = stagesOf(level).filter((s) => isChapterOpen(save, CHAPTERS.findIndex((c) => c.id === s.chapter), level));
  return (open.find((s) => !save.best[s.id]) ?? open.find((s) => hanamaruOf(save.best[s.id], s.course.par) < 3) ?? open.find((s) => flagOf(save.best[s.id]) < 2) ?? stagesOf(level)[0]!).id;
}

/** きょうまで何日つづけて「きょうの銀河」をクリアしたか（きょうがまだなら、きのうまで）。難易度はどちらでもよい */
export function dailyStreak(save: SaveData, today: string): number {
  const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) - offset * 86400000).toISOString().slice(0, 10);
  const done = (date: string) => Boolean(save.daily[date] ?? save.hardDaily[date]) || save.days.includes(date);
  let n = 0;
  for (let i = done(today) ? 0 : 1; done(day(i)); i += 1) n += 1;
  return n;
}

/** 点の高いほうを残す。1打ゴールの旗は、点で負けても覚えておく */
function better<T extends BestRecord>(old: T | undefined, next: T): T {
  const top = !old || pointsOf(next, 1) > pointsOf(old, 1) ? next : old;
  const flag = Math.max(flagOf(old), flagOf(next)) as Flag;
  return flag > flagOf(top) ? { ...top, flag: flag as 1 | 2 } : top;
}

export function recordStage(save: SaveData, id: string, rec: BestRecord): SaveData {
  return { ...save, best: { ...save.best, [id]: better(save.best[id], rec) } };
}
export function recordDaily(save: SaveData, date: string, rec: FreeRecord, level: Level): SaveData {
  const name = level === "hard" ? "hardDaily" : "daily";
  return { ...save, [name]: { ...save[name], [date]: { ...better(save[name][date], rec), rate: rec.rate } } };
}
export function recordNumber(save: SaveData, no: number, rec: FreeRecord, level: Level): SaveData {
  const name = level === "hard" ? "hardNumbers" : "numbers";
  return { ...save, [name]: { ...save[name], [no]: { ...better(save[name][no], rec), rate: rec.rate } } };
}
