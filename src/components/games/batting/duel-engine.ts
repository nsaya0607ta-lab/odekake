/**
 * ピッチャーの試合の進行と、画面（three.js）
 * =============================================================
 * ・球場・音・球・花火は、打席のエンジン（engine.ts）から借りる（lend / host）。カメラと人は、こちらで持つ
 * ・投げた瞬間に、その1球の結果（打者の振り・打球・守備・点）は全部決まっている（match.ts の throwPitch）。画面は、それをなぞるだけ
 * ・操作は打席と同じ考えかた：指をすべらせたぶんだけねらいが動き、はなすと投げはじめる。もう一度タップした瞬間に、球が手をはなれる
 */
import * as THREE from "three";
import { ZONE } from "@/lib/games/batting/config";
import { flightAt } from "@/lib/games/batting/flight";
import { markAt, PITCH_KINDS, pitchAt, pitchTime } from "@/lib/games/batting/pitch";
import type { Guess } from "@/lib/games/batting/pitching/batter-ai";
import { along, ballAt, type Play } from "@/lib/games/batting/pitching/defense";
import { BASES, NINE, POSITIONS, type PosId } from "@/lib/games/batting/pitching/field";
import { batterOf, guessOf, lineupOf, newMatch, throwPitch, type Match, type Turn } from "@/lib/games/batting/pitching/match";
import { TEAMS, teamOf, type TeamId } from "@/lib/games/batting/pitching/teams";
import { AIM_AREA, HAND, PERFECT, releaseWindow, throwOf, TOO_LATE, windupTime } from "@/lib/games/batting/pitching/throwing";
import type { Hand, Pitch, PitchKind } from "@/lib/games/batting/types";
import type { Guest, Stage } from "./engine";
import { bodyOf, Figure, type Look } from "./figure";
import { Hitter } from "./hitter";
import { boasting, catching, cheer, facing, GUARD, gutsy, judging, leading, mirror, pitching, ready, running, setting, sorry, squat, throwing, type Pose } from "./poses3d";

export type DuelPlan = { team: TeamId; hand: Hand; kinds: readonly PitchKind[]; kind: PitchKind; ease: boolean; seed: number };

export type DuelEvents = {
  /** つぎの1球を投げられる。bubble は、打者の頭の上（画面の px） */
  onAim: (m: Match, guess: Guess, bubble: { x: number; y: number }) => void;
  onHold: (on: boolean) => void;
  onWindup: () => void;
  onKind: (k: PitchKind) => void;
  onRelease: (t: Turn) => void;
  /** 打たれた瞬間 */
  onHit: (t: Turn) => void;
  /** 審判の声・打球の結果 */
  onCall: (t: Turn, m: Match) => void;
  onClear: () => void;
  /** 打席に新しい人・チェンジ・試合のおわり */
  onBatter: (m: Match) => void;
  onChange: (m: Match) => void;
  onOver: (m: Match, turns: readonly Turn[]) => void;
  onEnd: () => void;
};

type Phase = "off" | "lobby" | "intro" | "enter" | "aim" | "windup" | "pitch" | "mitt" | "freeze" | "field" | "close" | "change" | "finale";

const LAG = 0.025;
/** 投げるときのカメラ：ピッチャーのずっとうしろから、望遠で。横長の画面では、投手を横にずらして低くとる */
const CAM = { tall: { x: 2.8, y: 9, z: -85 }, wide: { x: 6.4, y: 6, z: -85 } };
/** ミットのまんなか（手首から） */
const POCKET = 0.09;
/** ホームのところで、画面のはばに何 m うつすか */
const WIDE = 2.72;
/** 指 1px で、ねらいが何 m 動くか（速く動かすと fast 倍） */
const SLIDE = { meter: 0.0042, fast: 1.7, from: 60, to: 420 };
/** リリースの輪：合うところの半径と、ちぢむ速さ（m/秒） */
const RING = { r: 0.088, speed: 0.44 };
/** ミットに入るところ */
const MITT_Z = 0.74;
const MOUND_Z = -18.44;
/** バットを振りはじめてから、当たるまで（秒） */
const LEAD = 0.17;
const HOME_COAT = { coat: "#d9402f", dark: "#a92c22", pants: "#26406e" };
/** なかまのフレブルの毛色：クリーム・フォーン・ブリンドル */
const FURS = {
  cream: { fur: "#fbf1e0", shade: "#e3d2bd", patch: "#b5a79e" },
  fawn: { fur: "#e9c795", shade: "#cfa670", patch: "#8e6d52" },
  brindle: { fur: "#8b7d78", shade: "#6d605c", patch: "#fbf1e0" },
} as const;
const FUR_OF: Record<PosId, keyof typeof FURS> = { p: "cream", c: "fawn", "1b": "brindle", "2b": "cream", "3b": "fawn", ss: "brindle", lf: "fawn", cf: "cream", rf: "brindle" };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);
const V = () => new THREE.Vector3();

type Man = { id: PosId; fig: Figure; step: number; x: number; z: number; yaw: number };
type Shot = { pos: THREE.Vector3; look: THREE.Vector3; fov: number };

export class DuelEngine implements Guest {
  readonly camera = new THREE.PerspectiveCamera(6, 1, 0.5, 2400);
  private root = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private bodies = new Map<string, THREE.BufferGeometry>();
  private men: Record<PosId, Man>;
  private hitter: Hitter;
  private runners: { fig: Figure; step: number }[] = [];
  private judge: Figure;
  private ballShadow: THREE.Mesh;

  private zone = new THREE.Group();
  private cursor = new THREE.Group();
  private dot: THREE.MeshBasicMaterial;
  private rim: THREE.MeshBasicMaterial;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private goal: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private path: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  private marks: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];

  private plan: DuelPlan | null = null;
  private match!: Match;
  private next: Match | null = null;
  private turn: Turn | null = null;
  private turns: Turn[] = [];
  private phase: Phase = "off";
  private since = 0;
  private time = 0;
  private last = 0;
  private size = { w: 1, h: 1 };
  private side = 1;
  private kind: PitchKind = "straight";
  private guess: Guess | null = null;
  private aim = { x: 0, y: 0.62 };
  private seen = { x: 0, y: 0.62 };
  private drag: { id: number; x: number; y: number; at: number; speed: number } | null = null;
  private mouse: { x: number; y: number } | null = null;
  private keys = new Set<string>();
  /** ふりかぶってからの秒と、はなすまでの長さ */
  private wt = 0;
  private dur = 1;
  /** 腕の動きの時計（早くはなしたら、追いつかせる） */
  private arm = -1;
  private gap = 0;
  private pt = 0;
  private flightTime = 1;
  private contactAt = 0;
  private swung = false;
  private called = false;
  private ft = 0;
  private resultAt = 0;
  private eventAt = 0;
  private tossAt = 0;
  private outAt = 0;
  private freeze = 0;
  private strike = 0;
  private out = 0;
  private mitt = V();
  private mittGoal = V();
  private ballPos = V();
  private p = V();
  private q = V();
  private shot: Shot = { pos: V(), look: V(), fov: 6 };
  private want: Shot = { pos: V(), look: V(), fov: 6 };
  private cut = true;
  private rush = false;
  private closed = false;
  private ended = false;
  private rival: TeamId | null = null;
  /** 相手が入れかわるときの、ひとはね（0〜1） */
  private hop = 1;

  constructor(private stage: Stage, private events: DuelEvents) {
    const { world } = stage;
    const blob = (w = 1, d = 0.8) => {
      const b = world.blob(0, 0, w, d, 0.6);
      this.root.add(b);
      return b;
    };
    this.men = Object.fromEntries(POSITIONS.map((id) => {
      const fig = new Figure(this.mate(id, id === "c" ? "mitt" : "left"), this.mat, blob());
      this.root.add(fig.root);
      return [id, { id, fig, step: 0, x: NINE[id].home.x, z: NINE[id].home.z, yaw: 0 }];
    })) as Record<PosId, Man>;
    const away = this.away("neko");
    this.hitter = new Hitter(away, this.mat, blob());
    this.root.add(this.hitter.root);
    for (let i = 0; i < 4; i += 1) {
      const fig = new Figure(away, this.mat, blob());
      this.runners.push({ fig, step: 0 });
      this.root.add(fig.root);
    }
    this.judge = new Figure(this.body("judge", { species: "panda", coat: "#3a4350", dark: "#232a34", pants: "#7d8794", fur: "#fbf9f3", shade: "#e8e4da", hat: "cap", glove: null }), this.mat, blob(1.1, 0.8));
    this.root.add(this.judge.root);
    this.ballShadow = blob(0.4, 0.4);

    /* ---- ゾーンと、ねらい ---- */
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
    const disc = (r: number, m: THREE.Material, order: number) => {
      const o = new THREE.Mesh(new THREE.CircleGeometry(r, 28), m);
      o.renderOrder = order;
      return o;
    };
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.062, 40), this.rim);
    rim.renderOrder = 18;
    this.cursor.add(disc(0.05, this.dot, 17), rim);
    for (const [x, y, w, h] of [[-0.032, 0, 0.026, 0.007], [0.032, 0, 0.026, 0.007], [0, 0.032, 0.007, 0.026], [0, -0.032, 0.007, 0.026]] as const) {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.rim);
      o.position.set(x, y, 0);
      o.renderOrder = 19;
      this.cursor.add(o);
    }
    this.goal = new THREE.Mesh(new THREE.RingGeometry(1, 1.28, 56), flat("#fff3b0", 0.6));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), flat("#ffffff", 1));
    this.goal.renderOrder = 20;
    this.ring.renderOrder = 21;
    for (let i = 0; i < 9; i += 1) this.path.push(new THREE.Mesh(new THREE.CircleGeometry(0.013, 14), flat("#ffffff", 0.8)));
    for (let i = 0; i < 9; i += 1) this.marks.push(new THREE.Mesh(new THREE.CircleGeometry(0.036, 20), flat("#ffffff", 0.7)));
    this.path.forEach((m) => (m.renderOrder = 16));
    this.marks.forEach((m) => (m.renderOrder = 13));
    this.root.add(this.zone, this.cursor, this.goal, this.ring, ...this.path, ...this.marks);
    this.root.visible = false;
    world.scene.add(this.root);
  }

  private body(key: string, look: Look): THREE.BufferGeometry {
    let g = this.bodies.get(key);
    if (!g) this.bodies.set(key, (g = bodyOf(look)));
    return g;
  }
  private mate(id: PosId, glove: Look["glove"]): THREE.BufferGeometry {
    const fur = FUR_OF[id];
    return this.body(`home-${fur}-${glove}`, { species: "frenchie", ...HOME_COAT, ...FURS[fur], hat: id === "c" ? "mask" : "cap", glove });
  }
  private away(team: TeamId): THREE.BufferGeometry {
    const t = teamOf(team);
    return this.body(`away-${team}`, { species: t.species, ...t.colors, hat: "helmet", glove: null });
  }

  /* ---------- 外から呼ぶもの ---------- */

  start(plan: DuelPlan): void {
    this.plan = plan;
    this.match = newMatch(plan.team, plan.seed, plan.hand, plan.kinds);
    this.next = null;
    this.turn = null;
    this.turns = [];
    this.side = plan.hand === "right" ? 1 : -1;
    this.aim = { x: 0, y: 0.62 };
    this.seen = { ...this.aim };
    this.closed = this.ended = false;
    this.rush = false;
    this.drag = this.mouse = null;
    this.keys.clear();
    this.setKind(plan.kind);
    const body = this.away(plan.team);
    this.hitter.figure.wear(body);
    for (const r of this.runners) r.fig.wear(body);
    const glove = plan.hand === "right" ? "left" : "right";
    this.men.p.fig.wear(this.mate("p", glove));
    this.root.visible = true;
    this.stage.ball.setGold(false);
    this.stage.world.crowd.quiet();
    this.home();
    this.go("intro");
    this.cut = true;
    this.hitter.setHand(batterOf(this.match).hand);
    this.hitter.set("stand");
    this.board("プレイボール！");
    this.events.onBatter(this.match);
  }

  leave(): void {
    this.plan = null;
    this.phase = "off";
    this.root.visible = false;
    this.stage.ball.mesh.visible = false;
    this.stage.fx.tail.mesh.visible = false;
  }

  /** ひとやすみ：投げはじめていたら、かまえにもどす */
  rest(): void {
    this.drag = null;
    this.keys.clear();
    this.last = 0;
    if (this.phase === "windup") this.toAim();
  }

  /** 投げる球をえらぶ。投げている最中は、変えられない（false） */
  setKind(kind: PitchKind): boolean {
    if (this.phase === "windup" || this.phase === "pitch") return false;
    this.kind = kind;
    this.dot.color.set(throwOf(kind).color);
    return true;
  }

  dispose(): void {
    this.stage.world.scene.remove(this.root);
    for (const g of this.bodies.values()) g.dispose();
    this.mat.dispose();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (m.isMesh && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh) m.geometry.dispose();
    });
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.camera.aspect = w / h;
    this.cut = true;
  }

  /** ロビー：マウンドで、相手とにらみあう */
  lobby(team: TeamId, hand: Hand): void {
    const change = this.phase === "lobby" && this.rival !== team;
    this.plan = null;
    this.match = newMatch(team, 1, hand, []);
    this.side = hand === "right" ? 1 : -1;
    this.rival = team;
    this.men.p.fig.wear(this.mate("p", hand === "right" ? "left" : "right"));
    this.runners[0]!.fig.wear(this.away(team));
    this.root.visible = true;
    if (this.phase !== "lobby") {
      this.go("lobby");
      this.cut = true;
    }
    this.hop = change ? 0 : 1;
    this.stage.world.crowd.quiet();
    this.stage.fx.clearLater();
    this.board("対戦！");
  }

  /** 相手チームの顔（カードにはる絵） */
  portraits(size = 120): Map<TeamId, string> {
    const out = new Map<TeamId, string>();
    let r: THREE.WebGLRenderer;
    try {
      r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      return out;
    }
    r.setPixelRatio(2);
    r.setSize(size, size, false);
    const scene = new THREE.Scene();
    const key = new THREE.DirectionalLight("#fff4dc", 2.2);
    key.position.set(-1.4, 2.4, 3);
    scene.add(new THREE.HemisphereLight("#ffffff", "#a99a84", 1.8), key);
    const cam = new THREE.OrthographicCamera(-0.46, 0.46, 0.46, -0.46, 0.1, 10);
    cam.position.set(0, 1.36, 4);
    for (const t of TEAMS) {
      const fig = new Figure(this.away(t.id), this.mat);
      fig.place(0, 0, -0.3);
      fig.pose(boasting(0.6));
      scene.add(fig.root);
      r.render(scene, cam);
      out.set(t.id, r.domElement.toDataURL("image/png"));
      scene.remove(fig.root);
    }
    r.dispose();
    r.forceContextLoss();
    return out;
  }

  /* ---------- 入力 ---------- */

  private clock(stamp: number): number {
    return this.wt + clamp((stamp - this.last) / 1000, -0.05, 0.05) - LAG;
  }

  pointerDown(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    if (this.phase === "windup") {
      this.fire(stamp);
      return;
    }
    if (this.phase === "aim") {
      if (mouse) {
        this.windup();
        return;
      }
      if (this.drag) return;
      this.drag = { id, x, y, at: stamp, speed: 0 };
      this.events.onHold(true);
      return;
    }
    this.skip();
  }

  pointerMove(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    if (this.phase !== "aim") {
      if (mouse) this.mouse = { x, y };
      return;
    }
    if (mouse) {
      if (this.mouse) this.slide(x - this.mouse.x, y - this.mouse.y, 1);
      this.mouse = { x, y };
      return;
    }
    const d = this.drag;
    if (!d || d.id !== id) return;
    const dx = x - d.x;
    const dy = y - d.y;
    const dt = Math.max(1, stamp - d.at);
    d.speed += ((Math.hypot(dx, dy) / dt) * 1000 - d.speed) * Math.min(1, dt / 40);
    d.x = x;
    d.y = y;
    d.at = stamp;
    this.slide(dx, dy, 1 + (SLIDE.fast - 1) * smooth(clamp((d.speed - SLIDE.from) / (SLIDE.to - SLIDE.from), 0, 1)));
  }

  pointerUp(id: number, stamp: number, cancelled: boolean): void {
    if (this.drag?.id !== id) return;
    this.drag = null;
    this.events.onHold(false);
    if (!cancelled && this.phase === "aim") this.windup();
    void stamp;
  }

  key(code: string, down: boolean, stamp: number): boolean {
    const arrow = code.startsWith("Arrow");
    if (arrow) {
      if (down) this.keys.add(code);
      else this.keys.delete(code);
      return true;
    }
    if (!down) return false;
    const n = /^Digit([1-9])$/.exec(code);
    if (n) {
      const k = this.plan?.kinds[Number(n[1]) - 1];
      if (k && this.phase === "aim") {
        this.setKind(k);
        this.events.onKind(k);
      }
      return true;
    }
    if (code !== "Space" && code !== "Enter") return false;
    if (this.phase === "windup") this.fire(stamp);
    else if (this.phase === "aim") this.windup();
    else this.skip();
    return true;
  }

  /** 画面の右は、ホームのほうを向くと x のマイナス */
  private slide(dx: number, dy: number, rate: number): void {
    const m = SLIDE.meter * rate;
    this.aim.x = clamp(this.aim.x - dx * m, -AIM_AREA.x, AIM_AREA.x);
    this.aim.y = clamp(this.aim.y - dy * m, AIM_AREA.low, AIM_AREA.high);
  }

  /** 待ち時間をとばす（結果を見たあとだけ） */
  private skip(): void {
    if (this.phase === "intro" || this.phase === "close" || this.phase === "change") this.since += 9;
    else if (this.phase === "mitt" || this.phase === "field") this.rush = true;
    else if (this.phase === "finale" && this.since > 1.2) this.since += 9;
  }

  /* ---------- 進行 ---------- */

  private go(phase: Phase): void {
    this.phase = phase;
    this.since = 0;
  }

  /** みんなを、守るところへ */
  private home(): void {
    for (const id of POSITIONS) {
      const m = this.men[id];
      const h = NINE[id].home;
      m.x = h.x;
      m.z = h.z;
      m.step = 0;
      m.yaw = id === "c" ? Math.PI : Math.atan2(-h.x, -h.z);
    }
    this.arm = -1;
  }

  private walkIn(): void {
    this.hitter.setHand(batterOf(this.match).hand);
    this.hitter.set("walk");
    this.hitter.tension = 0;
    this.home();
    this.cut = true;
    this.board("");
    this.events.onBatter(this.match);
    this.go("enter");
  }

  private toAim(): void {
    this.go("aim");
    this.arm = -1;
    this.home();
    this.rush = false;
    this.hitter.tension = 0;
    this.hitter.set("stand");
    this.guess = guessOf(this.match);
    // 待っている球が顔に出る人は、バットのゆれにも出る
    this.hitter.waggle = !this.guess.show ? 1 : this.guess.pace === "fast" ? 1.9 : 0.55;
    this.hitter.figure.root.updateWorldMatrix(true, true);
    this.moveCamera(0);
    this.hitter.figure.top(this.p).project(this.camera);
    this.events.onAim(this.match, this.guess, { x: ((this.p.x + 1) / 2) * this.size.w, y: ((1 - this.p.y) / 2) * this.size.h });
    if (this.match.strikes === 2 && this.match.balls === 3) this.stage.audio.clap();
  }

  private windup(): void {
    this.go("windup");
    this.wt = 0;
    this.arm = 0;
    this.gap = 0;
    this.dur = windupTime(this.kind, this.match.bases.some(Boolean));
    this.stage.audio.wind(this.dur);
    this.events.onWindup();
  }

  private fire(stamp: number): void {
    const err = this.clock(stamp) - this.dur;
    // ふりかぶってすぐの、二度おしは気にしない
    if (this.plan!.ease || err < -0.3) return;
    this.release(err > TOO_LATE ? null : err);
  }

  private release(err: number | null): void {
    const { match, turn } = throwPitch(this.match, { kind: this.kind, aim: { ...this.aim }, err });
    this.next = match;
    this.turn = turn;
    this.turns.push(turn);
    this.gap = this.dur - this.wt;
    this.pt = 0;
    this.swung = this.called = false;
    this.flightTime = pitchTime(turn.pitch);
    const late = turn.reaction.swing?.err ?? 0;
    this.contactAt = this.flightTime + (turn.flight ? clamp(late, -0.03, 0.03) : Math.max(late, LEAD - this.flightTime));
    const perfect = turn.grade === "perfect";
    const color = throwOf(this.kind).color;
    this.stage.fx.setTail(perfect ? "#fff6cf" : "#ffffff", color, perfect ? 0.95 : 0.6);
    this.stage.audio.sling(this.flightTime, perfect);
    const [ax, ay, az] = PITCH_KINDS[this.kind].spin;
    this.stage.ball.setAxis(-ax, ay * this.side, az);
    this.go("pitch");
    this.events.onRelease(turn);
  }

  /** この1球のあと、どこへ進むか */
  private after(): void {
    const t = this.turn!;
    this.match = this.next!;
    this.next = null;
    this.rush = false;
    this.events.onClear();
    if (this.match.over) {
      this.finale();
      return;
    }
    if (t.change) {
      this.home();
      this.cut = true;
      this.go("change");
      this.stage.audio.praise(1);
      this.stage.audio.cheer(0.5, 1.4);
      this.stage.world.crowd.cheer(0.7, 1.8);
      this.board("チェンジ！");
      this.events.onChange(this.match);
      return;
    }
    if (t.finish) this.walkIn();
    else {
      this.cut = this.phase === "field";
      this.toAim();
    }
  }

  private finale(): void {
    const { runs } = this.match;
    const good = runs <= lineupOf(this.match).medals[0];
    this.cut = true;
    this.go("finale");
    this.home();
    if (!this.closed) {
      this.closed = true;
      this.events.onOver(this.match, this.turns);
    }
    this.board(runs === 0 ? "完封！" : good ? "ナイスピッチ！" : "ゲームセット");
    const { audio, fx, world, calm } = this.stage;
    if (!good) {
      audio.groan();
      return;
    }
    audio.praise(runs === 0 ? 3 : 2);
    audio.cheer(1, 3);
    world.crowd.cheer(1, 4);
    world.celebrate(this.stage.clock() + 4);
    fx.confetti(0, 5, MOUND_Z, calm ? 40 : 160, 6, 0.2);
    if (runs === 0) for (let i = 0; i < (calm ? 2 : 6); i += 1) fx.firework((i - 2.5) * 26, 44 + (i % 3) * 10, -150, 0.9, 0.2 + i * 0.3);
  }

  /* ---------- 1コマ ---------- */

  frame(dt: number, stamp: number): void {
    this.last = stamp;
    if (this.phase === "off") return;
    this.time += dt;
    this.since += dt;
    if (this.phase === "lobby") {
      this.greet(dt);
      return;
    }
    this.step(dt);
    if (!this.plan) return;
    this.moveKeys(dt);
    this.moveMen(dt);
    this.moveCamera(dt);
    this.moveBall(dt);
    this.moveGuide(dt);
  }

  private greet(dt: number): void {
    this.hop = Math.min(1, this.hop + dt / 0.42);
    const jump = Math.sin(this.hop * Math.PI);
    for (const id of POSITIONS) this.men[id].fig.show(id === "p");
    this.runners.forEach((r, i) => r.fig.show(i === 0));
    this.hitter.root.visible = this.hitter.figure.shadow!.visible = false;
    this.judge.show(false);
    this.zone.visible = this.cursor.visible = this.goal.visible = this.ring.visible = this.ballShadow.visible = false;
    for (const m of [...this.path, ...this.marks]) m.visible = false;
    this.stage.ball.mesh.visible = this.stage.shadow.visible = this.stage.fx.tail.mesh.visible = false;
    const p = this.men.p.fig;
    p.place(-0.72, MOUND_Z, 0.3);
    p.pose(this.side > 0 ? facing(this.time) : mirror(facing(this.time)));
    const r = this.runners[0]!.fig;
    r.place(0.72, MOUND_Z, -0.3 + (1 - this.hop) * 3, jump * 0.34);
    r.pose(boasting(this.time));
    this.moveCamera(dt);
  }

  private moveKeys(dt: number): void {
    if (this.phase !== "aim" || !this.keys.size) return;
    const v = 0.55 * dt;
    if (this.keys.has("ArrowLeft")) this.aim.x += v;
    if (this.keys.has("ArrowRight")) this.aim.x -= v;
    if (this.keys.has("ArrowUp")) this.aim.y += v;
    if (this.keys.has("ArrowDown")) this.aim.y -= v;
    this.aim.x = clamp(this.aim.x, -AIM_AREA.x, AIM_AREA.x);
    this.aim.y = clamp(this.aim.y, AIM_AREA.low, AIM_AREA.high);
  }

  private step(dt: number): void {
    const s = this.since;
    const t = this.turn;
    if (this.arm >= 0) this.arm += dt;
    if (this.phase === "intro") {
      if (s > 2.1) {
        this.cut = true;
        this.toAim();
      }
    } else if (this.phase === "enter") {
      if (s > 0.9) this.toAim();
    } else if (this.phase === "windup") {
      this.wt += dt;
      this.hitter.tension = smooth(clamp(this.wt / this.dur, 0, 1));
      if (this.plan!.ease && this.wt >= this.dur) this.release(releaseWindow(this.match.stamina) * 0.42);
      else if (this.wt > this.dur + TOO_LATE + LAG) this.release(null);
    } else if (this.phase === "pitch") {
      this.pt += dt;
      const swing = t!.reaction.swing;
      if (swing && !this.swung && this.pt >= this.contactAt - LEAD) {
        this.swung = true;
        this.hitter.swing(swing.aim.x, swing.aim.y, LEAD, swing.err);
        if (!t!.flight) this.stage.audio.whiff();
      }
      if (t!.flight && this.pt >= this.contactAt) this.crack();
      else if (!t!.flight && this.pt >= this.mittAt) this.catchBall();
    } else if (this.phase === "mitt") {
      if (!this.called && s > (t!.reaction.swing ? 0.16 : 0.24)) this.call();
      const wait = t!.finish === "strikeout" || t!.finish === "looking" ? 0.55 : t!.finish ? 1.35 : 0.98;
      if (this.called && (s > wait || (this.rush && s > 0.4))) {
        if ((t!.finish === "strikeout" || t!.finish === "looking") && !this.next!.over && !this.stage.calm) this.closeUp();
        else this.after();
      }
    } else if (this.phase === "freeze") {
      this.freeze -= dt;
      if (this.freeze <= 0) {
        this.go("field");
        this.cut = true;
        this.ft = 0;
      }
    } else if (this.phase === "field") {
      this.field(dt);
    } else if (this.phase === "close") {
      if (s > 1.75) this.after();
    } else if (this.phase === "change") {
      if (s > 2.2) this.walkIn();
    } else if (this.phase === "finale") {
      if (s > 4.4 && !this.ended) {
        this.ended = true;
        this.events.onEnd();
      }
    }
  }

  private get mittAt(): number {
    return this.flightTime * 1.045;
  }

  /** ミットに入った */
  private catchBall(): void {
    const { audio, fx } = this.stage;
    const t = this.turn!;
    this.go("mitt");
    audio.mitt(t.pitch.speed, t.grade === "perfect");
    this.ballAtMitt(this.p);
    fx.sparkle(this.p.x, this.p.y, this.p.z - 0.12, t.grade === "perfect" ? 16 : 7, 1, "#fff0c4", 0.05);
    this.addMark(t.pitch);
  }

  private call(): void {
    const { audio, world } = this.stage;
    const t = this.turn!;
    const k = t.finish === "strikeout" || t.finish === "looking";
    this.called = true;
    this.strike = t.call === "ball" ? 0 : 1;
    this.out = k ? 1 : 0;
    audio.umpire(k ? 2 : t.call === "ball" ? 0 : 1);
    if (k) {
      this.hitter.set("sad");
      audio.cheer(0.65, 1.7);
      audio.praise(this.next!.tally.ks >= 5 || this.next!.outs === 0 ? 2 : 1);
      world.crowd.cheer(0.85, 2);
      this.board(t.finish === "looking" ? "見のがし三振" : "空振り三振！");
    } else if (t.finish === "walk") {
      audio.groan();
      this.board("フォアボール");
    }
    this.events.onCall(t, this.next!);
  }

  private closeUp(): void {
    this.go("close");
    this.cut = true;
    this.stage.fx.sparkle(this.side * 0.2, 1.7, MOUND_Z + 0.5, 30, 2.4, "#ffe08a", 0.09);
  }

  /** 打たれた瞬間 */
  private crack(): void {
    const { audio, fx } = this.stage;
    const t = this.turn!;
    const c = t.contact!;
    const { ev, la } = c.launch;
    const good = ev > 128 && la > -4;
    this.go("freeze");
    this.freeze = this.stage.calm ? 0.05 : good ? 0.15 : 0.08;
    audio.hit("wood", clamp((ev - 60) / 90, 0.2, 1), good && la > 12 && ev > 142);
    fx.impact(this.p.set(t.pitch.x, t.pitch.y, 0), good ? 0.5 : 0.22, "#ffd9a0");
    this.addMark(t.pitch);
    const play = t.play!;
    this.eventAt = this.tossAt = this.outAt = 0;
    this.called = false;
    this.resultAt = play.kind === "homer" ? (t.flight!.events.find((e) => e.type === "over")?.t ?? 2) + 0.1 : play.kind === "foul" ? 0.35 : play.outs.length ? play.outs[play.outs.length - 1]!.t + 0.08 : play.at.t + 0.25;
    if (play.kind !== "foul") {
      const men = [...play.runs].sort((a, b) => b.from - a.from);
      men.forEach((r, i) => (this.runners[i]!.step = 0));
    }
    for (const id of POSITIONS) this.men[id].step = 0;
    this.board("");
    this.events.onHit(t);
  }

  private field(dt: number): void {
    const { audio, fx, world, theme } = this.stage;
    const t = this.turn!;
    const play = t.play!;
    const f = t.flight!;
    this.ft += dt;
    const until = play.by === null ? f.time : play.at.t;
    while (this.eventAt < f.events.length && f.events[this.eventAt]!.t <= Math.min(this.ft, until)) {
      const e = f.events[this.eventAt]!;
      this.eventAt += 1;
      const far = Math.hypot(e.x, e.z);
      if (e.type === "bounce") {
        audio.bounce(e.speed * clamp(1.25 - far / 130, 0.3, 1));
        fx.dust(e.x, e.z, `#${(far > 86 || far < 45 ? theme().dirt : theme().grassB).getHexString()}`, clamp(e.speed / 30, 0.2, 1));
      } else if (e.type === "fence") {
        audio.fence();
        fx.sparkle(e.x, e.y, e.z, 14, 5, "#ffffff", 0.5);
      } else if (e.type === "over") {
        // 相手のホームラン。応援席の一角だけが、わっとわく
        audio.groan();
        audio.cheer(0.35, 1.8);
        world.crowd.focus(e.x, e.z, 3);
        fx.confetti(e.x, e.y + 2, e.z, 40, 9, 0.8);
      }
    }
    // 捕る・投げる・塁につく音
    const grabs = [play.at.t, ...play.tosses.map((s) => s.t1)];
    if (play.by !== null) while (this.tossAt < grabs.length && grabs[this.tossAt]! <= this.ft) {
      audio.glove();
      this.tossAt += 1;
    }
    while (this.outAt < play.outs.length && play.outs[this.outAt]!.t <= this.ft) {
      this.outAt += 1;
      audio.umpire(1);
    }
    if (!this.called && this.ft >= this.resultAt) {
      this.called = true;
      const good = play.outs.length > 0;
      if (good) {
        audio.cheer(play.outs.length > 1 ? 0.8 : 0.4, 1.4);
        world.crowd.cheer(play.outs.length > 1 ? 1 : 0.6, 1.6);
        if (play.outs.length > 1 || play.kind === "liner") audio.praise(play.outs.length > 1 ? 2 : 1);
        fx.sparkle(this.ballPos.x, this.ballPos.y + 0.4, this.ballPos.z, 20, 3, "#ffe08a", 0.3);
      } else if (play.kind !== "foul" && play.kind !== "homer") audio.groan();
      this.board(play.outs.length > 1 ? "ダブルプレー！" : good ? "アウト！" : play.kind === "homer" ? "ホームラン" : play.kind === "foul" ? "ファウル" : "ヒット");
      this.events.onCall(t, this.next!);
    }
    const stay = play.kind === "foul" ? 0.75 : play.kind === "homer" ? 2 : 1.15;
    const end = play.kind === "foul" ? this.resultAt : Math.max(this.resultAt, Math.min(play.end, this.resultAt + 3.2));
    if (this.called && (this.ft > end + stay || (this.rush && this.ft > this.resultAt + 0.45))) this.after();
  }

  /* ---------- 人の動き ---------- */

  private pitcherPose(): Pose {
    const pose = this.arm < 0 ? setting(this.time) : pitching(this.arm + (this.phase === "windup" ? 0 : this.gap * Math.min(1, this.pt / 0.07 + (this.phase === "pitch" ? 0 : 1))), this.dur);
    return this.side > 0 ? pose : mirror(pose);
  }

  private moveMen(dt: number): void {
    const { phase, men, turn } = this;
    const play = turn?.play ?? null;
    const live = phase === "field" && !!play;
    const wide = live || phase === "intro" || phase === "change" || phase === "finale";

    /* ---- 野手 ---- */
    for (const id of POSITIONS) {
      const m = men[id];
      const always = id === "p" || id === "c";
      m.fig.show(always || wide);
      if (!always && !wide) continue;
      if (phase === "finale") {
        this.gather(m, dt);
        continue;
      }
      if (live) {
        this.defend(m, play, dt);
        continue;
      }
      if (id === "p") {
        m.fig.place(0, MOUND_Z, 0);
        if (phase === "close") m.fig.pose(this.side > 0 ? this.offset(gutsy(this.since), 1.12) : mirror(this.offset(gutsy(this.since), 1.12)));
        else m.fig.pose(this.pitcherPose());
      } else if (id === "c") this.moveCatcher(dt);
      else {
        m.fig.place(m.x, m.z, m.yaw);
        m.fig.pose(phase === "change" ? cheer(this.time, m.x) : ready(this.time, m.x));
      }
    }

    /* ---- 打者・ランナー ---- */
    const batting = phase !== "field" && phase !== "change" && phase !== "finale" && phase !== "close";
    const walked = phase === "mitt" && turn?.finish === "walk" && this.since > 0.7;
    this.hitter.root.visible = batting && !walked;
    this.hitter.figure.shadow!.visible = batting && !walked;
    this.judge.show(true);
    if (batting) this.hitter.update(phase === "freeze" ? 0 : dt, this.time);
    if (batting) this.hitter.figure.shadow!.position.x = this.hitter.figure.root.position.x * this.hitter.root.scale.x;
    this.moveRunners(live ? play : null, dt, phase === "change" || phase === "finale");

    /* ---- 審判 ---- */
    this.strike = Math.max(0, this.strike - (phase === "mitt" ? 0 : dt * 3));
    this.out = Math.max(0, this.out - (phase === "mitt" ? 0 : dt * 3));
    const up = phase === "mitt" && this.called ? Math.min(1, (this.since - 0.16) / 0.16) : 1;
    this.judge.place(live ? 2.6 : -0.42 * this.hitter.root.scale.x * -1, live ? 3.4 : 2.35, live ? Math.PI * 0.9 : Math.PI);
    this.judge.pose(judging(this.strike * up, this.out * up, this.time));
  }

  /** 投げおわった場所（マウンドの前）に、体の形をずらす */
  private offset(p: Pose, z: number): Pose {
    const o = [...p];
    for (const i of [2, 14, 17, 20, 23]) o[i]! += z;
    return o;
  }

  private get eye(): { x: number; y: number; z: number } {
    return this.size.h > this.size.w ? CAM.tall : CAM.wide;
  }

  private moveCatcher(dt: number): void {
    const m = this.men.c;
    const pitch = this.turn?.pitch;
    // ねらいにミットをかまえて、球が来たら、ほんとうに来るところへ動かす
    // （カメラから見て、ねらいのしるしとぴったり重なるところ）
    const eye = this.eye;
    this.mittGoal.set(this.aim.x + (eye.x * this.side * MITT_Z) / -eye.z, this.aim.y - (eye.y * MITT_Z) / -eye.z, MITT_Z);
    if ((this.phase === "pitch" || this.phase === "mitt" || this.phase === "freeze") && pitch) {
      const k = smooth(clamp((this.pt / this.flightTime - 0.5) / 0.42, 0, 1));
      pitchAt(pitch, this.mittAt, this.p);
      this.mittGoal.lerp(this.p.set(this.p.x, this.p.y, MITT_Z), k);
      this.mitt.lerp(this.mittGoal, 1 - Math.exp(-dt * 34));
    } else this.mitt.lerp(this.mittGoal, 1 - Math.exp(-dt * 10));
    const x = this.mitt.x * 0.55;
    m.fig.place(x, NINE.c.home.z, Math.PI);
    const rise = clamp((this.mitt.y - 0.85) / 0.5, 0, 1);
    const low = smooth(clamp((0.56 - this.mitt.y) / 0.2, 0, 1));
    const dir = (m.fig.gloveDir = this.q.set(-(this.mitt.x - x) * 0.8 + low * 0.5, 0.95 - low * 1.35, 0.25).normalize());
    // 捕った球の勢いで、ミットが少しうしろへ
    const push = this.phase === "mitt" ? Math.exp(-this.since * 16) * 0.1 : 0;
    m.fig.pose(squat([-(this.mitt.x - x) - dir.x * POCKET, this.mitt.y - dir.y * POCKET, NINE.c.home.z - this.mitt.z - push - dir.z * POCKET], this.time, rise));
  }

  /** 打球が飛んでいるあいだの、守る人の1人 */
  private defend(m: Man, play: Play, dt: number): void {
    const t = this.ft;
    const before = { x: m.x, z: m.z };
    const at = along(play.moves[m.id], t, { x: 0, z: 0 });
    const moved = Math.hypot(at.x - before.x, at.z - before.z);
    m.x = at.x;
    m.z = at.z;
    const speed = dt > 0 ? moved / dt : 0;
    m.step += moved;
    m.fig.gloveDir = null;
    const b = this.ballPos;
    let yaw = Math.atan2(b.x - m.x, b.z - m.z);
    let pose: Pose;
    const toss = play.tosses.find((s) => s.from === m.id && t > s.t0 - 0.42 && t < s.t0 + 0.4);
    const catches = [play.by === m.id ? play.at.t : null, ...play.tosses.filter((s) => s.to === m.id).map((s) => s.t1)].find((c) => c !== null && Math.abs(t - c) < 0.42) ?? null;
    if (toss && (catches === null || t > catches + 0.16)) {
      yaw = Math.atan2(toss.b.x - m.x, toss.b.z - m.z);
      pose = throwing(t - toss.t0);
    } else if (catches !== null && (speed < 3 || t > catches - 0.2)) {
      const k = 1 - Math.max(0, Math.abs(t - catches) - 0.12) / 0.3;
      const high = t < catches ? b.y : 0.9;
      // 体がとどかないぶんは、うでをのばす
      const far = play.by === m.id && Math.abs(play.at.t - catches) < 0.01 ? clamp(Math.hypot(play.at.x - m.x, play.at.z - m.z), 0.42, 0.78) : 0.42;
      pose = catching([0.12, clamp(high, 0.14, 1.75), far], k);
      if (speed > 1) yaw = Math.atan2(at.x - before.x, at.z - before.z);
    } else if (speed > 0.6) {
      yaw = Math.atan2(at.x - before.x, at.z - before.z);
      pose = running(m.step);
    } else if (this.called && play.outs.length > 1) pose = cheer(this.time, m.x);
    else if (this.called && m.id === play.by && play.outs[0]?.base === 0 && t > play.at.t + 0.42 && !play.tosses.length) {
      // むずかしい打球を捕った人は、カメラのほうを向いてガッツポーズ
      yaw = Math.atan2(this.camera.position.x - m.x, this.camera.position.z - m.z);
      pose = gutsy(t - play.at.t - 0.42);
    }
    else if (m.id === "p" && play.moves.p.length === 1) {
      m.fig.place(0, MOUND_Z, 0);
      m.fig.pose(this.called && play.kind === "homer" ? this.offset(sorry(t - this.resultAt, this.time), 1.12) : this.side > 0 ? GUARD : mirror(GUARD));
      return;
    } else pose = ready(this.time, m.x);
    const turn = Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw));
    m.yaw += turn * (1 - Math.exp(-dt * 16));
    m.fig.place(m.x, m.z, m.yaw);
    m.fig.pose(m.id === "p" && this.side < 0 ? mirror(pose) : pose);
  }

  private moveRunners(play: Play | null, dt: number, hide: boolean): void {
    const used = new Set<number>();
    if (play && play.kind !== "foul") {
      [...play.runs].sort((a, b) => b.from - a.from).forEach((r, i) => {
        const o = this.runners[i]!;
        used.add(i);
        const at = along(r.path, this.ft, { x: 0, z: 0 });
        const was = along(r.path, Math.max(0, this.ft - 0.04), { x: 0, z: 0 });
        const next = along(r.path, this.ft + 0.05, { x: 0, z: 0 });
        const moving = Math.hypot(next.x - was.x, next.z - was.z) > 0.12;
        const home = r.to === 4 && Math.hypot(at.x, at.z) < 0.4 && this.ft > 2;
        o.fig.show(!home || this.ft < r.path[r.path.length - 1]!.t + 1);
        // 打者は、打席から走りだす
        const start = r.from === 0 ? Math.exp(-this.ft * 1.7) : 0;
        const x = at.x + (batterOf(this.match).hand === "right" ? -0.9 : 0.9) * start;
        o.step += Math.hypot(at.x - was.x, at.z - was.z) * (dt / 0.04);
        const yaw = moving ? Math.atan2(next.x - was.x, next.z - was.z) : Math.atan2(this.ballPos.x - at.x, this.ballPos.z - at.z);
        o.fig.place(x, at.z, yaw);
        const dead = r.out !== null && this.ft > r.out;
        o.fig.pose(dead ? sorry(this.ft - r.out!, this.time) : moving ? running(o.step) : home ? cheer(this.time, i) : leading(this.time, 0));
      });
    } else if (!hide && this.phase !== "intro") {
      this.match.bases.forEach((r, i) => {
        if (!r) return;
        used.add(i);
        const a = BASES[i + 1]!;
        const b = BASES[(i + 2) % 4]!;
        const k = 0.125;
        const { fig } = this.runners[i]!;
        fig.show(true);
        fig.place(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, Math.atan2(-a.x, -a.z));
        fig.pose(leading(this.time, 1));
      });
    }
    this.runners.forEach((o, i) => !used.has(i) && o.fig.show(false));
  }

  /** 試合のおわり：マウンドに集まる（打たれすぎたら、ぽつんと） */
  private gather(m: Man, dt: number): void {
    const good = this.match.runs <= lineupOf(this.match).medals[0];
    const infield = m.id === "1b" || m.id === "2b" || m.id === "3b" || m.id === "ss" || m.id === "c";
    if (m.id === "p") {
      m.fig.place(0, MOUND_Z, 0);
      m.fig.pose(this.offset(good ? cheer(this.time, 0, this.match.runs === 0) : sorry(this.since, this.time), 0.4));
      return;
    }
    m.fig.show(good && infield);
    if (!good || !infield) return;
    const spot = { "1b": [1.3, -0.45], "2b": [0.68, -1.1], ss: [-0.68, -1.1], "3b": [-1.3, -0.45], c: [this.side * -0.92, 0.42] }[m.id as "1b"] as [number, number];
    // カットが変わったときには、もう近くまで来ている
    const k = Math.min(1, 0.55 + this.since / 1.6);
    const h = NINE[m.id].home;
    const x = h.x + (spot[0] - h.x) * k;
    const z = h.z + (MOUND_Z + 0.4 + spot[1] - h.z) * k;
    m.fig.gloveDir = null;
    m.step += Math.hypot(x - m.x, z - m.z);
    m.x = x;
    m.z = z;
    m.fig.place(x, z, k < 1 ? Math.atan2(-x, MOUND_Z - z) : spot[0] * -0.2);
    m.fig.pose(k < 1 ? running(m.step) : cheer(this.time, m.x * 2));
    void dt;
  }

  /* ---------- 球 ---------- */

  private ballAtMitt(out: THREE.Vector3): THREE.Vector3 {
    pitchAt(this.turn!.pitch, this.mittAt, out);
    out.z = MITT_Z;
    return out;
  }

  private moveBall(dt: number): void {
    const { ball, fx, shadow } = this.stage;
    const { phase, turn } = this;
    const mesh = ball.mesh;
    shadow.visible = false;
    const tail = fx.tail.mesh;
    let size = 0.05;
    tail.visible = false;
    mesh.visible = true;
    if (phase === "pitch" || phase === "freeze") {
      const p = turn!.pitch;
      pitchAt(p, phase === "freeze" ? this.contactAt : this.pt, this.ballPos);
      ball.spin(dt * 34);
      tail.visible = true;
      fx.tail.update((k, out) => void pitchAt(p, Math.max(0, this.pt - k * 0.011), out), () => 0.05, this.camera.position);
    } else if (phase === "mitt") {
      this.ballAtMitt(this.ballPos);
      const p = turn!.pitch;
      // 通ってきた道を、少しのあいだ見せる
      if (this.since < 0.8) {
        tail.visible = true;
        const step = this.mittAt / 33;
        fx.tail.update((k, out) => void pitchAt(p, Math.max(0, this.mittAt - k * step), out), () => 0.04 * (1 - this.since / 0.8), this.camera.position);
      }
    } else if (phase === "field") {
      ballAt(turn!.play!, turn!.flight!, this.ft, this.ballPos);
      const d = this.camera.position.distanceTo(this.ballPos);
      const px = this.size.h / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * d);
      size = Math.max(0.05, 3.4 / px);
      ball.spin(dt * 26);
      const flying = turn!.play!.by === null || this.ft < turn!.play!.at.t;
      if (flying) {
        tail.visible = true;
        fx.tail.update((k, out) => void flightAt(turn!.flight!, Math.max(0, this.ft - k * 0.016), out), () => size * 0.9, this.camera.position);
      }
      this.ballShadow.visible = true;
      const y = Math.max(0, this.ballPos.y);
      this.ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
      this.ballShadow.scale.setScalar(clamp(1.4 + y * 0.12, 1.4, 5));
      ((this.ballShadow as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = clamp(0.75 - y * 0.02, 0.25, 0.75);
    } else if (phase === "finale" || phase === "change" || phase === "close" || phase === "intro") mesh.visible = false;
    else {
      // まだ手の中
      this.men.p.fig.hand(this.side > 0 ? "right" : "left", this.ballPos);
      this.ballPos.y += 0.03;
      size = 0.042;
    }
    if (phase !== "field") this.ballShadow.visible = false;
    mesh.position.copy(this.ballPos);
    mesh.scale.setScalar(size);
  }

  /* ---------- ねらい ---------- */

  private addMark(p: Pitch): void {
    // この打席で投げた球の、通ったところ
    const n = this.turn!.pitches - 1;
    const m = this.marks[n % this.marks.length]!;
    m.position.set(p.x, p.y, 0);
    m.material.color.set(throwOf(p.kind).color);
    m.userData.on = true;
  }

  private moveGuide(dt: number): void {
    const { phase } = this;
    const on = phase === "aim" || phase === "windup" || phase === "enter" || phase === "pitch" || phase === "mitt" || phase === "freeze";
    this.zone.visible = on;
    const k = 1 - Math.exp(-dt * 30);
    this.seen.x += (this.aim.x - this.seen.x) * k;
    this.seen.y += (this.aim.y - this.seen.y) * k;
    const { x, y } = this.seen;
    const hold = phase === "aim" || phase === "windup";
    this.cursor.visible = hold || (phase === "pitch" && this.pt < 0.25);
    this.cursor.position.set(x, y, 0);
    this.cursor.scale.setScalar(phase === "pitch" ? 1 + this.pt * 1.4 : 1 + Math.sin(this.time * 4) * 0.03);
    this.dot.opacity = phase === "pitch" ? 0.8 * (1 - this.pt / 0.25) : 0.85;
    this.rim.opacity = phase === "pitch" ? 1 - this.pt / 0.25 : 0.95;

    // 曲がりかたの、よこく（曲がらなかったときの場所から、ねらいまで）
    const spec = PITCH_KINDS[this.kind];
    const curved = Math.abs(spec.bx) + Math.abs(spec.by) > 0.02;
    const sample: Pitch = { kind: this.kind, speed: throwOf(this.kind).speed, x, y, gold: false, from: { ...HAND, x: HAND.x * this.side }, bend: { x: this.side, y: 1 } };
    const total = pitchTime(sample);
    this.path.forEach((m, i) => {
      m.visible = hold && curved;
      if (!m.visible) return;
      const u = i / this.path.length;
      const at = markAt(sample, total * u);
      m.position.set(at.x, at.y, 0);
      m.material.opacity = 0.25 + 0.6 * u;
      m.scale.setScalar(0.7 + 0.6 * u);
    });

    const fresh = this.turn?.finish && (phase === "aim" || phase === "enter" || phase === "windup");
    for (const m of this.marks) {
      if (fresh) m.userData.on = false;
      m.visible = !!m.userData.on && on && phase !== "windup";
      m.material.opacity = phase === "mitt" || phase === "freeze" ? 0.95 : 0.5;
    }

    // リリースの輪
    const show = phase === "windup" && !this.plan!.ease;
    this.ring.visible = this.goal.visible = show;
    if (!show) return;
    const left = this.dur + LAG - this.wt;
    const room = PERFECT * releaseWindow(this.match.stamina) * RING.speed;
    this.goal.position.set(x, y, 0);
    this.ring.position.set(x, y, 0);
    // きいろい帯のはばが、そのまま「ぴったり」のはば
    this.goal.scale.setScalar((RING.r - room) / 1);
    this.fitGoal((RING.r + room) / (RING.r - room));
    this.ring.scale.setScalar(Math.max(0.01, RING.r + left * RING.speed) * 1.035);
    const near = Math.abs(left) < PERFECT * releaseWindow(this.match.stamina);
    this.ring.material.color.set(near ? "#6dffa0" : left < 0 ? "#ff8a6a" : "#ffffff");
    this.ring.material.opacity = clamp((this.wt / this.dur) * 3, 0, 1);
    this.goal.material.opacity = near ? 0.95 : 0.62;
  }

  private goalRate = 1.28;
  /** 帯のはばを変える（スタミナがへると、せまくなる） */
  private fitGoal(rate: number): void {
    if (Math.abs(rate - this.goalRate) < 0.004) return;
    this.goalRate = rate;
    this.goal.geometry.dispose();
    this.goal.geometry = new THREE.RingGeometry(1, rate, 56);
  }

  /* ---------- カメラ ---------- */

  private moveCamera(dt: number): void {
    const { w, h } = this.size;
    const { want, shot, phase } = this;
    const tall = h > w;
    let shift = 0;
    let across = 0;
    let speed = 9;
    if (phase === "field") {
      const b = this.ballPos;
      const d = Math.hypot(b.x, b.z);
      // ホームのうしろの高いところから、球を追いかける
      const play = this.turn!.play!;
      const homer = play.kind === "homer";
      // 捕る人が近づいたら、ぐっとよる
      const near = play.by === null ? 0 : smooth(clamp((this.ft - play.at.t + 1.2) / 0.9, 0, 1)) * (1 - 0.75 * smooth(clamp((this.ft - play.at.t - 0.35) / 0.4, 0, 1)) * (play.tosses.length ? 1 : 0));
      want.pos.set(clamp(b.x * 0.3, -10, 10), 11.5 + d * 0.08, 10.5 - Math.min(20, d * 0.2));
      want.look.set(b.x * 0.97, Math.max(0.6, b.y * (homer ? 0.85 : 0.62)), Math.min(b.z, -5));
      const far = want.pos.distanceTo(want.look);
      const wide = homer ? 24 : clamp(10 + d * 0.07, 10.5, 15);
      const width = wide + ((tall ? 7.2 : 13) - wide) * near;
      const side = width / 2 / far / this.camera.aspect;
      // 高く上がった球と、下で待つ人が、いっしょに見えるように
      const up = (4.6 + (homer ? 4 : b.y * 0.42)) / far;
      want.fov = clamp((Math.atan(Math.max(side, up)) * 360) / Math.PI, 7, 64);
      speed = 6.5;
      shift = tall ? 0.03 : 0;
    } else if (phase === "close") {
      const k = Math.min(1, this.since / 1.7);
      want.pos.set(this.side * (0.9 - k * 0.25), 1.05, MOUND_Z + 5.2 - k * 0.5);
      want.look.set(0, 1.02, MOUND_Z + 1.1);
      want.fov = tall ? 44 : 34;
      shift = tall ? 0.06 : 0;
    } else if (phase === "change" || phase === "finale") {
      const good = this.phase === "change" || this.match.runs <= lineupOf(this.match).medals[0];
      const k = this.stage.calm ? 0.4 : Math.min(1, this.since / 4.4);
      if (phase === "change") {
        want.pos.set(-7 + k * 8, 5 + k, 9);
        want.look.set(0, 5.5, -60);
        want.fov = tall ? 62 : 44;
      } else {
        want.pos.set(this.side * (1.6 - k * 2.4), good ? 1.5 : 2.2, MOUND_Z + (good ? 7.4 : 6.2) - k * 0.6);
        want.look.set(0, good ? 1.35 : 0.9, MOUND_Z);
        want.fov = tall ? 52 : 36;
      }
      shift = tall ? 0.08 : 0;
    } else if (phase === "lobby") {
      // 下の半分（横長の画面では右の半分）は、受付のカードがかくす
      want.pos.set(Math.sin(this.time * 0.16) * (this.stage.calm ? 0 : 0.5), 1.25, MOUND_Z + 7);
      want.look.set(0, 0.98, MOUND_Z);
      want.fov = tall ? 47 : 27;
      shift = tall ? 0.235 : 0;
      across = tall ? 0 : 0.225;
      speed = 5;
    } else if (phase === "intro") {
      const k = this.stage.calm ? 1 : smooth(Math.min(1, this.since / 2.1));
      want.pos.set(15 - k * 12, 12 - k * 6.5, 9.5 - k * 1.5);
      want.look.set(0, 1.5 + k, -30 + k * 6);
      want.fov = tall ? 60 : 42;
      if (this.stage.calm) this.cut = true;
    } else {
      // 投げるときの、望遠のカメラ。はなす瞬間に、ほんの少しよる
      const z = (phase === "pitch" || phase === "mitt") && !this.stage.calm ? 1 + 0.035 * smooth(clamp(this.pt / this.flightTime, 0, 1)) : 1;
      const px = Math.min(w / WIDE, h / 3.15) * z;
      const eye = this.eye;
      want.pos.set(-eye.x * this.side, eye.y, eye.z);
      want.look.set(0, 0.77, 0);
      const far = want.pos.distanceTo(want.look);
      want.fov = (Math.atan(h / px / 2 / far) * 360) / Math.PI;
      shift = tall ? 0.13 : 0.06;
      speed = 30;
    }
    const k = this.cut || dt === 0 ? 1 : 1 - Math.exp(-dt * speed);
    this.cut = false;
    shot.pos.lerp(want.pos, k);
    shot.look.lerp(want.look, k);
    shot.fov += (want.fov - shot.fov) * k;
    const c = this.camera;
    c.position.copy(shot.pos);
    c.lookAt(shot.look);
    c.fov = shot.fov;
    c.near = phase === "field" || phase === "intro" || phase === "change" ? 1 : 0.6;
    c.aspect = w / h;
    // まんなかを、少し上へ
    c.setViewOffset(w, h, w * across, h * shift, w, h);
    c.updateMatrixWorld();
  }

  /* ---------- スコアボード ---------- */

  private board(message: string): void {
    const m = this.next ?? this.match;
    this.stage.world.board.draw({
      title: lineupOf(m).name,
      score: String(m.runs),
      ball: `${Math.min(m.inning, 3)}回`,
      speed: this.turn && this.plan ? String(this.turn.pitch.speed) : "--",
      far: String(m.tally.ks),
      message,
      dog: this.stage.face,
      labels: ["失点", "イニング", "球速", "三振"],
    });
  }
}
