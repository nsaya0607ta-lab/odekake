/**
 * 打球の物理：重力・空気の抵抗・回転で浮く力・風・はずむ・柵・的・フレブルのキャッチ
 * =============================================================
 * 打った瞬間に、止まるまでを一気に計算する。画面は、その記録を時間どおりになぞるだけ
 * （だからフレブルは落ちる場所へ先まわりできるし、スローにしても結果は変わらない）。
 */
import { AIR, BALL_RADIUS, DOG_HOME, DOG_REACT, DOG_SPEED, FAIR_DEG, FENCE_HEIGHT, fenceAt, GRAVITY, STEP_HZ, TARGETS, targetPos, TRACE_HZ, type TargetSpec } from "./config";
import type { Flight, FlightEvent, Launch, TargetId, Vec } from "./types";

const DT = 1 / STEP_HZ;
const EVERY = STEP_HZ / TRACE_HZ;
const MAX_SECONDS = 11;
const RAD = Math.PI / 180;

export type FlightWorld = {
  /** 風（m/s。x は右、z はホームのほうがプラス。追い風は z がマイナス） */
  wind: { x: number; z: number };
  /** 打ったときの、お店の時計（アドバルーンの場所が決まる） */
  clock: number;
  /** 試合（ピッチャー）のとき：的も、フレブルのキャッチもない。守備は defense.ts が決める */
  plain?: boolean;
};

export const CALM: FlightWorld = { wind: { x: 0, z: 0 }, clock: 0 };

type Body = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; side: number };

function launchBody(l: Launch, from: Vec): Body {
  const v = l.ev / 3.6;
  const h = Math.cos(l.la * RAD) * v;
  return { x: from.x, y: from.y, z: from.z, vx: Math.sin(l.spray * RAD) * h, vy: Math.sin(l.la * RAD) * v, vz: -Math.cos(l.spray * RAD) * h, spin: l.spin, side: l.side };
}

function step(b: Body, wind: FlightWorld["wind"]): void {
  const wx = b.vx - wind.x;
  const wz = b.vz - wind.z;
  const v = Math.sqrt(wx * wx + b.vy * b.vy + wz * wz) || 1e-6;
  const flat = Math.sqrt(wx * wx + wz * wz) || 1e-6;
  const drag = AIR * 0.34 * v;
  // 浮く力：回転の速さ ÷ 球の速さで決まり、ある所から先はふえない
  const w = (rpm: number) => {
    const s = (Math.abs(rpm) * 0.10472 * BALL_RADIUS) / v;
    return Math.sign(rpm) * Math.min(0.3, 1.05 * s);
  };
  const up = AIR * w(b.spin) * v * v;
  const turn = AIR * w(b.side) * v * v;
  // 進む向きに直角な「上」と「右」
  const ux = (-b.vy * wx) / (flat * v);
  const uy = flat / v;
  const uz = (-b.vy * wz) / (flat * v);
  const rx = -wz / flat;
  const rz = wx / flat;
  b.vx += (-drag * wx + up * ux + turn * rx) * DT;
  b.vy += (-GRAVITY - drag * b.vy + up * uy) * DT;
  b.vz += (-drag * wz + up * uz + turn * rz) * DT;
  b.x += b.vx * DT;
  b.y += b.vy * DT;
  b.z += b.vz * DT;
}

/** じゃまが何もなければ、どこまで飛ぶか（ホームランの推定飛距離） */
export function carryOf(l: Launch, from: Vec, world: FlightWorld): { carry: number; x: number; z: number; t: number } {
  const b = launchBody(l, from);
  let t = 0;
  while (b.y > BALL_RADIUS && t < 14) {
    step(b, world.wind);
    t += DT;
  }
  return { carry: Math.sqrt(b.x * b.x + b.z * b.z), x: b.x, z: b.z, t };
}

function touches(s: TargetSpec, p: Vec, b: Body, px: number, py: number, pz: number): boolean {
  if (s.shape === "ball") {
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const dz = b.z - p.z;
    const r = s.r + BALL_RADIUS;
    return dx * dx + dy * dy + dz * dz < r * r;
  }
  // 板は、表（打席のほう）から通りぬけた瞬間だけ
  const flat = Math.sqrt(p.x * p.x + p.z * p.z);
  const nx = s.shape === "box" ? 0 : -p.x / flat;
  const nz = s.shape === "box" ? 1 : -p.z / flat;
  const now = (b.x - p.x) * nx + (b.z - p.z) * nz;
  const before = (px - p.x) * nx + (pz - p.z) * nz;
  if (before < 0 || now >= 0) return false;
  const k = before / (before - now);
  const hx = px + (b.x - px) * k;
  const hy = py + (b.y - py) * k;
  const hz = pz + (b.z - pz) * k;
  const along = (hx - p.x) * nz - (hz - p.z) * nx;
  const high = hy - p.y;
  return s.shape === "box" ? Math.abs(along) < s.r && Math.abs(high) < s.h! : along * along + high * high < s.r * s.r;
}

/** 的に当たったあとの、はねかえり */
function reflect(s: TargetSpec, p: Vec, b: Body): void {
  let nx: number;
  let ny = 0;
  let nz: number;
  if (s.shape === "ball") {
    nx = b.x - p.x;
    ny = b.y - p.y;
    nz = b.z - p.z;
  } else {
    nx = s.shape === "box" ? 0 : -p.x;
    nz = s.shape === "box" ? 1 : -p.z;
  }
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  const into = b.vx * nx + b.vy * ny + b.vz * nz;
  if (into < 0) {
    b.vx -= 1.42 * into * nx;
    b.vy -= 1.42 * into * ny;
    b.vz -= 1.42 * into * nz;
  }
  b.vx *= 0.62;
  b.vy *= 0.62;
  b.vz *= 0.62;
  b.spin = 0;
  b.side = 0;
}

export function fly(l: Launch, from: Vec, world: FlightWorld): Flight {
  const b = launchBody(l, from);
  const max = MAX_SECONDS * TRACE_HZ + 2;
  const xs = new Float32Array(max);
  const ys = new Float32Array(max);
  const zs = new Float32Array(max);
  xs[0] = b.x;
  ys[0] = b.y;
  zs[0] = b.z;
  let n = 1;
  const events: FlightEvent[] = [];
  const hits: TargetId[] = [];
  let first: Flight["land"] | null = null;
  let homer = false;
  let over = false;
  let apex = b.y;
  let fair = Math.abs(l.spray) <= FAIR_DEG;
  let caught = false;
  let t = 0;
  let slow = 0;
  let endAt = MAX_SECONDS;
  const mark = (type: FlightEvent["type"], target?: TargetId) => events.push({ t, type, target, x: b.x, y: b.y, z: b.z, speed: Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz) });

  for (let i = 1; t < endAt && n < max; i += 1) {
    const px = b.x;
    const py = b.y;
    const pz = b.z;
    step(b, world.wind);
    t += DT;
    if (b.y > apex) apex = b.y;

    // 的（1つの的には1回だけ。地面についたあとの球でも、当たれば当たり）
    for (const s of world.plain ? [] : TARGETS) {
      // 奥ゆきが遠いものは、すぐとばす（アドバルーンも、奥ゆきは動かない）
      const reach = s.shape === "ball" ? s.r + 1 : s.shape === "box" ? 1.2 : s.r * 0.6 + 1.2;
      if (b.z - s.pos.z > reach || s.pos.z - b.z > reach || hits.includes(s.id)) continue;
      const p = targetPos(s, world.clock + t);
      if (!touches(s, p, b, px, py, pz)) continue;
      hits.push(s.id);
      mark("target", s.id);
      // アドバルーンは割れるだけで、球はそのまま飛んでいく（ホームランのじゃまをしない）
      if (!s.sway) reflect(s, p, b);
    }

    const r = Math.sqrt(b.x * b.x + b.z * b.z);
    const angle = Math.atan2(b.x, -b.z);
    const inFair = Math.abs(angle) <= FAIR_DEG * RAD;

    // 柵
    if (!over && b.z < 0 && Math.abs(angle) < 1.0) {
      const wall = fenceAt(angle);
      if (r >= wall && Math.sqrt(px * px + pz * pz) < wall) {
        if (b.y > FENCE_HEIGHT) {
          over = true;
          // 地面に着く前に、フェアの上をこえたらホームラン
          if (!first && inFair) {
            homer = true;
            mark("over");
          }
        } else {
          mark("fence");
          const nx = b.x / r;
          const nz = b.z / r;
          const out = b.vx * nx + b.vz * nz;
          b.vx -= 1.38 * out * nx;
          b.vz -= 1.38 * out * nz;
          b.x = nx * (wall - 0.05);
          b.z = nz * (wall - 0.05);
          b.spin = 0;
          b.side = 0;
        }
      }
    }

    // フレブルのキャッチ：落ちてくる球の下に、間に合ったら
    if (!world.plain && !first && !homer && b.vy < 0 && b.y < 1.1 && py >= 1.1 && r > 9) {
      const run = Math.sqrt((b.x - DOG_HOME.x) ** 2 + (b.z - DOG_HOME.z) ** 2);
      if (inFair && run <= DOG_SPEED * (t - DOG_REACT)) {
        first = { x: b.x, z: b.z, t };
        caught = true;
        mark("catch");
        endAt = t;
        fair = true;
      }
    }

    // 地面
    if (b.y < BALL_RADIUS && b.vy < 0) {
      if (!first) {
        first = { x: b.x, z: b.z, t };
        if (!homer) fair = inFair && b.z < 0;
      }
      if (b.vy < -0.7) mark("bounce");
      b.y = BALL_RADIUS;
      b.vy = b.vy < -0.7 ? -b.vy * 0.46 : 0;
      // 試合の内野は、店の土よりかたくて、ゴロの勢いが落ちにくい
      const keep = b.vy > 0 ? (world.plain ? 0.86 : 0.74) : 1 - (world.plain ? 0.6 : 0.95) * DT;
      b.vx *= keep;
      b.vz *= keep;
      b.spin = 0;
      b.side = 0;
      if (b.vy === 0) {
        slow += DT;
        const v = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
        const brake = Math.max(0, v - 2.6 * DT) / (v || 1);
        b.vx *= brake;
        b.vz *= brake;
        if (v < 0.5 || slow > 3.4) endAt = t;
      }
    }

    if (i % EVERY === 0) {
      xs[n] = b.x;
      ys[n] = b.y;
      zs[n] = b.z;
      n += 1;
    }
  }

  if (homer) fair = true;
  const land = first ?? { x: b.x, z: b.z, t };
  const free = homer ? carryOf(l, from, world) : null;
  const carry = free ? free.carry : Math.sqrt(land.x * land.x + land.z * land.z);
  return { xs, ys, zs, n, time: (n - 1) / TRACE_HZ, events, fair, homer, carry, land: free ? { x: free.x, z: free.z, t: free.t } : land, apex, caught, hits };
}

/** 打ってから t 秒の球の場所 */
export function flightAt(f: Flight, t: number, out: Vec): Vec {
  const k = Math.max(0, Math.min(f.n - 1.0001, t * TRACE_HZ));
  const i = Math.floor(k);
  const u = k - i;
  const j = Math.min(f.n - 1, i + 1);
  out.x = f.xs[i]! + (f.xs[j]! - f.xs[i]!) * u;
  out.y = f.ys[i]! + (f.ys[j]! - f.ys[i]!) * u;
  out.z = f.zs[i]! + (f.zs[j]! - f.zs[i]!) * u;
  return out;
}
