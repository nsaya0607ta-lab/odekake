/**
 * 柵のむこうの客席と、応援するどうぶつたち
 * =============================================================
 * どうぶつは種類ごとに1つの形（InstancedMesh）。ゆれる・手をあげる・とびはねるのは、ぜんぶ頂点シェーダーの中で、
 * 「どれだけ盛りあがっているか（uCheer）」「どこが盛りあがっているか（uFocus）」「ウェーブの場所（uWave）」だけで決まる。
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FENCE_HEIGHT, fenceAt, targetOf } from "@/lib/games/batting/config";
import { Builder } from "./build";

/** 1段めの床の高さ・段のおくゆき・段の高さ（m）。1段めの人は、柵の上に胸から上が出る */
const DECK = FENCE_HEIGHT - 0.95;
const ROW = 1.4;
const STEP = 0.95;
/** 柵から、1段めまで */
const FRONT = 0.4;
/** 段が2つより多い客席（ラジアン。0 がセンター） */
const BLOCKS: readonly { from: number; to: number; rows: number }[] = [
  { from: -0.9, to: -0.665, rows: 4 },
  { from: -0.285, to: -0.155, rows: 4 },
  { from: 0.715, to: 0.9, rows: 4 },
];
const SPAN = 1.06;
/** ホームのうしろの客席（リプレイのときだけ見せる）。from はホームからの遠さ */
const BACK = { from: 12.5, half: 1.4, rows: 5, deck: 1, row: 1.35, step: 0.82 } as const;
/** 左右のネットの外の客席：ネットの線にそって */
const NET = { from: [4.4, -2.5], to: [78, -62], start: 0.13, end: 0.9, rows: 2 } as const;

const rand = (seed: number) => {
  const v = Math.sin(seed * 91.7 + 47.3) * 43758.5453;
  return v - Math.floor(v);
};

const SHIRTS = ["#e8483c", "#f6b13c", "#3f8fd8", "#4fae66", "#f5f0e4", "#e87aa4", "#8a6fd0", "#38b5b0"];

type Kind = "dog" | "cat" | "rabbit" | "bear" | "panda";
const FURS: Record<Kind, readonly string[]> = {
  dog: ["#e2a45c", "#f1ddb8", "#8d6a4c", "#cfc6bb"],
  cat: ["#f3efe6", "#e9a55f", "#8b8f98", "#4e4a50"],
  rabbit: ["#fbf6ee", "#e9d2bd", "#f4c9cf"],
  bear: ["#a9744a", "#c9935e", "#7b5740"],
  panda: ["#fbf9f3"],
};

/** aPart：x は色のぬりかた（0 そのまま・1 服・2 毛）、y はうで（-1 左・1 右）、z はうちわ */
function animal(kind: Kind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const put = (paint: 0 | 1 | 2, arm: -1 | 0 | 1, fan: 0 | 1, make: (b: Builder) => void) => {
    const b = new Builder();
    make(b);
    const g = b.build();
    const n = g.attributes.position!.count;
    const tag = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) tag.set([paint, arm, fan], i * 3);
    g.setAttribute("aPart", new THREE.BufferAttribute(tag, 3));
    parts.push(g);
  };
  const dark = "#33272a";
  // 300ぴきいるので、1ぴき 400 面くらいにおさえる（小さな玉は面を少なく、目やほっぺは平らな丸）
  type Color = Parameters<Builder["add"]>[1];
  type Place = Parameters<Builder["add"]>[2];
  const ball = (b: Builder, r: number, color: Color, at: Place, w: number, h: number) => b.add(new THREE.SphereGeometry(r, w, h), color, at);
  const dot = (b: Builder, r: number, color: Color, at: Place, n = 7) => b.add(new THREE.CircleGeometry(r, n), color, at);
  const limb = (b: Builder, from: readonly [number, number, number], to: readonly [number, number, number], r: number, color: Color) => {
    const a = new THREE.Vector3(...from);
    const go = new THREE.Vector3(...to).sub(a);
    const g = new THREE.CylinderGeometry(r, r, go.length(), 5, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), go.clone().normalize()));
    a.addScaledVector(go, 0.5);
    b.add(g, color, { x: a.x, y: a.y, z: a.z });
  };
  put(1, 0, 0, (b) => ball(b, 0.33, ["#cfcfcf", "#ffffff"], { y: 0.36, sy: 1.18, sz: 0.86 }, 9, 5));
  put(2, 0, 0, (b) => {
    ball(b, 0.37, ["#ececec", "#ffffff"], { y: 0.98, sx: 1.08, sy: 0.94, sz: 0.94 }, 12, 7);
    for (const s of [-1, 1]) {
      if (kind === "dog") b.add(new THREE.ConeGeometry(0.13, 0.26, 5, 1, true), "#ffffff", { x: s * 0.23, y: 1.36, rz: -s * 0.28 });
      if (kind === "cat") b.add(new THREE.ConeGeometry(0.15, 0.24, 4, 1, true), "#ffffff", { x: s * 0.22, y: 1.34, rz: -s * 0.32 });
      if (kind === "rabbit") ball(b, 0.095, "#ffffff", { x: s * 0.14, y: 1.55, sy: 3, sz: 0.7, rz: -s * 0.14 }, 6, 5);
      if (kind === "bear") ball(b, 0.13, "#ffffff", { x: s * 0.27, y: 1.28 }, 7, 4);
    }
  });
  put(0, 0, 0, (b) => {
    const panda = kind === "panda";
    for (const s of [-1, 1]) {
      if (panda) {
        ball(b, 0.13, dark, { x: s * 0.27, y: 1.28 }, 7, 4);
        dot(b, 0.1, dark, { x: s * 0.145, y: 1.01, z: 0.335, sy: 1.25, ry: s * 0.4, rz: s * 0.5 }, 9);
      }
      dot(b, 0.044, panda ? "#ffffff" : dark, { x: s * 0.145, y: 1.03, z: panda ? 0.352 : 0.342, sy: 1.25, ry: s * 0.4 });
      dot(b, 0.055, "#ff9d8e", { x: s * 0.25, y: 0.9, z: 0.287, sy: 0.62, ry: s * 0.75 });
    }
    ball(b, 0.13, "#fffaf0", { y: 0.88, z: 0.27, sx: 1.2, sy: 0.75, sz: 0.7 }, 8, 5);
    ball(b, 0.036, dark, { y: 0.93, z: 0.375, sx: 1.3 }, 5, 3);
  });
  for (const s of [-1, 1] as const) {
    put(1, s, 0, (b) => limb(b, [s * 0.25, 0.6, 0.02], [s * 0.36, 0.45, 0.07], 0.09, "#f2f2f2"));
    put(kind === "panda" ? 0 : 2, s, 0, (b) => {
      const c = kind === "panda" ? dark : "#ffffff";
      limb(b, [s * 0.34, 0.48, 0.06], [s * 0.46, 0.3, 0.12], 0.068, c);
      ball(b, 0.09, c, { x: s * 0.47, y: 0.28, z: 0.12 }, 6, 4);
    });
  }
  put(0, 1, 1, (b) => {
    limb(b, [0.47, 0.28, 0.16], [0.6, 0.06, 0.17], 0.018, "#e8cf9a");
    // 手をあげると上下がひっくり返るだけで、おもては、いつもこちらを向く
    dot(b, 0.2, "#ffffff", { x: 0.68, y: -0.09, z: 0.17 }, 14);
    dot(b, 0.2, "#e9e4da", { x: 0.68, y: -0.09, z: 0.165, ry: Math.PI }, 10);
    dot(b, 0.125, "#e2402f", { x: 0.68, y: -0.09, z: 0.18 }, 12);
  });
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

type P = readonly [number, number, number];

/** ホームから、a の向き（0 がセンター）へ r だけはなれた場所 */
const at = (a: number, r: number, y: number): P => [Math.sin(a) * r, y, -Math.cos(a) * r];

/** 四角い板を集めて、1つの形にする */
function panels() {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  return {
    quad(a: P, b: P, d: P, e: P, color: string): void {
      c.set(color);
      pos.push(...a, ...b, ...d, ...a, ...d, ...e);
      for (let i = 0; i < 6; i += 1) col.push(c.r, c.g, c.b);
    },
    build(): THREE.BufferGeometry {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    },
  };
}

type Seat = { x: number; y: number; z: number; face: number; angle: number };

const blockAt = (a: number) => BLOCKS.find((b) => a >= b.from && a <= b.to);

/** だるま・たこは柵のすぐうしろにいるので、そこは客席をあける */
const taken = (x: number, z: number) => (["daruma", "tako"] as const).some((id) => {
  const p = targetOf(id).pos;
  return Math.hypot(x - p.x, z - p.z) < 7.7;
});

/** 木などが、客席にめりこまないように、柵からどれだけはなすか */
export const standDepth = (angle: number): number => (Math.abs(angle) > SPAN ? 0 : (blockAt(angle)?.rows ?? 1) * ROW + FRONT);

/** その場所の客席の床の高さ。客席でなければ 0 */
export function standHeight(x: number, z: number): number {
  const a = Math.atan2(x, -z);
  const d = Math.hypot(x, z) - fenceAt(a) - FRONT;
  if (z > 0 || Math.abs(a) > SPAN || d < 0 || taken(x, z)) return 0;
  const k = Math.floor(d / ROW);
  return k < (blockAt(a)?.rows ?? 1) ? DECK + k * STEP : 0;
}

export class Crowd {
  readonly group = new THREE.Group();
  /** ホームのうしろ。ふだんはうつらないので、リプレイのときだけ描く */
  readonly behind = new THREE.Group();
  private uniforms = { uTime: { value: 0 }, uCheer: { value: 0 }, uFocus: { value: new THREE.Vector2(0, 0) }, uWave: { value: 9 }, uSad: { value: 0 } };
  /** いまの盛りあがりと、いつまで続くか */
  private level = 0;
  private until = 0;
  private focusUntil = 0;
  private waveAt = -99;
  private sadAt = -99;
  private time = 0;

  constructor(lit: THREE.Material) {
    this.group.add(new THREE.Mesh(this.stands(), lit));
    this.behind.add(new THREE.Mesh(this.backstop(), lit));
    this.behind.visible = false;
    this.group.add(this.behind);
    const mat = this.material();
    this.fill(this.outfieldSeats(), this.group, mat);
    this.fill(this.backSeats(), this.behind, mat);
  }

  /* ---------- 客席の形 ---------- */

  private stands(): THREE.BufferGeometry {
    const { quad, build } = panels();
    const n = 106;
    for (let i = 0; i < n; i += 1) {
      const a0 = -SPAN + (i / n) * SPAN * 2;
      const a1 = -SPAN + ((i + 1) / n) * SPAN * 2;
      const mid = (a0 + a1) / 2;
      const f0 = fenceAt(a0);
      const f1 = fenceAt(a1);
      if (taken(Math.sin(mid) * (f0 + 1), -Math.cos(mid) * (f0 + 1))) continue;
      const rows = blockAt(mid)?.rows ?? 1;
      for (let k = 0; k < rows; k += 1) {
        const y = DECK + k * STEP;
        const r = (k ? FRONT : 0) + k * ROW;
        const back = FRONT + (k + 1) * ROW;
        quad(at(a0, f0 + r, y), at(a1, f1 + r, y), at(a1, f1 + back, y), at(a0, f0 + back, y), k % 2 ? "#cbbfa9" : "#d8ccb4");
        if (k) quad(at(a0, f0 + r, y - STEP), at(a1, f1 + r, y - STEP), at(a1, f1 + r, y), at(a0, f0 + r, y), i % 4 < 2 ? "#c8503f" : "#f1e6d2");
      }
      // うしろの手すり
      const top = DECK + (rows - 1) * STEP;
      const out = FRONT + rows * ROW;
      quad(at(a0, f0 + out, 0), at(a1, f1 + out, 0), at(a1, f1 + out, top + 1), at(a0, f0 + out, top + 1), "#3a6d5a");
      quad(at(a1, f1 + out + 0.12, 0), at(a0, f0 + out + 0.12, 0), at(a0, f0 + out + 0.12, top + 1), at(a1, f1 + out + 0.12, top + 1), "#335f4f");
      quad(at(a0, f0 + out - 0.06, top + 1), at(a1, f1 + out - 0.06, top + 1), at(a1, f1 + out + 0.18, top + 1), at(a0, f0 + out + 0.18, top + 1), "#e8c257");
    }
    const g = build();
    // ネットの外の、長いベンチ
    const b = new Builder();
    for (const s of [-1, 1]) {
      const { along, out, len } = netLine(s);
      const ry = -Math.atan2(along.z, along.x);
      const mid = len * ((NET.start + NET.end) / 2);
      const long = len * (NET.end - NET.start) + 1.6;
      for (let k = 0; k < NET.rows; k += 1) {
        const o = 1.7 + k * 1.35;
        const y = 0.45 + k * 0.8;
        b.box(long, y, 1.35, ["#a99b84", "#d8ccb4"], { x: s * NET.from[0] + along.x * mid + out.x * o, y: y / 2, z: NET.from[1] + along.z * mid + out.z * o, ry });
      }
      const o = 1.7 + NET.rows * 1.35 - 0.6;
      b.box(long, 2.6, 0.12, "#3a6d5a", { x: s * NET.from[0] + along.x * mid + out.x * o, y: 1.3, z: NET.from[1] + along.z * mid + out.z * o, ry });
    }
    const benches = b.build();
    const all = mergeGeometries([g, benches], false)!;
    g.dispose();
    benches.dispose();
    return all;
  }

  /** ホームのうしろの客席と、ひさし */
  private backstop(): THREE.BufferGeometry {
    const { quad, build } = panels();
    const n = 40;
    const { from, half, rows, deck, row, step } = BACK;
    const far = from + rows * row;
    for (let i = 0; i < n; i += 1) {
      const a0 = Math.PI - half + (i / n) * half * 2;
      const a1 = a0 + (half * 2) / n;
      quad(at(a0, from, 0), at(a1, from, 0), at(a1, from, deck + 0.35), at(a0, from, deck + 0.35), "#2f7d63");
      quad(at(a0, from - 0.05, deck + 0.35), at(a1, from - 0.05, deck + 0.35), at(a1, from + 0.15, deck + 0.35), at(a0, from + 0.15, deck + 0.35), "#e8c257");
      for (let k = 0; k < rows; k += 1) {
        const y = deck + k * step;
        const r = from + k * row;
        quad(at(a0, r, y), at(a1, r, y), at(a1, r + row, y), at(a0, r + row, y), k % 2 ? "#cbbfa9" : "#d8ccb4");
        if (k) quad(at(a0, r, y - step), at(a1, r, y - step), at(a1, r, y), at(a0, r, y), i % 4 < 2 ? "#c8503f" : "#f1e6d2");
      }
      quad(at(a0, far, 0), at(a1, far, 0), at(a1, far, 9), at(a0, far, 9), i % 5 === 0 ? "#6f4c36" : "#e9dcc2");
      // しましまの、ひさし
      quad(at(a1, from + 1.2, 8.2), at(a0, from + 1.2, 8.2), at(a0, far, 9.4), at(a1, far, 9.4), i % 2 ? "#d9402f" : "#fff6e2");
      quad(at(a0, from + 1.2, 7.55), at(a1, from + 1.2, 7.55), at(a1, from + 1.2, 8.2), at(a0, from + 1.2, 8.2), i % 2 ? "#d9402f" : "#fff6e2");
    }
    const g = build();
    const b = new Builder();
    for (let i = 0; i <= 7; i += 1) {
      const a = Math.PI - half + (i / 7) * half * 2;
      const [x, , z] = at(a, from + 1.3, 0);
      b.cyl(0.13, 0.13, 7.6, "#a33a2b", { x, y: 3.8, z }, 10);
    }
    const poles = b.build();
    const all = mergeGeometries([g, poles], false)!;
    g.dispose();
    poles.dispose();
    return all;
  }

  /* ---------- すわる場所と、どうぶつ ---------- */

  private backSeats(): Seat[] {
    const seats: Seat[] = [];
    for (let k = 0; k < BACK.rows; k += 1) {
      const r = BACK.from + (k + 0.55) * BACK.row;
      for (let a = Math.PI - BACK.half + 0.05; a < Math.PI + BACK.half - 0.05; a += 1.62 / r) {
        if (rand(a * 77 + k * 19) < 0.13) continue;
        const near = a + ((rand(a * 91 + k) - 0.5) * 0.4) / r;
        const [x, y, z] = at(near, r, BACK.deck + k * BACK.step);
        seats.push({ x, y, z, angle: 2, face: Math.atan2(-x, -z) });
      }
    }
    return seats;
  }

  private outfieldSeats(): Seat[] {
    const seats: Seat[] = [];
    const seat = (x: number, y: number, z: number, angle: number) => seats.push({ x, y, z, angle, face: Math.atan2(-x, -z) });
    for (let k = 0; k < 4; k += 1) {
      const gap = 1.62;
      for (let a = -SPAN + 0.01; a < SPAN; ) {
        const r = fenceAt(a) + FRONT + (k + 0.55) * ROW;
        const near = a + ((rand(a * 91 + k) - 0.5) * 0.5) / r;
        if (k < (blockAt(a)?.rows ?? 1) && !taken(Math.sin(a) * r, -Math.cos(a) * r) && rand(a * 57 + k * 13) > (k ? 0.1 : 0.2)) seat(Math.sin(near) * r, DECK + k * STEP, -Math.cos(near) * r, near);
        a += gap / r;
      }
    }
    for (const s of [-1, 1]) {
      const { along, out, len } = netLine(s);
      for (let k = 0; k < NET.rows; k += 1) for (let t = len * NET.start; t < len * NET.end; t += 1.75) {
        if (rand(t * 7 + k * 31 + s) < 0.3) continue;
        const o = 1.7 + k * 1.35;
        const on = t + (rand(t + k) - 0.5) * 0.4;
        seat(s * NET.from[0] + along.x * on + out.x * o, 0.45 + k * 0.8, NET.from[1] + along.z * on + out.z * o, s * (1.08 + (1 - t / len) * 0.5));
      }
    }
    return seats;
  }

  private fill(seats: readonly Seat[], group: THREE.Group, mat: THREE.Material): void {
    const kinds: readonly Kind[] = ["dog", "cat", "rabbit", "bear", "panda"];
    const groups = new Map<Kind, Seat[]>(kinds.map((k) => [k, []]));
    seats.forEach((s, i) => {
      const u = rand(i * 3.7 + 5);
      groups.get(u < 0.34 ? "dog" : u < 0.58 ? "cat" : u < 0.76 ? "rabbit" : u < 0.92 ? "bear" : "panda")!.push(s);
    });
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    for (const [kind, list] of groups) {
      if (!list.length) continue;
      const g = animal(kind);
      const info = new Float32Array(list.length * 4);
      const shirt = new Float32Array(list.length * 3);
      const fur = new Float32Array(list.length * 3);
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((s, i) => {
        const r = (n: number) => rand(s.x * 3.1 + s.z * 7.7 + n);
        d.position.set(s.x, s.y, s.z);
        d.rotation.set(0, s.face + (r(1) - 0.5) * 0.3, 0);
        d.scale.setScalar(1.18 + r(2) * 0.34);
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
        info.set([r(3), s.angle, r(4), r(5) < 0.4 ? 1 : 0], i * 4);
        c.set(SHIRTS[Math.floor(r(6) * SHIRTS.length)]!).toArray(shirt, i * 3);
        c.set(FURS[kind][Math.floor(r(7) * FURS[kind].length)]!).toArray(fur, i * 3);
      });
      g.setAttribute("aSeat", new THREE.InstancedBufferAttribute(info, 4));
      g.setAttribute("aShirt", new THREE.InstancedBufferAttribute(shirt, 3));
      g.setAttribute("aFur", new THREE.InstancedBufferAttribute(fur, 3));
      group.add(mesh);
    }
  }

  private material(): THREE.MeshLambertMaterial {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", /* glsl */ `#include <common>
attribute vec3 aPart, aShirt, aFur;
attribute vec4 aSeat; // ゆれのずれ・場所（角度）・のりのよさ・うちわ
uniform float uTime, uCheer, uWave, uSad;
uniform vec2 uFocus;`)
        .replace("#include <color_vertex>", /* glsl */ `#include <color_vertex>
vColor.rgb *= aPart.x > 1.5 ? aFur : aPart.x > 0.5 ? aShirt : vec3(1.0);`)
        .replace("#include <begin_vertex>", /* glsl */ `#include <begin_vertex>
float gap = aSeat.y - uFocus.x;
float fun = step(0.8, aSeat.z) * smoothstep(0.35, 0.85, sin(uTime * 0.42 + aSeat.x * 6.2832)) * 0.75;
float up = clamp(max(fun, uCheer * (0.5 + 0.65 * aSeat.z)) + uFocus.y * exp(-gap * gap * 26.0) + smoothstep(0.2, 0.0, abs(aSeat.y - uWave)) * 1.2, 0.0, 1.0);
float beat = uTime * (7.6 + 1.8 * aSeat.z) + aSeat.x * 6.2832;
if (aPart.z > 0.5) transformed = mix(vec3(0.47, 0.28, 0.12), transformed, aSeat.w);
if (abs(aPart.y) > 0.5) {
  vec3 joint = vec3(aPart.y * 0.25, 0.6, 0.02);
  float turn = aPart.y * up * (2.15 + 0.35 * sin(beat * 1.5 + aPart.y));
  float k = cos(turn), n = sin(turn);
  vec3 q = transformed - joint;
  transformed = joint + vec3(q.x * k - q.y * n, q.x * n + q.y * k, q.z);
}
transformed.y *= 1.0 - 0.07 * uSad + 0.05 * sin(beat * 2.0) * up;
transformed.x += sin(uTime * 1.5 + aSeat.x * 6.2832) * 0.028 * transformed.y;
transformed.z += uSad * 0.13 * max(transformed.y - 0.5, 0.0);
transformed.y += abs(sin(beat)) * 0.36 * up;`);
    };
    return mat;
  }

  /* ---------- 応援 ---------- */

  /** 盛りあがる。power は 0〜1 */
  cheer(power: number, seconds: number): void {
    if (this.time < this.until && power < this.level) return;
    this.level = power;
    this.until = this.time + seconds;
  }

  /** 球が飛びこんだあたりだけ、大さわぎ */
  focus(x: number, z: number, seconds: number): void {
    this.uniforms.uFocus.value.x = Math.atan2(x, -z);
    this.focusUntil = this.time + seconds;
  }

  /** ウェーブ（左から右へ） */
  wave(): void {
    if (this.time - this.waveAt > 2.6) this.waveAt = this.time;
  }

  sigh(): void {
    this.sadAt = this.time;
  }

  quiet(): void {
    this.until = this.focusUntil = 0;
    this.waveAt = this.sadAt = -99;
  }

  update(time: number, dt: number): void {
    this.time = time;
    const u = this.uniforms;
    u.uTime.value = time;
    const goal = time < this.until ? this.level : 0;
    u.uCheer.value += (goal - u.uCheer.value) * (1 - Math.exp(-dt * (goal > u.uCheer.value ? 14 : 2.6)));
    const f = time < this.focusUntil ? 1 : 0;
    u.uFocus.value.y += (f - u.uFocus.value.y) * (1 - Math.exp(-dt * (f ? 16 : 2.6)));
    const w = (time - this.waveAt) / 2.4;
    u.uWave.value = w >= 0 && w <= 1 ? -1.9 + w * 3.8 : 9;
    const s = time - this.sadAt;
    u.uSad.value = s >= 0 && s < 1.3 ? Math.sin(Math.min(1, s / 0.35) * 1.5708) * Math.min(1, (1.3 - s) / 0.5) : 0;
  }
}

/** ネットの線の向きと、外がわの向き */
function netLine(s: number): { along: THREE.Vector3; out: THREE.Vector3; len: number } {
  const along = new THREE.Vector3(s * (NET.to[0] - NET.from[0]), 0, NET.to[1] - NET.from[1]);
  const len = along.length();
  along.divideScalar(len);
  return { along, out: new THREE.Vector3(-along.z * s, 0, along.x * s), len };
}
