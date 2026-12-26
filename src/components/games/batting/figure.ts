/**
 * 試合に出る、どうぶつたちの体（投げる・打つ・守る・走る・審判）
 * =============================================================
 * 1ぴきが1つの SkinnedMesh（骨15本）。形は種類と服ごとに1つだけ作って、みんなで使い回すので、何びき出ても軽い。
 * 前は ＋z、右手は −x がわ。動きは Pose（数字のならび）を poses3d.ts で作り、手と足の先を決めると、ひじとひざは自動で曲がる。
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Species } from "@/lib/games/batting/pitching/teams";
import { Builder } from "./build";
import { P, type Pose } from "./poses3d";

export type Look = {
  species: Species | "frenchie" | "panda";
  coat: string;
  dark: string;
  pants: string;
  fur: string;
  shade: string;
  /** 片目のまわりの、ぶち */
  patch?: string;
  hat: "cap" | "helmet" | "mask";
  /** 左手（右投げの人の、はめる手）にグラブ */
  glove: "left" | "right" | "mitt" | null;
};

/** 肩・ひじ・もも・すねの長さ（m） */
const UPPER = 0.36;
const FORE = 0.36;
const THIGH = 0.3;
const SHIN = 0.3;
const SHOULDER = { x: 0.245, y: 0.5, z: 0.02 };
const HIP = 0.125;

const enum B { hips, chest, head, upperL, foreL, upperR, foreR, thighL, shinL, thighR, shinR, handL, handR, footL, footR }
const BONES = 15;

const DARK = "#2f2629";
const CREAM = "#fff6e2";

/* ---------- 顔 ---------- */

function face(b: Builder, l: Look): void {
  const { species: s, fur, shade } = l;
  const eyes = (x: number, y: number, z: number, r = 0.037) => {
    for (const k of [-1, 1]) {
      b.ball(r, DARK, { x: k * x, y, z, sy: 1.22, sz: 0.6 }, 10);
      b.ball(r * 0.33, "#ffffff", { x: k * x + 0.01, y: y + 0.017, z: z + 0.022 }, 6);
      b.ball(0.04, "#ffa899", { x: k * (x + 0.072), y: y - 0.1, z: z - 0.045, sy: 0.65, sz: 0.5 }, 8);
    }
  };
  const smile = (y: number, z: number) => {
    for (const k of [-1, 1]) b.add(new THREE.TorusGeometry(0.03, 0.007, 5, 10, Math.PI), DARK, { x: k * 0.028, y, z, rx: Math.PI });
  };
  const nose = (y: number, z: number, r = 0.034, c = DARK) => b.ball(r, c, { y, z, sx: 1.3, sy: 0.75 }, 10);
  b.ball(0.27, [shade, fur], { y: 0.2, sx: 1.06, sy: 0.9, sz: 0.94 }, 22);
  if (s === "frenchie") {
    b.ball(0.125, l.patch ?? shade, { x: 0.12, y: 0.24, z: 0.19, sx: 0.85, sy: 0.95, sz: 0.5 }, 14);
    b.ball(0.125, "#fffaf2", { y: 0.12, z: 0.225, sx: 1.12, sy: 0.7, sz: 0.72 }, 14);
    nose(0.168, 0.312);
    eyes(0.115, 0.23, 0.245);
    smile(0.118, 0.311);
    for (const k of [-1, 1]) {
      // こうもりのような、まるくて大きい立ち耳
      b.ball(0.1, fur, { x: k * 0.2, y: 0.44, z: -0.02, sx: 1, sy: 1.45, sz: 0.5, rz: -k * 0.34 }, 14);
      b.ball(0.064, "#f3b7ae", { x: k * 0.204, y: 0.435, z: 0.02, sx: 0.95, sy: 1.42, sz: 0.4, rz: -k * 0.34 }, 12);
    }
  } else if (s === "cat") {
    b.ball(0.1, "#fffaf2", { y: 0.13, z: 0.225, sx: 1.25, sy: 0.66, sz: 0.62 }, 14);
    nose(0.165, 0.292, 0.024, "#e98a86");
    eyes(0.12, 0.225, 0.238, 0.04);
    smile(0.125, 0.29);
    for (const k of [-1, 1]) {
      b.add(new THREE.ConeGeometry(0.115, 0.22, 4), fur, { x: k * 0.17, y: 0.47, z: -0.02, sz: 0.7, rz: -k * 0.28 });
      b.add(new THREE.ConeGeometry(0.066, 0.14, 4), "#f5b9b2", { x: k * 0.168, y: 0.455, z: 0.028, sz: 0.5, rz: -k * 0.28 });
      for (const d of [-0.02, 0.02]) b.bar([k * 0.15, 0.13 + d, 0.225], [k * 0.33, 0.13 + d * 2.6, 0.18], 0.005, "#fffaf2", 4);
      b.box(0.032, 0.012, 0.09, shade, { x: k * 0.062, y: 0.415, z: 0.09, rx: 0.5 });
    }
  } else if (s === "rabbit") {
    b.ball(0.095, "#ffffff", { y: 0.125, z: 0.225, sx: 1.2, sy: 0.7, sz: 0.62 }, 14);
    nose(0.162, 0.286, 0.022, "#e98a86");
    eyes(0.125, 0.225, 0.238, 0.036);
    b.box(0.036, 0.034, 0.012, "#ffffff", { y: 0.082, z: 0.284 });
    for (const k of [-1, 1]) {
      b.ball(0.078, fur, { x: k * 0.115, y: 0.62, z: -0.03, sy: 3.1, sz: 0.55, rz: -k * 0.14 }, 14);
      b.ball(0.046, "#f7bfc4", { x: k * 0.115, y: 0.62, z: 0.006, sy: 3.5, sz: 0.45, rz: -k * 0.14 }, 12);
    }
  } else if (s === "shiba") {
    b.ball(0.165, shade, { y: 0.12, z: 0.155, sx: 1.25, sy: 0.72, sz: 0.8 }, 16);
    nose(0.17, 0.29, 0.032);
    eyes(0.112, 0.238, 0.238, 0.032);
    smile(0.118, 0.285);
    for (const k of [-1, 1]) {
      b.ball(0.024, shade, { x: k * 0.095, y: 0.31, z: 0.225, sy: 0.7, sz: 0.5 }, 8);
      b.add(new THREE.ConeGeometry(0.095, 0.17, 5), fur, { x: k * 0.17, y: 0.46, z: -0.02, sz: 0.65, rz: -k * 0.2 });
      b.add(new THREE.ConeGeometry(0.052, 0.1, 5), "#f7d8c0", { x: k * 0.168, y: 0.448, z: 0.03, sz: 0.4, rz: -k * 0.2 });
    }
  } else if (s === "bear") {
    b.ball(0.12, shade, { y: 0.125, z: 0.215, sx: 1.1, sy: 0.78, sz: 0.75 }, 14);
    nose(0.172, 0.302, 0.038);
    eyes(0.12, 0.242, 0.235, 0.032);
    smile(0.12, 0.3);
    for (const k of [-1, 1]) {
      b.ball(0.088, fur, { x: k * 0.19, y: 0.42, z: -0.02, sz: 0.6 }, 14);
      b.ball(0.052, shade, { x: k * 0.19, y: 0.42, z: 0.022, sz: 0.5 }, 12);
    }
  } else if (s === "tiger") {
    b.ball(0.12, shade, { y: 0.12, z: 0.215, sx: 1.22, sy: 0.72, sz: 0.7 }, 14);
    nose(0.17, 0.295, 0.032, "#c9685a");
    eyes(0.12, 0.236, 0.238, 0.034);
    smile(0.12, 0.292);
    for (const k of [-1, 1]) {
      b.ball(0.08, fur, { x: k * 0.185, y: 0.43, z: -0.02, sz: 0.6 }, 14);
      b.ball(0.044, shade, { x: k * 0.185, y: 0.43, z: 0.022, sz: 0.5 }, 12);
      for (const y of [0.13, 0.2, 0.27]) b.box(0.075, 0.018, 0.03, DARK, { x: k * 0.262, y, z: 0.06, ry: k * 0.9, rz: k * 0.12 });
      b.box(0.07, 0.013, 0.02, DARK, { x: k * 0.05, y: 0.36, z: 0.18, rx: -0.6, rz: k * 0.35 });
      // きりっとした、まゆ
      b.box(0.07, 0.014, 0.016, DARK, { x: k * 0.115, y: 0.296, z: 0.232, rz: k * 0.3 });
    }
  } else {
    b.ball(0.11, "#ffffff", { y: 0.125, z: 0.22, sx: 1.15, sy: 0.72, sz: 0.7 }, 14);
    for (const k of [-1, 1]) {
      b.ball(0.07, DARK, { x: k * 0.118, y: 0.226, z: 0.212, sx: 0.95, sy: 1.28, sz: 0.5, rz: k * 0.5 }, 12);
      b.ball(0.02, "#ffffff", { x: k * 0.112, y: 0.24, z: 0.246 }, 8);
      b.ball(0.088, DARK, { x: k * 0.19, y: 0.42, z: -0.02, sz: 0.6 }, 14);
    }
    nose(0.17, 0.298);
    smile(0.12, 0.292);
  }
}

function hat(b: Builder, l: Look): void {
  const { coat, dark } = l;
  const shell = (c: string, c2: string, r = 0.292, y = 0.235) => b.add(new THREE.SphereGeometry(r, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.46), [c, c2], { y, sx: 1.04, sy: l.hat === "cap" ? 0.78 : 0.9 });
  const brim = (c: string, z: number, ry = 0) => b.add(new THREE.CylinderGeometry(0.2, 0.212, 0.022, 22, 1, false, -Math.PI / 2, Math.PI), c, { y: 0.262, z, rx: 0.13, ry, sz: 0.95 });
  if (l.hat === "cap") {
    shell(dark, coat);
    b.ball(0.022, dark, { y: 0.465 }, 8);
    brim(dark, 0.215);
    b.ball(0.05, CREAM, { y: 0.352, z: 0.236, sz: 0.3, rx: -0.5 }, 12);
  } else {
    shell(dark, coat, 0.3);
    b.cyl(0.306, 0.306, 0.024, CREAM, { y: 0.26, sx: 1.04 }, 28);
    if (l.hat === "helmet") {
      brim(dark, 0.215);
      for (const k of [-1, 1]) b.ball(0.1, dark, { x: k * 0.265, y: 0.17, z: -0.02, sx: 0.34, sy: 1.1 }, 12);
    } else {
      // キャッチャーのマスク
      for (const y of [0.06, 0.13, 0.2]) b.add(new THREE.TorusGeometry(0.29, 0.011, 5, 18, Math.PI * 0.72), "#39424c", { y, rx: Math.PI / 2, rz: Math.PI * 0.14, sy: 1.18 });
      for (const k of [-1, 0, 1]) b.bar([k * 0.12, 0.26, 0.29 - Math.abs(k) * 0.03], [k * 0.1, 0.0, 0.3 - Math.abs(k) * 0.04], 0.011, "#39424c", 5);
    }
  }
}

/* ---------- 体の部品（それぞれの骨を原点にして作る） ---------- */

function parts(l: Look): Partial<Record<B, (b: Builder) => void>> {
  const { fur, shade, coat, dark, pants } = l;
  /** 長さ1の棒。骨のほうで、ほんとうの長さにちぢめる */
  const tube = (b: Builder, r0: number, r1: number, c: string | [string, string], from = 0, to = 1) => b.add(new THREE.CylinderGeometry(r1, r0, to - from, 14), c, { y: (from + to) / 2 });
  const upper = (b: Builder) => {
    tube(b, 0.097, 0.078, coat, 0, 0.8);
    tube(b, 0.1, 0.1, CREAM, 0.75, 0.83);
    b.ball(0.088, coat, { sy: 1 / UPPER }, 14);
    tube(b, 0.056, 0.055, fur, 0.7, 1);
  };
  const fore = (b: Builder) => {
    tube(b, 0.057, 0.052, fur);
    b.ball(0.058, fur, { sy: 1 / FORE }, 12);
  };
  const thigh = (b: Builder) => {
    tube(b, 0.118, 0.094, pants);
    b.ball(0.12, pants, { sy: 1 / THIGH }, 14);
  };
  const shin = (b: Builder) => {
    tube(b, 0.095, 0.082, pants, 0, 0.62);
    b.ball(0.095, pants, { sy: 1 / SHIN }, 12);
    tube(b, 0.066, 0.06, coat, 0.58, 1);
  };
  const foot = (b: Builder) => {
    b.round(0.17, 0.12, 0.29, 0.055, "#fffaf0", { y: 0.012, z: 0.045 });
    b.round(0.18, 0.045, 0.3, 0.02, dark, { y: -0.036, z: 0.045 });
  };
  const paw = (b: Builder) => b.ball(0.068, fur, { y: 0.02 }, 12);
  const leather = "#b06a34";
  const glove = (b: Builder) => {
    b.ball(0.135, [leather, "#c9803f"], { y: 0.075, z: -0.01, sz: 0.5 }, 16);
    for (const x of [-0.085, -0.03, 0.03, 0.085]) b.ball(0.044, leather, { x, y: 0.18, sy: 1.7, sz: 0.8 }, 10);
    b.ball(0.045, leather, { x: 0.135, y: 0.08, sy: 1.4, sz: 0.8, rz: -0.6 }, 10);
    b.ball(0.075, "#7d4720", { y: 0.085, z: 0.045, sz: 0.4 }, 12);
    b.cyl(0.066, 0.07, 0.07, "#8d5226", { y: -0.02 }, 14);
  };
  const mitt = (b: Builder) => {
    b.add(new THREE.TorusGeometry(0.118, 0.056, 10, 26), ["#9a4f22", "#c2703a"], { y: 0.09, z: 0.01 });
    b.ball(0.115, "#6d3a19", { y: 0.09, z: -0.005, sz: 0.36 }, 16);
    b.cyl(0.066, 0.07, 0.07, "#8d5226", { y: -0.04 }, 14);
  };
  return {
    [B.hips]: (b) => {
      b.ball(0.235, pants, { y: 0.02, sx: 1.06, sy: 0.72, sz: 0.92 }, 18);
      if (l.species === "cat" || l.species === "tiger") {
        b.bar([0, 0.02, -0.2], [0.03, 0.12, -0.42], 0.032, fur, 8);
        b.bar([0.03, 0.12, -0.42], [0.05, 0.34, -0.47], 0.03, l.species === "tiger" ? DARK : fur, 8);
        b.ball(0.032, l.species === "tiger" ? DARK : fur, { x: 0.05, y: 0.34, z: -0.47 }, 8);
      } else if (l.species === "shiba") b.add(new THREE.TorusGeometry(0.085, 0.045, 8, 16, Math.PI * 1.5), [fur, shade], { y: 0.12, z: -0.24, ry: Math.PI / 2 });
      else b.ball(l.species === "rabbit" ? 0.09 : 0.065, l.species === "panda" ? DARK : fur, { y: 0.06, z: -0.23 }, 10);
    },
    [B.chest]: (b) => {
      const line = [[0.0, 0.0], [0.262, 0.0], [0.268, 0.03], [0.252, 0.2], [0.24, 0.38], [0.2, 0.53], [0.11, 0.6], [0, 0.61]] as const;
      b.add(new THREE.LatheGeometry(line.map(([r, y]) => new THREE.Vector2(r, y)), 26), [dark, coat], { sx: 1.08, sz: 0.84 });
      // えりの線は、おなかの丸みにそわせる
      for (const k of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3(line.slice(2, 7).map(([r, y], i) => {
          const a = k * (0.07 + i * 0.13);
          return new THREE.Vector3(Math.sin(a) * r * 1.08, y, Math.cos(a) * r * 0.84);
        }));
        b.add(new THREE.TubeGeometry(curve, 12, 0.018, 6), CREAM);
      }
      b.add(new THREE.TorusGeometry(0.262, 0.017, 6, 30), CREAM, { y: 0.02, rx: Math.PI / 2, sx: 1.08, sy: 0.84 });
      b.add(new THREE.TorusGeometry(0.25, 0.026, 6, 30), pants, { y: 0.17, rx: Math.PI / 2, sx: 1.09, sy: 0.85 });
      b.ball(0.13, l.species === "panda" ? "#ffffff" : fur, { y: 0.5, z: 0.075, sx: 0.72, sy: 0.9, sz: 0.98 }, 14);
      // せなかの、足あとのしるし
      b.cyl(0.108, 0.108, 0.03, CREAM, { y: 0.34, z: -0.206, rx: Math.PI / 2 - 0.07 }, 24);
      b.ball(0.043, coat, { y: 0.315, z: -0.221, sx: 1.1, sy: 0.85, sz: 0.3 }, 10);
      for (const [y, x] of [[0.362, -0.052], [0.39, -0.019], [0.39, 0.019], [0.362, 0.052]] as const) b.ball(0.0175, coat, { x, y, z: -0.219, sz: 0.4 }, 8);
      if (l.hat === "mask") b.round(0.36, 0.4, 0.09, 0.04, ["#2f3b46", "#475866"], { y: 0.3, z: 0.2 });
    },
    [B.head]: (b) => {
      face(b, l);
      hat(b, l);
    },
    [B.upperL]: upper,
    [B.upperR]: upper,
    [B.foreL]: fore,
    [B.foreR]: fore,
    [B.thighL]: thigh,
    [B.thighR]: thigh,
    [B.shinL]: shin,
    [B.shinR]: shin,
    [B.handL]: l.glove === "left" ? glove : l.glove === "mitt" ? mitt : paw,
    [B.handR]: l.glove === "right" ? glove : paw,
    [B.footL]: foot,
    [B.footR]: foot,
  };
}

/** 形を1つにまとめて、どの骨につくかの印をつける */
export function bodyOf(look: Look): THREE.BufferGeometry {
  const list = Object.entries(parts(look)).map(([bone, make]) => {
    const b = new Builder();
    make!(b);
    const g = b.build();
    const n = g.attributes.position!.count;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 1) {
      index[i * 4] = Number(bone);
      weight[i * 4] = 1;
    }
    g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
    return g;
  });
  const all = mergeGeometries(list, false)!;
  for (const g of list) g.dispose();
  return all;
}

/* ---------- 動く体 ---------- */

const UP = new THREE.Vector3(0, 1, 0);
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const [ta, tb, tc, td, te, tf] = [v(), v(), v(), v(), v(), v()];
const q0 = new THREE.Quaternion();
const e0 = new THREE.Euler();

export class Figure {
  readonly root = new THREE.Group();
  private bones = Array.from({ length: BONES }, () => new THREE.Bone());
  private mesh: THREE.SkinnedMesh;
  /** 影 */
  readonly shadow: THREE.Object3D | null;
  /** 手首の向き（ワールドではなく、体の中の向き）。null なら、うでの先のほう */
  gloveDir: THREE.Vector3 | null = null;

  constructor(body: THREE.BufferGeometry, material: THREE.Material, shadow: THREE.Object3D | null = null) {
    this.mesh = new THREE.SkinnedMesh(body, material);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh, ...this.bones);
    this.mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.shadow = shadow;
  }

  /** 体の形を差しかえる（打者がかわるとき） */
  wear(body: THREE.BufferGeometry): void {
    this.mesh.geometry = body;
  }

  place(x: number, z: number, yaw: number, y = 0): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    if (this.shadow) this.shadow.position.set(x, this.shadow.position.y, z);
  }

  show(on: boolean): void {
    this.root.visible = on;
    if (this.shadow) this.shadow.visible = on;
  }

  /** 右手・左手の場所（ワールド） */
  hand(side: "left" | "right", out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld();
    return out.setFromMatrixPosition(this.bones[side === "left" ? B.handL : B.handR]!.matrixWorld);
  }
  /** 頭のてっぺん（ふきだしを出す場所） */
  top(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld();
    return out.set(0, 0.62, 0).applyMatrix4(this.bones[B.head]!.matrixWorld);
  }

  pose(p: Pose): void {
    const [hips, chest, head] = this.bones as [THREE.Bone, THREE.Bone, THREE.Bone];
    const turn = (o: THREE.Object3D, at: number) => o.quaternion.setFromEuler(e0.set(p[at]!, p[at + 1]!, p[at + 2]!, "YXZ"));
    hips.position.set(p[P.hip]!, p[P.hip + 1]!, p[P.hip + 2]!);
    turn(hips, P.hipTurn);
    // 腰の上に胸、胸の上に頭（骨は、みんな体の根もとの子。親子にしないで、自分で合わせる）
    turn(chest, P.chestTurn);
    chest.quaternion.premultiply(hips.quaternion);
    chest.position.copy(ta.set(0, 0.06, 0).applyQuaternion(hips.quaternion)).add(hips.position);
    turn(head, P.headTurn);
    head.quaternion.premultiply(chest.quaternion);
    head.position.copy(ta.set(0, 0.555, 0.02).applyQuaternion(chest.quaternion)).add(chest.position);

    for (const s of [1, -1] as const) {
      const left = s === 1;
      const hand = tb.fromArray(p as number[], left ? P.handL : P.handR);
      const from = tc.set(s * SHOULDER.x, SHOULDER.y, SHOULDER.z).applyQuaternion(chest.quaternion).add(chest.position);
      // ひじは、うしろの下・外へ
      const pole = td.set(s * 0.5, -0.7, -0.62).applyQuaternion(chest.quaternion);
      this.limb(from, hand, UPPER, FORE, pole, left ? B.upperL : B.upperR);
      const h = this.bones[left ? B.handL : B.handR]!;
      h.position.copy(hand);
      const fore = this.bones[left ? B.foreL : B.foreR]!;
      if (left && this.gloveDir) h.quaternion.setFromUnitVectors(UP, this.gloveDir);
      else h.quaternion.copy(fore.quaternion);

      const ankle = tb.fromArray(p as number[], left ? P.footL : P.footR);
      const hip = tc.set(s * HIP, -0.02, 0).applyQuaternion(hips.quaternion).add(hips.position);
      // ひざは、つま先のほうへ
      const toe = p[left ? P.toeL : P.toeR]!;
      const tip = p[left ? P.tipL : P.tipR]!;
      const knee = td.set(Math.sin(toe), 0.12, Math.cos(toe));
      this.limb(hip, ankle, THIGH, SHIN, knee, left ? B.thighL : B.thighR);
      const f = this.bones[left ? B.footL : B.footR]!;
      f.position.copy(ankle);
      f.quaternion.setFromEuler(e0.set(tip, toe, 0, "YXZ"));
    }
  }

  /** 2本の骨で、a から b までをつなぐ。とどかないときは、すこしのびる */
  private limb(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, bone: number): void {
    const axis = te.subVectors(b, a);
    const d = axis.length() || 1e-4;
    axis.divideScalar(d);
    const grow = Math.max(1, d / (l1 + l2 - 0.004));
    const p = l1 * grow;
    const q = l2 * grow;
    const along = Math.max(-p, Math.min(p, (p * p - q * q + d * d) / (2 * d)));
    const high = Math.sqrt(Math.max(0, p * p - along * along));
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const mid = tf.copy(a).addScaledVector(axis, along).addScaledVector(pole, high);
    this.stick(this.bones[bone]!, a, mid);
    this.stick(this.bones[bone + 1]!, mid, b);
  }

  private stick(o: THREE.Bone, a: THREE.Vector3, b: THREE.Vector3): void {
    const dir = ta.subVectors(b, a);
    const len = dir.length() || 1e-4;
    o.position.copy(a);
    o.quaternion.copy(q0.setFromUnitVectors(UP, dir.divideScalar(len)));
    o.scale.set(1, len, 1);
  }
}
