/**
 * 銀河の解析：ありえる1打を総当たりして、クリアのしかた・むずかしさ・きれいな軌道を調べる
 * =============================================================
 * ・どれも本番と同じ物理（physics.ts）で計算する。だから「クリアできる」と出たものは、本当にクリアできる
 * ・時間のかかるものは generator（function*）にして、とちゅうで yield する。
 *   画面では runSliced で少しずつ進め（指の動きを止めない）、スクリプトでは runNow で一気に終わらせる
 */
import { ANGLE_STEPS, BALL_R, POWER_STEPS, STAR_COUNT } from "./config";
import { datan2, TAU } from "./dmath";
import { canShoot, createWorld, fly, teeLie, type World } from "./physics";
import { airOf } from "./points";
import type { Course, Flight, Lie, Shot } from "./types";

export type Work<T> = Generator<number, T, void>;

export function runNow<T>(work: Work<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** 1コマに budgetMs だけ進める。signal で止めると null */
export function runSliced<T>(work: Work<T>, opts: { budgetMs?: number; onProgress?: (shots: number) => void; signal?: AbortSignal } = {}): Promise<T | null> {
  const budget = opts.budgetMs ?? 9;
  return new Promise((resolve) => {
    let shots = 0;
    const tick = () => {
      if (opts.signal?.aborted) return resolve(null);
      const until = performance.now() + budget;
      do {
        const step = work.next();
        if (step.done) return resolve(step.value);
        shots += step.value;
      } while (performance.now() < until);
      opts.onProgress?.(shots);
      setTimeout(tick, 4);
    };
    tick();
  });
}

export function angleStepsOf(nx: number, ny: number): number {
  const a = Math.floor((datan2(ny, nx) / TAU) * ANGLE_STEPS + 0.5);
  return ((a % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS;
}

export function wrapAngle(a: number): number {
  return ((a % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS;
}

export type Scan = {
  /** 地面から見て打てる向き（中央が真上） */
  angles: number[];
  powers: number[];
  /** angles × powers の結果（行が強さ） */
  cells: (Flight | null)[];
  goals: number;
  shots: number;
};

/** 止まっているところから打てる1打を、格子状にぜんぶ試す */
export function* scan(w: World, lie: Lie, stepA: number, stepP: number, taken = 0): Work<Scan> {
  const mid = angleStepsOf(lie.nx, lie.ny);
  const half = Math.floor(870 / stepA);
  const angles: number[] = [];
  const powers: number[] = [];
  for (let i = -half; i <= half; i += 1) angles.push(wrapAngle(mid + i * stepA));
  for (let p = POWER_STEPS; p >= 0; p -= stepP) powers.push(p);
  const cells: (Flight | null)[] = [];
  let goals = 0;
  for (const p of powers) {
    for (const a of angles) {
      const shot = { a, p };
      if (!canShoot(lie, shot)) {
        cells.push(null);
        continue;
      }
      const f = fly(w, lie, shot, taken);
      if (f.end === "goal") goals += 1;
      cells.push(f);
    }
    yield angles.length;
  }
  return { angles, powers, cells, goals, shots: cells.length };
}

/** 人の手のぶれ：角度は標準偏差 1.4度、強さは 5（2.5%）くらい。25通りの重みつき */
const NOISE_A = [-24, -12, 0, 12, 24];
const NOISE_P = [-9, -4, 0, 4, 9];
const NOISE_W = [0.09, 0.24, 0.34, 0.24, 0.09];

/** 手がぶれても入る確率（0〜1）。ok に「うまくいった」の条件を渡す */
export function sureness(w: World, lie: Lie, shot: Shot, ok: (f: Flight) => boolean, taken = 0): number {
  let sum = 0;
  for (let i = 0; i < NOISE_A.length; i += 1) {
    for (let j = 0; j < NOISE_P.length; j += 1) {
      const s = { a: wrapAngle(shot.a + NOISE_A[i]!), p: Math.max(0, Math.min(POWER_STEPS, shot.p + NOISE_P[j]!)) };
      if (!canShoot(lie, s)) continue;
      if (ok(fly(w, lie, s, taken))) sum += NOISE_W[i]! * NOISE_W[j]!;
    }
  }
  return sum;
}

export const isGoal = (f: Flight): boolean => f.end === "goal";

/** 格子の中で、まわりも成功しているマスほど高い点（ざっくりした「ぶれに強い」目安）。高い順に返す */
export function rankCells(s: Scan, ok: (f: Flight) => boolean): { shot: Shot; flight: Flight; score: number }[] {
  const cols = s.angles.length;
  const rows = s.powers.length;
  const good = s.cells.map((f) => (f && ok(f) ? 1 : 0));
  const out: { shot: Shot; flight: Flight; score: number }[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      if (!good[i]) continue;
      let score = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
          score += good[rr * cols + cc]! * (dr === 0 && dc === 0 ? 2 : dr === 0 || dc === 0 ? 1 : 0.6);
        }
      }
      out.push({ shot: { a: s.angles[c]!, p: s.powers[r]! }, flight: s.cells[i]!, score });
    }
  }
  // 同じ点のときも順番が決まるように、角度と強さでも並べる
  return out.sort((a, b) => b.score - a.score || a.shot.p - b.shot.p || a.shot.a - b.shot.a);
}

type Spot = { shot: Shot; lie: Lie; size: number };

/** 着地できるところを、近いものどうしでまとめる（金平糖を多くひろえて、ぶれに強い順） */
export function landingSpots(s: Scan, limit: number): Spot[] {
  const ranked = rankCells(s, (f) => f.end === "rest");
  for (const r of ranked) r.score += countBits(r.flight.stars) * 3;
  ranked.sort((a, b) => b.score - a.score || a.shot.p - b.shot.p || a.shot.a - b.shot.a);
  const spots: Spot[] = [];
  for (const r of ranked) {
    const lie = r.flight.lie!;
    const same = spots.find((o) => o.lie.body === lie.body && o.lie.nx * lie.nx + o.lie.ny * lie.ny > 0.88);
    if (same) {
      same.size += 1;
      continue;
    }
    if (spots.length < limit) spots.push({ shot: r.shot, lie, size: 1 });
  }
  return spots;
}

export function countBits(bits: number): number {
  let n = 0;
  for (let b = bits; b; b >>= 1) n += b & 1;
  return n;
}

/** 金平糖のとりのこし */
export function missing(got: number): number {
  return STAR_COUNT - countBits(got);
}

/** 1打でスコアを max 以下にできるか（打った数 used に、この1打と、とりのこしを足す） */
const within = (taken: number, used: number, max: number) => (f: Flight): boolean => f.end === "goal" && used + 1 + missing(taken | f.stars) <= max;

const sameSpot = (spot: Lie) => (f: Flight): boolean => f.end === "rest" && f.lie!.body === spot.body && f.lie!.nx * spot.nx + f.lie!.ny * spot.ny > 0.8;

/** 条件に合う1打のうち、手がぶれてもいちばん成功しやすいもの */
export function* surest(w: World, lie: Lie, s: Scan, ok: (f: Flight) => boolean, tries: number, taken = 0): Work<{ shot: Shot; sure: number } | null> {
  let best: { shot: Shot; sure: number } | null = null;
  for (const r of rankCells(s, ok).slice(0, tries)) {
    const sure = sureness(w, lie, r.shot, ok, taken);
    if (!best || sure > best.sure) best = { shot: r.shot, sure };
    yield 25;
    if (best.sure > 0.97) break;
  }
  return best;
}

/**
 * パー：手が少しぶれる人が、ねらってとれるスコア（2〜4）。
 * 「1打」か「どこかに着地してもう1打」で、そのスコア以下にできる確かさが、半分くらいあるところ。
 */
export function* parOf(course: Course, fine = false): Work<{ par: number; sure2: number; sure3: number }> {
  const w = createWorld(course, true);
  const tee = teeLie(course);
  const first = yield* scan(w, tee, fine ? 10 : 20, fine ? 5 : 10);
  const sure = { 2: 0, 3: 0 };
  for (const max of [2, 3] as const) sure[max] = (yield* surest(w, tee, first, within(0, 0, max), fine ? 20 : 5))?.sure ?? 0;
  for (const spot of landingSpots(first, fine ? 16 : 5)) {
    const f = fly(w, tee, spot.shot);
    if (f.end !== "rest") continue;
    const land = sureness(w, tee, spot.shot, sameSpot(f.lie!));
    yield 26;
    if (land < 0.3) continue;
    const next = yield* scan(w, f.lie!, fine ? 20 : 40, fine ? 10 : 20, f.stars);
    for (const max of [2, 3] as const) {
      const r = yield* surest(w, f.lie!, next, within(f.stars, 1, max), 4, f.stars);
      if (r && land * r.sure > sure[max]) sure[max] = land * r.sure;
    }
  }
  return { par: sure[2] >= 0.5 ? 2 : sure[3] >= 0.42 ? 3 : 4, sure2: sure[2], sure3: sure[3] };
}

export type Advice = { shots: Shot[]; cost: number };

/**
 * つぎの1打のおすすめ（ヒント）。
 * 「入るまでの打数の見込み（1÷確かさ）＋とりのこし」がいちばん小さくなるものをえらぶ。
 * 直接ねらうか、打ちやすいところへ着地してからもう1打か、をくらべる。
 */
export function* advise(w: World, lie: Lie, taken: number, known: readonly Shot[] = []): Work<Advice | null> {
  const s = yield* scan(w, lie, 15, 8, taken);
  let best: Advice | null = null;
  const consider = (shots: Shot[], cost: number) => {
    if (!best || cost < best.cost) best = { shots, cost };
  };
  for (const shot of known) {
    if (!canShoot(lie, shot)) continue;
    const f = fly(w, lie, shot, taken);
    if (f.end !== "goal") continue;
    const left = missing(taken | f.stars);
    consider([shot], 1 / Math.max(0.02, sureness(w, lie, shot, within(taken, 0, 1 + left), taken)) + left);
  }
  for (let left = 0; left <= missing(taken); left += 1) {
    const r = yield* surest(w, lie, s, within(taken, 0, 1 + left), 6, taken);
    if (r && r.sure > 0) consider([r.shot], 1 / r.sure + left);
  }
  for (const spot of landingSpots(s, 9)) {
    const f = fly(w, lie, spot.shot, taken);
    if (f.end !== "rest") continue;
    const land = sureness(w, lie, spot.shot, sameSpot(f.lie!), taken);
    yield 26;
    if (land < 0.25) continue;
    const got = taken | f.stars;
    const next = yield* scan(w, f.lie!, 40, 16, got);
    for (let left = 0; left <= missing(got); left += 1) {
      const r = yield* surest(w, f.lie!, next, within(got, 0, 1 + left), 3, got);
      if (r && r.sure > 0) consider([spot.shot, r.shot], 1 / land + 1 / r.sure + left);
    }
  }
  if (best) return best;
  // どこからもまだ見えないときは、ゴールにいちばん近づける着地へ
  const home = w.course.bodies[w.home]!;
  let near: { shot: Shot; d: number } | null = null;
  for (const spot of landingSpots(s, 24)) {
    const b = w.course.bodies[spot.lie.body]!;
    const dx = b.x + spot.lie.nx * (b.r + BALL_R) - home.x;
    const dy = b.y + spot.lie.ny * (b.r + BALL_R) - home.y;
    const d = dx * dx + dy * dy;
    if (spot.lie.body !== lie.body && (!near || d < near.d)) near = { shot: spot.shot, d };
  }
  return near ? { shots: [near.shot], cost: 99 } : null;
}

/** 決めた打ち方のとおりに打ったときの結果（score は、打った数＋とりのこし。air は、ゴールした1打が飛んでいた時間） */
export function playShots(course: Course, shots: readonly Shot[]): { ok: boolean; strokes: number; score: number; air: number; stars: number; lie: Lie | null; ends: Flight["end"][] } {
  const w = createWorld(course);
  let lie = teeLie(course);
  let stars = 0;
  const ends: Flight["end"][] = [];
  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i]!;
    if (!canShoot(lie, shot)) return { ok: false, strokes: i, score: i + missing(stars), air: 0, stars, lie, ends };
    const f = fly(w, lie, shot, stars);
    ends.push(f.end);
    if (f.end === "goal") return { ok: true, strokes: i + 1, score: i + 1 + missing(stars | f.stars), air: airOf(f.time), stars: stars | f.stars, lie: f.lie, ends };
    if (f.end === "rest") {
      stars |= f.stars;
      lie = f.lie!;
    }
    // のみこまれた・まいごのときは、もとの場所から（銀河の時計ももどる）
  }
  return { ok: false, strokes: shots.length, score: shots.length + missing(stars), air: 0, stars, lie, ends };
}
