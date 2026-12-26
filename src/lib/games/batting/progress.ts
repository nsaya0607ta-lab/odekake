/**
 * 記録（この端末の localStorage に、利用者ごとに保存する）
 * =============================================================
 * ・打席ごとのベスト・ホームランダービー・きょうの20球・スタンプ・えらんだバットなど
 * ・こわれた記録は、読むときに捨てる
 * ・v1（バットの場所をねらわずに打てたころ）の記録からは、スタンプ・バット・通算・遊んだ日を引きつぐ。
 *   難しさと点の決まりがちがうので、ベストの点は新しくはじめる（v1 の記録は、消さずに残してある）
 */
import { BATS, type BatSpec } from "./bats";
import { CAGES, cageOf, DERBY_MEDALS, type CageId } from "./cages";
import { TARGETS } from "./config";
import { emptyGames, type GameSave, parseGames } from "./pitching/game-record";
import { emptyPitcher, parsePitcher, type PitcherSave } from "./pitching/record";
import { SWINGS, type SwingId } from "./swings";
import type { AimMode, BallResult, BatId, Hand } from "./types";

export type CageRecord = { score: number; homers: number; far: number; plays: number };
export type DerbyRecord = { homers: number; far: number; plays: number };

export type SaveData = {
  v: 2;
  cages: Partial<Record<CageId, CageRecord>>;
  derby: DerbyRecord | null;
  /** きょうの20球（日付 → 点。新しい60日ぶん） */
  daily: Record<string, number>;
  stamps: string[];
  bat: BatId;
  /** バットだなで、もう見たバット（とどいていて、まだ見ていないものに「NEW」をつける） */
  seenBats: BatId[];
  hand: Hand;
  aim: AimMode;
  /** 「ねらって打つ」の振りかた */
  swing: SwingId;
  /** えらんでいる打席 */
  cage: CageId;
  total: { swings: number; fair: number; homers: number; catches: number; far: number };
  /** 遊びかたを見たか */
  seen: boolean;
  /** ピッチャー（投げるほう）の記録 */
  pitcher: PitcherSave;
  /** CPU との試合 */
  game: GameSave;
};

export function emptySave(): SaveData {
  return { v: 2, cages: {}, derby: null, daily: {}, stamps: [], bat: "wood", seenBats: ["wood"], hand: "right", aim: "self", swing: "normal", cage: "c70", total: { swings: 0, fair: 0, homers: 0, catches: 0, far: 0 }, seen: false, pitcher: emptyPitcher(), game: emptyGames() };
}

export const saveKey = (userId: string): string => `odekake_batting_v2:${userId}`;
export const oldSaveKey = (userId: string): string => `odekake_batting_v1:${userId}`;

/* ---------- スタンプ ---------- */

/** 弾丸ライナー・高いホームランと呼ぶ、いちばん高いところ（m） */
export const LINER_HEIGHT = 18;
export const MOON_HEIGHT = 38;

export type Stamp = { id: string; group: "target" | "medal" | "feat"; name: string; lead: string };

const MEDAL_NAMES = ["銅", "銀", "金", "プラチナ"] as const;
export type Medal = 0 | 1 | 2 | 3 | 4;

export const STAMPS: readonly Stamp[] = [
  ...TARGETS.map((t) => ({ id: `t-${t.id}`, group: "target" as const, name: t.name, lead: t.lead })),
  { id: "f-first", group: "feat", name: "はじめての一発", lead: "ホームランを1本打つ" },
  { id: "f-row3", group: "feat", name: "3れんぱつ", lead: "3球つづけてホームラン" },
  { id: "f-130", group: "feat", name: "130メートル", lead: "飛距離130m をこえる" },
  { id: "f-140", group: "feat", name: "140メートル", lead: "飛距離140m をこえる" },
  { id: "f-twin", group: "feat", name: "一石二鳥", lead: "1球で、的を2つ" },
  { id: "f-wide", group: "feat", name: "広角打法", lead: "1ゲームで、左・まんなか・右へホームラン" },
  { id: "f-oppo", group: "feat", name: "流し打ち", lead: "おそめに流して、はしのほうへホームラン" },
  { id: "f-liner", group: "feat", name: "弾丸ライナー", lead: "高さ18mまでの、ひくいホームラン" },
  { id: "f-moon", group: "feat", name: "お月さままで", lead: "高さ38mをこえる、高いホームラン" },
  { id: "f-all", group: "feat", name: "ぜんぶ前へ", lead: "20球ぜんぶ、フェアに打つ" },
  { id: "f-catch", group: "feat", name: "名コンビ", lead: "フレブルが合わせて10回キャッチ" },
  { id: "f-100", group: "feat", name: "100本", lead: "ホームランを合わせて100本" },
  { id: "f-cages", group: "feat", name: "ぜんぶの打席", lead: `${CAGES.length}つの打席ぜんぶで、1ゲームずつ` },
  { id: "f-days3", group: "feat", name: "3日つづけて", lead: "「きょうの20球」を3日つづける" },
  ...CAGES.flatMap((c) => MEDAL_NAMES.map((m, i) => ({ id: `m-${c.id}-${i + 1}`, group: "medal" as const, name: `${c.name} ${m}`, lead: `1ゲーム ${c.medals[i]!.toLocaleString("ja-JP")}点` }))),
  ...MEDAL_NAMES.map((m, i) => ({ id: `m-derby-${i + 1}`, group: "medal" as const, name: `ダービー ${m}`, lead: `ホームラン ${DERBY_MEDALS[i]}本` })),
];
/** いまはない打席（変化球だけの「さくら打席」）のメダル。もう取れないが、取った人のぶんは消さず、スタンプの数にも入れる。プラチナができるまえになくなったので、金まで */
const RETIRED: readonly Stamp[] = MEDAL_NAMES.slice(0, 3).map((m, i) => ({ id: `m-cmix-${i + 1}`, group: "medal" as const, name: `さくら打席 ${m}`, lead: "むかしあった、変化球の打席のメダル" }));
const KNOWN = [...STAMPS, ...RETIRED];
/** この人のスタンプ帳にならべるもの */
export const stampsFor = (save: SaveData): readonly Stamp[] => KNOWN.filter((s) => STAMPS.includes(s) || save.stamps.includes(s.id));
/** 知っているスタンプだけを、いつもの順に */
const tidy = (ids: ReadonlySet<string>): string[] => KNOWN.map((s) => s.id).filter((id) => ids.has(id));

export const medalOf = (id: CageId, score: number): Medal => cageOf(id).medals.filter((m) => score >= m).length as Medal;
export const derbyMedal = (homers: number): Medal => DERBY_MEDALS.filter((m) => homers >= m).length as Medal;

/** いまのベストの点のメダルと、もらったスタンプの、上のほう。点の決まりが変わっても、取ったメダルは消えない */
export function shownMedal(save: SaveData, where: CageId | "derby"): Medal {
  const now = where === "derby" ? derbyMedal(save.derby?.homers ?? 0) : medalOf(where, save.cages[where]?.score ?? 0);
  return ([4, 3, 2, 1] as const).find((m) => m === now || save.stamps.includes(`m-${where}-${m}`)) ?? 0;
}

/** バットがひらくスタンプの数。試合のスタンプも、数に入る */
export const batStamps = (save: SaveData): number => save.stamps.length + save.game.stamps.length;
export const hasBat = (save: SaveData, bat: BatSpec): boolean => batStamps(save) >= bat.need;
/** とどいていて、まだ見ていないバット */
export const freshBats = (save: SaveData): readonly BatSpec[] => BATS.filter((b) => hasBat(save, b) && !save.seenBats.includes(b.id));
/** バットだなを見た */
export const seeBats = (save: SaveData): SaveData => (freshBats(save).length ? { ...save, seenBats: BATS.filter((b) => save.seenBats.includes(b.id) || hasBat(save, b)).map((b) => b.id) } : save);
/** 「見たバット」をおぼえるようになるまえの記録では、そのころからある8本は、もう見たことにする */
const FIRST_BATS: readonly BatId[] = ["wood", "metal", "baguette", "daikon", "bone", "negi", "kanabo", "gold"];

/** きょうまで何日つづけて「きょうの20球」を遊んだか（きょうがまだなら、きのうまで） */
export function dailyStreak(save: SaveData, today: string): number {
  const day = (back: number) => new Date(Date.parse(`${today}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
  let n = 0;
  for (let i = save.daily[today] === undefined ? 1 : 0; save.daily[day(i)] !== undefined; i += 1) n += 1;
  return n;
}

/* ---------- 1ゲームの記録 ---------- */

export type GameMode = "cage" | "derby" | "daily";
export type GameSummary = { mode: GameMode; cage: CageId; date: string; balls: BallResult[] };

export const sumPoints = (balls: readonly BallResult[]): number => balls.reduce((n, b) => n + b.points, 0);
export const countHomers = (balls: readonly BallResult[]): number => balls.filter((b) => b.kind === "homer").length;
export const farthest = (balls: readonly BallResult[]): number => balls.reduce((n, b) => (b.kind !== "foul" ? Math.max(n, b.carry) : n), 0);

export type Report = { save: SaveData; best: boolean; before: number | null; newStamps: Stamp[]; newBats: BatSpec[]; medal: Medal };

/** 1ゲームを記録に足す。新しいスタンプ・バットも調べる */
export function recordGame(save: SaveData, game: GameSummary): Report {
  const { balls } = game;
  const score = sumPoints(balls);
  const homers = countHomers(balls);
  const far = Math.round(farthest(balls) * 10) / 10;
  const next: SaveData = {
    ...save,
    cages: { ...save.cages },
    daily: { ...save.daily },
    total: {
      swings: save.total.swings + balls.filter((b) => b.err !== null).length,
      fair: save.total.fair + balls.filter((b) => b.land && b.kind !== "foul").length,
      homers: save.total.homers + homers,
      catches: save.total.catches + balls.filter((b) => b.caught).length,
      far: Math.max(save.total.far, far),
    },
  };
  let before: number | null;
  let best: boolean;
  let medal: Medal;
  if (game.mode === "derby") {
    const old = save.derby;
    before = old ? old.homers : null;
    best = homers > (old?.homers ?? 0);
    medal = derbyMedal(homers);
    next.derby = { homers: Math.max(homers, old?.homers ?? 0), far: Math.max(far, old?.far ?? 0), plays: (old?.plays ?? 0) + 1 };
  } else if (game.mode === "daily") {
    before = save.daily[game.date] || null;
    best = score > (before ?? 0);
    medal = 0;
    next.daily[game.date] = Math.max(score, before ?? 0);
  } else {
    const old = save.cages[game.cage];
    before = old?.score || null;
    best = score > (old?.score ?? 0);
    medal = medalOf(game.cage, score);
    next.cages[game.cage] = { score: Math.max(score, old?.score ?? 0), homers: Math.max(homers, old?.homers ?? 0), far: Math.max(far, old?.far ?? 0), plays: (old?.plays ?? 0) + 1 };
  }

  const got = new Set(save.stamps);
  const add = (id: string, ok: boolean) => ok && got.add(id);
  for (const t of TARGETS) add(`t-${t.id}`, balls.some((b) => b.hits.includes(t.id)));
  add("f-first", homers > 0);
  add("f-row3", balls.some((_, i) => i >= 2 && [0, 1, 2].every((k) => balls[i - k]!.kind === "homer")));
  add("f-130", far >= 130);
  add("f-140", far >= 140);
  add("f-twin", balls.some((b) => b.hits.length >= 2));
  add("f-wide", balls.some((b) => b.wide));
  add("f-oppo", balls.some((b) => b.kind === "homer" && b.way !== "center" && (b.err ?? 0) > 0));
  add("f-liner", balls.some((b) => b.kind === "homer" && b.apex <= LINER_HEIGHT));
  add("f-moon", balls.some((b) => b.kind === "homer" && b.apex >= MOON_HEIGHT));
  add("f-all", game.mode !== "derby" && balls.length >= 20 && balls.every((b) => b.land && b.kind !== "foul"));
  add("f-catch", next.total.catches >= 10);
  add("f-100", next.total.homers >= 100);
  add("f-cages", CAGES.every((c) => next.cages[c.id]));
  add("f-days3", game.mode === "daily" && dailyStreak(next, game.date) >= 3);
  for (let i = 1; i <= medal; i += 1) add(game.mode === "derby" ? `m-derby-${i}` : `m-${game.cage}-${i}`, true);

  next.stamps = tidy(got);
  const newStamps = STAMPS.filter((s) => got.has(s.id) && !save.stamps.includes(s.id));
  const newBats = BATS.filter((b) => b.need > batStamps(save) && b.need <= batStamps(next));
  return { save: next, best, before, newStamps, newBats, medal };
}

/* ---------- 読み書き ---------- */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, max: number): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0);
const DAY = /^20\d\d-\d\d-\d\d$/;

export function parseSave(text: string | null): SaveData {
  const save = emptySave();
  if (!text) return save;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return save;
  }
  if (!isObject(raw) || (raw.v !== 1 && raw.v !== 2)) return save;
  const old = raw.v === 1;
  if (isObject(raw.cages)) for (const c of CAGES) {
    const r = raw.cages[c.id];
    if (isObject(r) && num(r.plays, 1e6) >= 1) save.cages[c.id] = { score: old ? 0 : num(r.score, 1e7), homers: old ? 0 : num(r.homers, 100), far: num(r.far, 250), plays: num(r.plays, 1e6) };
  }
  if (!old && isObject(raw.derby) && num(raw.derby.plays, 1e6) >= 1) save.derby = { homers: num(raw.derby.homers, 9999), far: num(raw.derby.far, 250), plays: num(raw.derby.plays, 1e6) };
  if (isObject(raw.daily)) for (const [d, v] of Object.entries(raw.daily)) if (DAY.test(d) && typeof v === "number") save.daily[d] = old ? 0 : num(v, 1e7);
  if (Array.isArray(raw.stamps)) save.stamps = tidy(new Set(raw.stamps as string[]));
  if (isObject(raw.total)) save.total = { swings: num(raw.total.swings, 1e9), fair: num(raw.total.fair, 1e9), homers: num(raw.total.homers, 1e9), catches: num(raw.total.catches, 1e9), far: num(raw.total.far, 250) };
  if (raw.hand === "left") save.hand = "left";
  if (!old && raw.aim === "auto") save.aim = "auto";
  if (SWINGS.some((s) => s.id === raw.swing)) save.swing = raw.swing as SwingId;
  if (CAGES.some((c) => c.id === raw.cage)) save.cage = raw.cage as CageId;
  // 打ちかたが変わったので、v1 で遊んだ人にも、はじめの案内をもう一度出す
  save.seen = !old && raw.seen === true;
  save.pitcher = parsePitcher(raw.pitcher);
  save.game = parseGames(raw.game);
  // メダルの点が変わったり、新しいメダルができたりしたら、いまのベストで届いているぶんを、すぐにわたす
  const got = new Set(save.stamps);
  for (const c of CAGES) for (let i = medalOf(c.id, save.cages[c.id]?.score ?? 0); i > 0; i -= 1) got.add(`m-${c.id}-${i}`);
  for (let i = derbyMedal(save.derby?.homers ?? 0); i > 0; i -= 1) got.add(`m-derby-${i}`);
  save.stamps = tidy(got);
  // バットは、試合のスタンプも数えるので、さいごに見る
  const bat = BATS.find((b) => b.id === raw.bat);
  if (bat && hasBat(save, bat)) save.bat = bat.id;
  const seen: readonly unknown[] = Array.isArray(raw.seenBats) ? raw.seenBats : FIRST_BATS;
  save.seenBats = BATS.filter((b) => b.id === "wood" || (seen.includes(b.id) && hasBat(save, b))).map((b) => b.id);
  return save;
}

export function stringifySave(save: SaveData): string {
  const daily = Object.fromEntries(Object.keys(save.daily).sort().slice(-60).map((d) => [d, save.daily[d]!]));
  return JSON.stringify({ ...save, daily });
}
