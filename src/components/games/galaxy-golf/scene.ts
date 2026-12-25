/**
 * 遊ぶ画面の中身（React の外で動く）：ねらい・打つ・飛ぶようすの再生・犬・カメラ・きらきら
 * =============================================================
 * ・打った瞬間に physics.ts で結末まで計算しおわっていて、画面はその記録（FlightTrace）を時間どおりになぞるだけ。
 *   だから犬は、球が落ちる場所を「知っていて」先まわりできるし、早送りもスローも結果を変えない
 * ・下の canvas（WebGL）が夜空と星、上の canvas（2D）が球・犬・線・文字
 */
import { ANGLE_STEPS, BALL_R, DT, FIELD, GUIDE_SECONDS, POWER_STEPS, STAR_COUNT } from "@/lib/games/galaxy-golf/config";
import { canShoot, createWorld, fly, liePoint, setClock, teeLie, type World } from "@/lib/games/galaxy-golf/physics";
import { airOf } from "@/lib/games/galaxy-golf/points";
import type { BallId } from "@/lib/games/galaxy-golf/progress";
import { BALLS, flagOf, hanamaruOf, type Flag, type Flowers } from "@/lib/games/galaxy-golf/progress";
import { countBits, missing, wrapAngle } from "@/lib/games/galaxy-golf/solver";
import type { Course, FlightEnd, FlightTrace, Lie, Shot } from "@/lib/games/galaxy-golf/types";
import type { GalaxyAudio } from "./audio";
import { drawBall } from "./ball-art";
import { GalaxyGL, STAR_COLORS, type Camera } from "./gl";
import { DOG_POSES, type DogPose } from "./poses";

export type { DogPose };

/** hints は、ヒントを見た回数（1回につき、1打ぶんの点がへる） */
export type RunState = { lie: Lie; got: number; shots: Shot[]; hints: number; /** いぬの星に着いた */ done: boolean; /** 着いた1打が飛んでいた時間（0.1秒きざみの整数） */ air: number };
export type AimInfo = { shot: Shot; ok: boolean };

export type SceneOptions = {
  course: Course;
  sky: readonly [string, string, string];
  accent: string;
  seed: number;
  ball: BallId;
  /** 金平糖1つの点（コースの難しさをかけたもの） */
  konpeitoPoints: number;
  guideSeconds?: number;
  dogSrc: (pose: DogPose) => string;
  audio: GalaxyAudio | null;
  onAim?: (info: AimInfo | null) => void;
  /** 打つたび・止まるたびに、いまの状態を知らせる */
  onState?: (state: RunState, flying: boolean) => void;
  /** 飛んでいるとちゅうで金平糖を取ったとき（まいごになったら、onState でもとにもどる） */
  onStar?: (got: number) => void;
  /** 飛んでいるあいだ、0.2秒ごとに（0.1秒きざみの整数） */
  onAir?: (air: number) => void;
  onLanded?: (end: FlightEnd) => void;
  onGoal?: (state: RunState) => void;
  onWatchEnd?: () => void;
};

type Insets = { top: number; bottom: number };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: "dot" | "paper" | "ring" | "star"; spin: number };
type Float = { text: string; x: number; y: number; t: number; color: string; big: boolean };
type Trick = { i: number; text: string; big: boolean };
type Playing = { trace: FlightTrace; t: number; event: number; tricks: Trick[]; trick: number; got: number; watch: boolean; from: Lie; lowAt: number; /** もう知らせた飛行の時間 */ air: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const angleGap = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** これより長く飛んだら、再生を少しはやめる（秒） */
const HURRY_AT = 10;

/** 引く長さ（px）。これより短いと「やめる」 */
const PULL_MIN = 16;
const DOG_H = 47;

/** 星のまわりを大きくまわったら、ほめる（1周・スイングバイ） */
function findTricks(w: World, trace: FlightTrace): Trick[] {
  const out: Trick[] = [];
  const n = w.n;
  const swept = new Array<number>(n).fill(0);
  const last = new Array<number | null>(n).fill(null);
  const rounds = new Array<number>(n).fill(0);
  for (let i = 0; i < trace.n; i += 2) {
    if (w.movers.length) setClock(w, trace.t0 + i * DT);
    for (let b = 0; b < n; b += 1) {
      if (b === w.home) continue;
      const dx = trace.xs[i]! - w.x[b]!;
      const dy = trace.ys[i]! - w.y[b]!;
      const d = Math.hypot(dx, dy);
      const r = w.r[b]!;
      const reach = Math.max(r * 2.3, r + 46);
      if (d > reach || d < r + BALL_R + 0.6) {
        if (last[b] !== null && Math.abs(swept[b]!) > 2.7 && rounds[b] === 0 && d > reach) out.push({ i, text: "スイングバイ！", big: false });
        last[b] = null;
        swept[b] = 0;
        rounds[b] = 0;
        continue;
      }
      const a = Math.atan2(dy, dx);
      if (last[b] !== null) swept[b]! += angleGap(last[b]!, a);
      last[b] = a;
      const full = Math.floor(Math.abs(swept[b]!) / (Math.PI * 2));
      if (full > rounds[b]!) {
        rounds[b] = full;
        out.push({ i, text: full === 1 ? "ぐるっと1周！" : `${full}周！`, big: true });
      }
    }
  }
  return out;
}

export class GalaxyScene {
  private world: World;
  private gl: GalaxyGL | null;
  private ctx: CanvasRenderingContext2D;
  private o: SceneOptions;
  private raf = 0;
  private last = 0;
  private time = 0;
  private W = 1;
  private H = 1;
  private dpr = 1;
  private insets: Insets = { top: 100, bottom: 80 };
  private cam: Camera = { s: 1, ox: 0, oy: 0 };
  /** 銀河が小さく写る画面で、球・線・文字を大きめに描くためのわりあい（1〜1.35） */
  private mag = 1;
  private camReady = false;
  private glAt = 0;
  private dogImages = new Map<DogPose, HTMLImageElement>();
  private font = "sans-serif";
  private calm = false;

  private lie: Lie;
  private got = 0;
  private shots: Shot[] = [];
  private hints = 0;
  private traces: FlightTrace[] = [];
  private clock = 0;
  private play: Playing | null = null;
  private pause = 0;
  private after: (() => void) | null = null;
  private finished = false;
  private air = 0;
  private hold = false;
  private locked = false;

  private pull: { id: number; x: number; y: number; cx: number; cy: number } | null = null;
  /** 少し前のねらい。指をはなす瞬間のぶれを、なかったことにするため */
  private recent: { at: number; x: number; y: number; shot: Shot }[] = [];
  private aim: AimInfo | null = null;
  private preview: FlightTrace | null = null;
  private lastPower = 0;

  private probeTrace: FlightTrace | null = null;
  private probeT = 0;
  private hint: FlightTrace | null = null;
  private rivals: FlightTrace[] = [];

  private trail: { x: number; y: number }[] = [];
  private sparks: Spark[] = [];
  private floats: Float[] = [];
  private shake = 0;
  private dog = { a: -Math.PI / 2, pose: "sit" as DogPose, flip: false, hop: 0, until: 0, next: 3, caught: false };
  private houseAngle: number;
  private ballPop = 1;

  constructor(glCanvas: HTMLCanvasElement, private canvas: HTMLCanvasElement, options: SceneOptions) {
    this.o = options;
    this.world = createWorld(options.course);
    this.lie = teeLie(options.course);
    this.gl = GalaxyGL.create(glCanvas);
    this.gl?.setSky(options.sky, options.accent, options.seed);
    this.ctx = canvas.getContext("2d")!;
    this.font = getComputedStyle(document.body).fontFamily || "sans-serif";
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const pose of DOG_POSES) {
      const img = new Image();
      img.decoding = "async";
      img.src = options.dogSrc(pose);
      this.dogImages.set(pose, img);
    }
    const home = options.course.bodies[this.world.home]!;
    // 犬は、画面に広いほうに立って待つ
    this.dog.a = home.y < 78 ? 0 : -Math.PI / 2 + (home.x < FIELD.w / 2 ? 0.35 : -0.35);
    this.houseAngle = this.dog.a + (home.x < FIELD.w / 2 ? 1.25 : -1.25);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.o.audio?.hush();
    this.gl?.destroy();
  }

  setBall(ball: BallId): void {
    this.o.ball = ball;
  }

  resize(w: number, h: number): void {
    this.W = w;
    this.H = h;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.gl?.resize(w, h, this.dpr);
    this.camReady = false;
  }

  setInsets(insets: Insets): void {
    this.insets = insets;
  }

  /** 触れなくする（結果や説明を出しているあいだ） */
  setLocked(locked: boolean): void {
    this.locked = locked;
    if (locked) this.cancelAim();
  }

  get flying(): boolean {
    return this.play !== null || this.pause > 0;
  }

  get state(): RunState {
    return { lie: this.lie, got: this.got, shots: [...this.shots], hints: this.hints, done: this.finished, air: this.air };
  }

  /** はじめから */
  restart(): void {
    this.play = null;
    this.pause = 0;
    this.after = null;
    this.finished = false;
    this.air = 0;
    this.lie = teeLie(this.o.course);
    this.got = 0;
    this.shots = [];
    this.hints = 0;
    this.traces = [];
    this.trail = [];
    this.rivals = [];
    this.probeTrace = null;
    this.hint = null;
    this.dog.caught = false;
    this.dog.pose = "sit";
    this.dog.until = 0;
    this.ballPop = 0;
    this.cancelAim();
    this.o.audio?.hush();
    this.o.onState?.(this.state, false);
  }

  /** おてほん・ふり返り。記録は変わらない */
  watch(shot: Shot): void {
    if (this.play) return;
    const from = teeLie(this.o.course);
    this.probeTrace = null;
    this.dog.caught = false;
    this.dog.pose = "stand-happy";
    this.dog.until = 0;
    this.launch(from, shot, 0, true);
  }

  stopWatch(): void {
    if (!this.play?.watch) return;
    this.play = null;
    this.trail = [];
    this.o.audio?.hush();
    this.afterWatch();
  }

  /** おてほんが終わったら、犬と球を、見る前のようすにもどす */
  private afterWatch(): void {
    this.dog.caught = this.finished;
    this.dog.pose = this.finished ? "cheer" : "sit";
    this.dog.until = 0;
    this.trail = [];
    if (this.finished) this.dog.a = Math.atan2(this.lie.ny, this.lie.nx);
  }

  /** 軌道の地図で指しているところ（はじめの場所からの1打） */
  probe(shot: Shot | null): void {
    this.probeTrace = shot ? fly(this.world, teeLie(this.o.course), shot, 0, true) : null;
    this.probeT = 0;
  }

  /** ヒントの線を出す（1打ぶんの点がへる）。つぎの場所に着くまで出しておく */
  addHint(shot: Shot): void {
    this.hints += 1;
    this.hint = fly(this.world, this.lie, shot, this.got, true);
    this.o.onState?.(this.state, false);
  }

  /** 相手の打ち方（挑戦状）を、線で見せる */
  showRival(shots: readonly Shot[]): void {
    this.rivals = [];
    const w = createWorld(this.o.course);
    let lie = teeLie(this.o.course);
    let got = 0;
    for (const shot of shots) {
      if (!canShoot(lie, shot)) break;
      const t = fly(w, lie, shot, got, true);
      this.rivals.push(t);
      if (t.end === "goal") break;
      if (t.end === "rest") {
        lie = t.lie!;
        got |= t.stars;
      }
    }
  }

  /* ---------- 操作 ---------- */

  pointerDown(id: number, x: number, y: number): void {
    this.o.audio?.ensure();
    if (this.play) {
      this.hold = true;
      return;
    }
    if (this.locked || this.finished || this.pause > 0) return;
    if (this.pull) {
      // 2本めの指は「やめる」
      this.cancelAim();
      return;
    }
    this.pull = { id, x, y, cx: x, cy: y };
    this.recent = [];
  }

  pointerMove(id: number, x: number, y: number): void {
    if (!this.pull || this.pull.id !== id) return;
    this.pull.cx = x;
    this.pull.cy = y;
    const dx = this.pull.x - x;
    const dy = this.pull.y - y;
    const len = Math.hypot(dx, dy);
    if (len < PULL_MIN) return this.setAim(null);
    const max = clamp(Math.min(this.W, this.H) * 0.44, 120, 190);
    const a = wrapAngle(Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * ANGLE_STEPS));
    const p = Math.round(clamp((len - PULL_MIN) / (max - PULL_MIN), 0, 1) * POWER_STEPS);
    this.setAim({ a, p });
    this.recent.push({ at: performance.now(), x, y, shot: { a, p } });
    if (this.recent.length > 40) this.recent.shift();
  }

  pointerUp(id: number): void {
    this.hold = false;
    if (!this.pull || this.pull.id !== id) return;
    const aim = this.aim;
    const { cx, cy } = this.pull;
    this.cancelAim();
    if (aim?.ok) this.shoot(this.steady(aim.shot, cx, cy));
  }

  /** 指がはなれる直前の 0.07 秒に数px ずれただけなら、ずれる前のねらいで打つ */
  private steady(shot: Shot, x: number, y: number): Shot {
    const until = performance.now() - 70;
    let before: (typeof this.recent)[number] | null = null;
    for (const r of this.recent) if (r.at <= until) before = r;
    if (!before || Math.hypot(before.x - x, before.y - y) > 7 || !canShoot(this.lie, before.shot)) return shot;
    return before.shot;
  }

  pointerCancel(): void {
    this.hold = false;
    this.cancelAim();
  }

  /** キーボード：矢印で向きと強さ、Enter / スペースで打つ */
  key(code: string, fine: boolean): boolean {
    if (this.locked || this.finished || this.play || this.pause > 0) return false;
    const step = fine ? 2 : 15;
    const cur = this.aim?.shot ?? { a: wrapAngle(Math.round((Math.atan2(this.lie.ny, this.lie.nx) / (Math.PI * 2)) * ANGLE_STEPS)), p: 80 };
    if (code === "ArrowLeft") this.setAim({ ...cur, a: wrapAngle(cur.a - step) });
    else if (code === "ArrowRight") this.setAim({ ...cur, a: wrapAngle(cur.a + step) });
    else if (code === "ArrowUp") this.setAim({ ...cur, p: Math.min(POWER_STEPS, cur.p + (fine ? 1 : 6)) });
    else if (code === "ArrowDown") this.setAim({ ...cur, p: Math.max(0, cur.p - (fine ? 1 : 6)) });
    else if (code === "Enter" || code === "Space") {
      const aim = this.aim;
      if (!aim?.ok) return false;
      this.o.audio?.ensure();
      this.cancelAim();
      this.shoot(aim.shot);
    } else if (code === "Escape" && this.aim) this.cancelAim();
    else return false;
    return true;
  }

  private cancelAim(): void {
    this.pull = null;
    this.setAim(null);
  }

  private setAim(shot: Shot | null): void {
    if (!shot) {
      if (this.aim) this.o.onAim?.(null);
      this.aim = null;
      this.preview = null;
      return;
    }
    const ok = canShoot(this.lie, shot);
    if (this.aim && this.aim.shot.a === shot.a && this.aim.shot.p === shot.p) return;
    this.aim = { shot, ok };
    this.preview = ok ? fly(this.world, this.lie, shot, this.got, true, this.o.guideSeconds ?? GUIDE_SECONDS) : null;
    if (Math.floor(shot.p / 10) !== Math.floor(this.lastPower / 10)) this.o.audio?.tick(shot.p);
    this.lastPower = shot.p;
    this.o.onAim?.(this.aim);
  }

  shoot(shot: Shot): void {
    if (this.play || this.finished) return;
    this.shots.push(shot);
    this.launch(this.lie, shot, this.got, false);
    this.o.onState?.(this.state, true);
  }

  private launch(from: Lie, shot: Shot, got: number, watch: boolean): void {
    const trace = fly(this.world, from, shot, got, true);
    const home = this.world.home;
    // ゴールの星にいちばん近づいた瞬間（「おしい！」を出すところ）
    let lowAt = -1;
    if (trace.end !== "goal" && trace.near < 15) {
      let low = 1e9;
      for (let i = 0; i < trace.n; i += 2) {
        const d = Math.hypot(trace.xs[i]! - this.world.x[home]!, trace.ys[i]! - this.world.y[home]!);
        if (d < low) {
          low = d;
          lowAt = i;
        }
      }
    }
    this.play = { trace, t: 0, event: 0, tricks: findTricks(this.world, trace), trick: 0, got, watch, from, lowAt, air: 0 };
    this.trail = [];
    this.o.audio?.shoot(shot.p);
    const x = trace.xs[0]!;
    const y = trace.ys[0]!;
    this.burst(x, y, 10, BALLS.find((b) => b.id === this.o.ball)!.trail[0], 50 + shot.p * 0.4);
    this.ring(x, y, "#ffffff", 26);
  }

  /* ---------- 1コマ ---------- */

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.update(dt);
    this.moveCamera(dt);
    const busy = this.play !== null || this.aim !== null || this.finished || this.probeTrace !== null;
    // 止まっているときは、星の回転だけなので半分のコマ数で足りる（電池のため）
    const slow = this.gl && !busy && now - this.glAt < 30;
    if (!slow) {
      this.glAt = now;
      setClock(this.world, this.clock);
      this.gl?.render(this.o.course, this.world.x, this.world.y, this.shakenCam(), this.dpr, this.time, this.gotNow());
    }
    this.draw();
  };

  /** いま画面の中で取れている金平糖 */
  private gotNow(): number {
    if (this.play) return this.play.got;
    if (!this.probeTrace) return this.got;
    let got = 0;
    for (const e of this.probeTrace.events) if (e.type === "star" && e.t <= this.probeT) got |= 1 << e.star;
    return got;
  }

  private shakenCam(): Camera {
    if (this.shake < 0.2 || this.calm) return this.cam;
    const k = this.shake;
    return { s: this.cam.s, ox: this.cam.ox + Math.sin(this.time * 71) * k, oy: this.cam.oy + Math.cos(this.time * 83) * k };
  }

  private update(dt: number): void {
    this.shake *= Math.exp(-dt * 9);
    this.ballPop = Math.min(1, this.ballPop + dt * 4);
    for (const s of this.sparks) {
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 1 - dt * (s.kind === "paper" ? 1.6 : 2.4);
      s.vy *= 1 - dt * (s.kind === "paper" ? 1.6 : 2.4);
      if (s.kind === "paper") s.vy += dt * 40;
      s.spin += dt * 7;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const f of this.floats) f.t += dt;
    this.floats = this.floats.filter((f) => f.t < (f.big ? 1.6 : 1.15));

    if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) {
        this.pause = 0;
        const next = this.after;
        this.after = null;
        next?.();
      }
    }

    const p = this.play;
    if (p) this.advance(p, dt);
    else if (this.probeTrace) {
      this.probeT += dt;
      const total = this.probeTrace.time + 0.7;
      if (this.probeT > total) this.probeT = 0;
      this.clock = Math.min(this.probeT, this.probeTrace.time);
    } else if (!this.finished) {
      // 月を、いまの時計の位置へもどす
      const target = this.lie.t;
      this.clock = Math.abs(this.clock - target) < 0.01 ? target : lerp(this.clock, target, 1 - Math.exp(-dt * 12));
    }
    this.updateDog(dt);
  }

  private advance(p: Playing, dt: number): void {
    const { trace } = p;
    const audio = this.o.audio;
    const left = trace.time - p.t;
    let rate = this.hold ? 3.2 : p.t > HURRY_AT && left > 1 ? 1.7 : 1;
    if (!this.hold && !this.calm && trace.end === "goal" && left < 0.42 && trace.time > 0.9) rate = 0.42;
    p.t = Math.min(trace.time, p.t + dt * rate);
    const i = Math.min(trace.n - 1, Math.floor(p.t / DT));
    const x = trace.xs[i]!;
    const y = trace.ys[i]!;
    this.clock = trace.t0 + p.t;

    // 飛行の時間：0.2秒ごとに知らせる（点も、そのたびにふえる）
    const air = airOf(p.t);
    if (!p.watch && Math.floor(air / 2) > Math.floor(p.air / 2)) {
      // 5秒・10秒・20秒・30秒……のところで、声をかける
      const tens = Math.floor(air / 100);
      if (tens > Math.floor(p.air / 100)) this.say(`${tens * 10}秒飛行！`, x, y - 24, "#ffe07a", true);
      else if (p.air < 50 && air >= 50) this.say("5秒飛行！", x, y - 24, "#bfe9ff", false);
      p.air = air;
      this.o.onAir?.(air);
    }

    // 重力の声
    if (i > 0) {
      setClock(this.world, this.clock);
      const jump = Math.hypot(x - trace.xs[i - 1]!, y - trace.ys[i - 1]!);
      let pull = 0;
      for (let b = 0; b < this.world.n; b += 1) {
        const d2 = (this.world.x[b]! - x) ** 2 + (this.world.y[b]! - y) ** 2;
        pull = Math.max(pull, Math.abs(this.world.gm[b]!) / d2);
      }
      if (jump < 20) audio?.sing(jump / DT, pull);
    }

    // 進んだぶんのしっぽ
    const lastPoint = this.trail[this.trail.length - 1];
    if (!lastPoint || Math.hypot(lastPoint.x - x, lastPoint.y - y) > 2.4) this.trail.push({ x, y });
    if (this.trail.length > 90) this.trail.shift();

    while (p.trick < p.tricks.length && p.tricks[p.trick]!.i <= i) {
      const trick = p.tricks[p.trick]!;
      p.trick += 1;
      this.say(trick.text, x, y - 22, trick.big ? "#ffe07a" : "#bfe9ff", trick.big);
    }
    if (p.lowAt >= 0 && i >= p.lowAt) {
      p.lowAt = -1;
      this.say("おしい！", x, y - 20, "#ffd3cd", false);
      audio?.near();
      this.dog.pose = "wonder";
      this.dog.until = this.time + 1.4;
    }
    while (p.event < trace.events.length && trace.events[p.event]!.t <= p.t + 1e-6) {
      const e = trace.events[p.event]!;
      p.event += 1;
      if (e.type === "star") {
        const count = countBits(p.got);
        p.got |= 1 << e.star;
        if (!p.watch) this.o.onStar?.(p.got);
        audio?.star(count);
        this.burst(e.x, e.y, 16, STAR_COLORS[e.star % 3]!, 90, "star");
        this.ring(e.x, e.y, STAR_COLORS[e.star % 3]!, 34);
        this.say(count + 1 === STAR_COUNT ? "金平糖ぜんぶ！" : `＋${this.o.konpeitoPoints}点`, e.x, e.y - 20, STAR_COLORS[e.star % 3]!, count + 1 === STAR_COUNT);
      } else if (e.type === "bounce") {
        const kind = this.o.course.bodies[e.body]!.k;
        audio?.bounce(kind, e.speed);
        if (e.speed > 30 || kind === "daifuku") {
          this.burst(e.x, e.y, kind === "home" ? 14 : 7, { mikan: "#ffb35c", suika: "#a5e07a", daifuku: "#ffe9ef", temari: "#ff8fab", dango: "#fff3c4", ume: "#ff7b7b", mame: "#b79cff", home: "#b9ec8a" }[kind], 40 + e.speed * 0.25);
          if (!this.calm) this.shake = Math.min(7, this.shake + e.speed / 70);
        }
        if (kind === "daifuku") this.say("ぴたっ", e.x, e.y - 20, "#ffd9e6", false);
        else if (kind === "temari") this.say("ぽーん！", e.x, e.y - 20, "#ffc4d4", false);
      } else if (e.type === "warp") {
        audio?.warp();
        this.ring(e.x, e.y, "#9fc4ff", 40);
        this.ring(e.tx, e.ty, "#ffd08a", 40);
        this.burst(e.tx, e.ty, 14, "#cfe0ff", 80);
        this.say("ちくわワープ！", e.tx, e.ty - 24, "#ffe0ad", false);
        this.trail = [];
      } else if (e.type === "cloud") {
        audio?.cloud();
        this.burst(e.x, e.y, 10, "#ffd6ea", 40);
      }
    }
    if (p.t >= trace.time) this.land(p);
  }

  private land(p: Playing): void {
    const { trace } = p;
    const audio = this.o.audio;
    this.play = null;
    this.hold = false;
    audio?.hush();
    if (p.watch) {
      if (trace.end === "goal") this.celebrate(trace, 1, 0, true);
      this.pause = trace.end === "goal" ? 1.3 : 0.6;
      this.after = () => {
        this.afterWatch();
        this.o.onWatchEnd?.();
      };
      return;
    }
    this.traces.push(trace);
    if (trace.end === "goal") {
      this.got = p.got;
      this.lie = trace.lie!;
      this.finished = true;
      this.air = airOf(trace.time);
      this.hint = null;
      const rec = { score: this.shots.length + this.hints + missing(this.got), air: this.air, shots: this.shots };
      this.celebrate(trace, hanamaruOf(rec, this.o.course.par), flagOf(rec), false);
      this.o.onState?.(this.state, false);
      this.pause = 1.45;
      this.after = () => this.o.onGoal?.(this.state);
    } else if (trace.end === "rest") {
      this.got = p.got;
      this.lie = trace.lie!;
      this.hint = null;
      this.pause = 0.12;
      this.after = null;
      this.o.onState?.(this.state, false);
      this.o.onLanded?.("rest");
    } else {
      // のみこまれた・まいご：もとの場所から。取った金平糖も、銀河の時計ももどる
      const hole = trace.end === "hole";
      if (hole) audio?.hole();
      else audio?.lost();
      const x = clamp(trace.x, 30, FIELD.w - 30);
      const y = clamp(trace.y, 40, FIELD.h - 30);
      this.say(hole ? "すいこまれた…" : "まいごになった…", x, y - 18, hole ? "#d4b8ff" : "#cfe0ff", true);
      this.dog.pose = "wonder";
      this.dog.until = this.time + 1.6;
      this.pause = 0.75;
      this.after = () => {
        this.trail = [];
        this.ballPop = 0;
        this.o.onState?.(this.state, false);
        this.o.onLanded?.(trace.end);
      };
    }
  }

  private celebrate(trace: FlightTrace, flowers: Flowers, flag: Flag, quiet: boolean): void {
    const level = flowers || 1;
    this.dog.caught = true;
    this.dog.pose = "cheer";
    this.dog.until = this.time + 60;
    this.dog.hop = 1;
    this.dog.a = Math.atan2(trace.lie!.ny, trace.lie!.nx);
    this.o.audio?.goal(quiet ? 1 : level);
    const colors = ["#ff9fc6", "#ffe07a", "#8fe6d2", "#9fc4ff", "#ffb35c"];
    const n = this.calm ? 12 : quiet ? 20 : 26 + level * 18;
    for (let i = 0; i < n; i += 1) this.burst(trace.x, trace.y, 1, colors[i % colors.length]!, 90 + level * 45, i % 3 === 0 ? "star" : "paper");
    this.ring(trace.x, trace.y, "#fff3c4", 70);
    if (quiet) return;
    if (level === 3 || flag) this.ring(trace.x, trace.y, "#ffe07a", 120);
    this.say(flag === 2 ? "一筆書き！" : flag ? "1打ゴール！" : "キャッチ！", trace.x, trace.y - 62, flag ? "#ffe07a" : "#fff3c4", true);
  }

  private updateDog(dt: number): void {
    const dog = this.dog;
    const hx = this.world.x[this.world.home]!;
    const hy = this.world.y[this.world.home]!;
    if (dog.hop > 0) dog.hop = Math.max(0, dog.hop - dt * 0.55);
    if (dog.caught) return;
    const p = this.play;
    if (p) {
      const { trace } = p;
      const i = Math.min(trace.n - 1, Math.floor(p.t / DT));
      const left = trace.time - p.t;
      let target = Math.atan2(trace.ys[i]! - hy, trace.xs[i]! - hx);
      let speed = 1.7;
      if (trace.end === "goal") {
        const goal = Math.atan2(trace.lie!.ny, trace.lie!.nx);
        const gap = Math.abs(angleGap(dog.a, goal));
        // 球が落ちる場所へ、ちょうど間に合うように走りだす
        if (gap / 4.2 > left - 0.35 || left < 0.9) {
          target = goal;
          speed = Math.max(4.2, gap / Math.max(0.06, left - 0.1));
        }
      }
      const gap = angleGap(dog.a, target);
      const move = clamp(gap, -speed * dt, speed * dt);
      dog.a += move;
      if (Math.abs(gap) > 0.05) {
        dog.flip = gap > 0;
        if (this.time > dog.until || speed > 3) dog.pose = speed > 3 ? "trot" : "walk";
      } else if (this.time > dog.until) dog.pose = trace.end === "goal" && left < 0.5 ? "bark" : "stand-happy";
      dog.next = this.time + 2.5;
      return;
    }
    if (this.time > dog.until) {
      if (this.time > dog.next) {
        const list: DogPose[] = ["smile", "stand-happy", "wonder", "yawn", "bark"];
        dog.pose = list[Math.floor(Math.random() * list.length)]!;
        dog.until = this.time + 1.5;
        dog.next = this.time + 4 + Math.random() * 4;
      } else dog.pose = "sit";
      // 球のほうを向く
      const b = liePoint(this.world, this.lie);
      dog.flip = angleGap(dog.a, Math.atan2(b.y - hy, b.x - hx)) > 0;
    }
  }

  private moveCamera(dt: number): void {
    const { top, bottom } = this.insets;
    const room = Math.max(120, this.H - top - bottom);
    const s = Math.min((this.W - 10) / FIELD.w, room / FIELD.h);
    this.mag = clamp(0.95 / s, 1, 1.35);
    let cx = FIELD.w / 2;
    let cy = FIELD.h / 2;
    let z = 1;
    const p = this.play;
    const near = p && p.trace.end === "goal" && p.trace.time - p.t < 0.75;
    if (!this.calm && (near || (this.finished && this.pause > 0) || (this.dog.caught && this.pause > 0))) {
      const hx = this.world.x[this.world.home]!;
      const hy = this.world.y[this.world.home]!;
      z = 1.42;
      cx = lerp(cx, hx, 0.62);
      cy = lerp(cy, hy, 0.62);
    }
    const target = { s: s * z, ox: this.W / 2 - cx * s * z, oy: top + room / 2 - cy * s * z };
    if (!this.camReady) {
      this.cam = target;
      this.camReady = true;
      return;
    }
    const k = 1 - Math.exp(-dt * (z > 1 ? 4.2 : 6));
    this.cam = { s: lerp(this.cam.s, target.s, k), ox: lerp(this.cam.ox, target.ox, k), oy: lerp(this.cam.oy, target.oy, k) };
  }

  /* ---------- きらきら ---------- */

  private burst(x: number, y: number, n: number, color: string, speed: number, kind: Spark["kind"] = "dot"): void {
    for (let i = 0; i < n && this.sparks.length < 260; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.8);
      const max = kind === "paper" ? 1.1 + Math.random() * 0.9 : 0.35 + Math.random() * 0.5;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, size: kind === "paper" ? 3 + Math.random() * 2.5 : 1.4 + Math.random() * 2, color, kind, spin: Math.random() * 6 });
    }
  }

  private ring(x: number, y: number, color: string, size: number): void {
    this.sparks.push({ x, y, vx: 0, vy: 0, life: 0.5, max: 0.5, size, color, kind: "ring", spin: 0 });
  }

  private say(text: string, x: number, y: number, color: string, big: boolean): void {
    const half = Math.min(FIELD.w / 2, (text.length * (big ? 21 : 14) * this.mag) / 2 + 8);
    this.floats.push({ text, x: clamp(x, half, FIELD.w - half), y: clamp(y, 24, FIELD.h), t: 0, color, big });
    if (this.floats.length > 5) this.floats.shift();
  }

  /* ---------- 描く ---------- */

  private draw(): void {
    const c = this.ctx;
    const cam = this.shakenCam();
    const k = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.gl || this.gl.isLost) this.drawFlatSky(c);
    c.setTransform(cam.s * k, 0, 0, cam.s * k, cam.ox * k, cam.oy * k);
    setClock(this.world, this.clock);
    if (!this.gl || this.gl.isLost) this.drawFlatBodies(c);
    this.drawOrbits(c);
    this.drawPaths(c);
    this.drawHouse(c);
    this.drawSparks(c, true);
    this.drawAim(c);
    this.drawTrail(c);
    if (!this.dog.caught || this.probeTrace) this.drawCurrentBall(c);
    this.drawDog(c);
    this.drawSparks(c, false);
    this.drawFloats(c);
    c.setTransform(k, 0, 0, k, 0, 0);
    this.drawPullMark(c);
    this.drawFinder(c, cam);
  }

  private line(c: CanvasRenderingContext2D, t: FlightTrace, upto = t.n): void {
    c.beginPath();
    let px = 0;
    let py = 0;
    for (let i = 0; i < upto; i += 3) {
      const x = t.xs[i]!;
      const y = t.ys[i]!;
      if (i === 0 || Math.abs(x - px) + Math.abs(y - py) > 44) c.moveTo(x, y);
      else c.lineTo(x, y);
      px = x;
      py = y;
    }
    c.stroke();
  }

  private drawPaths(c: CanvasRenderingContext2D): void {
    c.lineCap = "round";
    c.lineJoin = "round";
    if (this.probeTrace) {
      c.strokeStyle = "rgba(255,255,255,0.9)";
      c.lineWidth = 2 * this.mag;
      this.line(c, this.probeTrace);
      return;
    }
    if (this.play?.watch) {
      c.strokeStyle = "rgba(255,240,180,0.5)";
      c.lineWidth = 2 * this.mag;
      this.line(c, this.play.trace, Math.floor(this.play.t / DT));
      return;
    }
    if (this.finished && this.pause === 0) {
      for (const t of this.rivals) {
        c.setLineDash([2, 7]);
        c.strokeStyle = "rgba(160,205,255,0.95)";
        c.lineWidth = 2.6 * this.mag;
        this.line(c, t);
        c.setLineDash([]);
      }
      const trail = BALLS.find((b) => b.id === this.o.ball)!.trail;
      this.traces.forEach((t) => {
        const good = t.end === "rest" || t.end === "goal";
        c.strokeStyle = good ? trail[0] : "rgba(255,255,255,0.22)";
        c.globalAlpha = good ? 0.28 : 1;
        c.lineWidth = (good ? 7 : 1.4) * this.mag;
        this.line(c, t);
        if (good) {
          c.globalAlpha = 1;
          c.lineWidth = 2.2 * this.mag;
          this.line(c, t);
        }
        c.globalAlpha = 1;
      });
      return;
    }
    // ひとつ前の打球のあと（つぎの1打を直す手がかり）
    const prev = this.play ? null : this.traces[this.traces.length - 1];
    if (prev) {
      c.setLineDash([1, 7]);
      c.strokeStyle = "rgba(255,255,255,0.42)";
      c.lineWidth = 2 * this.mag;
      this.line(c, prev);
      c.setLineDash([]);
    }
    if (this.hint) {
      c.setLineDash([7, 6]);
      c.lineDashOffset = -this.time * 26;
      c.strokeStyle = "rgba(255,224,122,0.95)";
      c.lineWidth = 2.6 * this.mag;
      this.line(c, this.hint);
      c.setLineDash([]);
      c.lineDashOffset = 0;
    }
  }

  private drawOrbits(c: CanvasRenderingContext2D): void {
    for (const b of this.o.course.bodies) {
      if (!b.orbit) continue;
      c.strokeStyle = "rgba(255,240,190,0.28)";
      c.lineWidth = 1.2;
      c.setLineDash([3, 6]);
      c.beginPath();
      c.arc(b.x, b.y, b.orbit.r, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
    }
  }

  private drawAim(c: CanvasRenderingContext2D): void {
    if (this.play || this.finished || !this.aim) return;
    const b = liePoint(this.world, this.lie);
    const { shot, ok } = this.aim;
    const a = (shot.a / ANGLE_STEPS) * Math.PI * 2;
    const heat = shot.p / POWER_STEPS;
    const color = ok ? `hsl(${Math.round(lerp(170, 8, heat))} 95% 72%)` : "#ff8a80";
    if (this.preview) {
      const t = this.preview;
      let run = 0;
      let next = 13;
      for (let i = 1; i < t.n; i += 1) {
        const d = Math.hypot(t.xs[i]! - t.xs[i - 1]!, t.ys[i]! - t.ys[i - 1]!);
        run += d > 30 ? 0 : d;
        if (run < next) continue;
        next += 9.5;
        const f = 1 - i / t.n;
        c.globalAlpha = 0.25 + 0.75 * f;
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.arc(t.xs[i]!, t.ys[i]!, (1.2 + 1.5 * f) * this.mag, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    // 強さの矢印
    const len = 20 + heat * 34;
    c.save();
    c.translate(b.x, b.y);
    c.rotate(a);
    c.scale(this.mag, this.mag);
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = 4;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(11, 0);
    c.lineTo(len, 0);
    c.stroke();
    c.beginPath();
    c.moveTo(len + 9, 0);
    c.lineTo(len - 2, -6);
    c.lineTo(len - 2, 6);
    c.closePath();
    c.fill();
    c.restore();
  }

  /** 指のところに、ぱちんこのような引きの線 */
  private drawPullMark(c: CanvasRenderingContext2D): void {
    const p = this.pull;
    if (!p) return;
    const live = Math.hypot(p.cx - p.x, p.cy - p.y) >= PULL_MIN;
    c.strokeStyle = live ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.28)";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(p.x, p.y, PULL_MIN, 0, Math.PI * 2);
    c.stroke();
    if (!live) return;
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(p.cx, p.cy);
    c.stroke();
    c.fillStyle = "rgba(255,255,255,0.25)";
    c.beginPath();
    c.arc(p.cx, p.cy, 22, 0, Math.PI * 2);
    c.fill();
  }

  private drawTrail(c: CanvasRenderingContext2D): void {
    const n = this.trail.length;
    if (n < 2 || (this.finished && this.pause === 0)) return;
    const [hot, cool] = BALLS.find((b) => b.id === this.o.ball)!.trail;
    c.lineCap = "round";
    c.lineJoin = "round";
    // うすい線を、短いものほど太くして重ねる（1本ずつつなぐと、つなぎ目がじゅずのように見えてしまう）
    const layers = 9;
    for (let k = 0; k < layers; k += 1) {
      const f = k / (layers - 1);
      const from = Math.floor(f * 0.86 * (n - 2));
      c.globalAlpha = 0.1 + f * 0.2;
      c.strokeStyle = f > 0.5 ? hot : cool;
      c.lineWidth = (1.6 + f * 8) * this.mag;
      c.beginPath();
      c.moveTo(this.trail[from]!.x, this.trail[from]!.y);
      for (let i = from + 1; i < n; i += 1) c.lineTo(this.trail[i]!.x, this.trail[i]!.y);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  private ballPoint(): { x: number; y: number; spin: number } {
    if (this.play) {
      const { trace, t } = this.play;
      const f = Math.min(trace.n - 1, t / DT);
      const i = Math.floor(f);
      const j = Math.min(trace.n - 1, i + 1);
      const jump = Math.hypot(trace.xs[j]! - trace.xs[i]!, trace.ys[j]! - trace.ys[i]!) > 20;
      const k = jump ? 0 : f - i;
      return { x: lerp(trace.xs[i]!, trace.xs[j]!, k), y: lerp(trace.ys[i]!, trace.ys[j]!, k), spin: t * 7 };
    }
    if (this.probeTrace) {
      const i = Math.min(this.probeTrace.n - 1, Math.floor(this.probeT / DT));
      return { x: this.probeTrace.xs[i]!, y: this.probeTrace.ys[i]!, spin: this.probeT * 7 };
    }
    const b = liePoint(this.world, this.lie);
    setClock(this.world, this.clock);
    return { ...b, spin: 0 };
  }

  private drawCurrentBall(c: CanvasRenderingContext2D): void {
    const lost = this.pause > 0 && !this.play && this.after !== null;
    if (lost) return;
    const b = this.ballPoint();
    if (!this.play && !this.probeTrace && !this.finished) {
      // ここから打つよ、の光の輪
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      c.strokeStyle = `rgba(255,255,255,${0.32 + pulse * 0.3})`;
      c.lineWidth = 1.6 * this.mag;
      c.beginPath();
      c.arc(b.x, b.y, (12 + pulse * 3) * this.mag, 0, Math.PI * 2);
      c.stroke();
    }
    const pop = this.ballPop < 1 ? 1 + Math.sin(this.ballPop * Math.PI) * 0.6 : 1;
    drawBall(c, this.o.ball, b.x, b.y, (BALL_R + 1.6) * this.mag * (this.play ? 1 : pop), b.spin, this.time);
  }

  private onHome(c: CanvasRenderingContext2D, a: number, lift: number, body: () => void): void {
    const i = this.world.home;
    const r = this.world.r[i]! + lift;
    c.save();
    c.translate(this.world.x[i]! + Math.cos(a) * r, this.world.y[i]! + Math.sin(a) * r);
    c.rotate(a + Math.PI / 2);
    const k = Math.min(1.2, this.mag);
    c.scale(k, k);
    body();
    c.restore();
  }

  private drawHouse(c: CanvasRenderingContext2D): void {
    this.onHome(c, this.houseAngle, -2, () => {
      c.lineJoin = "round";
      c.fillStyle = "#fff3dc";
      c.strokeStyle = "#5a4330";
      c.lineWidth = 1.4;
      c.beginPath();
      c.rect(-10, -13, 20, 14);
      c.fill();
      c.stroke();
      c.fillStyle = "#4a3527";
      c.beginPath();
      c.moveTo(-4.5, 1);
      c.lineTo(-4.5, -5);
      c.arc(0, -5, 4.5, Math.PI, 0);
      c.lineTo(4.5, 1);
      c.closePath();
      c.fill();
      c.fillStyle = "#e4573d";
      c.beginPath();
      c.moveTo(-14, -11.5);
      c.lineTo(0, -24);
      c.lineTo(14, -11.5);
      c.closePath();
      c.fill();
      c.stroke();
    });
  }

  private drawDog(c: CanvasRenderingContext2D): void {
    const img = this.dogImages.get(this.dog.pose);
    if (!img?.complete || !img.naturalWidth) return;
    const run = this.dog.pose === "trot" || this.dog.pose === "walk";
    const bob = run ? Math.abs(Math.sin(this.time * 15)) * 2.4 : Math.sin(this.time * 2.2) * 0.35;
    const hop = this.dog.hop > 0 ? Math.abs(Math.sin(this.dog.hop * Math.PI * 4)) * 15 * this.dog.hop : 0;
    const h = DOG_H;
    const w = (h * img.naturalWidth) / img.naturalHeight;
    this.onHome(c, this.dog.a, bob + hop, () => {
      if (this.dog.flip) c.scale(-1, 1);
      c.drawImage(img, -w / 2, -h * 0.93, w, h);
      if (this.dog.caught && !this.probeTrace) drawBall(c, this.o.ball, -3, -h * 0.98 - Math.sin(this.time * 7) * 1.4, BALL_R + 1.6, this.time * 2, this.time);
    });
  }

  private drawSparks(c: CanvasRenderingContext2D, back: boolean): void {
    for (const s of this.sparks) {
      if ((s.kind === "ring") !== back) continue;
      const f = s.life / s.max;
      c.globalAlpha = Math.min(1, f * 1.6);
      if (s.kind === "ring") {
        c.strokeStyle = s.color;
        c.lineWidth = 3.4 * f;
        c.beginPath();
        c.arc(s.x, s.y, s.size * (1 - f * f) + 5, 0, Math.PI * 2);
        c.stroke();
        continue;
      }
      c.fillStyle = s.color;
      if (s.kind === "dot") {
        c.beginPath();
        c.arc(s.x, s.y, s.size * f + 0.4, 0, Math.PI * 2);
        c.fill();
      } else {
        c.save();
        c.translate(s.x, s.y);
        c.rotate(s.spin);
        if (s.kind === "paper") c.fillRect(-s.size / 2, (-s.size / 2) * Math.abs(Math.cos(s.spin * 1.3)), s.size, s.size * Math.abs(Math.cos(s.spin * 1.3)) + 0.4);
        else {
          c.beginPath();
          for (let i = 0; i < 8; i += 1) {
            const r = i % 2 ? s.size * 0.75 : s.size * 2.1;
            const a = (i / 8) * Math.PI * 2;
            c.lineTo(Math.cos(a) * r * (0.4 + f), Math.sin(a) * r * (0.4 + f));
          }
          c.closePath();
          c.fill();
        }
        c.restore();
      }
    }
    c.globalAlpha = 1;
  }

  private drawFloats(c: CanvasRenderingContext2D): void {
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const f of this.floats) {
      const life = f.big ? 1.6 : 1.15;
      const inn = Math.min(1, f.t / 0.14);
      const out = clamp((life - f.t) / 0.35, 0, 1);
      const size = this.mag * (f.big ? 21 : 14) * (0.6 + 0.4 * inn + Math.sin(inn * Math.PI) * 0.18);
      c.globalAlpha = out;
      c.font = `900 ${size}px ${this.font}`;
      c.lineWidth = (f.big ? 5 : 3.6) * this.mag;
      c.strokeStyle = "rgba(20,16,46,0.8)";
      c.lineJoin = "round";
      c.strokeText(f.text, f.x, f.y - f.t * 13);
      c.fillStyle = f.color;
      c.fillText(f.text, f.x, f.y - f.t * 13);
    }
    c.globalAlpha = 1;
  }

  /** 球が画面の外へ出たとき、ふちに場所を出す */
  private drawFinder(c: CanvasRenderingContext2D, cam: Camera): void {
    if (!this.play && !this.probeTrace) return;
    const b = this.ballPoint();
    const x = cam.ox + b.x * cam.s;
    const y = cam.oy + b.y * cam.s;
    const m = 20;
    const top = Math.min(this.insets.top, 90);
    const bottom = this.H - Math.min(this.insets.bottom, 60);
    if (x > -4 && x < this.W + 4 && y > top - 30 && y < bottom + 30) return;
    const ex = clamp(x, m, this.W - m);
    const ey = clamp(y, top + m, bottom - m);
    const a = Math.atan2(y - ey, x - ex);
    c.fillStyle = "rgba(255,255,255,0.92)";
    c.beginPath();
    c.arc(ex, ey, 13, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(ex + Math.cos(a) * 21, ey + Math.sin(a) * 21);
    c.lineTo(ex + Math.cos(a + 0.6) * 12, ey + Math.sin(a + 0.6) * 12);
    c.lineTo(ex + Math.cos(a - 0.6) * 12, ey + Math.sin(a - 0.6) * 12);
    c.closePath();
    c.fill();
    drawBall(c, this.o.ball, ex, ey, 8, b.spin, this.time);
  }

  /* ---------- WebGL が使えない端末のための、かんたんな絵 ---------- */

  private drawFlatSky(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(0, 0, 0, this.canvas.height);
    this.o.sky.forEach((color, i) => g.addColorStop(i / 2, color));
    c.fillStyle = g;
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private drawFlatBodies(c: CanvasRenderingContext2D): void {
    const color = { mikan: "#ff9d3c", suika: "#4fa552", daifuku: "#ffe4ea", temari: "#e2527a", dango: "#fff3c4", ume: "#d33a4a", mame: "#120d1c", home: "#7cc455" } as const;
    const disc = (x: number, y: number, r: number, fill: string) => {
      const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.35, fill);
      g.addColorStop(1, fill);
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    };
    for (const q of this.o.course.clouds) {
      c.globalAlpha = 0.5;
      disc(q.x, q.y, q.r, "#ffc6e0");
      c.globalAlpha = 1;
    }
    for (const [i, w] of this.o.course.warps.entries()) for (const [x, y] of [[w.ax, w.ay], [w.bx, w.by]] as const) {
      c.strokeStyle = i % 2 ? "#6fae54" : "#d9a066";
      c.lineWidth = 7;
      c.beginPath();
      c.arc(x, y, 16, 0, Math.PI * 2);
      c.stroke();
    }
    this.o.course.bodies.forEach((b, i) => disc(this.world.x[i]!, this.world.y[i]!, b.r, color[b.k]));
    const got = this.gotNow();
    this.o.course.stars.forEach((s, i) => {
      if (!(got & (1 << i))) disc(s.x, s.y, 8, STAR_COLORS[i % 3]!);
    });
  }
}
