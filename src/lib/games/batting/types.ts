/** わんこバッティングセンターで使う、データの形 */

/** 場所の決まり：ホームベースが原点。x は右、y は上、z は手前（マシンも外野も z がマイナスのほう）。長さは m */
export type Vec = { x: number; y: number; z: number };

export type PitchKind = "straight" | "slow" | "curve" | "slider" | "fork" | "shoot" | "change";

export type Pitch = {
  kind: PitchKind;
  /** 表示する球速（km/h） */
  speed: number;
  /** ホームベースの上を通る場所（m） */
  x: number;
  y: number;
  /** 金のボール（点が2倍） */
  gold: boolean;
  /** 人が投げた球（ピッチャーの試合）の、手をはなれる場所。なければ、マシンのうで */
  from?: Vec;
  /** 曲がりの大きさ（球種の曲がりにかける数。左投げは x がマイナス）。なければ 1 */
  bend?: { x: number; y: number };
};

/** 右打ち・左打ち */
export type Hand = "right" | "left";
/** 打ちかた：self は「ねらって打つ」（バットの場所も合わせる。ふつうはこちら）、auto は「かんたん」（タイミングだけ） */
export type AimMode = "auto" | "self";

export type BatId =
  | "wood" | "metal" | "baguette" | "daikon" | "bone" | "negi" | "kanabo" | "gold"
  | "bamboo" | "ehomaki" | "hagoita" | "harisen" | "sanma" | "rocket" | "spring" | "galaxy";

export type TargetId = "machine" | "taiko" | "bell" | "balloonA" | "balloonB" | "screen" | "board" | "neko" | "daruma" | "tako" | "wheel";

/** バットに当たった瞬間の打球 */
export type Launch = {
  /** 打球速度（km/h） */
  ev: number;
  /** 打球角度（度。上がプラス） */
  la: number;
  /** 左右の向き（度。右がプラス。±45 がファウルライン） */
  spray: number;
  /** バックスピン（回転/分） */
  spin: number;
  /** 横の回転（回転/分。プラスで右へ曲がる） */
  side: number;
};

export type Contact = {
  launch: Launch;
  /** 当たりのよさ 0〜1 */
  quality: number;
  /** しんで打った（ジャストミート） */
  just: boolean;
  /** 球の中心が、バットの中心よりどれだけ上・先にあったか（m） */
  dy: number;
  dx: number;
};

export type FlightEvent = {
  /** 打ってからの秒 */
  t: number;
  type: "bounce" | "fence" | "target" | "over" | "catch";
  target?: TargetId;
  x: number;
  y: number;
  z: number;
  /** ぶつかった速さ（m/s） */
  speed: number;
};

/** 打球のぜんぶ（打った瞬間に、止まるまで計算しておく） */
export type Flight = {
  /** 1秒に TRACE_HZ 個の位置 */
  xs: Float32Array;
  ys: Float32Array;
  zs: Float32Array;
  n: number;
  time: number;
  events: FlightEvent[];
  fair: boolean;
  homer: boolean;
  /** 飛距離（m）：はじめて地面に着いた所まで。ホームランは、じゃまがなければ着いた所まで */
  carry: number;
  /** はじめて地面に着く場所と時刻（ホームランは、柵をこえてから） */
  land: { x: number; z: number; t: number };
  apex: number;
  /** フレブルが取れたか */
  caught: boolean;
  /** 当てた的 */
  hits: TargetId[];
};

/** ホームランが飛んだ向き（打席から見て） */
export type Way = "left" | "center" | "right";

export type ResultKind = "homer" | "long" | "hit" | "fly" | "ground" | "foul" | "miss" | "take";

/** 1球の結果 */
export type BallResult = {
  kind: ResultKind;
  points: number;
  carry: number;
  ev: number;
  la: number;
  spray: number;
  /** 当たる瞬間のずれ（秒。プラスは遅い）。振らなかったら null */
  err: number | null;
  just: boolean;
  gold: boolean;
  caught: boolean;
  hits: TargetId[];
  /** つづけて打っているときの倍率 */
  streak: number;
  /** いちばん高いところ（m） */
  apex: number;
  /** 飛んだ向き。前に飛ばなかったら null */
  way: Way | null;
  /** この球で、左・まんなか・右のホームランがそろった（広角打法） */
  wide: boolean;
  /** 打球マップ用：落ちた場所 */
  land: { x: number; z: number } | null;
};
