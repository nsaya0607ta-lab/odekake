/**
 * 打者の絵（2D）と、その関節の場所
 * =============================================================
 * 絵は `public/games/batting-center/hero.webp`（9まいのポーズを1まいにまとめたもの）と `hero-bust.webp`（ロビーの、大きい上半身）。
 * 選手は右を向き、せなか（8番）をこちらに見せている。投手が右にいる**左打ち**を、せなかから見た絵なので、そのまま使えるのは、真横から見るときだけ
 * （右打ちは、左右をひっくり返す）。打席（キャッチャーのうしろ）から見る形は、下の BACK と behind.ts で組み立てる。
 * バットは絵に入っていない（にぎりの場所 `hand` に、ゲームのバットを持たせる）。
 *
 * 関節の場所は、切りぬいた1まいの中のピクセル（左上が 0,0）。puppet.ts が、これをもとに絵を曲げて動かす。
 * 絵をかえたら、`python3 scripts/batting-hero.py bones 出力.png` で、骨を絵にかさねて見られる。
 */

/** 関節のならび（Pose も、この順に x, y がならぶ） */
export const JOINTS = ["pelvis", "neck", "head", "s1", "e1", "s2", "e2", "hand", "hipB", "kneeB", "ankleB", "toeB", "hipF", "kneeF", "ankleF", "toeF"] as const;
export type Joint = (typeof JOINTS)[number];

type P = readonly [number, number];
export type Art = {
  /** 絵の中の場所：x, y, はば, 高さ */
  rect: readonly [number, number, number, number];
  /** 絵の大きさをそろえる倍率（stand を 1 とする） */
  scale: number;
  /** 地面の高さ（スパイクの下） */
  ground: number;
  /** 骨の太さの倍率（体が大きくうつっている絵で、ふやす） */
  thick?: number;
  at: Record<Joint, P>;
};

export type FrameId = "stand" | "kick" | "load" | "start" | "low" | "mid" | "level" | "top" | "finish";

export const HERO_SRC = "/games/batting-center/hero.webp";
export const BUST_SRC = "/games/batting-center/hero-bust.webp";
export const SHEET = { w: 2204, h: 1304 } as const;
/** 絵の倍率：うしろ足が大きくうつっている4まいは、すこし小さくしてそろえる */
const BIG = 0.87;

export const ART: Record<FrameId, Art> = {
  /** かまえ */
  stand: {
    rect: [581, 690, 411, 600], scale: 1, ground: 588,
    at: { pelvis: [165, 272], neck: [200, 108], head: [205, 50], s1: [115, 135], e1: [58, 146], s2: [250, 135], e2: [205, 106], hand: [133, 68], hipB: [132, 300], kneeB: [76, 420], ankleB: [42, 535], toeB: [48, 580], hipF: [200, 300], kneeF: [303, 415], ankleF: [335, 535], toeF: [385, 575] },
  },
  /** 足を上げる */
  kick: {
    rect: [1000, 690, 290, 606], scale: 1, ground: 594,
    at: { pelvis: [122, 260], neck: [160, 100], head: [165, 45], s1: [75, 135], e1: [20, 142], s2: [210, 130], e2: [165, 100], hand: [88, 62], hipB: [120, 300], kneeB: [135, 430], ankleB: [106, 548], toeB: [140, 585], hipF: [135, 290], kneeF: [255, 245], ankleF: [232, 368], toeF: [252, 418] },
  },
  /** ふみこんで、バットをためる */
  load: {
    rect: [532, 8, 531, 639], scale: BIG, ground: 627,
    at: { pelvis: [220, 308], neck: [288, 130], head: [295, 60], s1: [172, 165], e1: [125, 182], s2: [328, 165], e2: [275, 130], hand: [186, 88], hipB: [175, 340], kneeB: [125, 480], ankleB: [46, 562], toeB: [50, 618], hipF: [260, 335], kneeF: [390, 442], ankleF: [440, 565], toeF: [490, 612] },
  },
  /** 振りだし：手が、むねの前へ */
  start: {
    rect: [1298, 690, 455, 566], scale: 1, ground: 552,
    at: { pelvis: [170, 252], neck: [225, 106], head: [255, 58], s1: [205, 150], e1: [215, 235], s2: [248, 130], e2: [258, 168], hand: [312, 186], hipB: [152, 300], kneeB: [150, 405], ankleB: [52, 490], toeB: [55, 535], hipF: [195, 295], kneeF: [300, 395], ankleF: [370, 507], toeF: [420, 545] },
  },
  /** 当たり（ひくい球） */
  low: {
    rect: [8, 690, 565, 533], scale: BIG, ground: 522,
    at: { pelvis: [250, 262], neck: [345, 122], head: [405, 60], s1: [342, 185], e1: [428, 250], s2: [410, 150], e2: [455, 215], hand: [530, 318], hipB: [240, 330], kneeB: [200, 405], ankleB: [66, 447], toeB: [72, 500], hipF: [245, 298], kneeF: [400, 308], ankleF: [380, 462], toeF: [412, 510] },
  },
  /** 当たり（まんなか） */
  mid: {
    rect: [1071, 8, 547, 656], scale: BIG, ground: 643,
    at: { pelvis: [225, 300], neck: [215, 128], head: [225, 60], s1: [255, 187], e1: [327, 248], s2: [278, 162], e2: [332, 202], hand: [434, 294], hipB: [215, 345], kneeB: [212, 490], ankleB: [72, 567], toeB: [58, 630], hipF: [285, 350], kneeF: [382, 472], ankleF: [455, 592], toeF: [500, 632] },
  },
  /** 当たり（たかい球） */
  level: {
    rect: [1761, 690, 433, 605], scale: 1, ground: 592,
    at: { pelvis: [170, 258], neck: [132, 106], head: [145, 50], s1: [162, 150], e1: [232, 177], s2: [186, 130], e2: [227, 143], hand: [348, 162], hipB: [160, 300], kneeB: [165, 445], ankleB: [52, 530], toeB: [55, 582], hipF: [215, 302], kneeF: [300, 432], ankleF: [350, 547], toeF: [395, 582] },
  },
  /** うでをのばしきる */
  top: {
    rect: [8, 8, 516, 674], scale: BIG, ground: 660,
    at: { pelvis: [240, 300], neck: [200, 122], head: [190, 56], s1: [262, 150], e1: [342, 145], s2: [272, 120], e2: [332, 110], hand: [450, 84], hipB: [225, 345], kneeB: [178, 490], ankleB: [62, 577], toeB: [32, 645], hipF: [290, 350], kneeF: [360, 490], ankleF: [430, 607], toeF: [470, 648] },
  },
  /** ふりぬき */
  finish: {
    rect: [1626, 8, 364, 629], scale: 1, ground: 616,
    at: { pelvis: [190, 262], neck: [120, 112], head: [110, 50], s1: [196, 130], e1: [240, 100], s2: [190, 102], e2: [214, 70], hand: [241, 44], hipB: [180, 310], kneeB: [140, 440], ankleB: [62, 532], toeB: [40, 600], hipF: [226, 312], kneeF: [246, 460], ankleF: [285, 567], toeF: [320, 605] },
  },
};

/**
 * すその線（ズボンとシャツのさかい目。絵の中のピクセル）。ここで、上半身と下半身に分ける。
 * 手や、上げたひざが、線をまたぐところは、よけて引く
 */
export const HEM: Record<FrameId, readonly P[]> = {
  stand: [[100, 256], [166, 266], [230, 262]],
  kick: [[60, 256], [100, 248], [130, 244], [158, 245], [172, 238], [190, 215], [290, 180]],
  load: [[150, 286], [224, 303], [300, 302]],
  start: [[135, 232], [180, 247], [225, 246]],
  low: [[215, 228], [250, 245], [312, 253], [380, 257], [410, 270], [435, 300], [480, 352], [565, 420]],
  mid: [[183, 288], [235, 287], [283, 272], [292, 284], [330, 310], [400, 350], [547, 380]],
  level: [[117, 252], [160, 250], [212, 236]],
  top: [[170, 287], [240, 289], [305, 281]],
  finish: [[128, 252], [188, 252], [250, 246]],
};

/**
 * 右打ちを、キャッチャーのうしろから見た上半身（`hero-back.webp`。`scripts/batting-hero.py back` で、上の絵から作る）。
 * もとの絵 `of` を左右にひっくり返して、頭をうしろ向きにしたもの。関節の場所も、もとの絵をひっくり返して使う
 */
export type BackId = "wait" | "cock" | "reach" | "wrap";
export const BACK_SRC = "/games/batting-center/hero-back.webp";
export const BACK_SHEET = { w: 1862, h: 325 } as const;
export const BACK: Record<BackId, { of: FrameId; rect: Art["rect"] }> = {
  /** かまえ・足を上げる */
  wait: { of: "stand", rect: [8, 8, 411, 272] },
  /** ふみこんで、ためる */
  cock: { of: "load", rect: [427, 8, 531, 309] },
  /** 打ったあと、うでが左へ */
  reach: { of: "top", rect: [966, 8, 516, 295] },
  /** ふりぬき */
  wrap: { of: "finish", rect: [1490, 8, 364, 258] },
};
export const backArt = (id: BackId): Art => {
  const { of, rect } = BACK[id];
  const art = ART[of];
  const at = Object.fromEntries(JOINTS.map((j) => [j, [rect[2] - art.at[j][0], art.at[j][1]]])) as unknown as Art["at"];
  return { ...art, rect, at };
};

/** ロビーの、大きい上半身（足は、もものところまで） */
export const BUST_SHEET = { w: 768, h: 1080 } as const;
const Z = 0.809;
const z = (x: number, y: number): P => [x * Z, y * Z];
export const BUST: Art = {
  rect: [0, 0, 768, 1080], scale: 1, ground: 1072, thick: 1.7,
  at: { pelvis: z(455, 1010), neck: z(585, 395), head: z(605, 170), s1: z(205, 495), e1: z(30, 515), s2: z(785, 495), e2: z(545, 375), hand: z(290, 240), hipB: z(330, 1130), kneeB: z(170, 1300), ankleB: z(150, 1320), toeB: z(130, 1330), hipF: z(580, 1130), kneeF: z(820, 1290), ankleF: z(850, 1310), toeF: z(880, 1325) },
};
