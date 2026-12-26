/** バットの形（1本ずつ、式で作る） */
import * as THREE from "three";
import type { BatId } from "@/lib/games/batting/types";
import { Builder } from "./build";

/** 根もと（にぎり）から、しんまでの長さ（m） */
export const SWEET = 0.68;
const LENGTH = 0.9;

const lathe = (points: [number, number][], seg = 22) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/** ばねの、うずまき */
class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(private r: number, private from: number, private to: number, private turns: number) {
    super();
  }
  getPoint(t: number, out = new THREE.Vector3()): THREE.Vector3 {
    const a = t * this.turns * Math.PI * 2;
    return out.set(Math.cos(a) * this.r, this.from + (this.to - this.from) * t, Math.sin(a) * this.r);
  }
}

/** うすい板。points は、右半分のりんかく（[はば, 高さ]。下から上へ） */
function plate(points: [number, number][], deep: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (const [i, [x, y]] of points.entries()) if (i) s.lineTo(x, y); else s.moveTo(x, y);
  for (const [x, y] of [...points].reverse()) s.lineTo(-x, y);
  return new THREE.ExtrudeGeometry(s, { depth: deep, bevelEnabled: false }).translate(0, 0, -deep / 2);
}

/** 紙のひだ（ハリセン）。高さ from から to まで。上へ行くほどひらく */
function pleats(from: number, to: number): THREE.BufferGeometry {
  const FOLDS = 9;
  const at = (i: number, y: number, side: number) => {
    const wide = 0.021 + (y - 0.29) * 0.084;
    return [((i / FOLDS) * 2 - 1) * wide, y, (i % 2 ? 1 : -1) * (0.005 + (y - 0.29) * 0.016) + side * 0.0012];
  };
  const v: number[] = [];
  for (let i = 0; i < FOLDS; i += 1) for (const side of [1, -1]) {
    const [a, b, c, d] = [at(i, from, side), at(i + 1, from, side), at(i + 1, to, side), at(i, to, side)] as [number[], number[], number[], number[]];
    v.push(...(side > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
  g.computeVertexNormals();
  return g;
}

/**
 * バット1本ぶんの形。根もとが原点で、上（＋y）へのびる。z はマシンと打席のほう（平たいものは、面をこちらへ向ける）。
 * しん（SWEET）のあたりの太さは、bats.ts の thick ÷ 1.06 にそろえる。しんの場所に、しるしになるような模様はつけない
 */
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
  } else if (id === "bamboo") {
    b.add(lathe(classic), ["#6d9c3a", "#b4d46c"]);
    grip("#5a3b22", "#7c5634");
    for (const [y, r] of [[0.36, 0.0195], [0.47, 0.0262], [0.585, 0.0352], [0.735, 0.0412], [0.86, 0.0397]] as const) {
      b.add(new THREE.TorusGeometry(r, 0.0034, 6, 22), "#e3eeb0", { y, rx: Math.PI / 2 });
      b.add(new THREE.TorusGeometry(r, 0.0026, 6, 22), "#4f7a28", { y: y - 0.006, rx: Math.PI / 2 });
    }
    // 根もとの、ささの葉
    for (const [x, turn] of [[0.045, -1.15], [-0.04, 1.35], [0.01, 2.6]] as const) b.add(new THREE.ConeGeometry(0.013, 0.09, 6), ["#3f7f2f", "#86bf4d"], { x, y: -0.012, z: 0.02, rz: turn, sz: 0.25 });
  } else if (id === "ehomaki") {
    b.add(lathe([[0, 0.3], [0.046, 0.302], [0.06, 0.36], [0.069, 0.46], [0.071, 0.6], [0.071, 0.86], [0.066, 0.874]], 26), ["#1d2a24", "#2c4035"]);
    for (let i = 0; i < 9; i += 1) b.add(new THREE.TorusGeometry(0.0708, 0.0009, 4, 26, 1.7), "#4b6353", { y: 0.44 + i * 0.05, rx: Math.PI / 2, rz: i * 2.3 });
    // 切り口：ごはんと、具
    b.ball(0.066, "#fffdf4", { y: 0.872, sy: 0.24 }, 24);
    for (const [x, z, r, up, color] of [[0, 0.03, 0.017, 0.026, "#ffd23f"], [0.03, -0.004, 0.015, 0.034, "#6cb544"], [-0.03, 0.002, 0.016, 0.03, "#ff8f6b"], [0.004, -0.032, 0.015, 0.024, "#8a5a33"], [0, 0, 0.013, 0.036, "#ff9ec0"]] as const) b.cyl(r, r, up, color, { x, z, y: 0.872 + up / 2 }, 12);
    // 持つところは、竹の皮とひも
    b.cyl(0.044, 0.028, 0.33, ["#c79a56", "#ecd096"], { y: 0.165 }, 18);
    for (const y of [0.27, 0.3]) b.add(new THREE.TorusGeometry(0.042, 0.0045, 6, 20), "#d8443c", { y, rx: Math.PI / 2 });
  } else if (id === "hagoita") {
    b.add(plate([[0.018, 0], [0.018, 0.27], [0.03, 0.34], [0.052, 0.66], [0.066, 0.87], [0.06, 0.885]], 0.02), ["#c98f4c", "#f0cd8f"]);
    b.add(plate([[0.028, 0.37], [0.047, 0.66], [0.059, 0.855], [0.054, 0.868]], 0.026), ["#7e1f3a", "#e14a4a"]);
    grip("#ffffff", "#e14a4a");
    for (const side of [1, -1]) {
      const z = side * 0.013;
      // 上に、はちまきのフレブル。下に、梅の花
      b.ball(0.031, "#fff8ea", { y: 0.785, z, sy: 0.9, sz: 0.36 }, 16);
      for (const s of [-1, 1]) {
        b.add(new THREE.ConeGeometry(0.0125, 0.036, 8), "#fff8ea", { x: s * 0.02, y: 0.822, z, rz: -s * 0.2, sz: 0.5 });
        b.ball(0.0052, "#2b2320", { x: s * 0.0135, y: 0.788, z: z + side * 0.0105, sz: 0.4 }, 8);
      }
      b.ball(0.0125, "#efe0cb", { y: 0.774, z: z + side * 0.0085, sx: 1.35, sy: 0.85, sz: 0.4 }, 10);
      b.ball(0.0048, "#2b2320", { y: 0.779, z: z + side * 0.0135, sx: 1.3, sz: 0.4 }, 8);
      b.box(0.058, 0.0085, 0.004, "#3f6fb0", { y: 0.806, z: z + side * 0.0088 });
      for (const [x, y, r] of [[-0.012, 0.5, 0.0085], [0.014, 0.56, 0.0072], [-0.004, 0.43, 0.006]] as const) {
        for (let i = 0; i < 5; i += 1) b.ball(r, "#fff2f4", { x: x + Math.sin((i * Math.PI * 2) / 5) * r, y: y + Math.cos((i * Math.PI * 2) / 5) * r, z, sz: 0.35 }, 8);
        b.ball(r * 0.55, "#ffd23f", { x, y, z: z + side * 0.002, sz: 0.6 }, 8);
      }
    }
  } else if (id === "harisen") {
    // おりたたんだ紙のひだ。手もとでまとまって、先でひらく
    b.add(pleats(0.29, 0.845), ["#d9e1ea", "#ffffff"]);
    b.add(pleats(0.845, 0.888), "#e8483c");
    grip("#d13d36", "#f7e3c0");
    b.cyl(0.036, 0.023, 0.05, "#d13d36", { y: 0.31, sz: 0.62 }, 14);
  } else if (id === "sanma") {
    const body: [number, number][] = [[0.007, 0.0], [0.012, 0.05], [0.019, 0.17], [0.029, 0.33], [0.0395, 0.5], [0.043, 0.64], [0.0405, 0.76], [0.028, 0.85], [0.012, 0.91], [0, 0.935]];
    const half = (from: number, long: number) => new THREE.LatheGeometry(body.map(([r, y]) => new THREE.Vector2(r, y)), 14, from, long);
    b.add(half(Math.PI * 1.12, Math.PI * 0.76), ["#254a72", "#3f6f9d"], { sz: 0.66 });
    b.add(half(-Math.PI * 0.12, Math.PI * 1.24), ["#cfdde6", "#f4fafc"], { sz: 0.66 });
    for (const side of [1, -1]) {
      b.ball(0.0085, "#fffbe6", { x: -0.006, y: 0.846, z: side * 0.0165, sz: 0.5 }, 10);
      b.ball(0.0052, "#18222c", { x: -0.006, y: 0.847, z: side * 0.0205, sz: 0.5 }, 8);
      b.add(new THREE.TorusGeometry(0.026, 0.0016, 5, 14, 2.3), "#7e98ab", { y: 0.79, z: side * 0.017, rz: -1.15 });
      // 尾びれ（にぎりの下）
      b.add(new THREE.ConeGeometry(0.018, 0.085, 6), ["#3f6f9d", "#254a72"], { x: side * 0.017, y: -0.02, rz: Math.PI - side * 0.5, sz: 0.2 });
    }
    b.add(new THREE.ConeGeometry(0.008, 0.04, 8), "#f1c74a", { x: 0.006, y: 0.925, rz: -0.1 });
    for (const [x, y] of [[-0.036, 0.42], [0.036, 0.4], [0.038, 0.46]] as const) b.add(new THREE.ConeGeometry(0.009, 0.04, 5), "#7e98ab", { x, y, rz: x < 0 ? 2.3 : -2.3, sz: 0.25 });
    // カチカチの、氷のつぶ
    for (const [x, y, z, r] of [[-0.03, 0.31, 0.012, 0.014], [0.026, 0.345, -0.014, 0.012], [0.012, 0.3, 0.02, 0.011], [-0.042, 0.55, 0.004, 0.01], [0.034, 0.83, 0.006, 0.011]] as const) b.add(new THREE.OctahedronGeometry(r), ["#bfe9fb", "#ffffff"], { x, y, z, rx: x * 40, rz: y * 9 });
  } else if (id === "rocket") {
    grip("#23272e", "#ffb52e");
    // ふき出し口と、ほのお
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      b.add(new THREE.ConeGeometry(0.0145, 0.12 + (i % 2) * 0.035, 8), i % 2 ? ["#fff2a0", "#ff9a2e"] : ["#ffd23f", "#ff4a1f"], { x: Math.cos(a) * 0.028, z: Math.sin(a) * 0.028, y: 0.255, rx: Math.PI + Math.sin(a) * 0.24, rz: Math.cos(a) * 0.24 });
    }
    b.add(lathe([[0.034, 0.3], [0.024, 0.335], [0.026, 0.35], [0, 0.351]], 20), ["#4a515c", "#8b95a1"]);
    b.add(lathe([[0, 0.34], [0.028, 0.341], [0.033, 0.4], [0.034, 0.5], [0.034, 0.775]], 24), ["#dfe6ee", "#ffffff"]);
    b.add(lathe([[0.0342, 0.775], [0.032, 0.815], [0.024, 0.865], [0.011, 0.905], [0, 0.918]], 24), ["#e23b2f", "#ff6a4d"]);
    for (const [y, r, color] of [[0.765, 0.0354, "#ffb52e"], [0.47, 0.0353, "#e23b2f"], [0.495, 0.0353, "#23272e"]] as const) b.cyl(r, r, 0.014, color, { y }, 24);
    // つばさ4まい
    const fin = new THREE.Shape([new THREE.Vector2(0.026, 0.45), new THREE.Vector2(0.074, 0.375), new THREE.Vector2(0.078, 0.315), new THREE.Vector2(0.026, 0.355)]);
    for (let i = 0; i < 4; i += 1) b.add(new THREE.ExtrudeGeometry(fin, { depth: 0.006, bevelEnabled: false }).translate(0, 0, -0.003), ["#b7241c", "#ff5a41"], { ry: (i * Math.PI) / 2 });
    // まるい窓
    for (const side of [1, -1]) {
      b.add(new THREE.TorusGeometry(0.0125, 0.0034, 6, 18), "#8b95a1", { y: 0.565, z: side * 0.033 });
      b.ball(0.0118, "#6cc4ee", { y: 0.565, z: side * 0.032, sz: 0.35 }, 12);
    }
  } else if (id === "spring") {
    grip("#1f7a5e", "#46d6a4");
    b.cyl(0.012, 0.012, 0.58, "#7f8d9a", { y: 0.6 }, 10);
    b.add(new THREE.TubeGeometry(new Helix(0.0358, 0.345, 0.852, 9), 200, 0.0086, 7), ["#9fb0bf", "#f3f8fb"]);
    b.add(lathe([[0, 0.3], [0.03, 0.302], [0.045, 0.325], [0.045, 0.342], [0, 0.346]], 22), ["#178062", "#46d6a4"]);
    b.add(lathe([[0, 0.846], [0.045, 0.85], [0.045, 0.866], [0.034, 0.89], [0, 0.902]], 22), ["#178062", "#46d6a4"]);
  } else if (id === "galaxy") {
    const cut = (from: number, to: number) => lathe(classic.filter(([, y]) => y >= from && y <= to), 26);
    b.add(cut(0.3, 0.6), ["#12143a", "#3a2a86"]);
    b.add(cut(0.6, 0.74), ["#3a2a86", "#7a3fb0"]);
    b.add(cut(0.74, LENGTH), ["#7a3fb0", "#f08bc4"]);
    grip("#1b1d4c", "#8f7bff");
    b.ball(0.034, "#ffe38a", { y: -0.004 }, 14);
    // 星と、天の川のつぶ
    const radius = (y: number) => {
      const i = classic.findIndex(([, h]) => h >= y);
      const [r0, y0] = classic[i - 1]!;
      const [r1, y1] = classic[i]!;
      return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    };
    for (let i = 0; i < 46; i += 1) {
      const y = 0.33 + ((i * 0.618) % 1) * 0.53;
      const a = i * i * 1.7;
      const big = i % 6 === 0;
      b.add(new THREE.OctahedronGeometry(big ? 0.0092 : 0.0045), big ? "#ffe38a" : i % 3 ? "#ffffff" : "#bfe4ff", { x: Math.cos(a) * radius(y), z: Math.sin(a) * radius(y), y });
    }
    b.add(new THREE.TorusGeometry(0.056, 0.0026, 6, 30), "#ffd76a", { y: 0.835, rx: Math.PI / 2 - 0.42, ry: 0.2 });
    b.ball(0.0085, "#8fe0ff", { x: 0.054, y: 0.846, z: 0.012 }, 10);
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
