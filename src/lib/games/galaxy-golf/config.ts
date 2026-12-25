/**
 * まんまる銀河ゴルフの数字と、星の種類
 * =============================================================
 * 長さの単位は「銀河の目盛り」（画面では 1目盛り ≒ 1px）。銀河の大きさは FIELD。
 * ここの数字を変えると全部のステージの答えが変わるので、変えたら必ず
 *   node scripts/galaxy-golf.mjs verify
 * を通し、通らなければステージを作りなおす（docs/galaxy-golf.md）。
 */

export const FIELD = { w: 440, h: 680 } as const;
export const BALL_R = 6;

/** 物理の1歩（秒） */
export const DT = 1 / 120;
/** これより外へ出たら「まいご」（画面の外へ少し出ても、重力で帰ってこられる） */
export const LOST_MARGIN = 150;
/**
 * 遊ぶときの1打は、何秒飛んでもいい（ユーザー指定）。ブレーキも打ち切りもない。
 * 球はいつか自然に、着く・止まる・外へ出る（60ステージで約17万打ためして、いちばん長くて2分弱）。
 * この秒数は、万が一ぐるぐる回りつづけたときに、計算が終わらなくなるのを防ぐためだけのもの
 */
export const MAX_FLIGHT = 600;
/**
 * 銀河づくりと、パー・難しさの計算だけで使う決まり：9秒からブレーキ、20秒で打ち切り。
 * 変えると、60ステージの倍率・パーと、きょうの銀河・銀河番号の中身が変わってしまう
 */
export const GRADE_TIRED_AT = 9;
export const GRADE_MAX_FLIGHT = 20;

/** 角度は 0.1度きざみ（0〜3599）、強さは 0〜200 の整数。記録や挑戦状は、この2つの数だけで書ける */
export const ANGLE_STEPS = 3600;
export const POWER_STEPS = 200;
export const MIN_SPEED = 70;
export const MAX_SPEED = 390;

export function speedOf(power: number): number {
  return MIN_SPEED + ((MAX_SPEED - MIN_SPEED) * power) / POWER_STEPS;
}

/** 金平糖に当たったことにする距離 */
export const STAR_REACH = 17;
/** ちくわの穴の大きさ（中心からこの距離まで来たら、もう片方へ） */
export const WARP_R = 15;
/** わたあめ雲の中の、1秒あたりのブレーキ */
export const CLOUD_DRAG = 1.9;

export type BodyKind = "mikan" | "suika" | "daifuku" | "temari" | "dango" | "ume" | "mame" | "home";

export type BodySpec = {
  name: string;
  /** 重力の強さ（表面での加速度）。マイナスは押しかえす */
  g: number;
  /** はねかえり（ぶつかる速さの何倍で出ていくか） */
  bounce: number;
  /** ぶつかるたびに、横むきの速さが減るわりあい */
  grip: number;
  /** 作るときの半径のはば */
  r: [number, number];
  /** 図鑑に出す説明 */
  trait: string;
  lead: string;
};

export const BODIES: Record<BodyKind, BodySpec> = {
  mikan: { name: "みかん星", g: 330, bounce: 0.42, grip: 0.3, r: [22, 36], trait: "ふつうの重力", lead: "近くを通ると、球がくいっと曲がる。着地もしやすい、きほんの星。" },
  suika: { name: "すいか星", g: 400, bounce: 0.36, grip: 0.3, r: [44, 58], trait: "おもい重力", lead: "大きくて引っぱる力が強い。うしろを通せば、ぐるっとUターンもできる。" },
  daifuku: { name: "だいふく星", g: 250, bounce: 0, grip: 1, r: [22, 34], trait: "ぴたっとくっつく", lead: "さわったところに球がくっつく。中継地点にぴったり。" },
  temari: { name: "てまり星", g: 200, bounce: 0.94, grip: 0.04, r: [22, 34], trait: "よくはねる", lead: "いきおいのまま、はねかえる。角度をねらってバンクショット。" },
  dango: { name: "おだんご月", g: 330, bounce: 0.3, grip: 0.35, r: [13, 17], trait: "まわっている", lead: "球が飛んでいるあいだだけ動く月。通るタイミングも計算のうち。" },
  ume: { name: "うめぼし星", g: -900, bounce: 0.72, grip: 0.1, r: [18, 26], trait: "押しかえす", lead: "すっぱくて、球のほうがにげる。避けるように曲がるのを利用しよう。" },
  mame: { name: "くろまめホール", g: 15000, bounce: 0, grip: 0, r: [9, 9], trait: "のみこむ", lead: "小さいのに、ものすごい重力。すいこまれたら打ちなおし。" },
  home: { name: "いぬの星", g: 330, bounce: 0, grip: 1, r: [27, 33], trait: "ゴール！", lead: "フレブルが待っている星。どこに当たっても、走ってキャッチしてくれる。" },
};

/** くろまめホールは、半径より少し外でもう逃げられない */
export const HOLE_REACH = 5;

export const STAR_COUNT = 3;
/** 画面の予測線の長さ（秒） */
export const GUIDE_SECONDS = 1;
/** はじめの銀河だけは、すこし先まで見える */
export const GUIDE_SECONDS_EASY = 1.6;
/** 「むずかしい」は、半分だけ */
export const GUIDE_SECONDS_HARD = 0.5;
