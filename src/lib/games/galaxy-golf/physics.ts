/**
 * まんまる銀河ゴルフの物理
 * =============================================================
 * ・星どうしは引き合わず、球だけが全部の星の重力（距離の2乗に反比例）を受ける。速度ベルレ法、1秒に120歩
 * ・1打は「どこから・どの向き・どの強さ」で決まり、同じ入力なら、どの端末でも最後の1ビットまで同じになる
 *   （三角関数は dmath のものだけを使う）。だから、打った瞬間に結末まで計算して、画面はそれを再生するだけでよい
 * ・動く星は「銀河の時計」で動く。時計は球が飛んでいるあいだだけ進む（ねらっているあいだは止まっている）
 */
import { ANGLE_STEPS, BALL_R, BODIES, CLOUD_DRAG, DT, FIELD, GRADE_MAX_FLIGHT, GRADE_TIRED_AT, HOLE_REACH, LOST_MARGIN, MAX_FLIGHT, speedOf, STAR_REACH, WARP_R } from "./config";
import { dcos, dsin, TAU } from "./dmath";
import type { Course, Flight, FlightEnd, FlightEvent, FlightTrace, Lie, Shot } from "./types";

/** さわったときにどうなるか（Node でそのまま読めるように、enum は使わない） */
const HIT_BOUNCE = 0;
const HIT_STICK = 1;
const HIT_HOLE = 2;
const HIT_HOME = 3;

/** 1歩ごとに見るものだけを、平らな配列にしておく（何万打も計算するので、ここがいちばん効く） */
export type World = {
  course: Course;
  n: number;
  /** いまの位置（動く星は1歩ごとに書きかえる） */
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  r: Float64Array;
  gm: Float64Array;
  bounce: Float64Array;
  grip: Float64Array;
  hit: Uint8Array;
  movers: number[];
  home: number;
  /** この秒数からブレーキがかかる（遊ぶときは、かからない） */
  tiredAt: number;
  /** この秒数で打ち切る */
  limit: number;
};

/** grading は、銀河づくりと、パー・難しさの計算のとき（config.ts の GRADE_…）。遊ぶときの1打は、何秒でも飛ぶ */
export function createWorld(course: Course, grading = false): World {
  const n = course.bodies.length;
  const w: World = {
    course,
    n,
    x: new Float64Array(n),
    y: new Float64Array(n),
    vx: new Float64Array(n),
    vy: new Float64Array(n),
    r: new Float64Array(n),
    gm: new Float64Array(n),
    bounce: new Float64Array(n),
    grip: new Float64Array(n),
    hit: new Uint8Array(n),
    movers: [],
    home: -1,
    tiredAt: grading ? GRADE_TIRED_AT : Infinity,
    limit: grading ? GRADE_MAX_FLIGHT : MAX_FLIGHT,
  };
  course.bodies.forEach((b, i) => {
    const spec = BODIES[b.k];
    w.x[i] = b.x;
    w.y[i] = b.y;
    w.r[i] = b.r;
    w.gm[i] = spec.g * b.r * b.r;
    w.bounce[i] = spec.bounce;
    w.grip[i] = spec.grip;
    w.hit[i] = b.k === "home" ? HIT_HOME : b.k === "mame" ? HIT_HOLE : b.k === "daifuku" ? HIT_STICK : HIT_BOUNCE;
    if (b.k === "home") w.home = i;
    if (b.orbit) w.movers.push(i);
  });
  setClock(w, 0);
  return w;
}

/** 動く星を、時刻 t の位置と速さにする */
export function setClock(w: World, t: number): void {
  for (let m = 0; m < w.movers.length; m += 1) {
    const i = w.movers[m]!;
    const b = w.course.bodies[i]!;
    const o = b.orbit!;
    const a = o.p + o.w * t;
    const c = dcos(a);
    const s = dsin(a);
    w.x[i] = b.x + o.r * c;
    w.y[i] = b.y + o.r * s;
    w.vx[i] = -o.r * o.w * s;
    w.vy[i] = o.r * o.w * c;
  }
}

export function teeLie(course: Course): Lie {
  const a = (course.tee / ANGLE_STEPS) * TAU;
  return { body: 0, nx: dcos(a), ny: dsin(a), t: 0 };
}

/** 止まっている球の位置（時刻は lie.t のまま） */
export function liePoint(w: World, lie: Lie): { x: number; y: number } {
  setClock(w, lie.t);
  const d = w.r[lie.body]! + BALL_R;
  return { x: w.x[lie.body]! + lie.nx * d, y: w.y[lie.body]! + lie.ny * d };
}

/** 地面の中へ向けた1打は打てない（星の表面すれすれより上だけ） */
export function canShoot(lie: Lie, shot: Shot): boolean {
  const a = (shot.a / ANGLE_STEPS) * TAU;
  return dcos(a) * lie.nx + dsin(a) * lie.ny > 0.035;
}

const REST_NORMAL = 16;
const REST_SLIDE = 9;
/** ころがっているときのブレーキ（1秒あたりの速さの減り） */
const ROLL_BRAKE = 260;

function grow(from: Float32Array, size: number): Float32Array<ArrayBuffer> {
  const to = new Float32Array(size);
  to.set(from);
  return to;
}

/** 1打を最後まで計算する。taken は、もう取った金平糖（ビット） */
export function fly(w: World, lie: Lie, shot: Shot, taken?: number): Flight;
export function fly(w: World, lie: Lie, shot: Shot, taken: number, record: true, limit?: number): FlightTrace;
export function fly(w: World, lie: Lie, shot: Shot, taken = 0, record = false, limit = w.limit): Flight | FlightTrace {
  const { x: bx, y: by, vx: bvx, vy: bvy, r: br, gm, hit, n, movers, home, tiredAt } = w;
  const { clouds, warps, stars } = w.course;
  const nStars = stars.length;
  const moving = movers.length > 0;
  setClock(w, lie.t);

  const a0 = (shot.a / ANGLE_STEPS) * TAU;
  const sp = speedOf(shot.p);
  const from = lie.body;
  const d0 = br[from]! + BALL_R + 0.01;
  let x = bx[from]! + lie.nx * d0;
  let y = by[from]! + lie.ny * d0;
  let vx = dcos(a0) * sp + bvx[from]!;
  let vy = dsin(a0) * sp + bvy[from]!;

  // 記録の入れもの。長く飛んだら、とちゅうで倍に広げる
  let cap = Math.ceil(Math.min(limit, 20) / DT) + 2;
  let xs = record ? new Float32Array(cap) : null;
  let ys = record ? new Float32Array(cap) : null;
  const events: FlightEvent[] | null = record ? [] : null;
  let rec = 0;
  if (xs && ys) {
    xs[0] = x;
    ys[0] = y;
    rec = 1;
  }

  let got = 0;
  let bend = 0;
  let bounces = 0;
  let warpCount = 0;
  let near = 1e9;
  let warpLock = -1;
  let inCloud = -1;
  let end: FlightEnd | null = null;
  let endLie: Lie | null = null;
  let t = 0;

  // はじめの加速度
  let ax = 0;
  let ay = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = bx[i]! - x;
    const dy = by[i]! - y;
    const d2 = dx * dx + dy * dy;
    const f = gm[i]! / (d2 * Math.sqrt(d2));
    ax += dx * f;
    ay += dy * f;
  }

  while (end === null) {
    const pvx = vx;
    const pvy = vy;
    // 速度ベルレ法
    const hx = vx + ax * DT * 0.5;
    const hy = vy + ay * DT * 0.5;
    x += hx * DT;
    y += hy * DT;
    t += DT;
    if (moving) setClock(w, lie.t + t);

    ax = 0;
    ay = 0;
    let touch = -1;
    for (let i = 0; i < n; i += 1) {
      const dx = bx[i]! - x;
      const dy = by[i]! - y;
      const d2 = dx * dx + dy * dy;
      const d = Math.sqrt(d2);
      const f = gm[i]! / (d2 * d);
      ax += dx * f;
      ay += dy * f;
      const reach = br[i]! + (hit[i] === HIT_HOLE ? HOLE_REACH : BALL_R);
      if (d < reach) touch = i;
      if (i === home) {
        const gap = d - reach;
        if (gap < near) near = gap;
      }
    }
    vx = hx + ax * DT * 0.5;
    vy = hy + ay * DT * 0.5;

    // わたあめ雲
    let cloud = -1;
    for (let i = 0; i < clouds.length; i += 1) {
      const c = clouds[i]!;
      const dx = x - c.x;
      const dy = y - c.y;
      if (dx * dx + dy * dy < c.r * c.r) cloud = i;
    }
    if (cloud >= 0) {
      const k = 1 - CLOUD_DRAG * DT;
      vx *= k;
      vy *= k;
      if (cloud !== inCloud && events) events.push({ t, type: "cloud", x, y });
    }
    inCloud = cloud;

    // 飛びつかれ（難しさの計算のときだけ）
    if (t > tiredAt) {
      const k = 1 - 0.55 * DT;
      vx *= k;
      vy *= k;
    }

    // 進む向きの変わりかた（はねかえりは数えない）
    const cross = pvx * vy - pvy * vx;
    const dot = pvx * vx + pvy * vy;
    if (dot > 0) bend += (cross < 0 ? -cross : cross) / dot;

    // ちくわワープ
    if (warps.length) {
      let near2 = -1;
      for (let i = 0; i < warps.length; i += 1) {
        const p = warps[i]!;
        const adx = x - p.ax;
        const ady = y - p.ay;
        const bdx = x - p.bx;
        const bdy = y - p.by;
        const inA = adx * adx + ady * ady < WARP_R * WARP_R;
        const inB = bdx * bdx + bdy * bdy < WARP_R * WARP_R;
        if (!inA && !inB) continue;
        const id = i * 2 + (inA ? 0 : 1);
        near2 = id;
        if (id === warpLock) continue;
        const fx = x;
        const fy = y;
        x += inA ? p.bx - p.ax : p.ax - p.bx;
        y += inA ? p.by - p.ay : p.ay - p.by;
        near2 = i * 2 + (inA ? 1 : 0);
        warpCount += 1;
        if (events) events.push({ t, type: "warp", x: fx, y: fy, tx: x, ty: y });
        touch = -1;
        // 出たところの重力にしておく
        ax = 0;
        ay = 0;
        for (let j = 0; j < n; j += 1) {
          const dx = bx[j]! - x;
          const dy = by[j]! - y;
          const d2 = dx * dx + dy * dy;
          const f = gm[j]! / (d2 * Math.sqrt(d2));
          ax += dx * f;
          ay += dy * f;
        }
        break;
      }
      warpLock = near2;
    }

    // 金平糖
    for (let i = 0; i < nStars; i += 1) {
      const bit = 1 << i;
      if ((taken | got) & bit) continue;
      const s = stars[i]!;
      const dx = x - s.x;
      const dy = y - s.y;
      if (dx * dx + dy * dy < STAR_REACH * STAR_REACH) {
        got |= bit;
        if (events) events.push({ t, type: "star", star: i, x: s.x, y: s.y });
      }
    }

    if (touch >= 0) {
      const dx = x - bx[touch]!;
      const dy = y - by[touch]!;
      const d = Math.sqrt(dx * dx + dy * dy);
      const nx = dx / d;
      const ny = dy / d;
      const kind = hit[touch]!;
      if (kind === HIT_HOLE) {
        end = "hole";
      } else {
        const reach = br[touch]! + BALL_R;
        x = bx[touch]! + nx * reach;
        y = by[touch]! + ny * reach;
        if (kind === HIT_HOME || kind === HIT_STICK) {
          end = kind === HIT_HOME ? "goal" : "rest";
          endLie = { body: touch, nx, ny, t: lie.t + t };
          if (events) {
            const rvx = vx - bvx[touch]!;
            const rvy = vy - bvy[touch]!;
            events.push({ t, type: "bounce", body: touch, x, y, speed: Math.sqrt(rvx * rvx + rvy * rvy) });
          }
        } else {
          let rvx = vx - bvx[touch]!;
          let rvy = vy - bvy[touch]!;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            let tx = rvx - vn * nx;
            let ty = rvy - vn * ny;
            const slide = Math.sqrt(tx * tx + ty * ty);
            const out = -vn * w.bounce[touch]!;
            if (out < REST_NORMAL && gm[touch]! > 0) {
              // ころがり：横むきの速さが、だんだん減って止まる
              const left = slide - ROLL_BRAKE * DT;
              if (left < REST_SLIDE) {
                end = "rest";
                endLie = { body: touch, nx, ny, t: lie.t + t };
              } else {
                tx *= left / slide;
                ty *= left / slide;
              }
              rvx = tx;
              rvy = ty;
            } else {
              const keep = 1 - w.grip[touch]!;
              rvx = tx * keep + nx * out;
              rvy = ty * keep + ny * out;
              bounces += 1;
              if (events) events.push({ t, type: "bounce", body: touch, x, y, speed: -vn });
            }
            vx = rvx + bvx[touch]!;
            vy = rvy + bvy[touch]!;
          }
        }
      }
    }

    if (xs && ys) {
      if (rec === cap) {
        cap *= 2;
        xs = grow(xs, cap);
        ys = grow(ys, cap);
      }
      xs[rec] = x;
      ys[rec] = y;
      rec += 1;
    }
    if (end === null) {
      if (x < -LOST_MARGIN || x > FIELD.w + LOST_MARGIN || y < -LOST_MARGIN || y > FIELD.h + LOST_MARGIN) end = "lost";
      else if (t >= limit) end = "lost";
    }
  }

  const flight: Flight = { end, time: t, x, y, lie: endLie, stars: got, bend, bounces, warps: warpCount, near };
  if (!xs || !ys || !events) return flight;
  return { ...flight, xs: xs.subarray(0, rec), ys: ys.subarray(0, rec), n: rec, events, t0: lie.t };
}
