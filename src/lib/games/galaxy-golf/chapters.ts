/**
 * 6つの銀河（章）と、それぞれのステージを探すときの条件
 * =============================================================
 * ステージは手で置いたものではなく、scripts/galaxy-golf.mjs search が条件に合う銀河をたくさん作り、
 * その中から人が見てえらんだもの（stages.ts）。ここの recipe を変えても、できあがったステージは変わらない。
 */
import type { BodyKind } from "./config";
import type { Recipe } from "./generator";

export type ChapterId = "mikan" | "daifuku" | "temari" | "ume" | "tsukimi" | "chikuwa";

export type Chapter = {
  id: ChapterId;
  name: string;
  lead: string;
  /** はじめて出てくるもの */
  fresh: (BodyKind | "cloud" | "warp")[];
  /** 夜空の色（上・まん中・下）と、差し色 */
  sky: [string, string, string];
  accent: string;
  recipes: Recipe[];
  /** 「むずかしい」の銀河：ひとこと・空の色・さがす条件 */
  hard: { lead: string; sky: [string, string, string]; recipes: Recipe[] };
};

export const CHAPTERS: Chapter[] = [
  {
    id: "mikan",
    name: "みかん銀河",
    lead: "星の近くを通ると、球が曲がる。まずは重力となかよくなろう。",
    fresh: ["mikan", "suika"],
    sky: ["#11163a", "#2b2a63", "#6a4a7d"],
    accent: "#ffa94d",
    recipes: [
      { planets: ["mikan", "mikan"], maybe: ["mikan"], extra: 1, open: [0.04, 0.16], sure: [0.5, 1], bend: 0.7, layouts: ["up"] },
      { planets: ["suika", "mikan"], maybe: ["mikan"], extra: 2, open: [0.015, 0.12], sure: [0.4, 1], bend: 1.6, layouts: ["up", "cross"], maxStraight: 0.85 },
      { planets: ["suika", "mikan", "mikan"], maybe: ["mikan", "suika"], extra: 2, open: [0.01, 0.1], sure: [0.3, 0.9], bend: 2.4, maxStraight: 0.65 },
    ],
    hard: {
      lead: "重い星だらけ。引っぱられて、ふりまわされて、その先に道がある。",
      sky: ["#0b0a1f", "#3a1530", "#8a3a2c"],
      recipes: [
        { planets: ["suika", "mikan", "mikan", "mikan"], maybe: ["mikan", "suika"], extra: 2, open: [0.002, 0.035], sure: [0.12, 0.34], bend: 3, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
        { planets: ["suika", "suika", "mikan", "mikan"], maybe: ["mikan"], extra: 2, open: [0.002, 0.035], sure: [0.1, 0.32], bend: 3.6, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
      ],
    },
  },
  {
    id: "daifuku",
    name: "だいふく銀河",
    lead: "くっつくだいふくで、ひとやすみ。わたあめ雲はブレーキになる。",
    fresh: ["daifuku", "cloud"],
    sky: ["#1b1740", "#4a2f68", "#a8618a"],
    accent: "#ffb7d2",
    recipes: [
      { planets: ["daifuku", "mikan", "mikan"], maybe: ["suika", "daifuku"], extra: 1, open: [0.008, 0.08], sure: [0.3, 0.9], bend: 1.6, maxStraight: 0.7 },
      { planets: ["suika", "daifuku", "mikan"], maybe: ["mikan", "daifuku"], extra: 1, clouds: 1, open: [0.006, 0.08], sure: [0.25, 0.9], use: ["cloud"], bend: 2, maxStraight: 0.65 },
      { planets: ["suika", "daifuku", "daifuku", "mikan"], maybe: ["mikan"], extra: 1, clouds: 2, open: [0.005, 0.07], sure: [0.2, 0.8], use: ["cloud"], bend: 2.4, maxStraight: 0.6 },
    ],
    hard: {
      lead: "雲がいっぱい。強く打っても、ふわっと止められる。",
      sky: ["#120a24", "#42163f", "#96405f"],
      recipes: [
        { planets: ["suika", "daifuku", "mikan", "mikan"], maybe: ["mikan", "daifuku"], extra: 2, clouds: 2, open: [0.002, 0.03], sure: [0.1, 0.32], use: ["cloud"], bend: 2.8, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
        { planets: ["suika", "daifuku", "daifuku", "mikan"], maybe: ["mikan", "ume"], extra: 1, clouds: 3, open: [0.002, 0.03], sure: [0.09, 0.3], use: ["cloud"], bend: 3, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
      ],
    },
  },
  {
    id: "temari",
    name: "てまり銀河",
    lead: "てまりは、いきおいのままはねかえる。角度をねらって、ぽーん。",
    fresh: ["temari"],
    sky: ["#101a40", "#263b78", "#3f7f97"],
    accent: "#ff8fab",
    recipes: [
      { planets: ["temari", "mikan"], maybe: ["mikan", "temari"], extra: 1, open: [0.008, 0.08], sure: [0.26, 0.9], use: ["bounce"], bend: 0.8, maxStraight: 0.7 },
      { planets: ["temari", "temari", "mikan"], maybe: ["mikan", "daifuku"], extra: 1, open: [0.006, 0.08], sure: [0.22, 0.9], use: ["bounce"], bend: 1.4, maxStraight: 0.65 },
      { planets: ["temari", "temari", "suika", "mikan"], maybe: ["mikan", "temari"], extra: 1, open: [0.005, 0.07], sure: [0.18, 0.8], use: ["bounce"], bend: 2, maxStraight: 0.6 },
    ],
    hard: {
      lead: "右も左も、てまりだらけ。はねる先の、その先まで読む。",
      sky: ["#0a0f26", "#1f2358", "#7a2f63"],
      recipes: [
        { planets: ["temari", "temari", "suika", "mikan"], maybe: ["temari", "mikan"], extra: 2, open: [0.002, 0.03], sure: [0.09, 0.3], use: ["bounce"], bend: 2.2, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
        { planets: ["temari", "temari", "temari", "mikan", "mikan"], maybe: ["ume", "temari"], extra: 1, open: [0.002, 0.03], sure: [0.08, 0.3], use: ["bounce"], bend: 2.4, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
      ],
    },
  },
  {
    id: "ume",
    name: "うめぼし銀河",
    lead: "うめぼしは球を押しかえす。よけるカーブを、味方につけよう。",
    fresh: ["ume"],
    sky: ["#1d1233", "#562348", "#b0474f"],
    accent: "#ff7b7b",
    recipes: [
      { planets: ["ume", "mikan", "mikan"], maybe: ["mikan", "ume"], extra: 1, open: [0.007, 0.08], sure: [0.25, 0.9], bend: 1.6, maxStraight: 0.7 },
      { planets: ["ume", "ume", "mikan", "mikan"], maybe: ["daifuku", "mikan"], extra: 1, open: [0.005, 0.07], sure: [0.2, 0.8], bend: 2, maxStraight: 0.65 },
      { planets: ["ume", "ume", "suika", "mikan"], maybe: ["temari", "daifuku", "ume"], extra: 1, open: [0.004, 0.07], sure: [0.17, 0.8], bend: 2.4, maxStraight: 0.6 },
    ],
    hard: {
      lead: "うめぼしの大群。すきまは、ほんのすこし。",
      sky: ["#160818", "#4d0f2e", "#a32b2b"],
      recipes: [
        { planets: ["ume", "ume", "ume", "mikan", "mikan"], maybe: ["suika", "ume"], extra: 1, open: [0.002, 0.03], sure: [0.1, 0.32], bend: 2.4, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
        { planets: ["ume", "ume", "suika", "temari", "mikan"], maybe: ["ume", "daifuku"], extra: 1, open: [0.002, 0.03], sure: [0.08, 0.3], bend: 2.8, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
      ],
    },
  },
  {
    id: "tsukimi",
    name: "お月見銀河",
    lead: "おだんごの月は、球が飛ぶあいだだけまわる。黒いくろまめには、すいこまれないで。",
    fresh: ["dango", "mame"],
    sky: ["#0c1230", "#1f2c5c", "#55618f"],
    accent: "#ffe08a",
    recipes: [
      { planets: ["mikan", "mikan"], maybe: ["daifuku", "mikan"], extra: 1, moons: 1, open: [0.007, 0.08], sure: [0.2, 0.9], bend: 1.6, maxStraight: 0.7 },
      { planets: ["mikan", "mikan", "mame"], maybe: ["ume", "daifuku"], extra: 1, moons: 1, open: [0.005, 0.07], sure: [0.17, 0.8], bend: 2, maxStraight: 0.65 },
      { planets: ["suika", "mikan", "mikan", "mame"], maybe: ["daifuku", "temari"], extra: 1, moons: 2, open: [0.004, 0.07], sure: [0.15, 0.8], bend: 2.4, maxStraight: 0.6 },
    ],
    hard: {
      lead: "くろまめが2つ。まわる月との、間合いをはかる。",
      sky: ["#05060f", "#141a3f", "#4a2f63"],
      recipes: [
        { planets: ["mikan", "mikan", "mame", "mame"], maybe: ["mikan", "daifuku"], extra: 1, moons: 1, open: [0.002, 0.03], sure: [0.1, 0.32], bend: 2.4, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
        { planets: ["suika", "mikan", "mikan", "mame"], maybe: ["ume", "temari", "mame"], extra: 1, moons: 2, open: [0.002, 0.03], sure: [0.08, 0.3], bend: 2.8, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
      ],
    },
  },
  {
    id: "chikuwa",
    name: "ちくわ銀河",
    lead: "ちくわに入ると、もう片方のちくわから飛び出す。ここまでの星が、せいぞろい。",
    fresh: ["warp"],
    sky: ["#0f1f33", "#1e4d5c", "#4f8a78"],
    accent: "#ffd08a",
    recipes: [
      { planets: ["suika", "mikan"], maybe: ["mikan", "daifuku"], extra: 1, warps: 1, open: [0.005, 0.08], sure: [0.2, 0.9], use: ["warp"], bend: 1.4, maxStraight: 0.7 },
      { planets: ["suika", "temari", "mikan"], maybe: ["ume", "daifuku"], extra: 1, warps: 1, open: [0.004, 0.07], sure: [0.16, 0.8], use: ["warp"], bend: 1.8, maxStraight: 0.65 },
      { planets: ["suika", "temari", "ume", "mikan"], maybe: ["daifuku", "mikan"], extra: 1, clouds: 1, warps: 1, open: [0.003, 0.07], sure: [0.12, 0.8], use: ["warp"], bend: 2.4, maxStraight: 0.6 },
    ],
    hard: {
      lead: "ちくわが2組。どこから入って、どこへ出る？",
      sky: ["#050f16", "#0e3340", "#4b3a63"],
      recipes: [
        { planets: ["suika", "temari", "mikan"], maybe: ["ume", "mikan"], extra: 2, warps: 2, open: [0.002, 0.03], sure: [0.08, 0.3], use: ["warp"], bend: 2, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
        { planets: ["suika", "temari", "ume", "mikan"], maybe: ["mame", "mikan"], extra: 1, clouds: 1, warps: 2, open: [0.002, 0.03], sure: [0.07, 0.28], use: ["warp"], bend: 2.6, minPar: 3, maxDirect: 0.8, maxStraight: 0.5 },
      ],
    },
  },
];

export const STAGES_PER_CHAPTER = 5;
