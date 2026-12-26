/**
 * ピッチャーの記録（わんこバッティングセンターの記録の中に、いっしょに保存する）
 * =============================================================
 * ・相手チームごとのベスト（失点がいちばん少ない試合。同じなら三振の多いほう）・スタンプ・つかいかた
 * ・おぼえる球種は、ピッチャーのスタンプの数でふえる（打つほうのスタンプ・バットとは、別々に数える）
 */
import type { Hand, PitchKind } from "../types";
import { paceOf } from "./batter-ai";
import type { Match, Turn } from "./match";
import { foeOf, INNINGS } from "./match";
import { TEAMS, teamOf, type TeamId } from "./teams";
import { type FormId, isStrike, throwOf, THROWS, type ThrowSpec } from "./throwing";

export type TeamRecord = { runs: number; ks: number; plays: number };
export type PitcherSave = {
  teams: Partial<Record<TeamId, TeamRecord>>;
  stamps: string[];
  hand: Hand;
  /** 投げかた（オーバー・サイド・アンダー） */
  form: FormId;
  /** リリースのタイミングを、おまかせにする */
  ease: boolean;
  team: TeamId;
  total: { games: number; pitches: number; ks: number; shutouts: number };
  seen: boolean;
};

export const emptyPitcher = (): PitcherSave => ({ teams: {}, stamps: [], hand: "right", form: "over", ease: false, team: "neko", total: { games: 0, pitches: 0, ks: 0, shutouts: 0 }, seen: false });

/* ---------- スタンプ ---------- */

export type PitcherStamp = { id: string; group: "medal" | "feat"; name: string; lead: string };
const MEDALS = ["銅", "銀", "金"] as const;
export type PitcherMedal = 0 | 1 | 2 | 3;

export const PITCHER_STAMPS: readonly PitcherStamp[] = [
  { id: "p-look", group: "feat", name: "手が出ない", lead: "見のがしの三振を取る" },
  { id: "p-fish", group: "feat", name: "つりだし", lead: "ボール球を振らせて、三振を取る" },
  { id: "p-three", group: "feat", name: "三球三振", lead: "3球で三振を取る" },
  { id: "p-clean", group: "feat", name: "三者凡退", lead: "1つの回を、3人でおわらせる" },
  { id: "p-double", group: "feat", name: "ゲッツー", lead: "ダブルプレーを取る" },
  { id: "p-pinch", group: "feat", name: "満塁のピンチ", lead: "満塁から、点をやらずに回をおえる" },
  { id: "p-just", group: "feat", name: "針の穴", lead: "ナイスリリースを8球つづける" },
  { id: "p-top", group: "feat", name: "145キロ", lead: "球速145km/h を出す" },
  { id: "p-colors", group: "feat", name: "なな色の球", lead: "1試合で、4つの球種で三振を取る" },
  { id: "p-k5", group: "feat", name: "奪三振ショー", lead: "1試合で、三振を5つ" },
  { id: "p-k8", group: "feat", name: "ドクターK", lead: "1試合で、三振を8つ" },
  { id: "p-shut", group: "feat", name: "完封", lead: "1点もやらずに、投げきる" },
  { id: "p-nohit", group: "feat", name: "ノーヒット", lead: "ヒットを1本も打たれずに、投げきる" },
  { id: "p-perfect", group: "feat", name: "パーフェクト", lead: "9人を、1人も塁に出さない" },
  { id: "p-teams", group: "feat", name: "他流試合", lead: "5つのチームぜんぶと、1試合ずつ" },
  ...TEAMS.flatMap((t) => MEDALS.map((m, i) => ({ id: `pm-${t.id}-${i + 1}`, group: "medal" as const, name: `${t.short} ${m}`, lead: `${t.name}を${t.medals[i] ? `${t.medals[i]}点まで` : "0点"}におさえる` }))),
];
export const pitcherStampOf = (id: string): PitcherStamp | undefined => PITCHER_STAMPS.find((s) => s.id === id);

export const pitcherMedal = (team: TeamId, runs: number): PitcherMedal => teamOf(team).medals.filter((m) => runs <= m).length as PitcherMedal;
export function shownPitcherMedal(save: PitcherSave, team: TeamId): PitcherMedal {
  const r = save.teams[team];
  const now = r ? pitcherMedal(team, r.runs) : 0;
  return ([3, 2, 1] as const).find((m) => m === now || save.stamps.includes(`pm-${team}-${m}`)) ?? 0;
}
/** more は、試合のスタンプの数（球をおぼえる数に、いっしょに入る） */
export const knows = (save: PitcherSave, t: ThrowSpec, more = 0): boolean => save.stamps.length + more >= t.need;
export const knownKinds = (save: PitcherSave, more = 0): PitchKind[] => THROWS.filter((t) => knows(save, t, more)).map((t) => t.id);

/* ---------- 試合のあいだの、おぼえ書き ---------- */

export type Diary = {
  feats: string[];
  /** 三振を取った球種 */
  kinds: PitchKind[];
  just: number;
  /** この回に対戦した人・出したランナー・満塁になったか・取られた点 */
  faced: number;
  reached: number;
  loaded: boolean;
  lost: number;
  /** 三振・アウト・ヒットなどの、打席ごとの結果（結果の画面に出す） */
  book: { inning: number; name: string; what: string; good: boolean; scored: number }[];
};
export const newDiary = (): Diary => ({ feats: [], kinds: [], just: 0, faced: 0, reached: 0, loaded: false, lost: 0, book: [] });

const WHAT = { strikeout: "空振り三振", looking: "見のがし三振", walk: "フォアボール" } as const;

/** 1球ごとに書きたす。新しく達成したスタンプの id が feats に入る */
export function note(d: Diary, t: Turn): Diary {
  const n: Diary = { ...d, feats: [...d.feats], kinds: [...d.kinds], book: [...d.book] };
  const add = (id: string, ok: boolean) => ok && !n.feats.includes(id) && n.feats.push(id);
  n.just = t.grade === "perfect" ? d.just + 1 : 0;
  n.lost += t.scored;
  add("p-just", n.just >= 8);
  add("p-top", t.pitch.speed >= 145);
  if (t.finish) {
    n.faced += 1;
    if (t.finish === "hit" || t.finish === "walk") n.reached += 1;
    const k = t.finish === "strikeout" || t.finish === "looking";
    if (k && !n.kinds.includes(t.pitch.kind)) n.kinds.push(t.pitch.kind);
    add("p-look", t.finish === "looking");
    add("p-fish", t.finish === "strikeout" && !isStrike(t.pitch));
    add("p-three", k && t.before.balls === 0 && t.pitches === 3);
    add("p-double", t.play?.kind === "double");
    add("p-colors", n.kinds.length >= 4);
    n.book.push({ inning: t.before.inning, name: t.batter.name, what: t.finish === "hit" || t.finish === "out" ? t.play!.name : WHAT[t.finish], good: t.finish !== "hit" && t.finish !== "walk", scored: t.scored });
  }
  if (t.before.bases.every(Boolean)) n.loaded = true;
  if (t.change) {
    add("p-clean", n.faced === 3 && n.reached === 0);
    add("p-pinch", n.loaded && n.lost === 0);
    n.faced = n.reached = n.lost = 0;
    n.loaded = false;
  }
  return n;
}

/* ---------- 1試合の記録 ---------- */

export type PitcherReport = { save: PitcherSave; best: boolean; before: TeamRecord | null; medal: PitcherMedal; newStamps: PitcherStamp[]; newThrows: ThrowSpec[] };

const better = (a: { runs: number; ks: number }, b: { runs: number; ks: number } | null) => !b || a.runs < b.runs || (a.runs === b.runs && a.ks > b.ks);

/** more は、試合のスタンプの数 */
export function recordMatch(save: PitcherSave, m: Match, d: Diary, more = 0): PitcherReport {
  const team = foeOf(m).id;
  const before = save.teams[team] ?? null;
  const now = { runs: m.runs, ks: m.tally.ks };
  const best = better(now, before);
  const full = m.inning === INNINGS && m.over && m.line.length === INNINGS;
  const shut = full && m.runs === 0;
  const medal = pitcherMedal(team, m.runs);
  const next: PitcherSave = {
    ...save,
    teams: { ...save.teams, [team]: { ...(best ? now : { runs: before!.runs, ks: before!.ks }), plays: (before?.plays ?? 0) + 1 } },
    total: { games: save.total.games + 1, pitches: save.total.pitches + m.tally.pitches, ks: save.total.ks + m.tally.ks, shutouts: save.total.shutouts + (shut ? 1 : 0) },
  };
  const got = new Set([...save.stamps, ...d.feats]);
  const add = (id: string, ok: boolean) => ok && got.add(id);
  add("p-k5", m.tally.ks >= 5);
  add("p-k8", m.tally.ks >= 8);
  add("p-shut", shut);
  add("p-nohit", shut && m.tally.hits === 0);
  add("p-perfect", shut && m.tally.hits === 0 && m.tally.walks === 0);
  add("p-teams", TEAMS.every((t) => next.teams[t.id]));
  for (let i = 1; i <= medal; i += 1) add(`pm-${team}-${i}`, true);
  next.stamps = PITCHER_STAMPS.map((s) => s.id).filter((id) => got.has(id));
  return {
    save: next, best, before, medal,
    newStamps: PITCHER_STAMPS.filter((s) => got.has(s.id) && !save.stamps.includes(s.id)),
    newThrows: THROWS.filter((t) => !knows(save, t, more) && knows(next, t, more)),
  };
}

/* ---------- 読みこみ ---------- */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown, max: number): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : 0);

/** こわれた記録・まだ無い記録は、はじめからにする */
export function parsePitcher(raw: unknown): PitcherSave {
  const save = emptyPitcher();
  if (!isObject(raw)) return save;
  if (isObject(raw.teams)) for (const t of TEAMS) {
    const r = raw.teams[t.id];
    if (isObject(r) && count(r.plays, 1e6) >= 1 && typeof r.runs === "number") save.teams[t.id] = { runs: count(r.runs, 99), ks: count(r.ks, 99), plays: count(r.plays, 1e6) };
  }
  if (Array.isArray(raw.stamps)) save.stamps = PITCHER_STAMPS.map((s) => s.id).filter((id) => (raw.stamps as unknown[]).includes(id));
  if (raw.hand === "left") save.hand = "left";
  if (raw.form === "side" || raw.form === "under") save.form = raw.form;
  save.ease = raw.ease === true;
  if (TEAMS.some((t) => t.id === raw.team)) save.team = raw.team as TeamId;
  if (isObject(raw.total)) save.total = { games: count(raw.total.games, 1e6), pitches: count(raw.total.pitches, 1e8), ks: count(raw.total.ks, 1e7), shutouts: count(raw.total.shutouts, 1e6) };
  save.seen = raw.seen === true;
  return save;
}

/** 1球ごとのコース図につかう名前 */
export const kindName = (k: PitchKind): string => throwOf(k).name;

/** その1球が、うまくいったわけ・打たれたわけ（言うことがなければ空） */
export function turnNote(t: Turn): string {
  const { x, y } = t.pitch;
  const strike = isStrike(t.pitch);
  const middle = Math.abs(x) < 0.12 && Math.abs(y - 0.77) < 0.14;
  const waited = t.guess.pace === paceOf(t.pitch.kind);
  const err = t.reaction.swing?.err ?? 0;
  if (t.call === "ball") {
    if (t.finish === "walk") return "ストライクが先に入ると、らくになります";
    if (t.grade === "wild") return "手もとがくるった";
    return Math.abs(x) < 0.4 && y > 0.36 && y < 1.2 ? "おしい！ よく見られた" : "はっきりしたボール。ゾーンの近くへ";
  }
  if (t.call === "strike") return !waited ? "待っていた球と、ちがった" : middle ? "" : "コースいっぱい！";
  if (t.call === "swing") {
    if (!strike) return "ボール球を振らせた！";
    if (err < -0.045) return "おそい球に、待ちきれない";
    if (err > 0.045) return "速い球に、振りおくれ";
    return middle ? "" : "コースに、バットがとどかない";
  }
  if (t.finish === "hit") return t.grade === "wild" ? "まんなかへ、すっぽぬけた" : middle ? "まんなかに入ってしまった" : waited && t.guess.show ? "待っていた球だった" : "";
  if (t.finish === "out" && t.contact && t.contact.quality < 0.45) return Math.abs(err) > 0.03 ? "タイミングをはずした！" : "しんを、はずした！";
  return "";
}

/** つぎに気をつけること（いちばん効くものを1つだけ） */
export function pitcherAdvice(m: Match, turns: readonly Turn[]): string {
  const n = turns.length || 1;
  const wild = turns.filter((t) => t.grade === "off" || t.grade === "wild").length / n;
  const hits = turns.filter((t) => t.finish === "hit");
  const top = THROWS.map((k) => ({ k, n: turns.filter((t) => t.pitch.kind === k.id).length })).sort((a, b) => b.n - a.n)[0]!;
  const middle = hits.filter((t) => Math.abs(t.pitch.x) < 0.14 && t.pitch.y > 0.6 && t.pitch.y < 0.95).length;
  const read = hits.filter((t) => t.guess.show && paceOf(t.pitch.kind) === t.guess.pace).length;
  if (wild > 0.34) return "リリースが、ばらついています。わっかが小さく重なるところを見て、ゆっくりタップしてみよう。";
  if (m.tally.walks >= 2) return "フォアボールが多め。はじめの1球は、ストライクを取りにいこう。";
  if (hits.length >= 2 && middle * 2 >= hits.length) return "まんなかの球を打たれています。ゾーンのはし、とくに低めをねらってみよう。";
  if (hits.length >= 2 && read * 2 >= hits.length) return "待っている球を打たれています。打者のふきだしと反対の速さの球が、よくききます。";
  if (top.n / n > 0.6) return `${top.k.name}が多めです。ちがう速さの球をまぜると、つぎの1球が生きてきます。`;
  if (m.tally.ks <= 1 && m.runs > 0) return "追いこんだら、ボールになる変化球。ストライクからにげていく球で、空振りがとれます。";
  if (m.runs === 0) return "みごとな投球でした！ つぎの相手にも、どうぞ。";
  return "いい投球です。おそい球のあとの、まっすぐがきいています。";
}
