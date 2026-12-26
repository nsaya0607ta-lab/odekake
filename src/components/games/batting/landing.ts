/**
 * 打球の着地：どこに落ちるか・どこから見とどけるか・落ちたところに立てる「ふだ」（何 m 飛んだか）
 * =============================================================
 * 落ちるところは、町の屋根・客席・木の高さとくらべて決める（見た目だけ。点と飛距離は flight.ts のまま）
 */
import * as THREE from "three";
import { targetOf } from "@/lib/games/batting/config";
import { flightAt } from "@/lib/games/batting/flight";
import type { Flight } from "@/lib/games/batting/types";
import type { BattingAudio } from "./audio";
import type { Effects } from "./fx";
import { canvasTexture, ringTexture } from "./textures";
import type { Theme } from "./themes";
import type { Top, World } from "./world";

/** kind の wall は、ビルなどの壁に、まっすぐ当たったとき */
export type Splash = { t: number; x: number; y: number; z: number; vx: number; vz: number; kind: Top["kind"] | "wall" };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 柵をこえた球を、町や客席の高さとくらべて、はじめに着くところをさがす */
export function splashOf(f: Flight, world: World): Splash {
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0 };
  const from = f.events.find((e) => e.type === "over")!.t + 0.05;
  // 地面ではずんだら、そこが着地（はずんだあとの屋根などは、数えない）
  const ground = f.events.find((e) => e.type === "bounce" && e.t > from);
  // 的に当たった球は、もう flight.ts がはね返している
  const free = !f.events.some((e) => e.type === "target");
  for (let t = from; t < f.time; t += 1 / 60) {
    const down = !!ground && t >= ground.t;
    if (down) Object.assign(p, { x: ground.x, y: 0.05, z: ground.z });
    else flightAt(f, t, p);
    const top = down ? ({ y: 0.05, kind: "ground" } as const) : world.topAt(p.x, p.z);
    const solid = free && !down && world.solidAt(p.x, p.y, p.z);
    if (p.y > top.y && !solid) continue;
    flightAt(f, Math.max(0, t - 0.05), q);
    const vx = (p.x - q.x) / 0.05;
    const vz = (p.z - q.z) / 0.05;
    const wall = solid || (top.kind === "roof" && top.y - p.y > 0.6);
    // 壁のときは、めりこまないように、すこし手前
    return { t, x: p.x - (wall ? vx / 60 : 0), y: Math.max(0.05, p.y), z: p.z - (wall ? vz / 60 : 0), vx, vz, kind: wall ? "wall" : top.kind };
  }
  flightAt(f, f.time, p);
  return { t: f.time, ...p, vx: 0, vz: 0, kind: "ground" };
}

/** 球が着くところ。hit は、的や壁に当たったとき */
export type Spot = { t: number; x: number; y: number; z: number; hit: boolean };

/** 球が着くところ。ホームランの球が、動かない的に当たったら、そこ（splash は、ホームランのときの splashOf） */
export function spotOf(f: Flight, splash: Splash | null): Spot | null {
  if (!f.fair) return null;
  const e = splash ? f.events.find((v) => v.type === "target" && !targetOf(v.target!).sway && Math.hypot(v.x, v.z) > 50) : undefined;
  if (e && e.t < splash!.t) return { t: e.t, x: e.x, y: e.y, z: e.z, hit: true };
  return splash ? { ...splash, hit: splash.kind === "wall" } : { ...f.land, y: 0.05, hit: false };
}

/** 柵のむこうに落ちてから k 秒の、球の場所 */
export function splashBall(s: Splash, k: number, out: THREE.Vector3): THREE.Vector3 {
  if (s.kind === "wall") {
    // 壁に当たって、手前へぽとりと落ちる
    const fall = Math.min(k, Math.sqrt(s.y / 4.9));
    return out.set(s.x - s.vx * 0.12 * fall, Math.max(0.05, s.y - 4.9 * fall * fall), s.z - s.vz * 0.12 * fall);
  }
  // 1回大きく、1回小さくはねて、止まる（1.1秒と、0.45秒）
  const a = Math.min(k, 1.1);
  const b = clamp(k - 1.1, 0, 0.45);
  const go = 0.16 * a + 0.06 * b;
  return out.set(s.x + s.vx * go, s.y + 4.9 * a * (1.1 - a) + 4.9 * b * (0.45 - b), s.z + s.vz * go);
}

/** 落ちてから k 秒で、もう見えないか（客席や木に落ちた球、屋根からころげた球） */
export const splashGone = (s: Splash, k: number): boolean => k >= 0 && (s.kind === "stand" || s.kind === "tree" || (s.kind === "roof" && k > 1.05));

/** 落ちたところの、光と音 */
export function splashDown(s: { x: number; y: number; z: number; kind: Splash["kind"] }, fx: Effects, audio: BattingAudio, theme: Theme): void {
  if (s.kind === "stand") {
    fx.confetti(s.x, s.y + 0.6, s.z, 46, 7, 0.34);
    fx.sparkle(s.x, s.y + 0.4, s.z, 26, 6, "#ffe08a", 0.7);
    audio.caught();
  } else if (s.kind === "tree") {
    fx.dust(s.x, s.z, `#${theme.treeTip.getHexString()}`, 1, s.y);
    fx.dust(s.x, s.z, `#${theme.tree.getHexString()}`, 1, s.y);
    audio.bounce(6);
  } else {
    fx.sparkle(s.x, s.y, s.z, 16, 5, "#ffffff", 0.6);
    if (s.kind === "roof" || s.kind === "wall") audio.fence();
    else audio.bounce(8);
  }
}

/** カメラの通り道の高さ。1ますは STEP m */
const STEP = 2;
/** 屋根などの上を、これだけあけて通る（m）・横に見る広さ（m）・のぼりくだりの急さ */
const ROOM = 2.2;
const SIDE = [-5, -2.5, 0, 2.5, 5] as const;
const SLOPE = 0.9;

/**
 * 追いかけるカメラの、町の上の通り道。ホームから (toX, toZ) へまっすぐ。
 * 屋根・スコアボード・観覧車などにぶつからない高さと、落ちるところがかくれずに見える、止まる高さを決める
 */
export class Lane {
  private low: number[] = [];

  /** from m より先の、stop m まで */
  plan(world: World, toX: number, toZ: number, from: number, stop: number): void {
    const n = Math.max(0, Math.ceil((stop + 3 - from) / STEP));
    this.from = from;
    this.low = Array.from({ length: n + 1 }, (_, i) => {
      const r = from + i * STEP;
      return Math.max(...SIDE.map((s) => world.tallAt(toX * r - toZ * s, toZ * r + toX * s))) + ROOM;
    });
    // 急にのぼりおりしないように、高いところの前とうしろを、坂にする
    for (let i = 1; i <= n; i += 1) this.low[i] = Math.max(this.low[i]!, this.low[i - 1]! - STEP * SLOPE);
    for (let i = n - 1; i >= 0; i -= 1) this.low[i] = Math.max(this.low[i]!, this.low[i + 1]! - STEP * SLOPE);
  }
  private from = 0;

  /** ホームから r m のところの、いちばん低い高さ */
  at(r: number): number {
    const k = (r - this.from) / STEP;
    if (!this.low.length || k < -20) return 0;
    if (k < 0) return this.low[0]! + k * STEP * SLOPE;
    const i = Math.min(this.low.length - 1, Math.floor(k));
    const j = Math.min(this.low.length - 1, i + 1);
    return this.low[i]! + (this.low[j]! - this.low[i]!) * Math.min(1, k - i);
  }
}

/** eye（x・z）から、落ちるところがかくれずに見える高さ。min より低くはしない。すぐ手前の木や屋根は、気にしない（ふだは、いつも見える） */
export function clearView(world: World, eye: { x: number; z: number }, to: { x: number; y: number; z: number }, min: number): number {
  const len = Math.hypot(to.x - eye.x, to.z - eye.z);
  let y = min;
  for (let d = 0; d < len - 6; d += 1) {
    const k = d / len;
    const need = world.tallAt(eye.x + (to.x - eye.x) * k, eye.z + (to.z - eye.z) * k) + 0.5;
    // 目から着地点へのまっすぐな線が、need より上を通るように
    y = Math.max(y, (need - (to.y + 0.6) * k) / (1 - k));
  }
  return Math.min(y, Math.max(min, 32));
}

const W = 512;
const H = 330;
/** ふだの色：ホームランは赤と金、ほかは紺 */
const TONES = { homer: ["#d8352a", "#a81f1a", "#ffd257", "#fff6d8"], hit: ["#1d4a63", "#123245", "#ffffff", "#ffffff"] } as const;

/** 落ちたところに立つ、飛距離のふだと、広がる輪・光の柱。町ごしにも、いつも見える */
export class LandMark {
  readonly group = new THREE.Group();
  private paint: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private sign: THREE.Sprite;
  private rings: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
  /** 壁や的に当たったところ：輪を、こちらへ向けて立てる */
  private upright = false;
  private beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private at = 0;
  private now = 0;
  private homer = false;

  constructor(private font: string) {
    let paint!: CanvasRenderingContext2D;
    this.texture = canvasTexture(W, H, (c) => (paint = c), { mip: false });
    this.paint = paint;
    const over = { transparent: true, depthTest: false, depthWrite: false, fog: false } as const;
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, ...over }));
    this.sign.center.set(0.5, 0.02);
    this.sign.renderOrder = 22;
    const ring = ringTexture();
    this.rings = [0, 1].map(() => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ring, ...over }));
      m.renderOrder = 18;
      return m;
    });
    const fade = canvasTexture(4, 128, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(1, "rgba(255,255,255,.85)");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    });
    const tube = new THREE.CylinderGeometry(0.9, 0.9, 17, 20, 1, true);
    tube.translate(0, 8.5, 0);
    this.beam = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ map: fade, ...over, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.beam.renderOrder = 17;
    this.group.add(this.beam, ...this.rings, this.sign);
    this.group.visible = false;
  }

  /** ふだを立てる。upright は、壁や的に当たったとき */
  show(p: { x: number; y: number; z: number }, carry: number, homer: boolean, upright: boolean): void {
    const word = upright ? "到達！" : "着地！";
    this.homer = homer;
    this.upright = upright;
    this.at = this.now;
    this.group.position.set(p.x, p.y + 0.06, p.z);
    this.group.visible = true;
    this.beam.visible = homer && !upright;
    for (const m of this.rings) m.rotation.set(-Math.PI / 2, 0, 0);
    const c = this.paint;
    const [face, edge, line, ink] = TONES[homer ? "homer" : "hit"];
    const body = new Path2D();
    body.roundRect(12, 12, W - 24, 236, 46);
    const tip = new Path2D();
    tip.moveTo(W / 2 - 42, 240);
    tip.lineTo(W / 2, H - 10);
    tip.lineTo(W / 2 + 42, 240);
    tip.closePath();
    c.clearRect(0, 0, W, H);
    c.lineJoin = "round";
    for (const [style, width] of [[edge, 20], [line, 9]] as const) {
      c.strokeStyle = style;
      c.lineWidth = width;
      c.stroke(tip);
      c.stroke(body);
    }
    c.fillStyle = face;
    c.fill(tip);
    c.fill(body);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = line;
    c.font = `700 50px ${this.font}`;
    c.fillText(word, W / 2, 74);
    const [whole, rest] = carry.toFixed(1).split(".") as [string, string];
    const parts = [[whole, 148], [`.${rest}`, 92], ["m", 80]] as const;
    const width = (text: string, size: number) => {
      c.font = `700 ${size}px ${this.font}`;
      return c.measureText(text).width;
    };
    let x = W / 2 - parts.reduce((n, [text, size]) => n + width(text, size), 0) / 2;
    c.textAlign = "left";
    c.fillStyle = ink;
    for (const [text, size] of parts) {
      const w = width(text, size);
      c.fillText(text, x, 214);
      x += w;
    }
    this.texture.needsUpdate = true;
    for (const m of [...this.rings, this.beam]) m.material.color.set(homer ? "#ffd257" : "#ffffff");
  }

  hide(): void {
    this.group.visible = false;
  }

  /** ふだは、遠くても近くても、画面で同じくらいの大きさに見せる */
  update(time: number, camera: THREE.PerspectiveCamera, w: number, h: number, calm: boolean): void {
    this.now = time;
    if (!this.group.visible) return;
    const t = time - this.at;
    const dist = camera.position.distanceTo(this.group.position);
    const px = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / h;
    const tall = clamp(Math.min(w * 0.29, h * 0.2), 74, 126) * px;
    // ぽんっと立つ
    const k = calm ? 1 : t < 0.3 ? 1.12 * (1 - (1 - t / 0.3) ** 3) : 1 + 0.12 * Math.exp(-(t - 0.3) * 9) * Math.cos((t - 0.3) * 22);
    this.sign.scale.set((tall * k * W) / H, tall * k, 1);
    this.sign.position.y = 0.2;
    const wide = Math.max(this.homer ? 7 : 4, 46 * px);
    this.rings.forEach((m, i) => {
      const u = calm ? 0.45 + i * 0.3 : ((t + i * 0.55) % 1.1) / 1.1;
      if (this.upright) m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(wide * (0.25 + 0.95 * u));
      m.material.opacity = (1 - u) * 0.95;
    });
    this.beam.material.opacity = Math.min(1, t * 5) * (0.5 + 0.12 * Math.sin(t * 5));
    this.beam.scale.set(Math.max(1, 5 * px), 1, Math.max(1, 5 * px));
  }
}
