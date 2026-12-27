/** 試合のカメラ：場面ごとに、どこから・どこを・どのくらいの広さで見るか */
import * as THREE from "three";
import type { Play } from "@/lib/games/batting/pitching/defense";
import { type BatterBox, FOV } from "./box";
import type { Lane, Spot } from "./landing";

export type Shot = { pos: THREE.Vector3; look: THREE.Vector3; fov: number; /** 画面のまんなかを、右・上へずらすわりあい */ across: number; shift: number; /** 前のカメラから、近づく速さ */ speed: number };
export const newShot = (): Shot => ({ pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 6, across: 0, shift: 0, speed: 9 });

/** 投げるときのカメラ：ピッチャーのずっとうしろから、望遠で。横長の画面では、投手を横にずらして低くとる */
const CAM = { tall: { x: 2.8, y: 9, z: -85 }, wide: { x: 6.4, y: 6, z: -85 } };
export const camOf = (tall: boolean) => (tall ? CAM.tall : CAM.wide);
/** ホームのところで、画面のはばに何 m うつすか */
const WIDE = 2.72;
const MOUND_Z = -18.44;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);

type View = { w: number; h: number; tall: boolean; calm: boolean; time: number; since: number; /** 投手の利き手（右が 1） */ side: number };

function put(s: Shot, pos: readonly [number, number, number], look: readonly [number, number, number], fov: number, shift = 0, across = 0, speed = 9): void {
  s.pos.set(...pos);
  s.look.set(...look);
  s.fov = fov;
  s.shift = shift;
  s.across = across;
  s.speed = speed;
}

/** ロビー：下の半分（横長の画面では右の半分）は、受付のカードがかくす */
export function lobbyShot(s: Shot, v: View): void {
  put(s, [Math.sin(v.time * 0.16) * (v.calm ? 0 : 0.5), 1.25, MOUND_Z + 7], [0, 0.98, MOUND_Z], v.tall ? 47 : 27, v.tall ? 0.235 : 0, v.tall ? 0 : 0.225, 5);
}

/** 球場を見わたしながら、ホームのうしろへおりる */
export function introShot(s: Shot, v: View): void {
  const k = v.calm ? 1 : smooth(Math.min(1, v.since / 2.1));
  put(s, [15 - k * 12, 12 - k * 6.5, 9.5 - k * 1.5], [0, 1.5 + k, -30 + k * 6], v.tall ? 60 : 42);
}

/** 投げるとき。k は、球がミットにとどくまで（0〜1）。球を追って、ほんの少しよる */
export function moundShot(s: Shot, v: View, k: number): void {
  const z = v.calm ? 1 : 1 + 0.035 * smooth(clamp(k, 0, 1));
  const px = Math.min(v.w / WIDE, v.h / 3.15) * z;
  const eye = camOf(v.tall);
  put(s, [-eye.x * v.side, eye.y, eye.z], [0, 0.77, 0], 6, v.tall ? 0.13 : 0.06, 0, 30);
  s.fov = (Math.atan(v.h / px / 2 / s.pos.distanceTo(s.look)) * 360) / Math.PI;
}

/** 打席から見る（「打つ」と同じ見えかた） */
export function plateShot(s: Shot, { home, look, across }: Pick<BatterBox, "home" | "look" | "across">): void {
  put(s, [home.x, home.y, home.z], [look.x, look.y, look.z], FOV, 0, across, 30);
}

/** 打球：ホームのうしろの高いところから、追いかける。捕る人が近づいたら、ぐっとよる */
export function ballShot(s: Shot, v: View, b: THREE.Vector3, t: number, play: Play): void {
  const d = Math.hypot(b.x, b.z);
  const homer = play.kind === "homer";
  const near = play.by === null ? 0 : smooth(clamp((t - play.at.t + 1.2) / 0.9, 0, 1)) * (1 - 0.75 * smooth(clamp((t - play.at.t - 0.35) / 0.4, 0, 1)) * (play.tosses.length ? 1 : 0));
  put(s, [clamp(b.x * 0.3, -10, 10), 11.5 + d * 0.08, 10.5 - Math.min(20, d * 0.2)], [b.x * 0.97, Math.max(0.6, b.y * (homer ? 0.85 : 0.62)), Math.min(b.z, -5)], 40, v.tall ? 0.03 : 0, 0, 6.5);
  const far = s.pos.distanceTo(s.look);
  const wide = homer ? 24 : clamp(10 + d * 0.07, 10.5, 15);
  const width = wide + ((v.tall ? 7.2 : 13) - wide) * near;
  const across = width / 2 / far / (v.w / v.h);
  // 高く上がった球と、下で待つ人が、いっしょに見えるように
  const up = (4.6 + (homer ? 4 : b.y * 0.42)) / far;
  s.fov = clamp((Math.atan(Math.max(across, up)) * 360) / Math.PI, 7, 64);
}

/** ホームラン：打球を追いかけて柵をこえ、落ちるところを、手前の高いところから見とどける。ballShot のあとに、かさねて使う */
export function dropShot(s: Shot, v: View, t: number, drop: { spot: Spot; eye: { x: number; y: number; z: number } }, lane: Lane): void {
  const { spot, eye } = drop;
  const k = smooth(smooth(clamp((t - 0.7) / (spot.t - 1), 0, 1)));
  if (k <= 0) return;
  s.pos.set(s.pos.x + (eye.x - s.pos.x) * k, s.pos.y + (eye.y - s.pos.y) * k, s.pos.z + (eye.z - s.pos.z) * k);
  if (s.pos.z < 0) s.pos.y = Math.max(s.pos.y, lane.at(Math.hypot(s.pos.x, s.pos.z)));
  if (t > spot.t) s.look.set(spot.x, spot.y + 1, spot.z);
  s.fov += ((v.tall ? 50 : 40) - s.fov) * k;
  // 横長の画面では、着くところを左へよせる（右には、結果の字が出る）
  if (!v.tall) {
    s.across = 0.27 * k;
    s.shift = -0.1 * k;
  }
}

/** 三振のあと：ガッツポーズのピッチャー */
export function fistShot(s: Shot, v: View): void {
  const k = Math.min(1, v.since / 1.7);
  put(s, [v.side * (0.9 - k * 0.25), 1.05, MOUND_Z + 5.2 - k * 0.5], [0, 1.02, MOUND_Z + 1.1], v.tall ? 44 : 34, v.tall ? 0.06 : 0);
}

/** キャッチャーの目から、球の曲がりをゆっくり見る。away は、打者のいないほう（右が 1） */
export function slowShot(s: Shot, v: View, away: number, ball: THREE.Vector3): void {
  const k = smooth(clamp((ball.z + 17) / 17, 0, 1));
  put(s, [away * 0.12, 1.3, 5.4], [ball.x * 0.4, 1.02 - k * 0.12, -4], (v.tall ? 25 : 17) + k * (v.tall ? 3 : 2), v.tall ? 0.04 : 0, 0, 14);
}

/** ホームランのあと：ホームベースで、おでむかえ */
export function welcomeShot(s: Shot, v: View): void {
  const k = v.calm ? 0.5 : Math.min(1, v.since / 2.2);
  put(s, [-1.3 + k * 1.1, 1.62, -6.6 + k * 0.5], [0, 1.06, 0.3], v.tall ? 48 : 30, v.tall ? 0.06 : 0);
}

/** チェンジ：グラウンドを見わたす */
export function changeShot(s: Shot, v: View): void {
  const k = v.calm ? 0.4 : Math.min(1, v.since / 4.4);
  put(s, [-7 + k * 8, 5 + k, 9], [0, 5.5, -60], v.tall ? 62 : 44, v.tall ? 0.08 : 0);
}

/** おわり：マウンドに集まる */
export function finaleShot(s: Shot, v: View, good: boolean): void {
  const k = v.calm ? 0.4 : Math.min(1, v.since / 4.4);
  put(s, [v.side * (1.6 - k * 2.4), good ? 1.5 : 2.2, MOUND_Z + (good ? 7.4 : 6.2) - k * 0.6], [0, good ? 1.35 : 0.9, MOUND_Z], v.tall ? 52 : 36, v.tall ? 0.08 : 0);
}
