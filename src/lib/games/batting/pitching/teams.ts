/** ピッチャーの試合で、相手になるチームと打者 */
import type { ThemeId } from "../cages";
import type { Hand, PitchKind } from "../types";
import type { Arm, FormId } from "./throwing";

export type Species = "cat" | "rabbit" | "shiba" | "bear" | "tiger" | "frenchie";
/** 相手のチーム。wanko は、わたしたちのチーム */
export type TeamId = "neko" | "usagi" | "shiba" | "kuma" | "tora";
export type SideId = TeamId | "wanko";

/** 打者のとくい。contact は当てるうまさ、power は飛ばす力、eye は選球眼、read は配球を読む力、legs は足の速さ（どれも 0〜1） */
export type BatterStats = { contact: number; power: number; eye: number; read: number; legs: number };
export type BatterType = "contact" | "power" | "speed" | "eye" | "ace" | "free";

export type Batter = {
  name: string;
  type: BatterType;
  hand: Hand;
  stats: BatterStats;
  /** とくいなコース（m。まんなかからのずれ）。ここから遠いほど、うまく打てない */
  love: { x: number; y: number };
  /** ねらい球を、顔に出してしまう度合い（0〜1） */
  honest: number;
};

export type Side = {
  id: SideId;
  name: string;
  short: string;
  lead: string;
  species: Species;
  /** ユニフォーム */
  colors: { coat: string; dark: string; pants: string; fur: string; shade: string };
  lineup: readonly Batter[];
};
export type Team = Side & {
  id: TeamId;
  theme: ThemeId;
  level: number;
  /** 銅・銀・金のメダルになる失点（これ以下） */
  medals: readonly [number, number, number];
  /** エース（表と裏のある試合で、こちらが打つときに投げてくる） */
  ace: Ace;
};

/** CPU のピッチャー */
export type Ace = {
  name: string;
  lead: string;
  hand: Hand;
  form: FormId;
  arm: Arm;
  /** 投げる球と、その多さ */
  kinds: readonly (readonly [PitchKind, number])[];
  /** リリースのぶれ（秒）。小さいほど、ねらったところに来る */
  sigma: number;
  /** コースいっぱいをねらう度合い（0〜1）。小さいと、まんなか寄り */
  edge: number;
  /** 追いこんでから、ボールになる球でつってくる度合い（0〜1） */
  chase: number;
  /** わくから外れる球の多さと、外れる大きさ（m） */
  stray: readonly [number, number];
  /** 打者のくせ（早い・おそい）を見て、球をえらぶ力（0〜1） */
  read: number;
  /** つぎの球の速さを、顔に出してしまう度合い（0〜1） */
  honest: number;
};

export const TYPE_NAME: Record<BatterType, string> = { contact: "巧打", power: "強打", speed: "俊足", eye: "選球眼", ace: "主砲", free: "なんでも振る" };

const SHAPE: Record<BatterType, BatterStats> = {
  contact: { contact: 0.17, power: -0.08, eye: 0.06, read: 0.05, legs: 0.05 },
  power: { contact: -0.08, power: 0.2, eye: -0.05, read: 0, legs: -0.14 },
  speed: { contact: 0.05, power: -0.18, eye: 0.02, read: 0, legs: 0.34 },
  eye: { contact: 0.04, power: -0.06, eye: 0.3, read: 0.08, legs: 0 },
  ace: { contact: 0.13, power: 0.23, eye: 0.1, read: 0.16, legs: -0.05 },
  free: { contact: -0.05, power: 0.07, eye: -0.34, read: -0.12, legs: 0.06 },
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** [名前, とくい, 打席, とくいなコース（外内, 高低）] */
type Row = readonly [string, BatterType, Hand, number, number];

function lineup(base: BatterStats, honest: number, rows: readonly Row[]): Batter[] {
  return rows.map(([name, type, hand, x, y]) => {
    const s = SHAPE[type];
    return {
      name,
      type,
      hand,
      love: { x: x * 0.13, y: y * 0.17 },
      honest: type === "ace" ? honest * 0.4 : type === "free" ? 1 : honest,
      stats: { contact: clamp(base.contact + s.contact), power: clamp(base.power + s.power), eye: clamp(base.eye + s.eye), read: clamp(base.read + s.read), legs: clamp(base.legs + s.legs) },
    };
  });
}

export const TEAMS: readonly Team[] = [
  {
    id: "neko", name: "こねこクラブ", short: "こねこ", lead: "はじめての相手。気まぐれで、なんでも振ってくる", species: "cat", theme: "hiru", level: 1, medals: [3, 1, 0],
    colors: { coat: "#3f8fd8", dark: "#2f6fae", pants: "#f4efe2", fur: "#f0b26c", shade: "#d9964e" },
    ace: { name: "コタロー", lead: "うれしいと、つぎの球を言ってしまう", hand: "right", form: "over", arm: { speed: 0.74, bend: 0.8 }, kinds: [["straight", 5], ["curve", 2], ["change", 2]], sigma: 0.05, edge: 0, chase: 0.05, stray: [0.45, 0.25], read: 0, honest: 0.85 },
    lineup: lineup({ contact: 0.52, power: 0.3, eye: 0.14, read: 0.05, legs: 0.4 }, 0.9, [
      ["ミケ", "speed", "right", 0, 0], ["チャトラ", "free", "left", 0, 1], ["ハチワレ", "contact", "right", 0, -1], ["ドンペイ", "power", "right", 0, 0], ["シロ", "free", "right", 1, 0], ["サバオ", "eye", "left", 0, 0], ["ムギ", "contact", "right", -1, 0], ["トト", "free", "right", 0, -1], ["ソラ", "speed", "left", 0, 0],
    ]),
  },
  {
    id: "usagi", name: "うさぎスピーダーズ", short: "うさぎ", lead: "足が速い。ゴロでも、ゆだんできない", species: "rabbit", theme: "sakura", level: 2, medals: [3, 1, 0],
    colors: { coat: "#e87aa4", dark: "#bf5580", pants: "#fff4f6", fur: "#fbf6ee", shade: "#e4d3cb" },
    ace: { name: "ピノ", lead: "横から、ぴょこんと投げる左うで", hand: "left", form: "side", arm: { speed: 0.817, bend: 0.95 }, kinds: [["straight", 5], ["slider", 2], ["change", 2], ["shoot", 1]], sigma: 0.042, edge: 0.6, chase: 0.3, stray: [0.26, 0.14], read: 0.2, honest: 0.5 },
    lineup: lineup({ contact: 0.6, power: 0.24, eye: 0.4, read: 0.25, legs: 0.72 }, 0.75, [
      ["ピョンタ", "speed", "left", 0, -1], ["モカ", "eye", "right", 0, 0], ["ダッシュ", "speed", "left", 1, 0], ["ニンジン", "power", "right", 0, 1], ["ユキ", "contact", "right", -1, 0], ["ラビ", "speed", "left", 0, 0], ["ネザー", "free", "right", 0, 1], ["モチ", "contact", "left", 0, -1], ["ハネ", "speed", "right", 1, 0],
    ]),
  },
  {
    id: "shiba", name: "しばいぬ組", short: "しば", lead: "ボール球には手を出さない、ねばりの打線", species: "shiba", theme: "yuyake", level: 3, medals: [3, 1, 0],
    colors: { coat: "#2f6b56", dark: "#1f4c3d", pants: "#efe6d2", fur: "#dd9a55", shade: "#fff3e2" },
    ace: { name: "シロウ", lead: "地面すれすれから、コースいっぱいに", hand: "right", form: "under", arm: { speed: 0.853, bend: 0.95 }, kinds: [["straight", 4], ["curve", 2], ["slider", 2], ["shoot", 2], ["change", 1]], sigma: 0.026, edge: 1, chase: 0.4, stray: [0.17, 0.08], read: 0.45, honest: 0.25 },
    lineup: lineup({ contact: 0.68, power: 0.46, eye: 0.62, read: 0.42, legs: 0.5 }, 0.55, [
      ["ゴン", "speed", "right", 0, 0], ["コテツ", "eye", "left", 1, 0], ["マメ", "contact", "right", 0, -1], ["ダイキチ", "ace", "right", -1, 0], ["ムサシ", "power", "left", 0, 1], ["クロマメ", "eye", "right", 0, 0], ["キナコ", "contact", "left", 0, -1], ["タロ", "free", "right", 1, 1], ["ハナ", "speed", "right", -1, 0],
    ]),
  },
  {
    id: "kuma", name: "くまの山フォレスト", short: "くま", lead: "当たれば飛ぶ、力じまん。あまい球は、柵のむこうへ", species: "bear", theme: "matsuri", level: 4, medals: [4, 2, 0],
    colors: { coat: "#8a4b2c", dark: "#66351d", pants: "#e9dcc2", fur: "#a9744a", shade: "#d9b48a" },
    ace: { name: "ゴロスケ", lead: "ずしんと重い速球。コースは、球まかせ", hand: "right", form: "over", arm: { speed: 0.97, bend: 1.2 }, kinds: [["straight", 7], ["fork", 2], ["slider", 1], ["change", 1]], sigma: 0.052, edge: 1.02, chase: 0.4, stray: [0.16, 0.12], read: 0.2, honest: 0.35 },
    lineup: lineup({ contact: 0.7, power: 0.74, eye: 0.5, read: 0.45, legs: 0.28 }, 0.4, [
      ["ハチミツ", "contact", "right", 0, 0], ["サケ", "eye", "left", 0, -1], ["ドングリ", "power", "right", 0, 1], ["ツキノワ", "ace", "left", 0, 0], ["ヒグマル", "power", "right", 1, 1], ["グリズ", "power", "right", -1, 0], ["コグマ", "speed", "left", 0, 0], ["クルミ", "contact", "right", 1, 0], ["ヤマオ", "free", "right", 0, 1],
    ]),
  },
  {
    id: "tora", name: "とらの穴キングス", short: "とら", lead: "読む・当てる・飛ばす。さいごに待つ、最強の打線", species: "tiger", theme: "hoshi", level: 5, medals: [4, 2, 1],
    colors: { coat: "#1f2430", dark: "#0f131c", pants: "#f0e6cf", fur: "#f2a03c", shade: "#fff1da" },
    ace: { name: "カイザー", lead: "150キロの左うで。どの球でも、三振がとれる", hand: "left", form: "over", arm: { speed: 1.1, bend: 1.35 }, kinds: [["straight", 3], ["slider", 3], ["fork", 3], ["change", 2], ["curve", 1], ["shoot", 2]], sigma: 0.012, edge: 1.12, chase: 0.7, stray: [0.05, 0.05], read: 1, honest: 0 },
    lineup: lineup({ contact: 0.84, power: 0.7, eye: 0.72, read: 0.7, legs: 0.55 }, 0.12, [
      ["シマオ", "speed", "left", 0, 0], ["キバ", "contact", "right", 0, -1], ["ライゴ", "eye", "left", 1, 0], ["タイガ", "ace", "right", 0, 1], ["ガオウ", "ace", "left", -1, 0], ["オウマ", "power", "right", 0, 0], ["ビャッコ", "contact", "left", 0, 1], ["ツメ", "speed", "right", 1, 0], ["マダラ", "eye", "right", 0, -1],
    ]),
  },
];

/** わたしたちのチーム。試合で打つときは、1人ずつ、力・足・当てやすさがちがう */
export const HOME: Side = {
  id: "wanko", name: "フレブルズ", short: "フレブル", lead: "わたしたちのチーム", species: "frenchie",
  colors: { coat: "#d9402f", dark: "#a92c22", pants: "#26406e", fur: "#fbf1e0", shade: "#e3d2bd" },
  lineup: lineup({ contact: 0.58, power: 0.71, eye: 0.5, read: 0.5, legs: 0.5 }, 0, [
    ["チョビ", "speed", "right", 0, 0], ["モナカ", "contact", "left", 0, -1], ["ポテト", "eye", "right", 1, 0], ["ボス", "ace", "right", 0, 1], ["ダンゴ", "power", "left", -1, 0], ["プク", "free", "right", 0, 0], ["ゴマ", "contact", "right", 0, -1], ["ブヒ", "power", "right", 0, 1], ["マロ", "speed", "left", 1, 0],
  ]),
};

const byId = (id: SideId): Side => TEAMS.find((t) => t.id === id) ?? (id === "wanko" ? HOME : TEAMS[0]!);
export function teamOf(id: TeamId): Team;
export function teamOf(id: SideId): Side;
export function teamOf(id: SideId): Side {
  return byId(id);
}
