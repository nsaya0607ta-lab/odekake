/** バット。飛ばす力・しんの広さ・太さ・タイミングの広さが、すこしずつちがう（強さは、だいたい同じ。鬼の金棒と黄金のバットだけ、すこし上） */
import type { BatId } from "./types";

export type BatSpec = {
  id: BatId;
  name: string;
  lead: string;
  /** 打球速度にかける数 */
  power: number;
  /** 「ねらって打つ」で、しんの広さにかける数 */
  meet: number;
  /** バットの太さ（半径。m）。見えている形と同じにする（bat-view.ts）。太いほど当たりやすい */
  thick: number;
  /** タイミングの広さにかける数 */
  timing: number;
  /** 当たった音 */
  sound: "wood" | "metal" | "bread" | "daikon" | "bone" | "negi" | "iron" | "gold";
  /** ひらくのに必要なスタンプの数 */
  need: number;
  /** 打球のしっぽの色 */
  trail: [string, string];
};

export const BATS: readonly BatSpec[] = [
  { id: "wood", name: "木のバット", lead: "すなおな打ちごたえ。まずはこれ", power: 1, meet: 1, thick: 0.043, timing: 1, sound: "wood", need: 0, trail: ["#fff3d2", "#ffb45e"] },
  { id: "metal", name: "金属バット", lead: "いちばん、カキーンとひびく。当てやすい", power: 0.985, meet: 1.12, thick: 0.045, timing: 1.05, sound: "metal", need: 3, trail: ["#f2fbff", "#7fc8ff"] },
  { id: "baguette", name: "フランスパン", lead: "フレンチだけに。かるくて、タイミングが広い", power: 0.965, meet: 1.02, thick: 0.053, timing: 1.16, sound: "bread", need: 6, trail: ["#fff0cf", "#e6a55a"] },
  { id: "daikon", name: "だいこん", lead: "太くて、当たりやすい。重たくて、あまり飛ばない", power: 0.975, meet: 1.18, thick: 0.063, timing: 0.96, sound: "daikon", need: 10, trail: ["#ffffff", "#9fd98a"] },
  { id: "bone", name: "ほね", lead: "フレブルが、じっと見ている", power: 1.02, meet: 0.98, thick: 0.041, timing: 0.99, sound: "bone", need: 14, trail: ["#ffffff", "#ffd9c2"] },
  { id: "negi", name: "ねぎ", lead: "ほそくて速い。よく飛ぶが、当てにくい", power: 1.03, meet: 0.9, thick: 0.034, timing: 1.04, sound: "negi", need: 18, trail: ["#f3ffe0", "#6fce6a"] },
  { id: "kanabo", name: "鬼の金棒", lead: "とんでもなく飛ぶ。当てるのは、むずかしい", power: 1.06, meet: 0.9, thick: 0.056, timing: 0.91, sound: "iron", need: 23, trail: ["#ffe3c2", "#ff5a3c"] },
  { id: "gold", name: "黄金のバット", lead: "この店のあるじの証", power: 1.03, meet: 1.1, thick: 0.045, timing: 1.02, sound: "gold", need: 30, trail: ["#fffbe0", "#ffcf3f"] },
];

export const batOf = (id: BatId): BatSpec => BATS.find((b) => b.id === id) ?? BATS[0]!;
