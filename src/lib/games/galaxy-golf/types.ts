import type { BodyKind } from "./config";

/** 難易度。物理もルールも同じで、銀河（ステージ・きょうの銀河・番号）と、ねらいの線の長さがちがう */
export type Level = "normal" | "hard";

/** 星。orbit があれば (x, y) を中心に半径 orbit.r でまわる（w は1秒に進む角度、p ははじめの角度。ラジアン） */
export type Body = { k: BodyKind; x: number; y: number; r: number; orbit?: { r: number; w: number; p: number } };
export type Cloud = { x: number; y: number; r: number };
/** ちくわの2つの口。片方に入ると、同じ向き・同じ速さでもう片方から出る */
export type Warp = { ax: number; ay: number; bx: number; by: number };
export type Point = { x: number; y: number };

/** 銀河（コース）の形。bodies[0] がスタートの星、kind が home の星がゴール */
export type Course = {
  bodies: Body[];
  clouds: Cloud[];
  warps: Warp[];
  stars: Point[];
  /** スタートの星の上の、球を置く向き（0.1度きざみ） */
  tee: number;
  par: number;
};

/** 1打。角度（0.1度きざみ。0 が右、900 が下）と強さ（0〜200） */
export type Shot = { a: number; p: number };

/** 球が止まっているところ。(nx, ny) は星の中心から見た向き、t は銀河の時計（飛んでいるあいだだけ進む） */
export type Lie = { body: number; nx: number; ny: number; t: number };

export type FlightEnd = "goal" | "rest" | "hole" | "lost";

export type FlightEvent =
  | { t: number; type: "bounce"; body: number; x: number; y: number; speed: number }
  | { t: number; type: "star"; star: number; x: number; y: number }
  | { t: number; type: "warp"; x: number; y: number; tx: number; ty: number }
  | { t: number; type: "cloud"; x: number; y: number };

export type Flight = {
  end: FlightEnd;
  /** 飛んでいた秒数 */
  time: number;
  /** 終わったときの位置 */
  x: number;
  y: number;
  /** 着地したところ（goal は home の星の上）。まいごのときは null */
  lie: Lie | null;
  /** 取った金平糖（ビット） */
  stars: number;
  /** いちばん長くまわりをまわった角度の合計ではなく、進む向きが変わった量の合計（ラジアン）。きれいな曲がりの目安 */
  bend: number;
  bounces: number;
  warps: number;
  /** ホームの星の表面に、いちばん近づいた距離 */
  near: number;
};

/** 描画・再生用の記録（1歩ごとの位置） */
export type FlightTrace = Flight & { xs: Float32Array; ys: Float32Array; n: number; events: FlightEvent[]; t0: number };
