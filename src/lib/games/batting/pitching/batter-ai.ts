/**
 * 打者の考えかた（CPU の打者）
 * =============================================================
 * 1球ごとに「何を待つか」を先に決め（think）、球が来たら「振るか・いつ振るか・どこを振るか」を決める（react）。
 * 当たったあとは、打席で人が打つときとまったく同じ計算（contact.ts の meet）にかける。だから、打者にひいきはない。
 * まよいやクセは、試合の種（seed）と何球めかだけで決まる乱数から出すので、同じ試合・同じ投球なら、いつも同じ結果になる。
 * 人どうしの対戦では、react のかわりに、相手の人の振り（Swing）を入れればよい。
 */
import { batOf } from "../bats";
import { createRng, hashText } from "../cages";
import { BEST_DY } from "../config";
import { meet, reachY } from "../contact";
import { markAt, pitchTime } from "../pitch";
import { swingOf, type SwingId } from "../swings";
import type { Contact, Pitch, PitchKind } from "../types";
import type { Batter } from "./teams";
import { FRAME, HAND, throwOf } from "./throwing";

/** 速い球か、おそい球か（打者のねらいは、この2つに分ける） */
export type Pace = "fast" | "slow";
export const paceOf = (kind: PitchKind): Pace => (throwOf(kind).speed >= 122 ? "fast" : "slow");

/** 打者がこの球で待っているもの。show が true のときは、顔に出ている */
export type Guess = { kind: PitchKind; pace: Pace; show: boolean };

/** これまでに投げた球（新しいものが後ろ） */
export type Past = { kind: PitchKind; speed: number; x: number; y: number; /** この打席の球か */ now: boolean; strikes: number; balls: number };

export type Swing = { err: number; aim: { x: number; y: number }; swing: SwingId };
export type Reaction = { swing: Swing | null; contact: Contact | null };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** バットのはし（当たる広さの何倍か）。ここから外は、ファウルチップ */
const TIP = 0.62;
/** 平均 0・ばらつき 1 くらいの、山の形の乱数（±3 まで） */
const bell = (r: () => number) => (r() + r() + r() - 1.5) * 2;
const timeOf = (kind: PitchKind) => pitchTime({ speed: throwOf(kind).speed, from: HAND });

/** 打者が思う「ふつうはこう投げてくる」 */
function usual(kind: PitchKind, balls: number, strikes: number): number {
  const fast = kind === "straight" ? 5 : kind === "shoot" ? 0.9 : 0;
  if (balls >= 3 && strikes < 2) return fast ? fast * 2 : kind === "slider" ? 1 : 0.6;
  if (strikes === 2) return kind === "straight" ? 3 : kind === "slow" ? 0.2 : 1.5;
  return fast || (kind === "slow" ? 0.15 : 1.1);
}

/** 球が投げられる前に、何を待つかを決める */
export function think(batter: Batter, kinds: readonly PitchKind[], past: readonly Past[], count: { balls: number; strikes: number }, seed: string): Guess {
  const r = createRng(hashText(`${seed}:think`));
  const recent = past.slice(-9);
  const last = recent[recent.length - 1];
  const weights = kinds.map((k) => {
    let w = usual(k, count.balls, count.strikes);
    // 読む力：さいきん多い球・同じカウントで投げた球・同じ球のつぎに来た球を、おぼえている
    recent.forEach((p, i) => {
      if (p.kind !== k) return;
      const fresh = 0.5 + (0.5 * (i + 1)) / recent.length;
      w += batter.stats.read * fresh * 2.1;
      if (p.strikes === count.strikes && p.balls === count.balls) w += batter.stats.read * 1.6;
      if (last && i > 0 && recent[i - 1]!.kind === last.kind) w += batter.stats.read * 2.2;
    });
    return w;
  });
  let left = r() * weights.reduce((a, b) => a + b, 0);
  let kind = kinds[0]!;
  for (let i = 0; i < kinds.length; i += 1) {
    if ((left -= weights[i]!) < 0) {
      kind = kinds[i]!;
      break;
    }
  }
  return { kind, pace: paceOf(kind), show: r() < batter.honest };
}

/** わくから、どれだけ外か（m。中ならマイナス） */
const outside = (x: number, y: number) => Math.max(Math.abs(x) - FRAME.x, FRAME.low - y, y - FRAME.high);

/** 来た球に、どう反応するか */
export function react(batter: Batter, pitch: Pitch, guess: Guess, past: readonly Past[], count: { balls: number; strikes: number }, seed: string): Reaction {
  const r = createRng(hashText(`${seed}:react`));
  const { contact, power, eye, read } = batter.stats;
  const time = pitchTime(pitch);
  const same = guess.kind === pitch.kind;
  const near = guess.pace === paceOf(pitch.kind);
  const two = count.strikes === 2;

  /** 目のなれ（0〜1）：さいきんの6球に、同じ速さ・同じコースの球が多いほど、合わせやすい */
  const used = Math.min(1, past.slice(-6).reduce((n, p) => n + Math.exp(-(((p.x - pitch.x) / 0.16) ** 2) - ((p.y - pitch.y) / 0.18) ** 2 - ((p.speed - pitch.speed) / 9) ** 2), 0) / 4.5) * (0.45 + 0.55 * read);

  /* ---- 見きわめ：とちゅうの見えかたから、ストライクかどうかを決める ---- */
  const early = markAt(pitch, time * 0.42);
  const clear = 0.16 + 0.66 * eye + (same ? 0.12 : 0);
  const blur = 0.085 - 0.06 * eye;
  const seenX = early.x + (pitch.x - early.x) * clear + bell(r) * blur;
  const seenY = early.y + (pitch.y - early.y) * clear + bell(r) * blur;
  const out = outside(seenX, seenY) - (two ? 0.05 * (1 - 0.7 * eye) : 0);
  let want = two ? 0.95 : count.balls === 3 ? (count.strikes === 0 ? 0.12 : 0.62) : count.strikes === 0 && count.balls === 0 ? 0.5 : 0.7;
  if (!two) want += same ? 0.2 : near ? 0.06 : -0.2;
  const far = Math.hypot((pitch.x - batter.love.x) / 0.25, (pitch.y - 0.77 - batter.love.y) / 0.29);
  if (!two) want += 0.16 * (0.8 - far);
  if (batter.type === "free") want += 0.25;
  want = clamp(want, 0.04, 0.98);
  if (out > 0) want *= Math.exp(-out / (0.17 - 0.12 * eye));
  if (r() >= want) return { swing: null, contact: null };

  /* ---- いつ振るか：待っていた速さと、目にのこっている速さに、ひっぱられる ---- */
  const prev = past[past.length - 1];
  const eyes = prev?.now ? pitchTime({ speed: prev.speed, from: HAND }) : timeOf("straight");
  const expect = timeOf(guess.kind) * 0.72 + eyes * 0.28;
  // 見てから合わせる力。おそい球ほど、合わせる時間がある。チェンジアップは、うでの振りにだまされる
  const fix = clamp(0.6 + 0.27 * contact + 0.24 * Math.max(0, time - 0.72) - (pitch.kind === "change" && !same ? 0.1 : 0), 0, 0.94);
  const err = (expect - time) * (1 - fix) + bell(r) * (0.031 - 0.017 * contact) * (same ? 0.75 : 1) * (1 - 0.45 * used);

  /* ---- どこを振るか：曲がりを、どれだけ読めているか ---- */
  const times = past.filter((p) => p.kind === pitch.kind).length;
  const learn = clamp(0.3 + 0.42 * contact + (same ? 0.26 : 0) + 0.025 * Math.min(6, times), 0, 0.97);
  const mid = markAt(pitch, time * (0.52 + 0.1 * contact));
  const hard = (0.72 + 0.36 * far) * (1 + (pitch.speed - 125) / 130);
  const shake = (0.092 - 0.05 * contact) * hard * (same ? 0.85 : 1) * (1 - 0.55 * used);
  const loft = BEST_DY - 0.034 + 0.026 * power;
  const aim = {
    x: mid.x + (pitch.x - mid.x) * learn + bell(r) * shake * 1.3,
    y: mid.y + (pitch.y - mid.y) * learn - loft + bell(r) * shake,
  };
  const swing: SwingId = two ? "meet" : near && power > 0.42 && r() < power ? "full" : "normal";
  const hit = meet({ pitch, err, mode: "self", aim, hand: batter.hand, bat: batOf("wood"), swing: swingOf(swing), window: 1 });
  if (!hit) return { swing: { err, aim, swing }, contact: null };
  // バットのはしに当たった球は、うしろや横へのファウルになる
  const edge = (hit.dy - BEST_DY) / (reachY(batOf("wood"), swingOf(swing)) - BEST_DY);
  if (Math.abs(edge) > TIP) {
    const side = (batter.hand === "right" ? 1 : -1) * (err < 0 ? -1 : 1);
    const launch = { ev: 78 + 30 * r(), la: edge > 0 ? 38 + 30 * r() : -6, spray: side * (edge > 0 ? 100 + 65 * r() : 58 + 20 * r()), spin: 900, side: 0 };
    return { swing: { err, aim, swing }, contact: { ...hit, just: false, launch } };
  }
  // 試合の打球は、すこし外れた当たりでも、そこそこの速さで飛ぶ（ほんものの野球と同じくらい、ヒットになるように）
  const full = 150;
  const ev = full * (0.55 + 0.47 * Math.min(1.06, hit.launch.ev / full)) * (0.83 + 0.16 * power);
  return { swing: { err, aim, swing }, contact: { ...hit, launch: { ...hit.launch, ev } } };
}
