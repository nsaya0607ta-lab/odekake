/**
 * 試合の進行：カウント・アウト・ランナー・点・イニング
 * =============================================================
 * いまの状況（Match）に投球を1つ足すと、つぎの状況と、画面に見せるできごと（Turn）が返る。もとの状況は変えない。
 * 画面や時計は使わない。同じ種（seed）で同じ投球をすれば、いつも同じ試合になる（対戦・リプレイ・テストに使える）。
 */
import { fly } from "../flight";
import type { Contact, Flight, Hand, Pitch, PitchKind } from "../types";
import { type Guess, type Past, react, type Reaction, think } from "./batter-ai";
import { type Play, runPlay, type Runner } from "./defense";
import { type Batter, type Side, type SideId, type Team, teamOf, TEAMS } from "./teams";
import { type Arm, type FormId, type Grade, isStrike, PLAIN, rest, throwBall, type Thrown, tire } from "./throwing";

/** 投げるイニングの数 */
export const INNINGS = 3;
/** この点を取られたら、試合はそこまで */
export const MERCY = 10;

export type Tally = { pitches: number; strikes: number; ks: number; walks: number; hits: number; homers: number; perfect: number; top: number };

/** 投げる人：利き手・投げかた・うでの力・投げられる球 */
export type Mound = { hand: Hand; form: FormId; arm: Arm; kinds: readonly PitchKind[] };

export type Match = Mound & {
  /** 打つチーム */
  team: SideId;
  seed: number;
  /** 何回まで投げるか・何点取られたらおわりか（表と裏のある試合では、game.ts がおわりを決めるので、どちらも無限） */
  innings: number;
  mercy: number;
  /** 1つの回にこれだけ点が入ったら、アウトが3つでなくてもチェンジ */
  cap: number;
  inning: number;
  outs: number;
  balls: number;
  strikes: number;
  bases: (Runner | null)[];
  runs: number;
  /** 回ごとの失点 */
  line: number[];
  /** 打順（0〜8） */
  order: number;
  stamina: number;
  past: Past[];
  tally: Tally;
  over: boolean;
};

/** 審判の声 */
export type Call = "ball" | "strike" | "swing" | "foul" | "inplay";
/** 打席の終わりかた */
export type Finish = "strikeout" | "looking" | "walk" | "out" | "hit" | null;

export type Turn = {
  batter: Batter;
  guess: Guess;
  pitch: Pitch;
  grade: Grade;
  miss: number;
  /** リリースのずれ（はばを 1 として。マイナスは早い） */
  timing: number;
  reaction: Reaction;
  contact: Contact | null;
  flight: Flight | null;
  play: Play | null;
  call: Call;
  finish: Finish;
  /** この球で入った点・アウトの数 */
  scored: number;
  outs: number;
  /** この打席で、これが何球めか */
  pitches: number;
  /** チェンジになったか */
  change: boolean;
  /** 投げる前のランナー（ピンチだったか、を見るため） */
  before: { bases: (Runner | null)[]; outs: number; balls: number; strikes: number; inning: number };
};

export function newMatch(team: SideId, seed: number, hand: Hand, kinds: readonly PitchKind[], more: Partial<Pick<Match, "form" | "arm" | "innings" | "mercy" | "cap">> = {}): Match {
  return { team, seed, hand, kinds, form: "over", arm: PLAIN, innings: INNINGS, mercy: MERCY, cap: MERCY, ...more, inning: 1, outs: 0, balls: 0, strikes: 0, bases: [null, null, null], runs: 0, line: [0], order: 0, stamina: 1, past: [], tally: { pitches: 0, strikes: 0, ks: 0, walks: 0, hits: 0, homers: 0, perfect: 0, top: 0 }, over: false };
}

export const lineupOf = (m: Match): Side => teamOf(m.team);
/** 相手のチーム（こちらが投げているとき） */
export const foeOf = (m: Match): Team => TEAMS.find((t) => t.id === m.team) ?? TEAMS[0]!;
export const batterOf = (m: Match): Batter => teamOf(m.team).lineup[m.order]!;
const keyOf = (m: Match) => `${m.seed}:${m.tally.pitches}`;

/** いまの打者が、つぎの球で待っているもの（投げる前に決まっている） */
export const guessOf = (m: Match): Guess => think(batterOf(m), m.kinds, m.past, m, keyOf(m));

export type ThrowInput = { kind: PitchKind; aim: { x: number; y: number }; /** リリースのずれ（秒）。null は、はなしそこねた */ err: number | null };

/** この投げかたで、どんな球になるか（打つ人の答えを待つあいだに、先に球だけを知りたいとき） */
export const pitchOf = (m: Match, input: ThrowInput): Thrown => throwBall({ ...input, stamina: m.stamina, hand: m.hand, form: m.form, arm: m.arm });

/** 1球投げる。swing に相手の人の振りを入れると、CPU の打者のかわりになる（対戦用） */
export function throwPitch(m: Match, input: ThrowInput, swing?: (pitch: Pitch) => Reaction): { match: Match; turn: Turn } {
  const batter = batterOf(m);
  const guess = guessOf(m);
  const { pitch, grade, miss, timing } = pitchOf(m, input);
  const reaction = swing ? swing(pitch) : react(batter, pitch, guess, m.past, m, keyOf(m));
  const runner: Runner = { id: m.order, legs: batter.stats.legs };
  const flight = reaction.contact ? fly(reaction.contact.launch, { x: pitch.x, y: pitch.y, z: 0.12 }, { wind: { x: 0, z: 0 }, clock: 0, plain: true }) : null;
  const play = flight ? runPlay(flight, { outs: m.outs, bases: m.bases, batter: runner }) : null;
  const strike = isStrike(pitch);
  const call: Call = play ? (play.kind === "foul" ? "foul" : "inplay") : reaction.swing ? "swing" : strike ? "strike" : "ball";

  const n: Match = {
    ...m,
    bases: [...m.bases],
    line: [...m.line],
    past: [...m.past, { kind: pitch.kind, speed: pitch.speed, x: pitch.x, y: pitch.y, now: true, strikes: m.strikes, balls: m.balls }],
    stamina: tire(m.stamina, pitch.kind, grade, m.form),
    tally: { ...m.tally, pitches: m.tally.pitches + 1, strikes: m.tally.strikes + (call === "ball" ? 0 : 1), perfect: m.tally.perfect + (grade === "perfect" ? 1 : 0), top: Math.max(m.tally.top, pitch.speed) },
  };
  let finish: Finish = null;
  let scored = 0;
  let outs = 0;

  if (call === "ball") {
    n.balls += 1;
    if (n.balls === 4) {
      finish = "walk";
      n.tally.walks += 1;
      // おし出し
      const [a, b, c] = m.bases;
      if (a && b && c) scored = 1;
      n.bases = a ? (b ? [runner, a, b] : [runner, a, c ?? null]) : [runner, b ?? null, c ?? null];
    }
  } else if (call === "foul") {
    n.strikes = Math.min(2, n.strikes + 1);
  } else if (call === "inplay") {
    outs = play!.outs.length;
    scored = play!.score;
    n.bases = [...play!.after];
    finish = play!.hit ? "hit" : "out";
    if (play!.hit) n.tally.hits += 1;
    if (play!.hit === 4) n.tally.homers += 1;
  } else {
    n.strikes += 1;
    if (n.strikes === 3) {
      finish = call === "strike" ? "looking" : "strikeout";
      outs = 1;
      n.tally.ks += 1;
    }
  }

  n.outs += outs;
  n.runs += scored;
  n.line[n.inning - 1] = (n.line[n.inning - 1] ?? 0) + scored;
  let change = false;
  if (finish) {
    n.balls = n.strikes = 0;
    n.order = (n.order + 1) % 9;
    n.past = n.past.map((p) => (p.now ? { ...p, now: false } : p)).slice(-24);
  }
  if (n.outs >= 3 || n.line[n.inning - 1]! >= n.cap) {
    change = true;
    n.outs = 0;
    n.balls = n.strikes = 0;
    n.bases = [null, null, null];
    if (n.inning >= n.innings) n.over = true;
    else {
      n.inning += 1;
      n.line.push(0);
      n.stamina = rest(n.stamina);
    }
  }
  if (n.runs >= n.mercy) n.over = true;
  return {
    match: n,
    turn: { batter, guess, pitch, grade, miss, timing, reaction, contact: reaction.contact, flight, play, call, finish, scored, outs, pitches: 1 + m.past.filter((p) => p.now).length, change, before: { bases: m.bases, outs: m.outs, balls: m.balls, strikes: m.strikes, inning: m.inning } },
  };
}
