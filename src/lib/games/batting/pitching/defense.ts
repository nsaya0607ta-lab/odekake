/**
 * 守備の計算：打球（Flight）と塁の状況から、だれが捕って、どこへ投げて、どうなるか
 * =============================================================
 * くじ引きはない。打球・守る人・走る人の足だけで決まる。打った瞬間に全部決めて、画面は Play を時間どおりになぞるだけ。
 * いまは自動の守備（いちばん早く追いつく人が捕り、いちばんいい塁へ投げる）。
 * あとで、守備を人が動かすときも、対戦のときも、この Play の形で返せば、試合の進行（match.ts）と画面はそのまま使える。
 */
import { BALL_RADIUS, FAIR_DEG, TRACE_HZ } from "../config";
import { flightAt } from "../flight";
import type { Flight, Vec } from "../types";
import { BASE, BASES, covered, EXCHANGE, type Fielder, LEAD, LONG_THROW, NINE, POSITIONS, type PosId, runSpeed, type Spot, sprint, START } from "./field";

/** ランナー。id は打順（0〜8） */
export type Runner = { id: number; legs: number };
export type Situation = {
  outs: number;
  /** 一塁・二塁・三塁 */
  bases: readonly (Runner | null)[];
  batter: Runner;
};

/** 時刻つきの場所。画面は、あいだをまっすぐつなぐ */
export type Key = { t: number; x: number; z: number };
export type Toss = { from: PosId; to: PosId; t0: number; t1: number; a: Vec; b: Vec };
/** ランナー1人の動き。from は出発した塁（0 は打者）、to は着いた塁（4 はホームイン）。out はアウトになった時刻 */
export type Run = { runner: Runner; from: number; to: number; out: number | null; path: Key[] };

export type PlayKind = "foul" | "foulout" | "homer" | "fly" | "liner" | "ground" | "double" | "force" | "single" | "infield" | "two" | "three";

export type Play = {
  kind: PlayKind;
  /** 「ショートゴロ」「レフト前ヒット」など */
  name: string;
  /** 捕った人・時刻・場所 */
  by: PosId | null;
  at: { t: number; x: number; y: number; z: number };
  tosses: Toss[];
  moves: Record<PosId, Key[]>;
  runs: Run[];
  /** ふえたアウト（時刻と塁。0 は打球を直接捕った） */
  outs: { t: number; base: number }[];
  score: number;
  /** 打者が、いくつ塁を取ったか（ヒットの数。0 はヒットでない） */
  hit: 0 | 1 | 2 | 3 | 4;
  /** つぎの、塁の状況 */
  after: (Runner | null)[];
  /** このプレーが終わる時刻 */
  end: number;
};

const dist = (a: Spot, b: Spot) => Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2);
const RAD = Math.PI / 180;

/** その人が、その場所に着く時刻 */
const arrive = (f: Fielder, p: Spot, slack = f.reach) => f.react + sprint(Math.max(0, dist(f.home, p) - slack), f.speed);

type Grab = { who: Fielder; t: number; x: number; y: number; z: number; air: boolean };

/** いちばん早く捕れる人と、その時刻 */
export function grab(flight: Flight, nine: Record<PosId, Fielder> = NINE): Grab {
  const p: Vec = { x: 0, y: 0, z: 0 };
  const land = flight.land.t;
  let best: Grab | null = null;
  for (let i = 6; i < flight.n; i += 1) {
    const t = i / TRACE_HZ;
    flightAt(flight, t, p);
    const air = t < land;
    if (p.y > 2.35) continue;
    for (const id of POSITIONS) {
      const f = nine[id];
      // キャッチャーは、目の前のファウルチップを捕らない
      if (id === "c" && t < 0.8) continue;
      // 強い打球は、とどく広さがせまくなる（飛びつく時間がない）
      const reach = Math.min(f.reach, 0.55 + 0.55 * t);
      if (arrive(f, p, reach) > t) continue;
      const gap = dist(f.home, p);
      if (!best || gap < dist(best.who.home, best)) best = { who: f, t, x: p.x, y: Math.max(0.12, p.y), z: p.z, air };
    }
    if (best) return best;
  }
  // 止まった球を、いちばん近い人がひろう
  flightAt(flight, flight.time, p);
  let who = nine.cf;
  for (const id of POSITIONS) if (arrive(nine[id], p) < arrive(who, p)) who = nine[id];
  return { who, t: Math.max(flight.time, arrive(who, p)), x: p.x, y: BALL_RADIUS, z: p.z, air: false };
}

const isOut = (id: PosId) => id === "lf" || id === "cf" || id === "rf";

/** その塁に入る人（捕った人は、自分では入らない） */
function cover(base: number, by: PosId): PosId {
  if (base === 1) return by === "1b" ? "p" : "1b";
  if (base === 2) return by === "ss" || by === "3b" || by === "lf" || by === "cf" ? "2b" : "ss";
  if (base === 3) return by === "3b" ? "ss" : "3b";
  return by === "c" ? "p" : "c";
}

/** 打球の向きの名前 */
function placeName(x: number, z: number): string {
  const deg = Math.atan2(x, -z) / RAD;
  const far = Math.sqrt(x * x + z * z);
  if (far < 82) return deg < -15 ? "レフト前" : deg > 15 ? "ライト前" : "センター前";
  if (deg < -33) return "レフト線";
  if (deg > 33) return "ライト線";
  return deg < -9 ? "左中間" : deg > 9 ? "右中間" : "センターオーバー";
}

export function runPlay(flight: Flight, now: Situation, nine: Record<PosId, Fielder> = NINE): Play {
  const g = grab(flight, nine);
  const by = g.who.id;
  const moves = {} as Record<PosId, Key[]>;
  for (const id of POSITIONS) moves[id] = [{ t: 0, ...nine[id].home }];
  const tosses: Toss[] = [];
  const outs: Play["outs"] = [];
  const speed = (r: Runner) => runSpeed(r.legs);
  /** 走る人の、塁 b から塁 k までの道のりと時刻。start は走りだす時刻 */
  const path = (r: Runner, b: number, k: number, start: number, lead: number): Key[] => {
    const keys: Key[] = [];
    const v = speed(r);
    const from = BASES[b]!;
    const to = BASES[Math.min(4, b + 1)]!;
    const u = lead / BASE;
    keys.push({ t: start, x: from.x + (to.x - from.x) * u, z: from.z + (to.z - from.z) * u });
    for (let i = b + 1; i <= k; i += 1) keys.push({ t: start + ((i - b) * BASE - lead) / v, ...BASES[i]! });
    return keys;
  };
  const ends = (keys: Key[]) => keys[keys.length - 1]!.t;
  /** 塁 b のランナーの、リードしている場所。more は、もう少し先 */
  const off = (b: number, more = 0): Spot => {
    const u = (LEAD + more) / BASE;
    return { x: BASES[b]!.x + (BASES[b + 1]!.x - BASES[b]!.x) * u, z: BASES[b]!.z + (BASES[b + 1]!.z - BASES[b]!.z) * u };
  };
  /** 塁に出ている人の道のり。はじめは、みんなリードしたところにいる */
  const away = (b: number, keys: Key[]): Key[] => [{ t: 0, ...off(b) }, ...keys];
  /** 進まないで、塁へもどる */
  const back = (b: number): Key[] => away(b, [{ t: 0.55, ...off(b, 0.6) }, { t: 1.6, ...BASES[b]! }]);
  const batter = now.batter;
  const empty = { by: by as PosId | null, at: { t: g.t, x: g.x, y: g.y, z: g.z }, tosses, moves, outs };
  const stay = (): Run[] => now.bases.flatMap((r, i) => (r ? [{ runner: r, from: i + 1, to: i + 1, out: null, path: away(i + 1, []) }] : []));

  /** f が場所 p に着くまで走る。t までに着けばよい */
  const go = (id: PosId, p: Spot): number => {
    const f = nine[id];
    const t = f.react + sprint(dist(f.home, p), f.speed);
    moves[id] = [{ t: 0, ...f.home }, { t: f.react, ...f.home }, { t, x: p.x, z: p.z }];
    return t;
  };
  /** 捕る人が、球のところへ走る。体がとどかないぶんは、うでをのばして捕り、そのまま球のところまで行く。もどり値は、捕ったときの体の場所 */
  const chase = (): Spot => {
    const f = g.who;
    const d = dist(f.home, g);
    const run = Math.min(d, covered(g.t - f.react, f.speed));
    const u = d > 0 ? run / d : 0;
    const body = { x: f.home.x + (g.x - f.home.x) * u, z: f.home.z + (g.z - f.home.z) * u };
    const start = Math.min(f.react, g.t);
    moves[by] = [{ t: 0, ...f.home }, { t: start, ...f.home }, { t: g.t, ...body }];
    if (d - run > 0.02) moves[by].push({ t: g.t + 0.05 + (d - run) / 4, x: g.x, z: g.z });
    return body;
  };

  /* ---------- ホームラン ---------- */
  if (flight.homer) {
    const run = (r: Runner, b: number): Run => ({ runner: r, from: b, to: 4, out: null, path: path(r, b, 4, b ? 0.6 : START, 0) });
    const runs = [run(batter, 0), ...now.bases.flatMap((r, i) => (r ? [run(r, i + 1)] : []))];
    for (const id of ["lf", "cf", "rf"] as const) {
      const f = nine[id];
      const reach = dist(f.home, flight.land);
      // 外野手は、柵の手前まで追いかけて、見送る
      const back = Math.sqrt(flight.land.x ** 2 + flight.land.z ** 2);
      const k = Math.min(1, 86 / back);
      if (reach < 60) go(id, { x: flight.land.x * k, z: flight.land.z * k });
    }
    const n = runs.length;
    return { ...empty, by: null, at: { t: flight.land.t, x: flight.land.x, y: 0, z: flight.land.z }, kind: "homer", name: n === 4 ? "満塁ホームラン" : n > 1 ? `${n}ランホームラン` : "ソロホームラン", runs, score: n, hit: 4, after: [null, null, null], end: flight.land.t + 1.2 };
  }

  /* ---------- 直接捕った（フライ・ライナー） ---------- */
  const foulAt = Math.abs(Math.atan2(g.x, -g.z)) > FAIR_DEG * RAD;
  if (g.air && (flight.fair || foulAt)) {
    chase();
    outs.push({ t: g.t, base: 0 });
    const kind: PlayKind = foulAt ? "foulout" : flight.apex < 4.6 && g.t < 2.6 ? "liner" : "fly";
    const runs: Run[] = [{ runner: batter, from: 0, to: 0, out: g.t, path: path(batter, 0, 1, START, 0).map((k, i, all) => (i && k.t > g.t ? between(all[0]!, k, g.t) : k)) }];
    const after: (Runner | null)[] = [...now.bases];
    let score = 0;
    let end = g.t + 1;
    const wait = isOut(by) ? EXCHANGE.outfield : EXCHANGE.infield;
    let tossed = false;
    for (const b of [3, 2, 1] as const) {
      const r = now.bases[b - 1];
      if (!r) continue;
      const to = b + 1;
      const free = to === 4 || !after[to - 1];
      // タッチアップ：捕ってからスタートして、送球より先に着けるとき
      const time = 0.18 + BASE / speed(r);
      const far = dist(g, BASES[to]!);
      const ball = wait + far / g.who.arm + (far > LONG_THROW ? EXCHANGE.relay : 0);
      if (now.outs < 2 && free && kind !== "liner" && b >= 2 && time + 0.12 < ball) {
        const keys = away(b, [{ t: Math.min(1.1, g.t), ...BASES[b]! }, ...path(r, b, to, g.t + 0.18, 0)]);
        runs.push({ runner: r, from: b, to, out: null, path: keys });
        after[b - 1] = null;
        if (to === 4) score += 1;
        else after[to - 1] = r;
        end = Math.max(end, ends(keys) + 0.4);
        if (!tossed) {
          const man = cover(to, by);
          const late = Math.max(0, go(man, BASES[to]!) - (g.t + ball));
          tosses.push({ from: by, to: man, t0: g.t + wait + late, t1: g.t + ball + late, a: { x: g.x, y: 1.5, z: g.z }, b: { ...BASES[to]!, y: 1 } });
          end = Math.max(end, g.t + ball + late + 0.4);
          tossed = true;
        }
      } else {
        // 少し出て、もどる
        runs.push({ runner: r, from: b, to: b, out: null, path: away(b, [{ t: Math.min(0.9, g.t * 0.6), ...off(b, 1.2) }, { t: g.t + 0.9, ...BASES[b]! }]) });
      }
    }
    const name = kind === "foulout" ? `${g.who.name}へのファウルフライ` : `${g.who.name}${kind === "liner" ? "ライナー" : "フライ"}${score ? "（犠牲フライ）" : ""}`;
    // 3つめのアウトなら、点は入らない
    return { ...empty, kind, name, runs, score, hit: 0, after, end };
  }

  /* ---------- ファウル ---------- */
  if (!flight.fair) return { ...empty, by: null, at: { t: flight.land.t, x: flight.land.x, y: 0, z: flight.land.z }, kind: "foul", name: "ファウル", runs: stay(), score: 0, hit: 0, after: [...now.bases], end: Math.min(1.7, flight.land.t + 0.5) };

  /* ---------- ゴロ・ヒット ---------- */
  const body = chase();
  const wait = isOut(by) ? EXCHANGE.outfield : EXCHANGE.infield;
  const hand: Vec = { x: g.x, y: 1.45, z: g.z };
  /** 捕った人から、塁 b へ送球がとどく時刻（自分でふむほうが早ければ、そうする） */
  const ballAt = (b: number): { t: number; self: boolean } => {
    const far = dist(g, BASES[b]!);
    const self = g.t + 0.1 + Math.max(0, dist(body, BASES[b]!) - 0.6) / (g.who.speed * 0.95);
    const man = cover(b, by);
    const there = nine[man].react + sprint(dist(nine[man].home, BASES[b]!), nine[man].speed);
    const toss = Math.max(g.t + wait + far / g.who.arm + (far > LONG_THROW ? EXCHANGE.relay : 0), there);
    return self < toss - 0.15 && far < 9 ? { t: self, self: true } : { t: toss, self: false };
  };
  const firstAt = START + BASE / speed(batter);
  /** 塁 b のランナーが、つぎの塁に着く時刻（転がったら、すぐスタート） */
  const nextAt = (b: number) => 0.3 + (BASE - LEAD) / speed(now.bases[b - 1]!);
  /** フォースになる塁（いちばん先） */
  let lead = 1;
  while (lead < 4 && now.bases[lead - 1]) lead += 1;

  const infield = !isOut(by);
  const throwTo = (b: number, from: PosId, a: Vec, t0: number, t1: number): PosId => {
    const man = cover(b, from);
    if (moves[man].length === 1 || man !== by) go(man, BASES[b]!);
    tosses.push({ from, to: man, t0, t1, a, b: { ...BASES[b]!, y: 1.1 } });
    return man;
  };

  if (infield) {
    const first = ballAt(1);
    const canFirst = first.t < firstAt;
    const force = lead > 1 && now.outs < 3 ? Array.from({ length: lead - 1 }, (_, i) => lead - i) : [];
    let one: number | null = null;
    let two = false;
    let t2 = 0;
    // ファーストが捕ったダブルプレー：一塁へは、投げたあとにもどるか、ピッチャーが入る（早いほう）
    const outThere = g.t + wait + 0.15;
    const again = outThere + sprint(dist(g, BASES[1]!), g.who.speed);
    const mound = nine.p.react + sprint(dist(nine.p.home, BASES[1]!), nine.p.speed);
    const last: PosId = by !== "1b" ? "1b" : again < mound ? "1b" : "p";
    // ダブルプレー：一塁ランナーを二塁で、打者を一塁で
    if (now.outs < 2 && now.bases[0]) {
      const b = ballAt(2);
      t2 = Math.max(b.t + EXCHANGE.turn + BASE / 33, by === "1b" ? Math.min(again, mound) + 0.05 : 0);
      if (b.t < nextAt(1) - 0.05) {
        one = 2;
        two = t2 < firstAt;
      }
    }
    // 満塁なら、ホームで点をふせぐ
    if (!two && now.outs < 2 && lead === 4) {
      const b = ballAt(4);
      if (b.t < nextAt(3) - 0.05) one = 4;
    }
    if (!two && one === null && !canFirst) {
      const found = force.find((b) => ballAt(b).t < nextAt(b - 1) - 0.05);
      if (found) one = found;
    }
    if (two || one !== null || canFirst) {
      const runs: Run[] = [];
      const after: (Runner | null)[] = [null, null, null];
      let score = 0;
      const base = one ?? 1;
      const hitBase = ballAt(base);
      let man: PosId = by;
      if (hitBase.self) {
        // そのまま走って、自分で塁をふむ（足がとどくところまで）
        const goal = BASES[base]!;
        const d = dist(body, goal);
        const u = d > 0.6 ? (d - 0.6) / d : 0;
        moves[by].length = 3;
        if (u) moves[by].push({ t: g.t + 0.1, ...body }, { t: hitBase.t, x: body.x + (goal.x - body.x) * u, z: body.z + (goal.z - body.z) * u });
      } else {
        man = throwTo(base, by, hand, hitBase.t - dist(g, BASES[base]!) / g.who.arm, hitBase.t);
      }
      outs.push({ t: hitBase.t, base });
      let end = hitBase.t;
      if (two) {
        const from: Vec = { ...BASES[2]!, y: 1.5 };
        const t0 = t2 - BASE / 33;
        if (last === by) moves[by].push({ t: outThere, x: g.x, z: g.z }, { t: again, ...BASES[1]! });
        else go(last, BASES[1]!);
        tosses.push({ from: man, to: last, t0, t1: t2, a: from, b: { ...BASES[1]!, y: 1.2 } });
        outs.push({ t: t2, base: 1 });
        end = t2;
      }
      const total = now.outs + outs.length;
      // ランナー
      for (const b of [3, 2, 1] as const) {
        const r = now.bases[b - 1];
        if (!r) continue;
        const forced = b < lead;
        if (one === b + 1) {
          const keys = path(r, b, b + 1, 0.3, LEAD);
          runs.push({ runner: r, from: b, to: b, out: hitBase.t, path: away(b, keys) });
          continue;
        }
        // 進めるのは、おされているときと、三塁から（一塁へ投げているあいだに）
        const goes = forced || (b === 3 && base === 1 && dist(g, BASES[0]!) > 27) || (b === 2 && base === 1 && g.x > 2 && !after[2]);
        if (goes) {
          const keys = path(r, b, b + 1, 0.3, LEAD);
          runs.push({ runner: r, from: b, to: b + 1, out: null, path: away(b, keys) });
          if (b === 3) score += total >= 3 ? 0 : 1;
          else after[b] = r;
        } else {
          runs.push({ runner: r, from: b, to: b, out: null, path: back(b) });
          after[b - 1] = r;
        }
      }
      const beat = one === null || two;
      const legs = path(batter, 0, 1, START, 0);
      runs.push({ runner: batter, from: 0, to: beat ? 0 : 1, out: beat ? (two ? t2 : hitBase.t) : null, path: legs });
      if (!beat) after[0] = batter;
      const kind: PlayKind = two ? "double" : one !== null ? "force" : "ground";
      const name = two ? `${g.who.name}ゴロ ダブルプレー` : `${g.who.name}ゴロ${one === 4 ? " ホームでアウト" : ""}`;
      return { ...empty, kind, name, runs, score, hit: 0, after: total >= 3 ? [null, null, null] : after, end: Math.max(end, beat ? 0 : firstAt) + 0.55 };
    }
  }

  /* ---- ヒット：それぞれのランナーが、送球より先に着ける所まで進む ---- */
  const relay = (b: number) => {
    const far = dist(g, BASES[b]!);
    return g.t + wait + far / g.who.arm + (far > LONG_THROW ? EXCHANGE.relay : 0);
  };
  const runs: Run[] = [];
  const after: (Runner | null)[] = [null, null, null];
  let score = 0;
  let limit = 4;
  let end = g.t + 0.8;
  const early = now.outs === 2 ? 0.05 : infield ? 0.3 : 0.7;
  /** b の塁から、行ける所まで。need は、うしろの人におされて、かならず行く塁 */
  const advance = (r: Runner, b: number, start: number, leadOff: number, need: number): number => {
    const v = speed(r);
    let to = Math.max(need, b);
    for (let k = to + 1; k <= limit; k += 1) if (start + ((k - b) * BASE - leadOff) / v + 0.15 < relay(k)) to = k;
      else break;
    return Math.min(to, limit);
  };
  for (const b of [3, 2, 1] as const) {
    const r = now.bases[b - 1];
    if (!r) continue;
    const need = b < lead ? b + 1 : b;
    const to = infield && b >= lead ? b : advance(r, b, early, LEAD, need);
    const keys = to > b ? away(b, path(r, b, to, early, LEAD)) : back(b);
    runs.push({ runner: r, from: b, to, out: null, path: keys });
    if (to === 4) score += 1;
    else {
      after[to - 1] = r;
      limit = to - 1;
    }
    end = Math.max(end, ends(keys) + 0.3);
  }
  const got = infield ? 1 : Math.max(1, Math.min(3, advance(batter, 0, START, 0, 1)));
  const legs = path(batter, 0, got, START, 0);
  runs.push({ runner: batter, from: 0, to: got, out: null, path: legs });
  after[got - 1] = batter;
  end = Math.max(end, ends(legs) + 0.35);
  // 先頭のランナーのところへ、返球（ただの見せ場。アウトにはならない）
  const front = runs.reduce((a, r) => (r.to > r.from && r.to > a ? r.to : a), got);
  const aim = Math.min(4, front);
  const man = cover(aim, by);
  const there = go(man, BASES[aim]!);
  const home = Math.max(relay(aim), there);
  // 塁に入る人が間に合わないときは、投げないで持っておく
  if (there < relay(aim) + 1) {
    tosses.push({ from: by, to: man, t0: home - dist(g, BASES[aim]!) / g.who.arm, t1: home, a: hand, b: { ...BASES[aim]!, y: 1.1 } });
    end = Math.max(end, home + 0.3);
  }
  const kind: PlayKind = infield ? "infield" : got === 1 ? "single" : got === 2 ? "two" : "three";
  const where = placeName(g.x, g.z);
  const name = infield ? `${g.who.name}への内野安打` : got === 1 ? `${where.length > 4 || !where.endsWith("前") ? where : where}ヒット` : `${where} ${got === 2 ? "ツーベース" : "スリーベース"}`;
  return { ...empty, kind, name, runs, score, hit: got as 1 | 2 | 3, after, end: Math.min(end, 13) };
}

function between(a: Key, b: Key, t: number): Key {
  const u = Math.max(0, Math.min(1, (t - a.t) / Math.max(0.001, b.t - a.t)));
  return { t, x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
}

/** 時刻つきの場所を、t でなぞる */
export function along(keys: readonly Key[], t: number, out: Spot): Spot {
  const last = keys.length - 1;
  let i = 0;
  while (i < last && keys[i + 1]!.t <= t) i += 1;
  const a = keys[i]!;
  const b = keys[Math.min(last, i + 1)]!;
  const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  out.x = a.x + (b.x - a.x) * u;
  out.z = a.z + (b.z - a.z) * u;
  return out;
}

/** 打ってから t 秒の、球の場所（打球 → 捕る → 送球） */
export function ballAt(play: Play, flight: Flight, t: number, out: Vec): Vec {
  if (play.by === null || t < play.at.t) return flightAt(flight, t, out);
  let held: PosId = play.by;
  for (const s of play.tosses) {
    if (t < s.t0) break;
    if (t < s.t1) {
      const u = (t - s.t0) / (s.t1 - s.t0);
      const rise = Math.min(7, (s.t1 - s.t0) ** 2 * 1.4);
      out.x = s.a.x + (s.b.x - s.a.x) * u;
      out.y = s.a.y + (s.b.y - s.a.y) * u + rise * 4 * u * (1 - u);
      out.z = s.a.z + (s.b.z - s.a.z) * u;
      return out;
    }
    held = s.to;
  }
  const spot = along(play.moves[held], t, { x: 0, z: 0 });
  // 捕ったところから、すっと胸のまえへ
  const u = held === play.by ? Math.min(1, (t - play.at.t) / 0.3) : 1;
  out.x = play.at.x + (spot.x - play.at.x) * u;
  out.y = play.at.y + (1.05 - play.at.y) * u;
  out.z = play.at.z + (spot.z - play.at.z) * u;
  return out;
}
