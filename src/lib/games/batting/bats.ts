/**
 * バット。飛ばす力・しんの広さ・太さ・タイミングの広さと、くせ（打球の高さ・はねかえり）が、すこしずつちがう
 * =============================================================
 * ・強さは、だいたい同じ。鬼の金棒・黄金・天の川だけ、ごほうびとして、すこし上
 * ・ロケットバットは、いちばん飛ぶかわりに、いちばん当てにくい（うまい人が使っても、上の3本と同じくらいの点）
 * ・数字を変えたら `node scripts/batting.mjs bats` で、どれか1本だけがいつも得、にならないことを確かめる
 */
import { BOUNCE } from "./config";
import type { BatId } from "./types";

export type BatSpec = {
  id: BatId;
  name: string;
  lead: string;
  /** くせ（バットだなの、小さなふだ） */
  trait?: string;
  /** 打球速度にかける数 */
  power: number;
  /** 「ねらって打つ」で、しんの広さにかける数 */
  meet: number;
  /** バットの太さ（半径。m）。見えている形と同じにする（bat-view.ts）。太いほど当たりやすい */
  thick: number;
  /** タイミングの広さにかける数 */
  timing: number;
  /** 打球の角度に足す数（度） */
  lift: number;
  /** はねかえりの効率（config.ts の BOUNCE）。大きいほど速い球に強く、小さいほどおそい球に強い（contact.ts の batSpeed） */
  bounce: number;
  /** 当たった音 */
  sound: "wood" | "metal" | "bread" | "daikon" | "bone" | "negi" | "iron" | "gold" | "bamboo" | "roll" | "board" | "paper" | "ice" | "rocket" | "spring" | "star";
  /** ひらくのに必要なスタンプの数 */
  need: number;
  /** 打球のしっぽの色 */
  trail: [string, string];
};

/** くせのないバット */
const plain = { lift: 0, bounce: BOUNCE } as const;

export const BATS: readonly BatSpec[] = [
  { id: "wood", name: "木のバット", lead: "すなおな打ちごたえ。まずはこれ", ...plain, power: 1, meet: 1, thick: 0.043, timing: 1, sound: "wood", need: 0, trail: ["#fff3d2", "#ffb45e"] },
  { id: "bamboo", name: "竹のバット", lead: "しんはせまいけれど、しんで打つと、すかっと飛ぶ", ...plain, power: 1.015, meet: 0.82, thick: 0.042, timing: 1, sound: "bamboo", need: 1, trail: ["#f4ffd9", "#9fcf58"] },
  { id: "metal", name: "金属バット", lead: "いちばん、カキーンとひびく。当てやすい", ...plain, power: 0.985, meet: 1.12, thick: 0.045, timing: 1.05, sound: "metal", need: 3, trail: ["#f2fbff", "#7fc8ff"] },
  { id: "ehomaki", name: "恵方巻", lead: "ごんぶと。いちばん当たりやすいが、あまり飛ばない", trait: "いちばん太い", ...plain, power: 0.965, meet: 1.35, thick: 0.075, timing: 1, sound: "roll", need: 5, trail: ["#fff6e0", "#f08a5a"] },
  { id: "baguette", name: "フランスパン", lead: "フレンチだけに。かるくて、タイミングが広い", ...plain, power: 0.965, meet: 1.02, thick: 0.053, timing: 1.16, sound: "bread", need: 6, trail: ["#fff0cf", "#e6a55a"] },
  { id: "hagoita", name: "羽子板", lead: "羽根つきみたいに、ふわっと高く上がる", trait: "高く上がる", ...plain, power: 0.99, meet: 1, thick: 0.058, timing: 0.97, lift: 6, sound: "board", need: 8, trail: ["#fff2f2", "#ff7d8c"] },
  { id: "daikon", name: "だいこん", lead: "太くて、当たりやすい。重たくて、あまり飛ばない", ...plain, power: 0.975, meet: 1.18, thick: 0.063, timing: 0.96, sound: "daikon", need: 10, trail: ["#ffffff", "#9fd98a"] },
  { id: "harisen", name: "ハリセン", lead: "かるくて、するどく振れる。おそい球を、スパーンと", trait: "おそい球に強い", power: 0.99, meet: 1, thick: 0.055, timing: 1.06, lift: 0, bounce: 0.1, sound: "paper", need: 12, trail: ["#ffffff", "#ffd76a"] },
  { id: "bone", name: "ほね", lead: "フレブルが、じっと見ている", ...plain, power: 1.02, meet: 0.98, thick: 0.041, timing: 0.99, sound: "bone", need: 14, trail: ["#ffffff", "#ffd9c2"] },
  { id: "sanma", name: "冷凍さんま", lead: "カチカチ。低くて速い、弾丸ライナー", trait: "低くするどい", ...plain, power: 1.035, meet: 1.02, thick: 0.045, timing: 1.02, lift: -5, sound: "ice", need: 16, trail: ["#eefaff", "#69c4e8"] },
  { id: "negi", name: "ねぎ", lead: "ほそくて速い。よく飛ぶが、当てにくい", ...plain, power: 1.03, meet: 0.9, thick: 0.034, timing: 1.04, sound: "negi", need: 18, trail: ["#f3ffe0", "#6fce6a"] },
  { id: "rocket", name: "ロケットバット", lead: "しんで打てば、空のかなたへ。当てるのは、いちばんむずかしい", trait: "威力MAX", power: 1.17, meet: 0.68, thick: 0.036, timing: 0.57, lift: 0, bounce: 0.3, sound: "rocket", need: 20, trail: ["#fff1b8", "#ff5a1f"] },
  { id: "kanabo", name: "鬼の金棒", lead: "とんでもなく飛ぶ。当てるのは、むずかしい", ...plain, power: 1.06, meet: 0.9, thick: 0.056, timing: 0.91, sound: "iron", need: 23, trail: ["#ffe3c2", "#ff5a3c"] },
  { id: "spring", name: "ばねバット", lead: "球のいきおいを、ばいーんとはねかえす。150キロむき", trait: "速い球に強い", power: 1.005, meet: 0.98, thick: 0.047, timing: 0.98, lift: 0, bounce: 0.36, sound: "spring", need: 26, trail: ["#eafff6", "#46d6a4"] },
  { id: "gold", name: "黄金のバット", lead: "この店のあるじの証", ...plain, power: 1.03, meet: 1.1, thick: 0.045, timing: 1.02, sound: "gold", need: 30, trail: ["#fffbe0", "#ffcf3f"] },
  { id: "galaxy", name: "天の川のバット", lead: "夜空のバット。流れ星みたいに、のびていく", ...plain, power: 1.025, meet: 1.06, thick: 0.045, timing: 1.07, sound: "star", need: 40, trail: ["#f3ecff", "#9a7bff"] },
];

export const batOf = (id: BatId): BatSpec => BATS.find((b) => b.id === id) ?? BATS[0]!;
