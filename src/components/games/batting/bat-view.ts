/** 手に持ったバットの、スイングの動きと、ねらいの影。形は bat-shapes.ts。持っているのは、フレブルのなかま（batter.ts） */
import * as THREE from "three";
import { BAT_TILT } from "@/lib/games/batting/config";
import type { SwingSpec } from "@/lib/games/batting/swings";
import type { BatId, Hand } from "@/lib/games/batting/types";
import { batGeometry, batMaterial, SWEET } from "./bat-shapes";
import { Batter } from "./batter";
import { Builder } from "./build";

/** 画面に出すバットの大きさ */
const SCALE = 1.06;

/** にぎっている前あし2つ */
function pawGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const fur = "#fbf1e0";
  for (const [y, side] of [[0.085, 1], [0.19, -1]] as const) {
    b.ball(0.062, fur, { y, z: 0.012, sx: 1, sy: 0.84, sz: 0.98 }, 16);
    for (let i = 0; i < 3; i += 1) b.ball(0.024, "#fffaf0", { x: -0.03 + i * 0.03, y: y + 0.004, z: 0.066, sy: 1.25 }, 10);
    b.ball(0.022, "#f3b7ae", { x: side * 0.052, y: y + 0.02, z: 0.03 }, 8);
  }
  return b.build();
}

/** turn は、体がマシンのほうへ回った角度（ラジアン） */
type Key = { t: number; hand: THREE.Vector3; dir: THREE.Vector3; turn: number };
const REST_TURN = -0.18;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const TRAIL = 14;

export class BatView {
  /** 右打ちの形で作ってあり、左打ちは左右をひっくり返す */
  readonly root = new THREE.Group();
  readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private bat = new THREE.Group();
  private batter = new Batter();
  private turn = REST_TURN;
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
    this.root.add(this.bat, this.batter.group);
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
      { t: 0, hand: v(-0.5, 1.06, 0.62), dir: v(0.16, 0.9, 0.4).normalize(), turn: this.turn },
      { t: 0.55, hand: v(-0.44, 0.98, 0.42), dir: v(0.62, 0.12, 0.78).normalize(), turn: 0.3 },
      { t: 1, hand: point.clone().addScaledVector(d1, -SWEET), dir: d1, turn: 0.85 },
      { t: 1.9, hand: v(-0.36, 1.02, -0.2), dir: v(0.1, 0.16, -0.98).normalize(), turn: 1.2 },
      { t: 3.1, hand: v(-0.46, 1.2, -0.06), dir: v(-0.86, 0.42, -0.28).normalize(), turn: 1.5 },
      { t: 6, hand: v(-0.52, 1.24, 0.1), dir: v(-0.72, 0.62, 0.3).normalize(), turn: 1.42 },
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
      this.turn = last.turn;
      return;
    }
    let i = 0;
    while (keys[i + 1]!.t < k) i += 1;
    const a = keys[i]!;
    const b = keys[i + 1]!;
    const u = (k - a.t) / (b.t - a.t);
    const e = i >= 4 ? 1 - (1 - u) ** 2 : u;
    this.pos.lerpVectors(a.hand, b.hand, e);
    this.turn = a.turn + (b.turn - a.turn) * e;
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
      this.turn += (REST_TURN - k * 0.22 - this.turn) * e;
    }
    this.batter.update(this.pos, this.dir, this.turn, this.since < 0.85 ? 0 : this.tension, this.time);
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
 * 手に持っているのと同じ形を、当たる瞬間の向き・場所に、すきとおらせて出す。ここに球が重なれば当たる。
 * いちばん飛ぶところのしるしは出さない（打つまえに、結果がわかってしまうため）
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
    this.root.add(this.body);
    this.root.visible = false;
  }

  set(id: BatId, hand: Hand): void {
    this.meshes[0]!.geometry.dispose();
    const g = batGeometry(id);
    for (const m of this.meshes) m.geometry = g;
    this.root.scale.x = hand === "right" ? 1 : -1;
  }

  /** 振りかたで、太さ・ふちの色が変わる */
  setStyle(style: SwingSpec): void {
    for (const m of this.meshes) m.scale.set(SCALE * style.thick, SCALE, SCALE * style.thick);
    (this.rim.uniforms.uColor!.value as THREE.Color).set(style.color);
  }

  /** k は濃さ（0〜1） */
  show(x: number, y: number, k: number): void {
    this.root.visible = k > 0.03;
    this.root.position.set(x, y, 0);
    this.fill.opacity = 0.62 * k;
    this.rim.uniforms.uAlpha!.value = 0.95 * k;
  }
}
