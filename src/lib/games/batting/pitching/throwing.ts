/**
 * 投げる計算：球種・ねらい・リリースのタイミングから、球を決める
 * =============================================================
 * くじ引きはない。同じねらいを、同じタイミングで投げれば、いつも同じ球になる。
 * ・ぴったりなら、ねらったところへ、いちばん速く、よく曲がる
 * ・早いと高めへ（すっぽ抜け）、おそいと低めへ（引っかけ）それる。大きくずれると、曲がらない、あまい球になる
 */
import { ZONE } from "../config";
import type { Hand, Pitch, PitchKind, Vec } from "../types";

export type ThrowSpec = {
  id: PitchKind;
  name: string;
  /** ボタンに出す短い名前 */
  short: string;
  lead: string;
  /** 元気いっぱいのときの速さ（km/h） */
  speed: number;
  /** ふりかぶってから、はなすまでの長さ（TEMPO の何倍か） */
  tempo: number;
  /** 1球で使うスタミナ（1 がまんたん） */
  cost: number;
  /** おぼえるのに必要な、ピッチャーのスタンプの数 */
  need: number;
  color: string;
};

export const THROWS: readonly ThrowSpec[] = [
  { id: "straight", name: "ストレート", short: "まっすぐ", lead: "いちばん速い。おそい球のあとに投げると、もっと速く見える", speed: 141, tempo: 1, cost: 0.016, need: 0, color: "#ff5b45" },
  { id: "curve", name: "カーブ", short: "カーブ", lead: "大きく曲がって落ちる。タイミングをはずせる", speed: 106, tempo: 1.12, cost: 0.015, need: 0, color: "#4fa8ff" },
  { id: "slider", name: "スライダー", short: "スライダー", lead: "手もとで、横へすべる。はしからボールへにげる球で空振りをとる", speed: 126, tempo: 1.04, cost: 0.018, need: 0, color: "#ffb02e" },
  { id: "change", name: "チェンジアップ", short: "チェンジ", lead: "まっすぐと同じうでの振りで、おそい球。まっすぐのあとに", speed: 112, tempo: 1, cost: 0.014, need: 0, color: "#3fbf7f" },
  { id: "shoot", name: "シュート", short: "シュート", lead: "スライダーと反対へ曲がる。つまらせて、ゴロを打たせる", speed: 133, tempo: 1.02, cost: 0.018, need: 2, color: "#e86fae" },
  { id: "fork", name: "フォーク", short: "フォーク", lead: "ストライクに見えて、すとんと落ちる。追いこんでからの決め球", speed: 129, tempo: 0.96, cost: 0.023, need: 4, color: "#8d6bf0" },
  { id: "slow", name: "超スローボール", short: "超スロー", lead: "空からふってくる、とんでもなくおそい球。読まれると、あぶない", speed: 68, tempo: 1.2, cost: 0.008, need: 7, color: "#9aa7b4" },
];
export const throwOf = (id: PitchKind): ThrowSpec => THROWS.find((t) => t.id === id) ?? THROWS[0]!;

/** ふりかぶってから、はなすまで（秒） */
export const TEMPO = 1.08;
/** ランナーがいるときは、すこし速いモーションになる */
export const QUICK = 0.88;
/** 「おしい」までのずれ（秒）。これをこえると、大きくそれる */
export const RELEASE_WINDOW = 0.095;
/** ぴったり（ナイスリリース）になるずれ（RELEASE_WINDOW の何倍か） */
export const PERFECT = 0.25;
/** これだけおくれても、はなさなかったら、かってにすっぽ抜ける（秒） */
export const TOO_LATE = 0.15;
/** ねらえるところ（m） */
export const AIM_AREA = { x: 0.46, low: 0.24, high: 1.32 } as const;

/** 球がはなれる場所（右投げ・オーバースロー。左投げは x が反対） */
export const HAND: Vec = { x: -0.42, y: 1.74, z: -17.35 };

/** 投げかた。うでの高さで、球のはなれる場所・速さ・曲がりが変わる（どれか1つだけが、いつも得にならないように） */
export type FormId = "over" | "side" | "under";
export type Form = {
  id: FormId;
  name: string;
  lead: string;
  /** 速さ・横の曲がり・たての曲がり・1球のつかれに、それぞれかける数 */
  speed: number;
  bendX: number;
  bendY: number;
  cost: number;
  /** 球がはなれる場所（右投げ） */
  from: Vec;
};
export const FORMS: readonly Form[] = [
  { id: "over", name: "オーバー", lead: "まっすぐが、いちばん速い。上からの角度で、落ちる球もいきる", speed: 1, bendX: 1, bendY: 1, cost: 1, from: HAND },
  { id: "side", name: "サイド", lead: "横から、ぐいっと。スライダーとシュートが、大きく曲がる", speed: 0.98, bendX: 1.24, bendY: 0.9, cost: 0.95, from: { x: -0.86, y: 1.08, z: -17.3 } },
  { id: "under", name: "アンダー", lead: "地面すれすれから、うき上がる。おそいけれど、つかれにくい", speed: 0.95, bendX: 1.14, bendY: 1.14, cost: 0.85, from: { x: -0.62, y: 0.4, z: -17.2 } },
];
export const formOf = (id: FormId): Form => FORMS.find((f) => f.id === id) ?? FORMS[0]!;

/** その人の、うでの力。CPU のピッチャーは、チームごとにちがう（人が投げるときは、いつも PLAIN） */
export type Arm = { speed: number; bend: number };
export const PLAIN: Arm = { speed: 1, bend: 1 };

/** ストライク：球のまんなかが、画面のわくの中を通ったら */
export const FRAME = { x: ZONE.x + 0.05, low: ZONE.low - 0.05, high: ZONE.high + 0.05 } as const;
export const isStrike = (p: { x: number; y: number }): boolean => Math.abs(p.x) <= FRAME.x && p.y >= FRAME.low && p.y <= FRAME.high;

export type Grade = "perfect" | "good" | "off" | "wild";

/** スタミナ（1〜0）で、タイミングの広さ・速さ・曲がりが、すこしずつへる */
export const releaseWindow = (stamina: number): number => RELEASE_WINDOW * (0.76 + 0.24 * stamina);

/** はなすタイミングのよさ。err は秒（プラスはおそい。null は、はなしそこねた） */
export function gradeOf(err: number | null, stamina: number): Grade {
  const n = err === null ? 9 : Math.abs(err) / releaseWindow(stamina);
  return n <= PERFECT ? "perfect" : n <= 0.62 ? "good" : n <= 1.12 ? "off" : "wild";
}

export type Throwing = { kind: PitchKind; aim: { x: number; y: number }; err: number | null; stamina: number; hand: Hand; form?: FormId; arm?: Arm };

export type Thrown = { pitch: Pitch; grade: Grade; /** ねらいから、どれだけそれたか（m） */ miss: number; /** タイミングのずれ（はばを 1 として。マイナスは早い） */ timing: number };

export function throwBall(t: Throwing): Thrown {
  const spec = throwOf(t.kind);
  const side = t.hand === "right" ? 1 : -1;
  const form = formOf(t.form ?? "over");
  const arm = t.arm ?? PLAIN;
  const n = t.err === null ? 1.7 : Math.max(-1.7, Math.min(1.7, t.err / releaseWindow(t.stamina)));
  const a = Math.abs(n);
  const grade = gradeOf(t.err, t.stamina);
  // ぴったりのはばの中なら、ずれない。そこから先は、だんだん大きく
  const over = Math.max(0, a - PERFECT);
  const miss = grade === "wild" ? 0.24 + 0.05 * over : 0.12 * over + 0.16 * over * over;
  // 早いと、投げる手のほうの高めへ。おそいと、反対がわの低めへ
  const [dx, dy] = n < 0 ? [-0.55 * side, 0.835] : [0.5 * side, -0.866];
  let x = t.aim.x + dx * miss;
  let y = t.aim.y + dy * miss;
  if (grade === "wild") {
    // 大きくずれた球は、まんなかへ入ってしまう（失投）
    x += (0 - x) * 0.6;
    y += (0.82 - y) * 0.6;
  }
  const speed = spec.speed * form.speed * arm.speed * (0.93 + 0.07 * t.stamina) * (grade === "perfect" ? 1.03 : 1 - 0.035 * Math.min(1.5, over));
  const bend = arm.bend * (grade === "perfect" ? 1.12 : 1 - 0.42 * Math.min(1.45, over)) * (0.86 + 0.14 * t.stamina);
  return {
    pitch: { kind: t.kind, speed: Math.round(speed), x, y: Math.max(0.12, y), gold: false, from: { x: form.from.x * side, y: form.from.y, z: form.from.z }, bend: { x: bend * form.bendX * side, y: bend * form.bendY } },
    grade,
    miss,
    timing: n,
  };
}

/** 1球投げたあとのスタミナ。ぴったりの球は、つかれにくい */
export const tire = (stamina: number, kind: PitchKind, grade: Grade, form: FormId = "over"): number => Math.max(0, stamina - throwOf(kind).cost * formOf(form).cost * (grade === "perfect" ? 0.6 : 1));
/** 回のあいだの休み */
export const rest = (stamina: number): number => Math.min(1, stamina + 0.14);

/** この球の、ふりかぶってからはなすまで（秒） */
export const windupTime = (kind: PitchKind, runners: boolean): number => TEMPO * throwOf(kind).tempo * (runners ? QUICK : 1);
