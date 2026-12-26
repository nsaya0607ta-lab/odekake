/** マウンドの道具：ゾーン・ねらい・曲がりかたの点線・リリースの輪・投げた球のしるし */
import * as THREE from "three";
import { ZONE } from "@/lib/games/batting/config";
import { markAt, PITCH_KINDS, pitchAt, pitchTime } from "@/lib/games/batting/pitch";
import { AIM_AREA, type FormId, formOf, type Grade, PERFECT, releaseWindow, throwOf } from "@/lib/games/batting/pitching/throwing";
import type { Hand, Pitch, PitchKind } from "@/lib/games/batting/types";
import { LAG } from "./box";

/** 指 1px で、ねらいが何 m 動くか（速く動かすと fast 倍） */
const SLIDE = { meter: 0.0042, fast: 1.7, from: 60, to: 420 };
/** リリースの輪：合うところの半径と、ちぢむ速さ（m/秒） */
const RING = { r: 0.088, speed: 0.44 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);

/** 見せるものを決めるための、いまのようす。after は、ミットに入ったあと */
export type MoundView = { step: "wait" | "aim" | "windup" | "pitch" | "after"; time: number; pt: number; /** ふりかぶってからの秒と、はなすまでの長さ */ wt: number; dur: number; ease: boolean; stamina: number };

export class Mound {
  readonly root = new THREE.Group();
  /** ねらい（m。ホームのほうを向くと、画面の右は x のマイナス） */
  aim = { x: 0, y: 0.62 };
  kind: PitchKind = "straight";
  readonly keys = new Set<string>();
  private seen = { x: 0, y: 0.62 };
  private hand: Hand = "right";
  private form: FormId = "over";
  private drag: { id: number; x: number; y: number; at: number; speed: number } | null = null;
  private mouse: { x: number; y: number } | null = null;

  private zone = new THREE.Group();
  private cursor = new THREE.Group();
  private dot: THREE.MeshBasicMaterial;
  private rim: THREE.MeshBasicMaterial;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private goal: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** はなした瞬間に、広がる輪 */
  private burst: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private burstPower = 0;
  private path: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  private marks: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  private goalRate = 1.28;

  constructor() {
    const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const line = (x: number, y: number, w: number, h: number, m: THREE.Material, order = 12) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      o.position.set(x, y, 0);
      o.renderOrder = order;
      this.zone.add(o);
    };
    const hw = ZONE.x + 0.05;
    const lo = ZONE.low - 0.05;
    const hi = ZONE.high + 0.05;
    const edge = flat("#ffffff", 0.95);
    const thin = flat("#ffffff", 0.34);
    line(0, (lo + hi) / 2, hw * 2, hi - lo, flat("#0d2130", 0.16), 11);
    for (const s of [-1, 1]) line(s * hw, (lo + hi) / 2, 0.012, hi - lo + 0.012, edge);
    for (const y of [lo, hi]) line(0, y, hw * 2 + 0.012, 0.012, edge);
    for (const k of [-1, 1]) {
      line((k * hw) / 3, (lo + hi) / 2, 0.006, hi - lo, thin);
      line(0, (lo + hi) / 2 + (k * (hi - lo)) / 6, hw * 2, 0.006, thin);
    }
    this.dot = flat("#ff5b45", 0.95);
    this.rim = flat("#ffffff", 0.95);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.05, 28), this.dot);
    dot.renderOrder = 17;
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.062, 40), this.rim);
    rim.renderOrder = 18;
    this.cursor.add(dot, rim);
    for (const [x, y, w, h] of [[-0.032, 0, 0.026, 0.007], [0.032, 0, 0.026, 0.007], [0, 0.032, 0.007, 0.026], [0, -0.032, 0.007, 0.026]] as const) {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.rim);
      o.position.set(x, y, 0);
      o.renderOrder = 19;
      this.cursor.add(o);
    }
    this.goal = new THREE.Mesh(new THREE.RingGeometry(1, 1.28, 56), flat("#fff3b0", 0.6));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), flat("#ffffff", 1));
    this.burst = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64), flat("#ffe15a", 0));
    this.goal.renderOrder = 20;
    this.ring.renderOrder = 21;
    this.burst.renderOrder = 22;
    for (let i = 0; i < 9; i += 1) this.path.push(new THREE.Mesh(new THREE.CircleGeometry(0.013, 14), flat("#ffffff", 0.8)));
    for (let i = 0; i < 9; i += 1) this.marks.push(new THREE.Mesh(new THREE.CircleGeometry(0.036, 20), flat("#ffffff", 0.7)));
    this.path.forEach((m) => (m.renderOrder = 16));
    this.marks.forEach((m) => (m.renderOrder = 13));
    this.root.add(this.zone, this.cursor, this.goal, this.ring, this.burst, ...this.path, ...this.marks);
  }

  /** スローで見せるとき：わくと、「曲がらなかったら、ここを通った」という点線だけ */
  replay(p: Pitch, t: number, eye: THREE.Vector3): void {
    this.root.visible = this.zone.visible = true;
    this.cursor.visible = this.ring.visible = this.goal.visible = this.burst.visible = false;
    for (const m of this.marks) m.visible = false;
    const flight = pitchTime(p);
    const from = markAt(p, 0);
    this.path.forEach((m, i) => {
      const u = 0.36 + (i / (this.path.length - 1)) * 0.64;
      const off = u ** PITCH_KINDS[p.kind].late;
      pitchAt(p, u * flight, m.position);
      m.position.x -= (p.x - from.x) * off;
      m.position.y -= (p.y - from.y) * off;
      m.visible = t > u * flight;
      m.scale.setScalar(m.position.distanceTo(eye) * 0.42);
      m.material.opacity = 0.75;
    });
  }

  start(hand: Hand, form: FormId): void {
    this.hand = hand;
    this.form = form;
    this.aim = { x: 0, y: 0.62 };
    this.seen = { ...this.aim };
    this.mouse = null;
    this.drop();
    this.clear();
  }

  setKind(kind: PitchKind): void {
    this.kind = kind;
    this.dot.color.set(throwOf(kind).color);
  }

  /* ---------- 指 ---------- */

  get holding(): boolean {
    return !!this.drag;
  }

  down(id: number, x: number, y: number, stamp: number): void {
    this.drag = { id, x, y, at: stamp, speed: 0 };
  }

  move(id: number, x: number, y: number, stamp: number, mouse: boolean, live: boolean): void {
    if (mouse) {
      if (live && this.mouse) this.slide(x - this.mouse.x, y - this.mouse.y, 1);
      this.mouse = { x, y };
      return;
    }
    const d = this.drag;
    if (!live || !d || d.id !== id) return;
    const dx = x - d.x;
    const dy = y - d.y;
    const dt = Math.max(1, stamp - d.at);
    d.speed += ((Math.hypot(dx, dy) / dt) * 1000 - d.speed) * Math.min(1, dt / 40);
    d.x = x;
    d.y = y;
    d.at = stamp;
    this.slide(dx, dy, 1 + (SLIDE.fast - 1) * smooth(clamp((d.speed - SLIDE.from) / (SLIDE.to - SLIDE.from), 0, 1)));
  }

  /** この指でねらっていたら true */
  up(id: number): boolean {
    if (this.drag?.id !== id) return false;
    this.drag = null;
    return true;
  }

  drop(): void {
    this.drag = null;
    this.keys.clear();
  }

  private slide(dx: number, dy: number, rate: number): void {
    const m = SLIDE.meter * rate;
    this.setAim(this.aim.x - dx * m, this.aim.y - dy * m);
  }
  private setAim(x: number, y: number): void {
    this.aim.x = clamp(x, -AIM_AREA.x, AIM_AREA.x);
    this.aim.y = clamp(y, AIM_AREA.low, AIM_AREA.high);
  }

  /* ---------- しるし ---------- */

  /** この打席で n 球めに投げた球の、通ったところ */
  mark(p: Pitch, n: number): void {
    const m = this.marks[n % this.marks.length]!;
    m.position.set(p.x, p.y, 0);
    m.material.color.set(throwOf(p.kind).color);
    m.userData.on = true;
  }
  clear(): void {
    for (const m of this.marks) m.userData.on = false;
  }

  /** はなした瞬間の、輪の光 */
  released(grade: Grade): void {
    this.burstPower = grade === "perfect" ? 1 : grade === "good" ? 0.45 : 0;
    this.burst.material.color.set(grade === "perfect" ? "#ffe15a" : "#ffffff");
  }

  /* ---------- 1コマ ---------- */

  /** null なら、なにも出さない */
  update(dt: number, s: MoundView | null): void {
    this.root.visible = !!s;
    if (!s) return;
    const { step, pt } = s;
    if (step === "aim" && this.keys.size) {
      const v = 0.55 * dt;
      this.setAim(this.aim.x + ((this.keys.has("ArrowLeft") ? 1 : 0) - (this.keys.has("ArrowRight") ? 1 : 0)) * v, this.aim.y + ((this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("ArrowDown") ? 1 : 0)) * v);
    }
    const k = 1 - Math.exp(-dt * 30);
    this.seen.x += (this.aim.x - this.seen.x) * k;
    this.seen.y += (this.aim.y - this.seen.y) * k;
    const { x, y } = this.seen;
    const hold = step === "aim" || step === "windup";
    const leave = step === "pitch" ? Math.max(0, 1 - pt / 0.25) : 1;
    this.cursor.visible = hold || (step === "pitch" && leave > 0);
    this.cursor.position.set(x, y, 0);
    this.cursor.scale.setScalar(step === "pitch" ? 1 + pt * 1.4 : 1 + Math.sin(s.time * 4) * 0.03);
    this.dot.opacity = 0.85 * leave;
    this.rim.opacity = 0.95 * leave;

    // 曲がりかたの、よこく（曲がらなかったときの場所から、ねらいまで）
    const spec = PITCH_KINDS[this.kind];
    const curved = Math.abs(spec.bx) + Math.abs(spec.by) > 0.02;
    if (hold && curved) {
      const side = this.hand === "right" ? 1 : -1;
      const { from, bendX, bendY } = formOf(this.form);
      const sample: Pitch = { kind: this.kind, speed: throwOf(this.kind).speed, x, y, gold: false, from: { ...from, x: from.x * side }, bend: { x: side * bendX, y: bendY } };
      const total = pitchTime(sample);
      this.path.forEach((m, i) => {
        const u = i / this.path.length;
        const at = markAt(sample, total * u);
        m.position.set(at.x, at.y, 0);
        m.material.opacity = 0.25 + 0.6 * u;
        m.scale.setScalar(0.7 + 0.6 * u);
      });
    }
    for (const m of this.path) m.visible = hold && curved;
    for (const m of this.marks) {
      m.visible = !!m.userData.on && step !== "windup";
      m.material.opacity = step === "after" ? 0.95 : 0.5;
    }

    // はなした瞬間に広がる輪
    const b = step === "pitch" ? clamp(pt / 0.42, 0, 1) : 1;
    this.burst.visible = this.burstPower > 0 && b < 1;
    if (this.burst.visible) {
      this.burst.position.set(x, y, 0);
      this.burst.scale.setScalar(RING.r * (1 + (1 - (1 - b) ** 3) * (0.8 + 2.4 * this.burstPower)));
      this.burst.material.opacity = (1 - b) ** 1.5 * (0.35 + 0.65 * this.burstPower);
    }

    // リリースの輪
    const show = step === "windup" && !s.ease;
    this.ring.visible = this.goal.visible = show;
    if (!show) return;
    const left = s.dur + LAG - s.wt;
    const just = PERFECT * releaseWindow(s.stamina);
    const room = just * RING.speed;
    this.goal.position.set(x, y, 0);
    this.ring.position.set(x, y, 0);
    // きいろい帯のはばが、そのまま「ぴったり」のはば
    this.goal.scale.setScalar(RING.r - room);
    this.fitGoal((RING.r + room) / (RING.r - room));
    this.ring.scale.setScalar(Math.max(0.01, RING.r + left * RING.speed) * 1.035);
    const near = Math.abs(left) < just;
    this.ring.material.color.set(near ? "#6dffa0" : left < 0 ? "#ff8a6a" : "#ffffff");
    this.ring.material.opacity = clamp((s.wt / s.dur) * 3, 0, 1);
    this.goal.material.opacity = near ? 0.95 : 0.62;
  }

  /** 帯のはばを変える（スタミナがへると、せまくなる） */
  private fitGoal(rate: number): void {
    if (Math.abs(rate - this.goalRate) < 0.004) return;
    this.goalRate = rate;
    this.goal.geometry.dispose();
    this.goal.geometry = new THREE.RingGeometry(1, rate, 56);
  }
}
