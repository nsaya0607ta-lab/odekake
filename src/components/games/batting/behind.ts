/**
 * 打席（キャッチャーのうしろ）から見た、打者のかたち
 * =============================================================
 * もらった絵は、真横から見たもの。打席では投手が奥にいるので、そのまま立たせると、1塁のほうへ振っているように見えてしまう。
 * そこで、下半身は、足を前後（奥と手前）にひらいた形にたたみ、上半身は、うしろから見た絵（BACK）と、当たりの絵を組み合わせる。
 *
 *   かまえ・ためる：せなかを見せて、手は右の肩のところ → 当たり：手が右（ベースのほう）へ → うでが奥から左へ → 左の肩にまきつく
 *
 * 右打ちの形で作ってあり、左打ちは左右をひっくり返す。
 */
import { ART, backArt, type BackId, type FrameId } from "./hero-art";
import { J, type Pose, restOf } from "./puppet";

/** 見せる形：上半身の絵・下半身の絵・上半身のかたむき（度。プラスで右へ） */
export type CelId = FrameId | "reach" | "wrap";
type Cel = { up: BackId | FrameId; low: FrameId; lean: number };
export const CELS: Record<CelId, Cel> = {
  stand: { up: "wait", low: "stand", lean: 14 },
  kick: { up: "wait", low: "kick", lean: 11 },
  load: { up: "cock", low: "load", lean: 22 },
  start: { up: "start", low: "start", lean: 0 },
  low: { up: "low", low: "low", lean: 4 },
  mid: { up: "mid", low: "mid", lean: 18 },
  level: { up: "level", low: "level", lean: 18 },
  top: { up: "top", low: "top", lean: 14 },
  finish: { up: "wrap", low: "finish", lean: -16 },
  reach: { up: "reach", low: "top", lean: -8 },
  wrap: { up: "wrap", low: "finish", lean: -16 },
};
export const isBack = (id: BackId | FrameId): id is BackId => !(id in ART);

/** 横に 1 ひらいた足が、画面で右へ・上へ、どれだけずれるか（奥の足ほど、まんなかに寄って、上に見える） */
const ACROSS = 0.2;
const RISE = 0.3;
/** 目の高さ（絵のピクセル）。これより低いものほど、奥で上に見える */
const EYE = 790;
const UP = ["neck", "head", "s1", "e1", "s2", "e2", "hand"] as const;

function turn(cel: Cel): Pose {
  const low = restOf(ART[cel.low]);
  const up = restOf(isBack(cel.up) ? backArt(cel.up) : ART[cel.up]);
  const out = new Float32Array(low.length);
  // 手前の足首を 0 として、奥へいくほど、右上へ
  const x0 = low[J.ankleB]!;
  const put = (j: number, x: number, y: number, dx = 0) => {
    const d = x - x0;
    out[j] = d * ACROSS + dx;
    out[j + 1] = y + d * RISE * (1 - y / EYE);
  };
  put(J.pelvis, low[J.pelvis]!, low[J.pelvis + 1]!, 10);
  for (const [hip, knee, ankle, toe] of [[J.hipB, J.kneeB, J.ankleB, J.toeB], [J.hipF, J.kneeF, J.ankleF, J.toeF]] as const) {
    out[hip] = out[0]! + (low[hip]! - low[0]!) * 0.6;
    out[hip + 1] = out[1]! + low[hip + 1]! - low[1]! + (low[hip]! - low[0]!) * RISE * 0.5;
    put(knee, low[knee]!, low[knee + 1]!, 14);
    put(ankle, low[ankle]!, low[ankle + 1]!);
    // つま先は、ベースのほう（右）を向いたまま
    out[toe] = out[ankle]! + low[toe]! - low[ankle]!;
    out[toe + 1] = out[ankle + 1]! + low[toe + 1]! - low[ankle + 1]!;
  }
  const a = (cel.lean * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  for (const id of UP) {
    const j = J[id];
    const x = up[j]! - up[0]!;
    const y = up[j + 1]! - up[1]!;
    out[j] = out[0]! + x * c + y * s;
    out[j + 1] = out[1]! + y * c - x * s;
  }
  return out;
}

export const BEHIND = Object.fromEntries((Object.keys(CELS) as CelId[]).map((id) => [id, turn(CELS[id])])) as Record<CelId, Pose>;
