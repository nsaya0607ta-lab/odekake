/**
 * 絵を、関節で動かす（切り絵の人形のしくみ）
 * =============================================================
 * 1まいの絵をこまかい網にして、網の点が、近くの骨といっしょに動く。骨の動きは Pose（関節の場所のならび）で決める。
 * ポーズからポーズへは、骨の向きと長さをすこしずつ変えてつなぎ、まんなかで絵を入れかえる。
 * だから、9まいの絵だけで、いきをする・足を上げる・ふみこむ、がなめらかに見える。
 */
import * as THREE from "three";
import { type Art, type Joint, JOINTS } from "./hero-art";

/** 関節の場所（x, y のならび）。うしろ足のつま先の真下の地面が 0。長さは、stand の絵の 1 ピクセルが 1 */
export type Pose = Float32Array;
const N = JOINTS.length;
export const J = Object.fromEntries(JOINTS.map((id, i) => [id, i * 2])) as Record<Joint, number>;

/** 骨：どこから・どこまで・太さ（この中なら、ほかの骨に引っぱられにくい） */
const BONES: readonly (readonly [Joint, Joint, number])[] = [
  ["pelvis", "neck", 42], ["neck", "head", 42],
  ["neck", "s1", 14], ["s1", "e1", 18], ["e1", "hand", 14],
  ["neck", "s2", 14], ["s2", "e2", 15], ["e2", "hand", 11],
  ["pelvis", "hipB", 24], ["hipB", "kneeB", 28], ["kneeB", "ankleB", 15], ["ankleB", "toeB", 14],
  ["pelvis", "hipF", 24], ["hipF", "kneeF", 28], ["kneeF", "ankleF", 15], ["ankleF", "toeF", 14],
];
/** 骨の親子（親の先から、向きと長さで決まる） */
const CHAIN: readonly (readonly [Joint, Joint])[] = [
  ["pelvis", "neck"], ["neck", "head"], ["neck", "s1"], ["s1", "e1"], ["e1", "hand"], ["neck", "s2"], ["s2", "e2"],
  ["pelvis", "hipB"], ["hipB", "kneeB"], ["kneeB", "ankleB"], ["ankleB", "toeB"], ["pelvis", "hipF"], ["hipF", "kneeF"], ["kneeF", "ankleF"], ["ankleF", "toeF"],
];

/** 絵の関節を、うしろ足のつま先を 0 とした場所に */
export function restOf(art: Art): Pose {
  const out = new Float32Array(N * 2);
  JOINTS.forEach((id, i) => {
    out[i * 2] = (art.at[id][0] - art.at.toeB[0]) * art.scale;
    out[i * 2 + 1] = (art.ground - art.at[id][1]) * art.scale;
  });
  return out;
}

const turnTo = (a: number, b: number) => {
  const d = (b - a) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

/** a から b へ k だけ動いたかたち。手足がちぢまないように、骨の向きと長さで混ぜる。うしろ足は、すべらせない */
export function blend(a: Pose, b: Pose, k: number, out: Pose): Pose {
  if (k <= 0 || k >= 1) {
    out.set(k <= 0 ? a : b);
    return out;
  }
  out[0] = a[0]! + (b[0]! - a[0]!) * k;
  out[1] = a[1]! + (b[1]! - a[1]!) * k;
  for (const [from, to] of CHAIN) {
    const f = J[from];
    const t = J[to];
    const ax = a[t]! - a[f]!;
    const ay = a[t + 1]! - a[f + 1]!;
    const bx = b[t]! - b[f]!;
    const by = b[t + 1]! - b[f + 1]!;
    const from0 = Math.atan2(ay, ax);
    const angle = from0 + turnTo(from0, Math.atan2(by, bx)) * k;
    const la = Math.hypot(ax, ay);
    const len = la + (Math.hypot(bx, by) - la) * k;
    out[t] = out[f]! + Math.cos(angle) * len;
    out[t + 1] = out[f + 1]! + Math.sin(angle) * len;
  }
  const dx = a[J.toeB]! + (b[J.toeB]! - a[J.toeB]!) * k - out[J.toeB]!;
  const dy = a[J.toeB + 1]! + (b[J.toeB + 1]! - a[J.toeB + 1]!) * k - out[J.toeB + 1]!;
  for (let i = 0; i < N; i += 1) {
    out[i * 2]! += dx;
    out[i * 2 + 1]! += dy;
  }
  return out;
}

/** うで1本（肩 s・ひじ e）を、手 (x, y) にとどくように曲げる。ひじの向きは、いまのまま */
function bend(p: Pose, s: number, e: number, x: number, y: number): void {
  const hx = p[J.hand]!;
  const hy = p[J.hand + 1]!;
  const sx = p[s]!;
  const sy = p[s + 1]!;
  let upper = Math.hypot(p[e]! - sx, p[e + 1]! - sy);
  let fore = Math.hypot(hx - p[e]!, hy - p[e + 1]!);
  const side = (hx - sx) * (p[e + 1]! - sy) - (hy - sy) * (p[e]! - sx) >= 0 ? 1 : -1;
  const dx = x - sx;
  const dy = y - sy;
  const d = Math.max(8, Math.hypot(dx, dy));
  // とどかないときは、すこしのびる
  const grow = Math.max(1, d / (upper + fore - 0.5));
  upper *= grow;
  fore *= grow;
  const along = (upper * upper - fore * fore + d * d) / (2 * d);
  const high = Math.sqrt(Math.max(0, upper * upper - along * along)) * side;
  p[e] = sx + (dx * along - dy * high) / d;
  p[e + 1] = sy + (dy * along + dx * high) / d;
}

/** 両手のにぎりを (x, y) へ */
export function reach(p: Pose, x: number, y: number): void {
  bend(p, J.s1, J.e1, x, y);
  bend(p, J.s2, J.e2, x, y);
  p[J.hand] = x;
  p[J.hand + 1] = y;
}

/** 両手のにぎりを (x, y) へ。ひじは曲げずに、うでごと、まわして、のびちぢみさせる（奥へのばしたうでは、短く見える） */
export function aim(p: Pose, x: number, y: number): void {
  for (const [s, e] of [[J.s1, J.e1], [J.s2, J.e2]] as const) {
    const [ax, ay] = [p[J.hand]! - p[s]!, p[J.hand + 1]! - p[s + 1]!];
    const [bx, by] = [x - p[s]!, y - p[s + 1]!];
    const d = ax * ax + ay * ay || 1;
    const [c, n] = [(ax * bx + ay * by) / d, (ax * by - ay * bx) / d];
    const [ex, ey] = [p[e]! - p[s]!, p[e + 1]! - p[s + 1]!];
    p[e] = p[s]! + c * ex - n * ey;
    p[e + 1] = p[s + 1]! + n * ex + c * ey;
  }
  p[J.hand] = x;
  p[J.hand + 1] = y;
}

/** 骨ごとの、絵から今の場所への動かしかた */
function setBones(rest: Pose, now: Pose, bones: THREE.Matrix3[]): void {
  BONES.forEach(([from, to], i) => {
    const f = J[from];
    const t = J[to];
    const rx = rest[t]! - rest[f]!;
    const ry = rest[t + 1]! - rest[f + 1]!;
    const nx = now[t]! - now[f]!;
    const ny = now[t + 1]! - now[f + 1]!;
    const rl = Math.hypot(rx, ry) || 1;
    const nl = Math.hypot(nx, ny) || 1;
    const s = nl / rl;
    const [cr, sr, cn, sn] = [rx / rl, ry / rl, nx / nl, ny / nl];
    // 骨の向きにだけのびちぢみさせて、まわす
    const m = [cn * s * cr + sn * sr, cn * s * sr - sn * cr, sn * s * cr - cn * sr, sn * s * sr + cn * cr] as const;
    bones[i]!.set(m[0], m[1], now[f]! - m[0] * rest[f]! - m[1] * rest[f + 1]!, m[2], m[3], now[f + 1]! - m[2] * rest[f]! - m[3] * rest[f + 1]!, 0, 0, 1);
  });
}

/** 網の目の大きさ（絵のピクセル） */
const CELL = 13;

const VERTEX = `
  uniform mat3 uBone[${BONES.length}];
  uniform float uBias;
  attribute vec4 aBone;
  attribute vec4 aWeight;
  attribute float aKeep;
  varying vec2 vUv;
  varying float vKeep;
  void main() {
    vec3 p = vec3(position.xy, 1.0);
    vec2 q = (uBone[int(aBone.x)] * p).xy * aWeight.x + (uBone[int(aBone.y)] * p).xy * aWeight.y + (uBone[int(aBone.z)] * p).xy * aWeight.z + (uBone[int(aBone.w)] * p).xy * aWeight.w;
    vUv = uv;
    vKeep = aKeep;
    vec4 view = modelViewMatrix * vec4(q, 0.0, 1.0);
    gl_Position = projectionMatrix * view;
    // 手に持ったバットが絵をつきぬけないように、奥行きだけ、すこし手前に
    vec4 near = projectionMatrix * vec4(view.xy, min(view.z + uBias, -0.06), 1.0);
    gl_Position.z = near.z / near.w * gl_Position.w;
  }`;
const FRAGMENT = `
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform vec3 uFlash;
  uniform float uAlpha;
  varying vec2 vUv;
  varying float vKeep;
  void main() {
    vec4 c = texture2D(uMap, vUv, -0.6);
    float a = c.a * uAlpha * smoothstep(0.0, 1.2, vKeep);
    if (a < 0.01) discard;
    gl_FragColor = vec4(c.rgb * uTint + uFlash * (0.25 + c.rgb), a);
    #include <colorspace_fragment>
  }`;

/** 絵の、どこを使うか：全部・上半身だけ・下半身だけ。hem は、すその線（絵の中のピクセル） */
export type Part = { part: "up" | "low"; hem?: readonly (readonly [number, number])[] };
/** 上半身の骨の数（BONES の、はじめから） */
const UPPER = 8;
/** 奥の足（手前の足より、先に描く） */
const FAR_LEG = 12;

const lineAt = (line: readonly (readonly [number, number])[], x: number): number => {
  const i = line.findIndex((p) => p[0] > x);
  if (i === 0) return line[0]![1];
  if (i < 0) return line[line.length - 1]![1];
  const [a, b] = [line[i - 1]!, line[i]!];
  return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
};

/** 絵1まいぶんの、動かせる人形 */
export class Sheet {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly rest: Pose;
  private bones = BONES.map(() => new THREE.Matrix3());

  constructor(art: Art, sheet: { w: number; h: number }, map: THREE.Texture, only?: Part) {
    this.rest = restOf(art);
    const [x0, y0, w, h] = art.rect;
    const nx = Math.ceil(w / CELL);
    const ny = Math.ceil(h / CELL);
    const count = (nx + 1) * (ny + 1);
    const pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const bone = new Float32Array(count * 4);
    const weight = new Float32Array(count * 4);
    // すその線からの、はなれぐあい（プラスが、見せるほう）
    const keep = new Float32Array(count).fill(9);
    const lead = new Uint8Array(count);
    const near = BONES.map(() => 0);
    for (let j = 0, i = 0; j <= ny; j += 1) for (let k = 0; k <= nx; k += 1, i += 1) {
      const px = (k / nx) * w;
      const py = (j / ny) * h;
      const x = (px - art.at.toeB[0]) * art.scale;
      const y = (art.ground - py) * art.scale;
      pos.set([x, y, 0], i * 3);
      uv.set([(x0 + px) / sheet.w, 1 - (y0 + py) / sheet.h], i * 2);
      if (only?.hem) keep[i] = only.part === "up" ? lineAt(only.hem, px) + 3 - py : py - lineAt(only.hem, px) + 7;
      BONES.forEach(([from, to, r], b) => {
        near[b] = 0;
        if (only && (b < UPPER) !== (only.part === "up")) return;
        const f = J[from];
        const t = J[to];
        const dx = this.rest[t]! - this.rest[f]!;
        const dy = this.rest[t + 1]! - this.rest[f + 1]!;
        const u = Math.max(0, Math.min(1, ((x - this.rest[f]!) * dx + (y - this.rest[f + 1]!) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.max(0, Math.hypot(x - this.rest[f]! - dx * u, y - this.rest[f + 1]! - dy * u) - r * (art.thick ?? 1));
        near[b] = 1 / (d + 7) ** 2.6;
      });
      const best = near.map((v, b) => [v, b] as const).sort((a, b) => b[0] - a[0]).slice(0, 4);
      const sum = best.reduce((n, [v]) => n + v, 0);
      best.forEach(([v, b], n) => {
        bone[i * 4 + n] = b;
        weight[i * 4 + n] = v / sum;
      });
      lead[i] = best[0]![1];
    }
    // 下半身では、奥の足を先に描いて、手前の足を上にかさねる
    const far: number[] = [];
    const index: number[] = [];
    for (let j = 0; j < ny; j += 1) for (let k = 0; k < nx; k += 1) {
      const a = j * (nx + 1) + k;
      (only?.part === "low" && lead[a]! >= FAR_LEG ? far : index).push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
    index.unshift(...far);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("aBone", new THREE.BufferAttribute(bone, 4));
    g.setAttribute("aWeight", new THREE.BufferAttribute(weight, 4));
    g.setAttribute("aKeep", new THREE.BufferAttribute(keep, 1));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: map }, uBone: { value: this.bones }, uBias: { value: 0.16 }, uTint: { value: new THREE.Color("#ffffff") }, uFlash: { value: new THREE.Color(0, 0, 0) }, uAlpha: { value: 1 } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
  }

  show(pose: Pose, alpha: number): void {
    this.mesh.visible = alpha > 0.01;
    if (!this.mesh.visible) return;
    setBones(this.rest, pose, this.bones);
    this.mesh.material.uniforms.uAlpha!.value = alpha;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** 絵を読む。読めなくても、ゲームは動く（null） */
export async function loadSheet(src: string): Promise<THREE.Texture | null> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
  } catch {
    return null;
  }
  const t = new THREE.Texture(image);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
