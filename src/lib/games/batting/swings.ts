/**
 * 振りかた（「ねらって打つ」のとき、打席でいつでも切りかえられる）
 * =============================================================
 * 太さ（thick）は、画面に出るバットの形にも同じだけかける（見えている形と、当たる広さをそろえる）。
 */
export type SwingId = "meet" | "normal" | "full";

export type SwingSpec = {
  id: SwingId;
  name: string;
  lead: string;
  /** タイミングの広さ・バットの太さ・しんの広さ・打球速度に、それぞれかける数 */
  timing: number;
  thick: number;
  meet: number;
  power: number;
  /** 打球の角度に足す数（度） */
  lift: number;
  /** ねらいの影のふちの色 */
  color: string;
};

export const SWINGS: readonly SwingSpec[] = [
  { id: "meet", name: "ミート", lead: "当てやすい。するどいライナー", timing: 1.3, thick: 1.35, meet: 1.25, power: 0.955, lift: -3, color: "#a6ecff" },
  { id: "normal", name: "ふつう", lead: "すなおなスイング", timing: 1, thick: 1, meet: 1, power: 1, lift: 0, color: "#fff6c4" },
  { id: "full", name: "フルスイング", lead: "当てにくい。当たれば、高く遠くへ", timing: 0.72, thick: 0.62, meet: 0.82, power: 1.055, lift: 6, color: "#ff9a80" },
];

export const swingOf = (id: SwingId): SwingSpec => SWINGS.find((s) => s.id === id) ?? SWINGS[1]!;
