/** バットの形と、スイングの動き。持っているのは、フレブルのなかまの前あし */
import * as THREE from "three";
import { BAT_TILT, BEST_DY } from "@/lib/games/batting/config";
import type { SwingSpec } from "@/lib/games/batting/swings";
import type { BatId, Hand } from "@/lib/games/batting/types";
import { Builder } from "./build";
import { sweetTexture } from "./textures";

/** 根もと（にぎり）から、しんまでの長さ（m） */
export const SWEET = 0.68;
const LENGTH = 0.9;
/** 画面に出すバットの大きさ */
const SCALE = 1.06;

const lathe = (points: [number, number][], seg = 22) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/** バット1本ぶんの形。根もとが原点で、上（＋y）へのびる */
export function batGeometry(id: BatId): THREE.BufferGeometry {
  const b = new Builder();
  const grip = (color: string, stripe: string) => {
    b.cyl(0.021, 0.021, 0.27, color, { y: 0.165 }, 14);
    for (let i = 0; i < 8; i += 1) b.add(new THREE.TorusGeometry(0.021, 0.0028, 5, 14), stripe, { y: 0.05 + i * 0.033, rx: Math.PI / 2 + 0.25 });
  };
  const classic: [number, number][] = [[0, 0], [0.034, 0.002], [0.036, 0.016], [0.022, 0.034], [0.0175, 0.06], [0.0175, 0.3], [0.024, 0.45], [0.036, 0.6], [0.041, 0.74], [0.0405, 0.85], [0.034, 0.885], [0.016, 0.9], [0, LENGTH]];
  if (id === "wood") {
    b.add(lathe(classic), ["#d79a54", "#f0c485"]);
    grip("#2c3f6b", "#40588e");
    b.add(new THREE.TorusGeometry(0.0395, 0.0022, 6, 22), "#8b5a2a", { y: 0.62, rx: Math.PI / 2 });
    b.add(new THREE.TorusGeometry(0.0408, 0.0022, 6, 22), "#8b5a2a", { y: 0.68, rx: Math.PI / 2 });
  } else if (id === "metal") {
    b.add(lathe(classic), ["#8fa9bd", "#eef7fc"]);
    grip("#23272e", "#4a515c");
    b.cyl(0.0418, 0.0388, 0.12, "#e14a3d", { y: 0.66 }, 22);
    b.cyl(0.0425, 0.0422, 0.012, "#ffffff", { y: 0.73 }, 22);
  } else if (id === "gold") {
    b.add(lathe(classic, 28), ["#d99a1c", "#ffe27a"]);
    grip("#7a1f2b", "#b23a48");
    b.add(new THREE.TorusGeometry(0.0415, 0.004, 6, 24), "#fff4bf", { y: 0.62, rx: Math.PI / 2 });
    b.add(new THREE.TorusGeometry(0.0425, 0.004, 6, 24), "#fff4bf", { y: 0.82, rx: Math.PI / 2 });
    for (let i = 0; i < 5; i += 1) b.add(new THREE.OctahedronGeometry(0.014), "#ff6f61", { x: Math.cos((i * Math.PI * 2) / 5) * 0.043, z: Math.sin((i * Math.PI * 2) / 5) * 0.043, y: 0.72 });
  } else if (id === "baguette") {
    b.add(lathe([[0, 0], [0.026, 0.01], [0.036, 0.06], [0.044, 0.22], [0.05, 0.45], [0.05, 0.66], [0.043, 0.82], [0.026, 0.885], [0, LENGTH]], 20), ["#c9853f", "#e2a55a"]);
    for (let i = 0; i < 5; i += 1) b.ball(0.05, "#f6d9a0", { y: 0.33 + i * 0.115, z: 0.02, x: 0.012, sx: 0.55, sy: 0.92, sz: 0.68, rz: 0.75 }, 12);
    b.cyl(0.046, 0.04, 0.26, "#fbf6ea", { y: 0.15 }, 18);
    b.cyl(0.0468, 0.0445, 0.03, "#3f6fb0", { y: 0.235 }, 18);
    b.cyl(0.0474, 0.0466, 0.012, "#d8443c", { y: 0.262 }, 18);
  } else if (id === "daikon") {
    b.add(lathe([[0, 0], [0.008, 0.01], [0.018, 0.08], [0.026, 0.25], [0.044, 0.45], [0.058, 0.62], [0.061, 0.74], [0.05, 0.8], [0.02, 0.82], [0, 0.822]], 22), ["#fffdf6", "#eaf5d8"]);
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      b.add(new THREE.ConeGeometry(0.016, 0.2, 6), i % 2 ? "#4f9a3f" : "#6dbb52", { x: Math.cos(a) * 0.03, z: Math.sin(a) * 0.03, y: 0.88, rx: Math.sin(a) * 0.36, rz: -Math.cos(a) * 0.36 });
    }
    for (let i = 0; i < 6; i += 1) b.add(new THREE.TorusGeometry(0.03 + i * 0.0052, 0.0011, 4, 16, 1.6), "#cfcab8", { y: 0.3 + i * 0.075, rx: Math.PI / 2, rz: i * 1.9 });
  } else if (id === "bone") {
    b.add(lathe([[0.028, 0.05], [0.025, 0.2], [0.025, 0.55], [0.036, 0.78]], 18), ["#f3e8d2", "#fffaf0"]);
    for (const [y, r] of [[0.045, 0.036], [0.82, 0.054]] as const) for (const s of [-1, 1]) b.ball(r, "#fffaf0", { x: s * r * 0.78, y }, 16);
  } else if (id === "negi") {
    b.add(lathe([[0, 0], [0.026, 0.005], [0.024, 0.05], [0.022, 0.4], [0.023, 0.5]], 16), ["#ffffff", "#f2f7dc"]);
    b.add(lathe([[0.023, 0.5], [0.027, 0.6], [0.024, 0.72]], 16), ["#e3f0b8", "#5fae4c"]);
    for (const [x, z, h, t] of [[0.012, 0, 0.27, 0.16], [-0.013, 0.006, 0.23, -0.2], [0, -0.013, 0.2, 0.02]] as const) b.add(new THREE.ConeGeometry(0.017, h, 9), ["#4c9c45", "#2f7f3f"], { x, z, y: 0.7 + h / 2, rz: -t, rx: z * 8 });
    for (let i = 0; i < 7; i += 1) b.bar([Math.cos(i) * 0.012, 0.004, Math.sin(i) * 0.012], [Math.cos(i) * 0.026, -0.035, Math.sin(i) * 0.026], 0.0014, "#efe6c8", 4);
  } else {
    b.add(new THREE.CylinderGeometry(0.052, 0.03, 0.58, 8), ["#3a3f47", "#59616c"], { y: 0.6 });
    b.add(new THREE.ConeGeometry(0.052, 0.04, 8), "#59616c", { y: 0.905 });
    b.cyl(0.021, 0.021, 0.3, "#8d2f2a", { y: 0.16 }, 12);
    for (let i = 0; i < 7; i += 1) b.add(new THREE.TorusGeometry(0.0215, 0.003, 5, 12), "#c9524a", { y: 0.04 + i * 0.04, rx: Math.PI / 2 });
    b.add(new THREE.TorusGeometry(0.034, 0.008, 6, 18), "#e2b13c", { y: 0.315, rx: Math.PI / 2 });
    b.ball(0.032, "#e2b13c", { y: 0 }, 12);
    for (let r = 0; r < 5; r += 1) for (let i = 0; i < 6; i += 1) {
      const a = ((i + (r % 2) / 2) / 6) * Math.PI * 2;
      const rad = 0.035 + r * 0.0042;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      const e = new THREE.Euler().setFromQuaternion(q);
      b.add(new THREE.ConeGeometry(0.011, 0.028, 6), "#c9d1d9", { x: Math.cos(a) * (rad + 0.008), z: Math.sin(a) * (rad + 0.008), y: 0.4 + r * 0.1, rx: e.x, ry: e.y, rz: e.z });
    }
  }
  return b.build();
}

export const batMaterial = () => new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: new THREE.Color("#5a5a5a") });

/** 前あし2つと、うで */
function pawGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const fur = "#fbf1e0";
  for (const [y, side] of [[0.085, 1], [0.19, -1]] as const) {
    b.ball(0.062, fur, { y, z: 0.012, sx: 1, sy: 0.84, sz: 0.98 }, 16);
    for (let i = 0; i < 3; i += 1) b.ball(0.024, "#fffaf0", { x: -0.03 + i * 0.03, y: y + 0.004, z: 0.066, sy: 1.25 }, 10);
    b.ball(0.022, "#f3b7ae", { x: side * 0.052, y: y + 0.02, z: 0.03 }, 8);
  }
  b.bar([0, 0.085, -0.01], [-0.42, -0.34, 0.2], 0.05, [fur, fur], 12);
  b.bar([0, 0.19, -0.02], [-0.5, -0.12, -0.12], 0.05, [fur, "#d9cbbb"], 12);
  return b.build();
}

type Key = { t: number; hand: THREE.Vector3; dir: THREE.Vector3 };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const TRAIL = 14;

export class BatView {
  /** 右打ちの形で作ってあり、左打ちは左右をひっくり返す */
  readonly root = new THREE.Group();
  readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private bat = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private material = batMaterial();
  private since = 99;
  private lead = 0.05;
  private keys: Key[] = [];
  private thick = 1;
  private pos = v(0, 0, 0);
  private dir = v(0, 1, 0);
  private quat = new THREE.Quaternion();
  private up = v(0, 1, 0);
  private side = 1;
  private samples: number[] = [];
  private fade = 0;
  private time = 0;
  /** かまえ（0）から、球が来る直前のねじり（1）まで */
  tension = 0;

  constructor() {
    this.root.add(this.bat);
    this.bat.add(new THREE.Mesh(pawGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const a = new Float32Array(TRAIL * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < TRAIL; i += 1) {
      a.set([i / (TRAIL - 1), 0, i / (TRAIL - 1), 1], i * 4);
      if (i < TRAIL - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute("uv", new THREE.BufferAttribute(a, 2));
    g.setIndex(idx);
    this.trail = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color("#ffffff") }, uFade: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 uColor; uniform float uFade; varying vec2 vUv; void main() { float a = pow(1.0 - vUv.x, 1.5) * smoothstep(0.0, 0.75, vUv.y) * uFade; gl_FragColor = vec4(mix(uColor, vec3(1.0), vUv.y * 0.5), a); \n#include <colorspace_fragment>\n }",
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 8;
    this.root.add(this.trail);
    this.setBat("wood", "#fff3d2");
  }

  setBat(id: BatId, color: string): void {
    if (this.mesh) {
      this.bat.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new THREE.Mesh(batGeometry(id), this.material);
    this.bat.add(this.mesh);
    this.setThick(this.thick);
    (this.trail.material.uniforms.uColor!.value as THREE.Color).set(color);
  }

  /** 振りかたの太さ（ねらいの影と、同じ太さで振る） */
  setThick(thick: number): void {
    this.thick = thick;
    this.mesh?.scale.set(SCALE * thick, SCALE, SCALE * thick);
  }

  setHand(hand: Hand): void {
    this.side = hand === "right" ? 1 : -1;
    this.root.scale.x = this.side;
  }

  /** しんが（x, y, z）を、lead 秒後に通るように振る */
  swing(x: number, y: number, z: number, lead: number, err: number): void {
    this.since = 0;
    this.lead = lead;
    // 早ければ前で、おそければ手もとで。バットの向きも、それだけ回っている
    const turn = Math.max(-0.7, Math.min(0.7, -err * 7));
    const d1 = v(Math.cos(turn), -BAT_TILT, -Math.sin(turn)).normalize();
    const point = v(x * this.side, y, z);
    this.keys = [
      { t: 0, hand: v(-0.5, 1.06, 0.62), dir: v(0.16, 0.9, 0.4).normalize() },
      { t: 0.55, hand: v(-0.44, 0.98, 0.42), dir: v(0.62, 0.12, 0.78).normalize() },
      { t: 1, hand: point.clone().addScaledVector(d1, -SWEET), dir: d1 },
      { t: 1.9, hand: v(-0.36, 1.02, -0.2), dir: v(0.1, 0.16, -0.98).normalize() },
      { t: 3.1, hand: v(-0.46, 1.2, -0.06), dir: v(-0.86, 0.42, -0.28).normalize() },
      { t: 6, hand: v(-0.52, 1.24, 0.1), dir: v(-0.72, 0.62, 0.3).normalize() },
    ];
    this.samples = [];
    this.fade = 1;
  }

  /** 当たった瞬間の姿で止める */
  get atContact(): number {
    return this.lead;
  }

  private pose(t: number): void {
    // キーの時間は、当たるまでを 1 とする。当たったあとは、ふつうの速さで進む
    const k = t <= this.lead ? t / this.lead : 1 + (t - this.lead) / 0.052;
    const keys = this.keys;
    const last = keys[keys.length - 1]!;
    if (k >= last.t) {
      this.pos.copy(last.hand);
      this.dir.copy(last.dir);
      return;
    }
    let i = 0;
    while (keys[i + 1]!.t < k) i += 1;
    const a = keys[i]!;
    const b = keys[i + 1]!;
    const u = (k - a.t) / (b.t - a.t);
    const e = i >= 4 ? 1 - (1 - u) ** 2 : u;
    this.pos.lerpVectors(a.hand, b.hand, e);
    this.dir.copy(a.dir).applyQuaternion(this.quat.identity().slerp(new THREE.Quaternion().setFromUnitVectors(a.dir, b.dir), e));
  }

  update(dt: number): void {
    this.time += dt;
    const before = this.since;
    this.since += dt;
    if (this.keys.length && this.since < 0.85) {
      const until = this.lead + 0.17;
      // 速いので、1コマの中を細かく分けて、なめらかな跡を残す
      const steps = Math.min(5, Math.ceil(dt / 0.006));
      for (let i = 1; i <= steps; i += 1) {
        const t = before + (dt * i) / steps;
        this.pose(t);
        if (t < until) this.samples.unshift(...this.pos.clone().addScaledVector(this.dir, 0.42).toArray(), ...this.pos.clone().addScaledVector(this.dir, 0.94).toArray());
      }
      this.samples.length = Math.min(this.samples.length, TRAIL * 6);
    } else {
      // かまえ：ゆらゆら。球が来ると、ぐっと引く
      const w = this.time;
      const k = this.tension;
      const goal = v(-0.5 + Math.sin(w * 2.3) * 0.006, 1.06 + Math.sin(w * 1.9) * 0.008 + k * 0.03, 0.62 + k * 0.07);
      const dir = v(0.16 + Math.sin(w * 2.6) * 0.035 - k * 0.1, 0.9, 0.36 + Math.cos(w * 2.1) * 0.03 + k * 0.14).normalize();
      const e = this.since < 90 ? 1 - Math.exp(-dt * 11) : 1;
      this.pos.lerp(goal, e);
      this.dir.lerp(dir, e).normalize();
    }
    this.bat.position.copy(this.pos);
    this.bat.quaternion.setFromUnitVectors(this.up, this.dir);

    this.fade = Math.max(0, this.fade - dt * (this.since > this.lead + 0.05 ? 5 : 0));
    this.trail.material.uniforms.uFade!.value = this.fade * 0.75;
    this.trail.visible = this.fade > 0.01 && this.samples.length >= 12;
    if (this.trail.visible) {
      const at = this.trail.geometry.attributes.position as THREE.BufferAttribute;
      const n = this.samples.length / 6;
      for (let i = 0; i < TRAIL; i += 1) {
        const k = Math.min(n - 1, i) * 6;
        at.setXYZ(i * 2, this.samples[k]!, this.samples[k + 1]!, this.samples[k + 2]!);
        at.setXYZ(i * 2 + 1, this.samples[k + 3]!, this.samples[k + 4]!, this.samples[k + 5]!);
      }
      at.needsUpdate = true;
    }
  }

  /** つぎの球のために、かまえにもどる */
  reset(): void {
    this.since = Math.max(this.since, 0.85);
    this.fade = 0;
  }
}

/**
 * ねらいの影：当たる瞬間に、バットがどこを横切るか
 * =============================================================
 * 手に持っているのと同じ形を、当たる瞬間の向き・場所に、すきとおらせて出す。ここに球が重なれば当たる
 */
export class BatGhost {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private meshes: THREE.Mesh[];
  private mask = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
  private fill = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false });
  private rim = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color("#fff6c4") }, uAlpha: { value: 1 } },
    vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * 0.0085, 1.0); }",
    fragmentShader: "uniform vec3 uColor; uniform float uAlpha; void main() { gl_FragColor = vec4(uColor, uAlpha); \n#include <colorspace_fragment>\n }",
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
  private sweet: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    const dir = v(1, -BAT_TILT, 0).normalize();
    this.body.position.copy(dir).multiplyScalar(-SWEET);
    this.body.quaternion.setFromUnitVectors(v(0, 1, 0), dir);
    // さきに奥行きだけをかいて、部品の重なりが濃く見えないようにする
    this.meshes = [this.mask, this.fill, this.rim].map((m, i) => {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
      mesh.renderOrder = 12 + i;
      mesh.scale.setScalar(SCALE);
      this.body.add(mesh);
      return mesh;
    });
    this.sweet = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.13), new THREE.MeshBasicMaterial({ map: sweetTexture(), transparent: true, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    this.sweet.position.set(0, BEST_DY, 0.07);
    this.sweet.renderOrder = 16;
    this.root.add(this.body, this.sweet);
    this.root.visible = false;
  }

  set(id: BatId, hand: Hand): void {
    this.meshes[0]!.geometry.dispose();
    const g = batGeometry(id);
    for (const m of this.meshes) m.geometry = g;
    this.root.scale.x = hand === "right" ? 1 : -1;
  }

  /** 振りかたで、太さ・しんの広さ・ふちの色が変わる */
  setStyle(style: SwingSpec, meet: number): void {
    for (const m of this.meshes) m.scale.set(SCALE * style.thick, SCALE, SCALE * style.thick);
    this.sweet.scale.set(meet * style.meet, meet * style.meet, 1);
    (this.rim.uniforms.uColor!.value as THREE.Color).set(style.color);
  }

  /** k は濃さ（0〜1） */
  show(x: number, y: number, k: number): void {
    this.root.visible = k > 0.03;
    this.root.position.set(x, y, 0);
    this.fill.opacity = 0.62 * k;
    this.rim.uniforms.uAlpha!.value = 0.95 * k;
    this.sweet.material.opacity = k;
  }
}
