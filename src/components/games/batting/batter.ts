/**
 * 打席に立つ、フレブルのなかま（法被とヘルメット）
 * =============================================================
 * 右打ちの形で作ってある（左打ちは BatView が左右をひっくり返す）。ひざ・腰・肩がスイングに合わせて回り、
 * うでは、肩とにぎりを2つの骨でむすぶ。右うちの前の肩はマシンのほう（−z）、うしろの肩はカメラのほう（＋z）。
 */
import * as THREE from "three";
import { Builder } from "./build";

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const FUR = "#fbf1e0";
const SHADE = "#e3d2bd";
const COAT = "#d9402f";
const COAT_DARK = "#a92c22";
const NAVY = "#26406e";

/** 立つ場所（ホームベースが原点） */
const STAND = v(-1.1, 0, 0.3);
/** 肩の場所（腰から上のかたまりの中で。回っていないときは、胸がホームベース＝＋x を向く） */
const SHOULDER = { front: v(0.06, 0.5, -0.24), back: v(0.06, 0.5, 0.24) };
const UPPER = 0.37;
const FORE = 0.37;

/** うで1本：そで（上うで）と、毛の前うで */
class Arm {
  private upper: THREE.Mesh;
  private fore: THREE.Mesh;
  private from = v();
  private elbow = v();
  private axis = v();
  private pole = v();
  private up = v(0, 1, 0);
  constructor(group: THREE.Group, mat: THREE.Material, private bend: THREE.Vector3) {
    const sleeve = new Builder();
    sleeve.add(new THREE.CylinderGeometry(0.098, 0.078, 0.8, 14), [COAT, COAT], { y: 0.4 });
    sleeve.add(new THREE.CylinderGeometry(0.1, 0.099, 0.08, 14), "#fff6e2", { y: 0.79 });
    sleeve.ball(0.086, COAT, {}, 14);
    sleeve.bar([0, 0.7, 0], [0, 1, 0], 0.056, FUR, 12);
    this.upper = new THREE.Mesh(sleeve.build(), mat);
    const fore = new Builder();
    fore.add(new THREE.CylinderGeometry(0.052, 0.058, 1, 14), [FUR, FUR], { y: 0.5 });
    this.fore = new THREE.Mesh(fore.build(), mat);
    const joint = new Builder();
    joint.ball(0.058, FUR, {}, 12);
    this.fore.add(new THREE.Mesh(joint.build(), mat));
    group.add(this.upper, this.fore);
  }

  /** 肩 a から、手 b まで */
  reach(a: THREE.Vector3, b: THREE.Vector3): void {
    this.axis.subVectors(b, a);
    const d = this.axis.length() || 1e-4;
    this.axis.divideScalar(d);
    // とどかないときは、すこしのびる（まんがの、のびるうで）
    const grow = Math.max(1, d / (UPPER + FORE - 0.012));
    const p = UPPER * grow;
    const q = FORE * grow;
    const along = (p * p - q * q + d * d) / (2 * d);
    const high = Math.sqrt(Math.max(0, p * p - along * along));
    this.pole.copy(this.bend).addScaledVector(this.axis, -this.bend.dot(this.axis)).normalize();
    this.elbow.copy(a).addScaledVector(this.axis, along).addScaledVector(this.pole, high);
    this.put(this.upper, a, this.elbow);
    this.put(this.fore, this.elbow, b);
  }

  private put(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    this.from.subVectors(b, a);
    const len = this.from.length() || 1e-4;
    m.position.copy(a);
    m.quaternion.setFromUnitVectors(this.up, this.from.divideScalar(len));
    m.scale.set(1, len, 1);
    // 長さだけをのばすので、ひじの玉はつぶさない
    const joint = m.children[0];
    if (joint) joint.scale.set(1, 1 / len, 1);
  }
}

export class Batter {
  readonly group = new THREE.Group();
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private head = new THREE.Group();
  private front: Arm;
  private back: Arm;
  private a = v();
  private b = v();

  constructor() {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const legs = new Builder();
    for (const s of [-1, 1]) {
      // 足は、マシンのほうと、うしろに開く
      const z = s * 0.25;
      legs.bar([0, 0.52, z * 0.55], [0.02, 0.1, z], 0.1, [NAVY, "#34558f"], 12);
      legs.round(0.3, 0.13, 0.19, 0.06, "#fffaf0", { x: 0.05, y: 0.075, z });
      legs.round(0.31, 0.045, 0.2, 0.02, COAT, { x: 0.05, y: 0.032, z });
    }
    this.group.add(new THREE.Mesh(legs.build(), mat));

    const hips = new Builder();
    hips.ball(0.235, [NAVY, NAVY], { y: 0.02, sx: 0.92, sy: 0.72, sz: 1.06 }, 18);
    // ちょこんとしたしっぽ
    hips.ball(0.065, FUR, { x: -0.23, y: 0.06 }, 10);
    this.hips.add(new THREE.Mesh(hips.build(), mat));

    const chest = new Builder();
    // 法被：すそがすこし広い
    chest.add(new THREE.LatheGeometry([[0.0, 0.0], [0.262, 0.0], [0.268, 0.03], [0.252, 0.2], [0.24, 0.38], [0.2, 0.53], [0.11, 0.6], [0, 0.61]].map(([r, y]) => new THREE.Vector2(r, y)), 26), [COAT_DARK, COAT], { sx: 0.84, sz: 1.08 });
    chest.add(new THREE.TorusGeometry(0.262, 0.017, 6, 30), "#fff6e2", { y: 0.02, rx: Math.PI / 2, sx: 0.84, sy: 1.08 });
    chest.add(new THREE.TorusGeometry(0.25, 0.026, 6, 30), NAVY, { y: 0.17, rx: Math.PI / 2, sx: 0.85, sy: 1.09 });
    // えり（胸のほう）と、そのあいだに見える毛
    for (const s of [-1, 1]) chest.bar([0.222, 0.03, s * 0.022], [0.132, 0.58, s * 0.1], 0.021, "#fff6e2", 8);
    chest.ball(0.13, FUR, { x: 0.075, y: 0.5, sx: 0.98, sy: 0.9, sz: 0.72 }, 14);
    // せなかの、足あとのしるし
    chest.cyl(0.108, 0.108, 0.03, "#fff6e2", { x: -0.206, y: 0.34, rz: Math.PI / 2 + 0.07 }, 24);
    chest.ball(0.043, COAT, { x: -0.221, y: 0.315, sx: 0.3, sy: 0.85, sz: 1.1 }, 10);
    for (const [y, z] of [[0.362, -0.052], [0.39, -0.019], [0.39, 0.019], [0.362, 0.052]] as const) chest.ball(0.0175, COAT, { x: -0.219, y, z, sx: 0.4 }, 8);
    this.chest.add(new THREE.Mesh(chest.build(), mat));

    const head = new Builder();
    // 顔は ＋x のほうを向いた形で作り、あとでマシンのほうへ回す
    head.ball(0.27, [SHADE, FUR], { y: 0.2, sx: 0.94, sy: 0.9, sz: 1.06 }, 22);
    head.ball(0.125, "#b5a79e", { x: 0.19, y: 0.24, z: 0.12, sx: 0.5, sy: 0.95, sz: 0.85 }, 14);
    head.ball(0.125, "#fffaf2", { x: 0.225, y: 0.12, sx: 0.72, sy: 0.7, sz: 1.12 }, 14);
    head.ball(0.036, "#2f2629", { x: 0.312, y: 0.168, sy: 0.72, sz: 1.25 }, 10);
    for (const s of [-1, 1]) {
      head.ball(0.037, "#2f2629", { x: 0.245, y: 0.23, z: s * 0.115, sx: 0.6, sy: 1.2 }, 10);
      head.ball(0.012, "#ffffff", { x: 0.268, y: 0.247, z: s * 0.115 + 0.01 }, 6);
      head.ball(0.04, "#ffb3a4", { x: 0.205, y: 0.135, z: s * 0.185, sx: 0.5, sy: 0.65 }, 8);
      head.add(new THREE.TorusGeometry(0.03, 0.007, 5, 10, Math.PI), "#2f2629", { x: 0.311, y: 0.118, z: s * 0.028, ry: Math.PI / 2, rx: Math.PI });
      // こうもりのような、大きな耳（ヘルメットの穴から出ている）
      head.ball(0.088, FUR, { x: -0.02, y: 0.49, z: s * 0.165, sx: 0.55, sy: 1.75, sz: 0.95, rx: s * 0.22 }, 14);
      head.ball(0.056, "#f3b7ae", { x: 0.022, y: 0.49, z: s * 0.168, sx: 0.4, sy: 1.7, sz: 0.9, rx: s * 0.22 }, 12);
    }
    // ヘルメット
    head.add(new THREE.SphereGeometry(0.295, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.47), [NAVY, "#3a5f9e"], { x: -0.012, y: 0.235, sy: 0.92, sz: 1.04 });
    head.cyl(0.302, 0.302, 0.024, "#fff6e2", { x: -0.012, y: 0.26, sz: 1.04 }, 28);
    head.add(new THREE.CylinderGeometry(0.2, 0.21, 0.02, 20, 1, false, 0, Math.PI), NAVY, { x: 0.22, y: 0.262, rz: -0.12 });
    head.ball(0.1, NAVY, { x: -0.02, y: 0.17, z: -0.262, sy: 1.1, sz: 0.34 }, 12);
    this.head.add(new THREE.Mesh(head.build(), mat));

    this.hips.position.y = 0.52;
    this.chest.position.y = 0.06;
    this.head.position.set(0.02, 0.56, 0);
    this.hips.add(this.chest);
    this.chest.add(this.head);
    this.group.add(this.hips);
    this.group.position.copy(STAND);
    this.front = new Arm(this.group, mat, v(0.1, -0.7, -0.7));
    this.back = new Arm(this.group, mat, v(-0.35, -0.55, 0.75));
  }

  /**
   * にぎり hand とバットの向き dir に合わせて、体を動かす。
   * turn は、胸がどれだけマシンのほうへ回ったか（ラジアン）。tension は、球を待つときのひねり
   */
  update(hand: THREE.Vector3, dir: THREE.Vector3, turn: number, tension: number, time: number): void {
    const open = Math.max(0, turn);
    const breath = Math.sin(time * 2.1) * 0.006;
    this.hips.position.set(open * 0.03, 0.52 - tension * 0.03 + breath, -open * 0.05);
    this.hips.rotation.set(0, turn * 0.55, 0);
    this.chest.rotation.set(0, turn * 0.45, -0.1 - tension * 0.04);
    // 顔は、いつも球（マシン）のほうを向く
    this.head.rotation.set(0, Math.PI / 2 - turn, 0.06);
    this.group.updateMatrixWorld(true);
    const joint = (at: THREE.Vector3, out: THREE.Vector3) => this.group.worldToLocal(this.chest.localToWorld(out.copy(at)));
    const grip = (up: number, out: THREE.Vector3) => out.copy(hand).addScaledVector(dir, up).sub(this.group.position);
    this.front.reach(joint(SHOULDER.front, this.a), grip(0.085, this.b));
    this.back.reach(joint(SHOULDER.back, this.a), grip(0.19, this.b));
  }
}
