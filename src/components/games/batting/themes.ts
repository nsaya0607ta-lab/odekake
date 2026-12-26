/** 打席ごとの景色（空・光・草・灯り・降ってくるもの）。数字と色だけで、切りかえるときはなめらかにまざる */
import * as THREE from "three";
import type { ThemeId } from "@/lib/games/batting/cages";

type Hex = string;
type Raw = {
  skyTop: Hex; skyMid: Hex; skyLow: Hex;
  sun: Hex; sunDir: [number, number, number]; sunSize: number; sunGlow: number;
  cloudLit: Hex; cloudShade: Hex; cloud: number; stars: number;
  /** オーロラのこさ */
  aurora: number;
  hemiSky: Hex; hemiGround: Hex; hemi: number;
  key: Hex; keyPower: number; keyDir: [number, number, number];
  fog: Hex; fogNear: number; fogFar: number;
  grassA: Hex; grassB: Hex; dirt: Hex; outside: Hex; tree: Hex; treeTip: Hex; roofSnow: number;
  mountain: Hex; mountainTop: Hex;
  /** 窓・ちょうちん・照明塔のあかり（0〜1） */
  glow: number; lamp: number;
  dog: Hex;
  /** 舞うもの。leaf が 1 なら、花びらのかわりに、もみじの葉 */
  petals: number; leaf: number; snow: number; firefly: number;
};

const RAW: Record<ThemeId, Raw> = {
  hiru: {
    skyTop: "#2f8fe4", skyMid: "#7cc8f5", skyLow: "#e6f6fb", sun: "#fff6d8", sunDir: [0.42, 0.62, -0.66], sunSize: 0.9992, sunGlow: 0.5,
    cloudLit: "#ffffff", cloudShade: "#bcd6ec", cloud: 0.62, stars: 0, aurora: 0,
    hemiSky: "#dcefff", hemiGround: "#a9b97c", hemi: 2.1, key: "#fff1cf", keyPower: 1.9, keyDir: [0.5, 1, 0.45],
    fog: "#d3ebf5", fogNear: 90, fogFar: 620,
    grassA: "#74b94c", grassB: "#8acb5a", dirt: "#c99a62", outside: "#93b56c", tree: "#4f9a49", treeTip: "#8fd062", roofSnow: 0,
    mountain: "#8db4d6", mountainTop: "#ffffff", glow: 0.12, lamp: 0, dog: "#ffffff", petals: 0, leaf: 0, snow: 0, firefly: 0,
  },
  yuyake: {
    skyTop: "#4a5bb0", skyMid: "#f08f74", skyLow: "#ffd98f", sun: "#fff0b8", sunDir: [0.13, 0.2, -1], sunSize: 0.9982, sunGlow: 0.95,
    cloudLit: "#ffc9a0", cloudShade: "#b8648f", cloud: 0.56, stars: 0.1, aurora: 0,
    hemiSky: "#ffdccb", hemiGround: "#b08a70", hemi: 1.75, key: "#ffc08a", keyPower: 1.95, keyDir: [-0.55, 0.55, 0.35],
    fog: "#f7b283", fogNear: 80, fogFar: 520,
    grassA: "#84ab50", grassB: "#97bd5c", dirt: "#c08d63", outside: "#a49460", tree: "#7d8a3c", treeTip: "#e0a04a", roofSnow: 0,
    mountain: "#a06b92", mountainTop: "#f5b9a0", glow: 0.72, lamp: 0.25, dog: "#ffeedd", petals: 0, leaf: 0, snow: 0, firefly: 0,
  },
  sakura: {
    skyTop: "#7aa4ea", skyMid: "#bcd4f6", skyLow: "#ffe9ee", sun: "#fff8e6", sunDir: [-0.5, 0.5, -0.7], sunSize: 0.9992, sunGlow: 0.55,
    cloudLit: "#ffffff", cloudShade: "#e3c4da", cloud: 0.55, stars: 0, aurora: 0,
    hemiSky: "#fff0f6", hemiGround: "#bcae88", hemi: 2.1, key: "#fff0dc", keyPower: 1.7, keyDir: [-0.5, 1, 0.45],
    fog: "#fbe3ea", fogNear: 80, fogFar: 560,
    grassA: "#8cc162", grassB: "#a1d072", dirt: "#d1a271", outside: "#a9bd7c", tree: "#f29dba", treeTip: "#ffd6e2", roofSnow: 0,
    mountain: "#a9bbe0", mountainTop: "#ffffff", glow: 0.15, lamp: 0, dog: "#ffffff", petals: 1, leaf: 0, snow: 0, firefly: 0,
  },
  matsuri: {
    skyTop: "#0d1440", skyMid: "#2a3174", skyLow: "#8a559a", sun: "#fff3cf", sunDir: [0.3, 0.42, -0.86], sunSize: 0.9988, sunGlow: 0.5,
    cloudLit: "#7a6bb0", cloudShade: "#2d2f66", cloud: 0.42, stars: 0.8, aurora: 0,
    hemiSky: "#8d8fe0", hemiGround: "#6a5a6e", hemi: 1.75, key: "#ffe2bd", keyPower: 2, keyDir: [0.2, 1, 0.75],
    fog: "#4a3f7c", fogNear: 70, fogFar: 520,
    grassA: "#3f8152", grassB: "#4c945c", dirt: "#96714f", outside: "#3c4a58", tree: "#2f6350", treeTip: "#5b9460", roofSnow: 0,
    mountain: "#3b3a78", mountainTop: "#8d86c4", glow: 1, lamp: 1, dog: "#fff1e2", petals: 0, leaf: 0, snow: 0, firefly: 1,
  },
  yuki: {
    skyTop: "#2c3b72", skyMid: "#7484bb", skyLow: "#f0d5dc", sun: "#ffffff", sunDir: [-0.35, 0.36, -0.86], sunSize: 0.9994, sunGlow: 0.35,
    cloudLit: "#dfe3f6", cloudShade: "#7f8cbd", cloud: 0.66, stars: 0.2, aurora: 0,
    hemiSky: "#c6d3f7", hemiGround: "#b8bccc", hemi: 1.7, key: "#ffe7cc", keyPower: 1.25, keyDir: [-0.3, 1, 0.7],
    fog: "#b9bfde", fogNear: 60, fogFar: 430,
    grassA: "#e4eaf6", grassB: "#d5ddef", dirt: "#c9c3c9", outside: "#dfe4f0", tree: "#c9d5ea", treeTip: "#ffffff", roofSnow: 1,
    mountain: "#8f9cca", mountainTop: "#ffffff", glow: 0.95, lamp: 0.9, dog: "#f6f4ff", petals: 0, leaf: 0, snow: 1, firefly: 0,
  },
  hoshi: {
    skyTop: "#050a26", skyMid: "#122457", skyLow: "#2f6a86", sun: "#ffffff", sunDir: [0.55, 0.5, -0.67], sunSize: 0.9999, sunGlow: 0,
    cloudLit: "#2f4a78", cloudShade: "#101d44", cloud: 0.22, stars: 1.6, aurora: 0,
    hemiSky: "#6f92d8", hemiGround: "#4d5a68", hemi: 1.75, key: "#eef5ff", keyPower: 2.1, keyDir: [0, 1, 0.8],
    fog: "#23466a", fogNear: 70, fogFar: 560,
    grassA: "#2f7a5c", grassB: "#3b8d68", dirt: "#7d6a58", outside: "#2c4250", tree: "#21564e", treeTip: "#3f7f66", roofSnow: 0,
    mountain: "#1c3560", mountainTop: "#6f90bd", glow: 1, lamp: 1, dog: "#f2f6ff", petals: 0, leaf: 0, snow: 0, firefly: 0.5,
  },
  aurora: {
    skyTop: "#030818", skyMid: "#0c2348", skyLow: "#1f5a6e", sun: "#ffffff", sunDir: [-0.6, 0.55, -0.58], sunSize: 0.9999, sunGlow: 0,
    cloudLit: "#2c4a72", cloudShade: "#0d1a3a", cloud: 0.12, stars: 1.3, aurora: 1,
    hemiSky: "#8bcfd2", hemiGround: "#6d6f9c", hemi: 1.7, key: "#eafff6", keyPower: 1.95, keyDir: [-0.1, 1, 0.8],
    fog: "#1f4c63", fogNear: 70, fogFar: 540,
    grassA: "#3f7f86", grassB: "#4c9195", dirt: "#86829a", outside: "#8fa9c0", tree: "#2b5a62", treeTip: "#d5ecf2", roofSnow: 0.85,
    mountain: "#2a4a78", mountainTop: "#d9ecf8", glow: 1, lamp: 1, dog: "#effdf8", petals: 0, leaf: 0, snow: 0.22, firefly: 0,
  },
  momiji: {
    skyTop: "#1f6fc6", skyMid: "#86c3ea", skyLow: "#fff0d2", sun: "#fff3cc", sunDir: [-0.4, 0.42, -0.8], sunSize: 0.999, sunGlow: 0.6,
    cloudLit: "#ffffff", cloudShade: "#d8cfd6", cloud: 0.44, stars: 0, aurora: 0,
    hemiSky: "#f3ecdf", hemiGround: "#c08a5c", hemi: 2, key: "#ffe2b0", keyPower: 2, keyDir: [-0.5, 0.9, 0.5],
    fog: "#f1dfc4", fogNear: 85, fogFar: 580,
    grassA: "#9fae4c", grassB: "#b2bd5b", dirt: "#c08f5e", outside: "#c08f4e", tree: "#c23324", treeTip: "#f58a34", roofSnow: 0,
    mountain: "#b8705a", mountainTop: "#f0b26c", glow: 0.22, lamp: 0, dog: "#fff8ee", petals: 1, leaf: 1, snow: 0, firefly: 0,
  },
};

/** 計算しやすい形にした景色 */
export type Theme = { [K in keyof Raw]: Raw[K] extends Hex ? THREE.Color : Raw[K] extends number ? number : THREE.Vector3 };

const KEYS = Object.keys(RAW.hiru) as (keyof Raw)[];

export function makeTheme(id: ThemeId): Theme {
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = RAW[id][k];
    out[k] = typeof v === "string" ? new THREE.Color(v) : Array.isArray(v) ? new THREE.Vector3(...v).normalize() : v;
  }
  return out as Theme;
}

/** now を goal へ、k だけ近づける */
export function blendTheme(now: Theme, goal: Theme, k: number): void {
  const a = now as unknown as Record<string, unknown>;
  const b = goal as unknown as Record<string, unknown>;
  for (const key of KEYS) {
    const v = a[key];
    if (v instanceof THREE.Color) v.lerp(b[key] as THREE.Color, k);
    else if (v instanceof THREE.Vector3) v.lerp(b[key] as THREE.Vector3, k).normalize();
    else a[key] = (v as number) + ((b[key] as number) - (v as number)) * k;
  }
}
