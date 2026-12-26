/**
 * わんこバッティングセンターの数字
 * =============================================================
 * 変えたら `node scripts/batting.mjs verify` と `node scripts/batting.mjs bots` で確かめる（docs/batting-center.md）。
 */
import type { TargetId, Vec } from "./types";

/** 1ゲームの球数（ほんもののバッティングセンターと同じくらい） */
export const GAME_BALLS = 20;
/** 金のボール（点2倍）が来る球（1からかぞえる） */
export const GOLD_BALLS = [10, 20] as const;
/** ホームランダービー：ホームランでなかった球がこの数になったらおしまい */
export const DERBY_OUTS = 10;
/** 「かんたん」で打つときの、ダービーのはずれの数 */
export const DERBY_OUTS_EASY = 3;

/* ---------- 投球 ---------- */

/** マシンのうでから、球がはなれる場所 */
export const RELEASE: Vec = { x: -0.94, y: 2.88, z: -17.7 };
/** 画面の中の時間は、ほんものの何倍か（小さい画面でも見えるように、少しゆっくり） */
export const PACE = 1.35;
/** ストライクゾーン（m）。球はこの中（変化球は、すこし外にも）に来る */
export const ZONE = { x: 0.25, low: 0.48, high: 1.06 } as const;

/* ---------- スイング ---------- */

/** 指をはなしてから、バットが球の通り道に来るまで（秒） */
export const SWING_LEAD = 0.05;
/** ファウルラインに飛ぶずれ（秒）。これより大きいとファウル */
export const FAIR_WINDOW = 0.058;
/** これより大きくずれると空振り（FAIR_WINDOW の何倍か） */
export const TOUCH_RATIO = 1.65;
/** ジャストミートになるずれ（いちばん飛ぶタイミングから、FAIR_WINDOW の何倍か） */
export const JUST_RATIO = 0.22;
/**
 * いちばん飛ぶタイミングは、コースで変わる。ストライクゾーンのはしの球で、まんなかからどれだけずれるか（FAIR_WINDOW の何倍か）。
 * 内角は早めに引っぱり、外角はおそめに流すと、左右へも強く飛ぶ
 */
export const COURSE_SHIFT = 0.52;
/**
 * 「ねらって打つ」の当たる広さ（m）。画面に出ているバットの形に、球が重なれば当たる。
 * 上下は、バットの太さ（bats.ts の thick）に、球のぶん（BALL_TOUCH）を足したところまで。
 * 左右は、しんから先っぽ（TIP_REACH）・にぎりの手前（GRIP_REACH）まで
 */
export const BALL_TOUCH = 0.042;
export const TIP_REACH = 0.3;
export const GRIP_REACH = 0.42;
/** 当たる瞬間のバットは、先のほうがすこし下がっている（1m で何 m 下がるか） */
export const BAT_TILT = 0.1;
/** いちばん飛ぶ、上下のずれ（球の少し下をたたく。m） */
export const BEST_DY = 0.02;
/** 当たる瞬間の、バットのしんの速さ（km/h）。草野球で、よく振れる人くらい */
export const BAT_SPEED = 107.5;
/**
 * はねかえりの効率。ほんものの野球と同じ式で、打球の速さ ＝ これ × 球の速さ ＋（1＋これ）× バットの速さ。
 * 木のバットのしんで、だいたい 0.2。だから同じスイングなら、速い球ほど打球も速く、遠くへ飛ぶ
 */
export const BOUNCE = 0.2;
/** はねかえりのちがうバットどうしで、打球の速さが同じになる球の速さ（km/h） */
export const EVEN_SPEED = 110;
/** 球がホームベースに届くときの速さ（はなれたときの何倍か。空気でおそくなる。pitch.ts と同じ） */
export const PLATE_RATE = 0.9;
/** 「かんたん」（タイミングだけ）で打つとき、点にかける倍率 */
export const EASY_RATE = 1 / 3;

/* ---------- 打球 ---------- */

/** 打球を計算する細かさ（1秒に何回） */
export const STEP_HZ = 240;
/** 記録する細かさ（1秒に何個） */
export const TRACE_HZ = 60;
export const GRAVITY = 9.8;
/** 空気の重さ・球の大きさと重さをまとめた数（1/m） */
export const AIR = 0.01763;
export const BALL_RADIUS = 0.037;
/** 柵の高さ（m） */
export const FENCE_HEIGHT = 5;
/** 柵までの距離（m）。まんなかが深く、両はしが近い。angle はラジアン */
export function fenceAt(angle: number): number {
  const c = Math.cos(angle * 2);
  return 91 + 11 * (c > 0 ? c : 0);
}
/** フェアの角度（度） */
export const FAIR_DEG = 45;

/* ---------- フレブル（球ひろい） ---------- */

export const DOG_HOME = { x: 1.95, z: -17.9 } as const;
/** 走る速さ（m/s）と、走りだすまで（秒） */
export const DOG_SPEED = 13.5;
export const DOG_REACT = 0.3;

/* ---------- 的 ---------- */

export type TargetSpec = {
  id: TargetId;
  name: string;
  /** 当てたときの声 */
  shout: string;
  points: number;
  pos: Vec;
  /** ball は球の形、disc は打席のほうを向いた丸い板、box は四角い板 */
  shape: "ball" | "disc" | "box";
  r: number;
  /** box のたて（r はよこの半分） */
  h?: number;
  /** ゆれる大きさ（m）と、1往復の秒数 */
  sway?: { x: number; y: number; period: number };
  lead: string;
};

export const TARGETS: readonly TargetSpec[] = [
  { id: "machine", name: "ピッチングマシン", shout: "マシン直撃！", points: 500, pos: { x: 0, y: 1.8, z: -18.6 }, shape: "ball", r: 1.7, lead: "ひくい球を、ジャストで打ちかえす" },
  { id: "taiko", name: "大太鼓", shout: "ドドーン！", points: 800, pos: { x: -15.5, y: 7.2, z: -58.5 }, shape: "disc", r: 4, lead: "左中間のやぐらの上。ひくい球を、すこし早く" },
  { id: "bell", name: "つりがね", shout: "ゴォーン…！", points: 1000, pos: { x: 17, y: 9.8, z: -60 }, shape: "ball", r: 3.8, lead: "右中間のお堂。まんなかの球を、すこしおそく" },
  { id: "balloonA", name: "アドバルーン（赤）", shout: "バルーンに命中！", points: 1200, pos: { x: -19, y: 26, z: -72 }, shape: "ball", r: 4.2, sway: { x: 7, y: 1.6, period: 17 }, lead: "左よりの空で、ゆらゆら" },
  { id: "balloonB", name: "アドバルーン（きいろ）", shout: "バルーンに命中！", points: 1500, pos: { x: 20, y: 27, z: -82 }, shape: "ball", r: 4.2, sway: { x: 8, y: 1.8, period: 21 }, lead: "右よりの、もっと高い空で、ゆらゆら" },
  { id: "screen", name: "バックスクリーン", shout: "バックスクリーン直撃！", points: 1500, pos: { x: 0, y: 11, z: -112 }, shape: "box", r: 13, h: 5.6, lead: "まんなか深く。大きなスコアボード" },
  { id: "board", name: "ホームランの的", shout: "ホームランの的に命中！", points: 3000, pos: { x: 0, y: 22.4, z: -111 }, shape: "disc", r: 5, lead: "スコアボードの上で光る、丸い看板" },
  { id: "neko", name: "まねきねこ", shout: "福、いただきました！", points: 2000, pos: { x: -39, y: 9, z: -99.5 }, shape: "ball", r: 7, lead: "左の柵のむこうで、手まねき" },
  { id: "daruma", name: "大だるま", shout: "だるまに、目が入った！", points: 2500, pos: { x: -55, y: 7.6, z: -87 }, shape: "ball", r: 6.6, lead: "左の柵のむこう、はしのほう。右打ちなら、内角を引っぱって" },
  { id: "tako", name: "たこ焼きのたこ", shout: "たこが、目をまわした！", points: 2500, pos: { x: 58, y: 7.6, z: -83 }, shape: "ball", r: 6.6, lead: "右の柵のむこう、はしのほう。右打ちなら、外角を流して" },
  { id: "wheel", name: "観覧車", shout: "観覧車まで届いた！", points: 4000, pos: { x: 35, y: 18.5, z: -99 }, shape: "disc", r: 16, lead: "右の柵のむこう。大きく、すこしおそく" },
];

export const targetOf = (id: TargetId): TargetSpec => TARGETS.find((t) => t.id === id)!;

/** いまの的の場所（アドバルーンはゆれる）。time は、お店の時計（秒） */
export function targetPos(t: TargetSpec, time: number): Vec {
  if (!t.sway) return t.pos;
  const a = (time / t.sway.period) * Math.PI * 2 + (t.id === "balloonB" ? 2.1 : 0);
  return { x: t.pos.x + Math.sin(a) * t.sway.x, y: t.pos.y + Math.sin(a * 1.7 + 1) * t.sway.y, z: t.pos.z };
}
