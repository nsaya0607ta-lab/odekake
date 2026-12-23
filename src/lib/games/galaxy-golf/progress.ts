/**
 * 記録（この端末の localStorage に、利用者ごとに保存する）
 * =============================================================
 * ベストは「打ち方」ごと覚える。読むときに物理で計算しなおせるので、こわれた記録はそのまま捨てられる。
 */
import { CHAPTERS, STAGES_PER_CHAPTER, type ChapterId } from "./chapters";
import { decodeShots, encodeShots } from "./code";
import { pointsOf, TARGET_AIR, targetOf, type Outcome } from "./points";
import { playShots } from "./solver";
import { findStage, stagesOf } from "./stages";
import type { Level, Shot } from "./types";

/** score は手数（打った数＋ヒント＋取りのこし。少ないほどいい）、air は飛行の時間。画面には points.ts で点数にして出す */
export type BestRecord = Outcome & { shots: Shot[] };
/** きょうの銀河・銀河番号の記録。rate は点数にかける難しさ（点数ができる前の記録には、ない） */
export type FreeRecord = BestRecord & { par: number; rate?: number };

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
  v: 1;
  best: Record<string, BestRecord>;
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
  return { v: 1, best: {}, daily: {}, numbers: {}, hardDaily: {}, hardNumbers: {}, level: "normal", ball: "tennis", seen: [], strokes: 0 };
}

export const saveKey = (userId: string): string => `odekake_galaxy_golf_v1:${userId}`;

type Packed = { s: number; k: string; f: number; p?: number; r?: number };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function unpack(raw: unknown): FreeRecord | null {
  if (!isObject(raw) || typeof raw.s !== "number" || !Number.isInteger(raw.s) || raw.s < 1 || raw.s > 999 || typeof raw.k !== "string") return null;
  const shots = raw.k === "" ? [] : decodeShots(raw.k);
  if (!shots) return null;
  // 飛行の点ができる前の記録には f がない。もう取った花丸がへらないように、目標ぶんの時間をつけておく
  const air = raw.f === undefined ? TARGET_AIR : typeof raw.f === "number" && Number.isInteger(raw.f) && raw.f >= 0 && raw.f <= 300 ? raw.f : 0;
  return { score: raw.s, air, shots, par: typeof raw.p === "number" && raw.p >= 2 && raw.p <= 9 ? raw.p : 3, ...(typeof raw.r === "number" && raw.r >= 1 && raw.r <= 9 ? { rate: raw.r } : {}) };
}

const pack = (r: BestRecord & { par?: number; rate?: number }): Packed => ({ s: r.score, k: r.shots.length <= 12 ? encodeShots(r.shots) : "", f: r.air, ...(r.par ? { p: r.par } : {}), ...(r.rate ? { r: r.rate } : {}) });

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
  if (isObject(raw.best)) for (const [id, r] of Object.entries(raw.best)) {
    const stage = findStage(id);
    const rec = stage ? unpack(r) : null;
    if (!stage || !rec) continue;
    // 飛行の点ができる前の記録は、打ち方から時間を計算しなおす
    const flown = isObject(r) && r.f === undefined ? playShots(stage.course, rec.shots).air : 0;
    save.best[id] = { score: rec.score, air: Math.max(rec.air, flown), shots: rec.shots };
  }
  for (const [name, key] of [["daily", /^20\d\d-\d\d-\d\d$/], ["hardDaily", /^20\d\d-\d\d-\d\d$/], ["numbers", /^[1-9]\d{0,5}$/], ["hardNumbers", /^[1-9]\d{0,5}$/]] as const) {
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
    v: 1,
    best: Object.fromEntries(Object.entries(save.best).map(([k, r]) => [k, pack(r)])),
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

/** 花丸の数：クリアで1つ、「目標」の点以上で2つ、一筆書きで3つ */
export function hanamaruOf(rec: Outcome | undefined, par: number): 0 | 1 | 2 | 3 {
  if (!rec) return 0;
  return rec.score === 1 ? 3 : pointsOf(rec, 1) >= targetOf(par, 1) ? 2 : 1;
}

export function hanamaruTotal(save: SaveData, level: Level): number {
  return stagesOf(level).reduce((sum, s) => sum + hanamaruOf(save.best[s.id], s.course.par), 0);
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
  return stagesOf(level).filter((s) => s.chapter === chapter && save.best[s.id]).length;
}

export function isChapterOpen(save: SaveData, index: number, level: Level): boolean {
  if (index <= 0) return true;
  const prev = CHAPTERS[index - 1];
  return Boolean(prev) && clearedIn(save, prev!.id, level) >= Math.min(OPEN_NEXT_AT, STAGES_PER_CHAPTER);
}

/** つぎに遊ぶステージ：ひらいている中で、まだクリアしていない最初のもの。なければ、花丸が3つでない最初のもの */
export function nextStageId(save: SaveData, level: Level): string {
  const open = stagesOf(level).filter((s) => isChapterOpen(save, CHAPTERS.findIndex((c) => c.id === s.chapter), level));
  return (open.find((s) => !save.best[s.id]) ?? open.find((s) => save.best[s.id]!.score > 1) ?? stagesOf(level)[0]!).id;
}

/** きょうまで何日つづけて「きょうの銀河」をクリアしたか（きょうがまだなら、きのうまで）。難易度はどちらでもよい */
export function dailyStreak(save: SaveData, today: string): number {
  const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) - offset * 86400000).toISOString().slice(0, 10);
  const done = (date: string) => Boolean(save.daily[date] ?? save.hardDaily[date]);
  let n = 0;
  for (let i = done(today) ? 0 : 1; done(day(i)); i += 1) n += 1;
  return n;
}

const better = <T extends BestRecord>(old: T | undefined, next: T): T => (!old || pointsOf(next, 1) > pointsOf(old, 1) ? next : old);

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
