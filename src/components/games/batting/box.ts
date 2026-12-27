/**
 * 打席の道具：指の動き・ストライクゾーン・バットの影・球のしるし・手に持ったバット
 * =============================================================
 * 「打つ」（engine.ts）と、試合の打席（duel-engine.ts）で、同じものを使う（どちらでも、同じ手ごたえになるように）。
 * 球の動きや結果は知らない。いまの球と時刻をわたすと、見せるものだけを決める。
 */
import * as THREE from "three";
import type { BatSpec } from "@/lib/games/batting/bats";
import { SWING_LEAD, ZONE } from "@/lib/games/batting/config";
import { aimBeforeLift, KEEP, type FingerStep } from "@/lib/games/batting/finger";
import { markAt, pitchTime } from "@/lib/games/batting/pitch";
import { swingOf, type SwingId } from "@/lib/games/batting/swings";
import type { AimMode, Hand, Pitch } from "@/lib/games/batting/types";
import { BatGhost, BatView } from "./bat-view";
import { spotTexture } from "./textures";

/** 画面に出てから目に入るまでと、指がふれてから届くまでの、端末のおくれ（秒） */
export const LAG = 0.025;
/** 打席からの見えかた：目の場所・見るところ・画角。たて長の画面では、打者の体と顔がはいるように、すこしさがる */
export const HOME_POS = new THREE.Vector3(0, 1.75, 3.4);
export const HOME_LOOK = new THREE.Vector3(0, -0.5, -18);
export const FOV = 50;
/** たて長の画面では、ストライクゾーンの下に指をおく広さをつくるために、すこし下を向く */
const TALL_LOOK_Y = -1.75;
const TALL_HOME_Z = 4;
/** たて長の画面では、打者のいるほうを広くあける（画面のはばの、どれだけずらすか） */
const TALL_SHIFT = 0.13;
/** まだふれていないときの、バットの場所（m） */
const AIM_HOME = { x: 0, y: 0.77 };
/**
 * 指をすべらせたぶんだけ、バットが動く（指で球がかくれないように、ふれた場所には出さない）。
 * 指 1px でバットが何 m 動くか。ゆっくり動かすと slow 倍でこまかく合わせられ、速く動かすと fast 倍で大きく動く。
 * 画面の大きさではなく指の動きで決めるので、どの端末でも同じ手ごたえになる
 */
const SLIDE = { meter: 0.0034, slow: 1, fast: 1.75, from: 40, to: 380 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);

/** 見せるものを決めるための、いまのようす */
export type BoxView = {
  mode: AimMode;
  pitch: Pitch | null;
  /** 球がはなれてからの秒 */
  pt: number;
  /** 球が飛んでいる最中か */
  flying: boolean;
  /** 空振り・見のがしのあと、球が通ったところと振ったところを見せているか */
  review: boolean;
  /** もう振ったか */
  swung: boolean;
  /** タイミングの輪を出すか（「かんたん」のときだけ） */
  ring: boolean;
};

export class BatterBox {
  readonly bat = new BatView();
  /** ゾーン・影・しるし（まとめて出したり消したりする） */
  readonly guide = new THREE.Group();
  /** 打席からの見えかた（カメラが動いていても、マウスの場所をここから計算する） */
  readonly eye = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
  /** 打席の目の場所と、見るところ */
  readonly home = HOME_POS.clone();
  readonly look = HOME_LOOK.clone();
  /** 画面を、横へずらすわりあい（`setViewOffset`）。打者のいるほうがマイナス（右打ちのとき） */
  across = 0;
  readonly keys = new Set<string>();
  /** いまの振りかた */
  style = swingOf("normal");
  /** バットの場所と、振った瞬間のバットの場所 */
  aim = { ...AIM_HOME };
  swungAim = { ...AIM_HOME };

  /** つぎにふれるときからの振りかた（振ったあとに変えたら、つぎの球から） */
  private nextStyle = this.style;
  private zone = new THREE.Group();
  private zoneMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.4, depthTest: false, depthWrite: false, fog: false });
  private edgeMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.3, depthTest: false, depthWrite: false, fog: false });
  private ghost = new BatGhost();
  /** ねらいの影の濃さ */
  private ghostK = 0;
  private spot: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private ringGoal: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly markPos = { x: 0, y: 0 };
  /** おいている指。speed は指の速さ（px/秒）。trail は、すこし前のねらい。skip は、まえの打球を早送りするために押した指 */
  private drag: { id: number; x: number; y: number; at: number; speed: number; mouse: boolean; skip: boolean; trail: FingerStep[] } | null = null;
  /** マウス・矢印キーでねらっている（ふれていなくても、バットの形を出す） */
  private steady = false;
  private held = false;
  private size = { w: 1, h: 1 };
  private hand: Hand = "right";
  private p = new THREE.Vector3();

  constructor(private onHold: (on: boolean) => void) {
    const line = (x: number, y: number, w: number, h: number, mat = this.zoneMat) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, 0);
      m.renderOrder = 12;
      this.zone.add(m);
    };
    const hw = ZONE.x + 0.05;
    const lo = ZONE.low - 0.05;
    const hi = ZONE.high + 0.05;
    const t = 0.01;
    const arm = 0.12;
    for (const s of [-1, 1]) line(s * hw, (lo + hi) / 2, 0.0045, hi - lo, this.edgeMat);
    for (const y of [lo, hi]) line(0, y, hw * 2, 0.0045, this.edgeMat);
    for (const s of [-1, 1]) for (const y of [lo, hi]) {
      line(s * (hw - arm / 2), y, arm, t);
      line(s * hw, y + (y === lo ? arm / 2 : -arm / 2), t, arm);
    }
    const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.spot = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), new THREE.MeshBasicMaterial({ map: spotTexture(), transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.spot.renderOrder = 17;
    this.ringGoal = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48), flat("#ffffff", 0.7));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 64), flat("#ffd257", 0.95));
    this.ringGoal.renderOrder = 12;
    this.ring.renderOrder = 13;
    this.guide.add(this.zone, this.spot, this.ghost.root, this.ring, this.ringGoal);
  }

  /** 打席に立つ */
  enter(bat: BatSpec, hand: Hand, swing: SwingId): void {
    this.hand = hand;
    this.resize(this.size.w, this.size.h);
    this.aim = { ...AIM_HOME };
    this.steady = false;
    this.release();
    this.keys.clear();
    this.bat.setBat(bat.id, bat.trail[0]);
    this.bat.setHand(hand);
    this.bat.reset();
    this.ghost.set(bat.id, hand);
    this.nextStyle = swingOf(swing);
    this.wear();
    this.ghostK = 0;
  }

  /** 振りかたを変える。もう振ったあとなら、つぎの球から（wear を呼んだとき） */
  setStyle(id: SwingId, now: boolean): void {
    this.nextStyle = swingOf(id);
    if (now) this.wear();
  }

  wear(): void {
    this.style = this.nextStyle;
    this.ghost.setStyle(this.style);
    this.bat.setThick(this.style.thick);
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    const tall = h > w;
    this.look.y = tall ? TALL_LOOK_Y : HOME_LOOK.y;
    this.home.z = tall ? TALL_HOME_Z : HOME_POS.z;
    this.across = tall ? (this.hand === "right" ? -TALL_SHIFT : TALL_SHIFT) : 0;
    this.bat.setFit(tall);
    this.eye.aspect = w / h;
    this.eye.position.copy(this.home);
    this.eye.lookAt(this.look);
    this.eye.setViewOffset(w, h, w * this.across, 0, w, h);
    this.eye.updateMatrixWorld();
  }

  /* ---------- 指 ---------- */

  /** 指をおいているか */
  get holding(): boolean {
    return !!this.drag;
  }

  /** 指がふれた。skip は、早送りのためにふれた指 */
  down(id: number, x: number, y: number, stamp: number, mouse: boolean, skip: boolean): void {
    this.steady = mouse;
    // 指は、どこにおいてもいい。バットはゾーンのまんなかに出て、すべらせたぶんだけ動く
    if (mouse) this.aimAt(x, y);
    else this.aim = { ...AIM_HOME };
    this.drag = { id, x, y, at: stamp, speed: 0, mouse, skip, trail: [] };
    this.tell();
  }

  move(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    const d = this.drag;
    if (mouse && !d) {
      this.steady = true;
      this.tell();
    } else if (!d || d.id !== id) return;
    if (!d || d.mouse) {
      this.aimAt(x, y);
      return;
    }
    const ms = Math.max(1, stamp - d.at);
    d.trail.push({ at: d.at, x: d.x, y: d.y, aimX: this.aim.x, aimY: this.aim.y });
    while (d.trail.length > 1 && d.trail[1]!.at <= stamp - KEEP) d.trail.shift();
    d.speed += ((Math.hypot(x - d.x, y - d.y) / ms) * 1000 - d.speed) * Math.min(1, ms / 40);
    const k = SLIDE.meter * (SLIDE.slow + (SLIDE.fast - SLIDE.slow) * smooth(clamp((d.speed - SLIDE.from) / (SLIDE.to - SLIDE.from), 0, 1)));
    this.setAim(this.aim.x + (x - d.x) * k, this.aim.y - (y - d.y) * k);
    d.x = x;
    d.y = y;
    d.at = stamp;
  }

  /** 指をはなした。この指でねらっていたのでなければ null。はなすときのずれや、はらう動きなら、そのまえのねらいにもどす */
  up(id: number, stamp: number): { skip: boolean } | null {
    const d = this.drag;
    if (!d || d.id !== id) return null;
    if (!d.mouse) {
      const before = aimBeforeLift([...d.trail, { at: d.at, x: d.x, y: d.y, aimX: this.aim.x, aimY: this.aim.y }], stamp);
      if (before) this.setAim(before.x, before.y);
    }
    this.release();
    return { skip: d.skip };
  }

  release(): void {
    this.drag = null;
    this.tell();
  }

  /** 矢印キー。使ったら true */
  arrow(code: string, down: boolean): boolean {
    if (!code.startsWith("Arrow")) return false;
    if (down) {
      this.keys.add(code);
      this.steady = true;
      this.tell();
    } else this.keys.delete(code);
    return true;
  }

  /** つぎの球：指をおいていなければ、バットをまんなかにもどす */
  center(): void {
    if (!this.drag && !this.steady) this.aim = { ...AIM_HOME };
  }

  /** バットの形が出ているか（変わったときだけ知らせる） */
  private tell(): void {
    const on = !!this.drag || this.steady;
    if (on !== this.held) this.onHold(on);
    this.held = on;
  }

  private setAim(x: number, y: number): void {
    this.aim.x = clamp(x, -0.42, 0.42);
    this.aim.y = clamp(y, 0.24, 1.3);
  }

  /** マウスは、指している場所にバットを出す */
  private aimAt(x: number, y: number): void {
    const c = this.eye.position;
    this.p.set((x / this.size.w) * 2 - 1, 1 - (y / this.size.h) * 2, 0.5).unproject(this.eye).sub(c);
    const k = -c.z / Math.min(-1e-3, this.p.z);
    this.setAim(c.x + this.p.x * k, c.y + this.p.y * k);
  }

  /* ---------- 1コマ ---------- */

  /** null なら、なにも出さない */
  update(dt: number, s: BoxView | null): void {
    this.guide.visible = !!s;
    if (!s) {
      this.ghostK = 0;
      return;
    }
    const { mode, pitch: p, pt, flying, review, swung } = s;
    const self = mode === "self";
    if (self && this.keys.size) {
      const v = 0.85 * dt;
      this.setAim(this.aim.x + ((this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has("ArrowLeft") ? 1 : 0)) * v, this.aim.y + ((this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("ArrowDown") ? 1 : 0)) * v);
    }
    const holding = self && (!!this.drag || this.steady) && !swung && !review;
    const goal = holding ? 1 : review && swung ? 0.55 : 0;
    this.ghostK += (goal - this.ghostK) * (1 - Math.exp(-dt * (goal > this.ghostK ? 30 : 20)));
    const at = swung ? this.swungAim : this.aim;
    this.ghost.show(at.x, at.y, this.ghostK);
    // 「ねらって打つ」では、球がはなれたときから、来る場所にしるしを出す。曲がる球では、曲がりに合わせて動く（`markAt`）
    const coming = self && flying && pt > 0 && !!p;
    this.spot.visible = !!p && (review || coming);
    this.spot.material.opacity = review ? 1 : clamp(pt * 9, 0, 0.88);
    this.zoneMat.opacity = self ? 0.7 : 0.34;
    this.edgeMat.opacity = self ? 0.38 : 0.12;
    if (this.spot.visible) {
      const m = review ? p! : markAt(p!, pt, this.markPos);
      this.spot.position.set(m.x, m.y, 0);
    }
    const show = s.ring && !self && flying && !swung && pt > 0 && !!p;
    this.ring.visible = show;
    this.ringGoal.visible = show;
    if (show) {
      // 輪がまんなかの円に重なったら、タップするとき
      const tap = pitchTime(p) - SWING_LEAD + LAG;
      const left = tap - pt;
      this.ringGoal.position.set(p.x, p.y, 0);
      this.ring.position.copy(this.ringGoal.position);
      this.ringGoal.scale.setScalar(0.095);
      this.ring.scale.setScalar(Math.max(0.03, 0.095 + left * 0.5));
      const near = Math.abs(left) < 0.05;
      this.ring.material.color.set(near ? "#7dff9a" : "#ffd257");
      this.ring.material.opacity = clamp(pt * 4, 0, 0.95);
    }
  }
}
