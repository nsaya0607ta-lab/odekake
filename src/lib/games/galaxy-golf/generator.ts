/**
 * 銀河づくり：種（数字）から、形・金平糖・パーまで自動で作る
 * =============================================================
 * 1. 星をでたらめに置く（recipe で、出てくる星とゴールの位置を決める）
 * 2. solver.ts で1打めをぜんぶ試し、「簡単すぎる・むずかしすぎる・しかけを使わない」ものは捨てて、作りなおす
 * 3. 1打でゴールに入る軌道のうち、いちばんきれいに曲がるものをえらび、その上に金平糖を3つ置く
 *    （だから、かならず「1打で金平糖ぜんぶ＋ゴール」の答えが、どの銀河にもある）
 * 計算はぜんぶ dmath と四則だけなので、同じ種なら、どの端末でも同じ銀河になる。
 */
import { ANGLE_STEPS, BODIES, FIELD, STAR_COUNT, type BodyKind } from "./config";
import { createRng, dcos, dsin, hashSeed, TAU } from "./dmath";
import { canShoot, createWorld, fly, liePoint, teeLie } from "./physics";
import { angleStepsOf, countBits, isGoal, parOf, rankCells, scan, sureness, surest, wrapAngle, type Work } from "./solver";
import type { Body, Course, Flight, Level, Point, Shot, Warp } from "./types";

/** スタートとゴールの置きかた：下から上・ななめ・左右どうし・まんなかから外へ */
export type Layout = "up" | "cross" | "uturn" | "center";

export type Recipe = {
  /** スタートとゴールのほかに置く星（かならず出すもの） */
  planets: BodyKind[];
  /** さらに、この中から extra 個まで足す */
  maybe?: BodyKind[];
  extra?: number;
  clouds?: number;
  warps?: number;
  /** まわる月の数（大きい星のまわりをまわる） */
  moons?: number;
  layouts?: Layout[];
  /** 1打で入る打ち方のわりあい（これより多いと簡単すぎ、少ないとむずかしすぎ） */
  open: [number, number];
  /** 一筆書き（1打で金平糖ぜんぶ＋ゴール）が、手のぶれに耐えるわりあいの下限と上限 */
  sure: [number, number];
  /** 一筆書きの曲がりの下限（ラジアン。3.1 で半周ぶん） */
  bend?: number;
  /** 見せ場の軌道がかならず使うもの */
  use?: ("bounce" | "warp" | "cloud" | "bend")[];
  /** スタートの星 */
  start?: BodyKind;
  /** パーの下限（むずかしい用。なければ気にしない） */
  minPar?: number;
  /** パーの上限（ふつう用。なければ気にしない） */
  maxPar?: number;
  /** 金平糖を気にしないで直接ゴールをねらうときの、確かさの上限（むずかしい用。なければ気にしない） */
  maxDirect?: number;
  /** ほとんど曲げずに（星を使わずに）ゴールへ入れるときの、確かさの上限。なければ気にしない */
  maxStraight?: number;
  /** この回数ためしても見つからなければ、条件を少しゆるめる（待ち時間が長くなりすぎないように） */
  easeAfter?: number;
};

export type Made = {
  course: Course;
  /** 一筆書き：1打で金平糖ぜんぶ＋ゴールに入る打ち方 */
  ace: Shot;
  /** 一筆書きが、手のぶれに耐えるわりあい */
  aceSure: number;
  aceFlight: Flight;
  /** 1打でゴールに入る打ち方のわりあい */
  openness: number;
  /** 金平糖を気にしないで、直接ゴールをねらうときの確かさ */
  directSure: number;
  sure2: number;
  sure3: number;
  tries: number;
};

const GAP = 30;

function placeBodies(rng: () => number, recipe: Recipe): { bodies: Body[]; tee: number } | null {
  const between = (a: number, b: number) => a + (b - a) * rng();
  const pick = <T,>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!;
  const layout = pick(recipe.layouts ?? (["up", "up", "up", "cross", "cross", "uturn", "center"] as const));
  const flip = rng() < 0.5;
  const fx = (x: number) => (flip ? FIELD.w - x : x);

  const startKind = recipe.start ?? "mikan";
  const startR = Math.floor(between(24, 32));
  const homeR = Math.floor(between(BODIES.home.r[0], BODIES.home.r[1] + 1));
  let start: Point;
  let home: Point;
  if (layout === "up") {
    start = { x: between(70, FIELD.w - 70), y: between(FIELD.h - 90, FIELD.h - 48) };
    home = { x: between(80, FIELD.w - 80), y: between(86, 150) };
  } else if (layout === "cross") {
    start = { x: fx(between(48, 92)), y: between(FIELD.h - 170, FIELD.h - 50) };
    home = { x: fx(between(FIELD.w - 112, FIELD.w - 76)), y: between(92, 280) };
  } else if (layout === "uturn") {
    start = { x: fx(between(56, 100)), y: between(FIELD.h - 150, FIELD.h - 50) };
    home = { x: fx(between(FIELD.w - 118, FIELD.w - 78)), y: between(FIELD.h - 230, FIELD.h - 82) };
  } else {
    // ゴールは四すみのどこか。スタートは、まんなかから、ゴールと反対の側へ少しずらす
    const top = rng() < 0.65;
    start = { x: between(FIELD.w * 0.46, FIELD.w * 0.62), y: FIELD.h * (top ? between(0.54, 0.68) : between(0.32, 0.44)) };
    if (flip) start.x = FIELD.w - start.x;
    home = { x: fx(between(76, 116)), y: top ? between(86, 136) : between(FIELD.h - 116, FIELD.h - 84) };
  }
  const bodies: Body[] = [
    { k: startKind, x: Math.floor(start.x), y: Math.floor(start.y), r: startR },
    { k: "home", x: Math.floor(home.x), y: Math.floor(home.y), r: homeR },
  ];
  /** 置くときに空けておく半径（月をもつ星は、月の通り道まで） */
  const keep: number[] = [startR + 14, homeR + 30];

  const kinds = [...recipe.planets];
  const extra = Math.floor(rng() * ((recipe.extra ?? 0) + 1));
  for (let i = 0; i < extra; i += 1) kinds.push(pick(recipe.maybe ?? ["mikan"]));
  // 大きいものから置く
  kinds.sort((a, b) => BODIES[b].r[1] - BODIES[a].r[1]);
  let moons = recipe.moons ?? 0;
  for (const k of kinds) {
    const spec = BODIES[k];
    const r = Math.floor(between(spec.r[0], spec.r[1] + 1));
    const withMoon = moons > 0 && (k === "suika" || k === "mikan") && r <= 52;
    const orbit = withMoon ? r + Math.floor(between(34, 50)) : 0;
    const hold = withMoon ? orbit + 20 : r;
    let placed = false;
    for (let tries = 0; tries < 60 && !placed; tries += 1) {
      const edge = k === "suika" ? r - 6 : hold + 12;
      const x = Math.floor(between(edge, FIELD.w - edge));
      const y = Math.floor(between(edge + 10, FIELD.h - edge - 10));
      let ok = true;
      for (let i = 0; i < bodies.length && ok; i += 1) {
        const dx = bodies[i]!.x - x;
        const dy = bodies[i]!.y - y;
        const need = keep[i]! + hold + GAP + (k === "mame" || bodies[i]!.k === "mame" ? 26 : 0);
        if (dx * dx + dy * dy < need * need) ok = false;
      }
      if (!ok) continue;
      bodies.push({ k, x, y, r });
      keep.push(hold);
      placed = true;
      if (withMoon) {
        moons -= 1;
        const spin = between(0.9, 1.7) * (rng() < 0.5 ? -1 : 1);
        bodies.push({ k: "dango", x, y, r: Math.floor(between(13, 17)), orbit: { r: orbit, w: Math.floor(spin * 100) / 100, p: Math.floor(rng() * 628) / 100 } });
        keep.push(0);
      }
    }
    if (!placed) return null;
  }
  if (moons > 0) return null;
  // 球を置くところ：だいたい銀河のまんなか向き
  const cx = FIELD.w / 2 - start.x;
  const cy = FIELD.h * 0.45 - start.y;
  const len = Math.sqrt(cx * cx + cy * cy) || 1;
  let best = 0;
  let bestDot = -2;
  for (let a = 0; a < ANGLE_STEPS; a += 50) {
    const t = (a / ANGLE_STEPS) * TAU;
    const d = (dcos(t) * cx + dsin(t) * cy) / len;
    if (d > bestDot) {
      bestDot = d;
      best = a;
    }
  }
  const tee = (best + Math.floor(between(-550, 550)) + ANGLE_STEPS) % ANGLE_STEPS;
  return { bodies, tee };
}

function farFromBodies(bodies: readonly Body[], x: number, y: number, need: number): boolean {
  return bodies.every((b) => {
    const dx = b.x - x;
    const dy = b.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (b.orbit) return Math.abs(d - b.orbit.r) > b.r + need;
    return d > b.r + need;
  });
}

function placeExtras(rng: () => number, recipe: Recipe, bodies: readonly Body[]): { clouds: Course["clouds"]; warps: Warp[] } | null {
  const between = (a: number, b: number) => a + (b - a) * rng();
  const clouds: Course["clouds"] = [];
  for (let i = 0; i < (recipe.clouds ?? 0); i += 1) {
    let done = false;
    for (let tries = 0; tries < 60 && !done; tries += 1) {
      const r = Math.floor(between(34, 48));
      const x = Math.floor(between(r, FIELD.w - r));
      const y = Math.floor(between(r + 70, FIELD.h - r - 90));
      if (!farFromBodies(bodies, x, y, r * 0.72 + 6)) continue;
      if (clouds.some((c) => (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y) < (c.r + r) * (c.r + r))) continue;
      clouds.push({ x, y, r });
      done = true;
    }
    if (!done) return null;
  }
  const warps: Warp[] = [];
  for (let i = 0; i < (recipe.warps ?? 0); i += 1) {
    const ends: Point[] = [];
    for (let tries = 0; tries < 120 && ends.length < 2; tries += 1) {
      const x = Math.floor(between(30, FIELD.w - 30));
      const y = Math.floor(between(40, FIELD.h - 60));
      if (!farFromBodies(bodies, x, y, 32)) continue;
      if (clouds.some((c) => (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y) < (c.r + 26) * (c.r + 26))) continue;
      const others = [...ends, ...warps.flatMap((w) => [{ x: w.ax, y: w.ay }, { x: w.bx, y: w.by }])];
      if (others.some((o) => (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) < 130 * 130)) continue;
      ends.push({ x, y });
    }
    if (ends.length < 2) return null;
    warps.push({ ax: ends[0]!.x, ay: ends[0]!.y, bx: ends[1]!.x, by: ends[1]!.y });
  }
  return { clouds, warps };
}

/** 軌道のみごとさ。よく曲がり、しかけを使い、長すぎず、画面の外に出ないほど高い */
function beauty(f: Flight, outside: number): number {
  return Math.min(f.bend, 7) + Math.min(f.bounces, 3) * 0.7 + f.warps * 1.4 - Math.max(0, f.time - 5.5) * 0.8 - outside * 9;
}

function putStars(course: Course, ace: Shot): { stars: Point[]; outside: number } | null {
  const w = createWorld(course, true);
  const trace = fly(w, teeLie(course), ace, 0, true);
  let outside = 0;
  /** 画面の外（予備の余白 10）に出ていたわりあい */
  for (let i = 0; i < trace.n; i += 1) {
    const x = trace.xs[i]!;
    const y = trace.ys[i]!;
    if (x < -10 || x > FIELD.w + 10 || y < -10 || y > FIELD.h + 10) outside += 1;
  }
  outside /= trace.n;
  const tee = { x: trace.xs[0]!, y: trace.ys[0]! };
  const fits = (i: number, stars: readonly Point[]): boolean => {
    const x = trace.xs[i]!;
    const y = trace.ys[i]!;
    if (x < 16 || x > FIELD.w - 16 || y < 20 || y > FIELD.h - 20) return false;
    if (!farFromBodies(course.bodies, x, y, 13)) return false;
    if ((x - tee.x) * (x - tee.x) + (y - tee.y) * (y - tee.y) < 72 * 72) return false;
    if (course.warps.some((p) => (p.ax - x) ** 2 + (p.ay - y) ** 2 < 32 * 32 || (p.bx - x) ** 2 + (p.by - y) ** 2 < 32 * 32)) return false;
    return stars.every((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) > 64 * 64);
  };
  const stars: Point[] = [];
  for (let k = 0; k < STAR_COUNT; k += 1) {
    const want = Math.floor(trace.n * [0.24, 0.53, 0.82][k]!);
    let found = -1;
    for (let off = 0; off < trace.n * 0.3 && found < 0; off += 2) {
      if (want + off < trace.n && fits(want + off, stars)) found = want + off;
      else if (want - off >= 0 && fits(want - off, stars)) found = want - off;
    }
    if (found < 0) return null;
    stars.push({ x: Math.floor(trace.xs[found]! + 0.5), y: Math.floor(trace.ys[found]! + 0.5) });
  }
  return { stars, outside };
}

const ALL_STARS = (1 << STAR_COUNT) - 1;

/** ほとんど曲がらず、はねもワープもしないで入った */
export const isStraight = (f: Flight): boolean => f.end === "goal" && f.bend < 1 && f.bounces === 0 && f.warps === 0;

/** 1つの種から1回だけ作ってみる。条件に合わなければ null */
export function* tryCourse(seed: number, recipe: Recipe, fine = false): Work<Omit<Made, "tries"> | null> {
  const rng = createRng(seed);
  const base = placeBodies(rng, recipe);
  if (!base) {
    yield 0;
    return null;
  }
  const extras = placeExtras(rng, recipe, base.bodies);
  if (!extras) {
    yield 0;
    return null;
  }
  const course: Course = { bodies: base.bodies, clouds: extras.clouds, warps: extras.warps, stars: [], tee: base.tee, par: 2 };
  const world = createWorld(course, true);
  const tee = teeLie(course);

  // まず、あらい格子で見込みのないものを捨てる
  const quick = { goals: 0, shots: 0 };
  for (let p = 195; p > 0; p -= 26) {
    for (let a = -840; a <= 840; a += 70) {
      const f = fly(world, tee, { a: (course.tee + a + ANGLE_STEPS) % ANGLE_STEPS, p });
      quick.shots += 1;
      if (isGoal(f)) quick.goals += 1;
    }
    yield 25;
  }
  if (quick.goals === 0 || quick.goals / quick.shots > recipe.open[1] * 1.8) return null;

  // ゴールのほうへまっすぐ打つだけで入るものは、総当たりの前に捨てる（計算を半分くらいにへらせる）
  if (recipe.maxStraight !== undefined) {
    const ball = liePoint(world, tee);
    const aim = angleStepsOf(world.x[world.home]! - ball.x, world.y[world.home]! - ball.y);
    for (const p of [200, 150, 105]) {
      /** まっすぐ入る向きが、ひとつづきになっているところのまん中をねらう */
      let run: number[] = [];
      const lines: number[][] = [];
      for (let a = aim - 180; a <= aim + 180; a += 15) {
        const shot = { a: wrapAngle(a), p };
        const hit = canShoot(tee, shot) && isStraight(fly(world, tee, shot));
        if (hit) run.push(a);
        if (run.length && (!hit || a + 15 > aim + 180)) {
          lines.push(run);
          run = [];
        }
      }
      yield 25;
      for (const line of lines) {
        const sure = sureness(world, tee, { a: wrapAngle(line[line.length >> 1]!), p }, isStraight);
        yield 25;
        if (sure > recipe.maxStraight) return null;
      }
    }
  }

  const first = yield* scan(world, tee, fine ? 10 : 20, fine ? 5 : 10);
  const openness = first.goals / first.shots;
  if (openness < recipe.open[0] || openness > recipe.open[1]) return null;

  // 直接ねらうのが簡単すぎるものは、先に捨てる（金平糖とは関係ないので、置く前にわかる）
  if (recipe.maxDirect !== undefined) {
    const easy = yield* surest(world, tee, first, isGoal, fine ? 20 : 5);
    if (easy && easy.sure > recipe.maxDirect) return null;
  }

  // 星を使わずに、まっすぐ入れられてしまうものも捨てる
  if (recipe.maxStraight !== undefined) {
    const plain = yield* surest(world, tee, first, isStraight, fine ? 20 : 5);
    if (plain && plain.sure > recipe.maxStraight) return null;
  }

  // 一筆書きの候補：しかけを使ってよく曲がるものから順に、金平糖を置いて、ぶれへの強さをはかる
  const use = recipe.use ?? [];
  const minBend = recipe.bend ?? 1.5;
  const byBeauty = rankCells(first, isGoal)
    .filter(({ flight: f }) => {
      if (f.time < 1.1 || f.time > 8.5 || f.bend < minBend) return false;
      return use.every((u) => (u === "bounce" ? f.bounces > 0 : u === "warp" ? f.warps > 0 : true));
    })
    .sort((a, b) => beauty(b.flight, 0) + b.score * 0.25 - beauty(a.flight, 0) - a.score * 0.25 || a.shot.p - b.shot.p || a.shot.a - b.shot.a);
  const perfect = (f: Flight): boolean => f.end === "goal" && f.stars === ALL_STARS;
  let ace: { shot: Shot; score: number; course: Course; sure: number } | null = null;
  let checked = 0;
  for (const c of byBeauty) {
    if (checked >= (fine ? 60 : 12)) break;
    checked += 1;
    if (use.includes("cloud") && !fly(world, tee, c.shot, 0, true).events.some((e) => e.type === "cloud")) continue;
    const placed = putStars(course, c.shot);
    yield 1;
    if (!placed || placed.outside > 0.1) continue;
    const withStars: Course = { ...course, stars: placed.stars };
    const w = createWorld(withStars, true);
    if (!perfect(fly(w, tee, c.shot))) continue;
    const sure = sureness(w, tee, c.shot, perfect);
    yield 25;
    if (sure < recipe.sure[0] || sure > recipe.sure[1]) continue;
    const score = beauty(c.flight, placed.outside) + sure * 3;
    if (!ace || score > ace.score) ace = { shot: c.shot, score, course: withStars, sure };
  }
  if (!ace) return null;

  // 直接ゴールをねらうだけで金平糖がほとんど取れてしまう銀河は、つまらないので捨てる
  const w = createWorld(ace.course, true);
  const direct = yield* surest(w, tee, first, isGoal, fine ? 20 : 5);
  if (!direct || countBits(fly(w, tee, direct.shot).stars) > 1) return null;

  const grade = yield* parOf(ace.course, fine);
  if (recipe.minPar !== undefined && grade.par < recipe.minPar) return null;
  if (recipe.maxPar !== undefined && grade.par > recipe.maxPar) return null;
  return {
    course: { ...ace.course, par: grade.par },
    ace: ace.shot,
    aceSure: ace.sure,
    aceFlight: fly(w, tee, ace.shot),
    openness,
    directSure: direct.sure,
    sure2: grade.sure2,
    sure3: grade.sure3,
  };
}

/** 条件に合うものができるまで、種を変えて作る */
export function* makeCourse(seed: number, recipe: Recipe, opts: { fine?: boolean; maxTries?: number } = {}): Work<Made | null> {
  const max = opts.maxTries ?? 400;
  const eased: Recipe = { ...recipe, open: [recipe.open[0], recipe.open[1] * 1.6], sure: [recipe.sure[0] * 0.7, recipe.sure[1] * 1.3], bend: (recipe.bend ?? 1.5) * 0.7, maxDirect: undefined, maxStraight: recipe.maxStraight && 0.85 };
  for (let i = 0; i < max; i += 1) {
    const made = yield* tryCourse((seed + Math.imul(i + 1, 0x9e3779b1)) >>> 0, i >= (recipe.easeAfter ?? max) ? eased : recipe, opts.fine);
    if (made) return { ...made, tries: i + 1 };
  }
  return null;
}

/* ---------- きょうの銀河・でたらめ銀河 ---------- */

/** 曜日ごとに顔ぶれが変わる（日曜がいちばんにぎやか） */
export const FREE_RECIPES: { name: string; recipe: Recipe }[] = [
  { name: "おまつり銀河", recipe: { planets: ["suika", "temari", "ume", "mikan"], maybe: ["mikan", "daifuku", "temari"], extra: 1, warps: 1, open: [0.004, 0.06], sure: [0.12, 0.8], use: ["warp"], bend: 1.6, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
  { name: "みかん銀河", recipe: { planets: ["suika", "mikan", "mikan", "mikan"], maybe: ["daifuku", "suika"], extra: 1, open: [0.006, 0.07], sure: [0.2, 0.9], bend: 2.4, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
  { name: "てまり銀河", recipe: { planets: ["temari", "temari", "mikan", "mikan"], maybe: ["suika", "temari"], extra: 1, open: [0.005, 0.07], sure: [0.14, 0.8], use: ["bounce"], bend: 1.2, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
  { name: "わたあめ銀河", recipe: { planets: ["suika", "daifuku", "mikan"], maybe: ["mikan", "ume", "daifuku"], extra: 1, clouds: 2, open: [0.005, 0.07], sure: [0.14, 0.9], use: ["cloud"], bend: 2, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
  { name: "うめぼし銀河", recipe: { planets: ["ume", "ume", "mikan", "mikan"], maybe: ["suika", "daifuku"], extra: 1, open: [0.005, 0.07], sure: [0.14, 0.9], bend: 2, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
  { name: "ちくわ銀河", recipe: { planets: ["suika", "mikan", "mikan"], maybe: ["temari", "daifuku"], extra: 1, warps: 1, open: [0.005, 0.07], sure: [0.12, 0.8], use: ["warp"], bend: 1.5, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
  { name: "お月見銀河", recipe: { planets: ["mikan", "mikan", "daifuku"], maybe: ["ume", "mame", "suika"], extra: 1, moons: 1, open: [0.005, 0.07], sure: [0.12, 0.8], bend: 1.8, maxStraight: 0.65, maxPar: 3, easeAfter: 14 } },
];

/** 日付（YYYY-MM-DD）の曜日。日曜が 0 */
export function weekdayOf(date: string): number {
  const [y = 2026, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** 「むずかしい」の、曜日ごとの顔ぶれ。直接ねらっても決まりにくく、パーは3か4 */
export const HARD_RECIPES: { name: string; recipe: Recipe }[] = [
  { name: "おまつり銀河", recipe: { planets: ["suika", "temari", "ume", "mikan"], maybe: ["mame", "mikan"], extra: 1, clouds: 1, warps: 2, open: [0.002, 0.05], sure: [0.07, 0.36], use: ["warp"], bend: 2, minPar: 3, maxDirect: 0.88, maxStraight: 0.6, easeAfter: 24 } },
  { name: "みかん銀河", recipe: { planets: ["suika", "mikan", "mikan", "mikan"], maybe: ["mikan", "suika"], extra: 1, open: [0.002, 0.05], sure: [0.1, 0.4], bend: 2.8, minPar: 3, maxDirect: 0.88, maxStraight: 0.6, easeAfter: 24 } },
  { name: "てまり銀河", recipe: { planets: ["temari", "temari", "temari", "mikan", "mikan"], maybe: ["ume"], extra: 1, open: [0.002, 0.05], sure: [0.08, 0.36], use: ["bounce"], bend: 1.8, minPar: 3, maxDirect: 0.88, maxStraight: 0.6, easeAfter: 24 } },
  { name: "わたあめ銀河", recipe: { planets: ["suika", "daifuku", "mikan", "mikan"], maybe: ["mikan", "ume"], extra: 1, clouds: 2, open: [0.002, 0.05], sure: [0.09, 0.4], use: ["cloud"], bend: 2.4, minPar: 3, maxDirect: 0.95, maxStraight: 0.6, easeAfter: 24 } },
  { name: "うめぼし銀河", recipe: { planets: ["ume", "ume", "ume", "mikan", "mikan"], maybe: ["suika"], extra: 1, open: [0.002, 0.05], sure: [0.09, 0.4], bend: 2.2, minPar: 3, maxDirect: 0.95, maxStraight: 0.6, easeAfter: 24 } },
  { name: "ちくわ銀河", recipe: { planets: ["suika", "temari", "mikan", "mikan"], maybe: ["ume", "temari"], extra: 1, warps: 2, open: [0.002, 0.05], sure: [0.08, 0.36], use: ["warp"], bend: 1.8, minPar: 3, maxDirect: 0.88, maxStraight: 0.6, easeAfter: 24 } },
  { name: "お月見銀河", recipe: { planets: ["mikan", "mikan", "mame", "mame"], maybe: ["mikan", "daifuku"], extra: 1, moons: 1, open: [0.002, 0.05], sure: [0.09, 0.4], bend: 2.2, minPar: 3, maxDirect: 0.88, maxStraight: 0.6, easeAfter: 24 } },
];

const RECIPES = { normal: FREE_RECIPES, hard: HARD_RECIPES };
const SEED_NAME = { normal: "galaxy-golf", hard: "galaxy-golf:hard" };

export function dailySeed(date: string, level: Level = "normal"): number {
  return hashSeed(`${SEED_NAME[level]}:${date}`);
}

export function dailyRecipe(date: string, level: Level = "normal"): { name: string; recipe: Recipe } {
  return RECIPES[level][weekdayOf(date)]!;
}

/** 銀河番号（1〜999999）から。番号の下1けたで顔ぶれが決まるわけではなく、番号ごとにばらばら */
export function numberRecipe(no: number, level: Level = "normal"): { name: string; recipe: Recipe; seed: number } {
  const seed = hashSeed(`${SEED_NAME[level]}:no:${no}`);
  return { ...RECIPES[level][seed % FREE_RECIPES.length]!, seed };
}
