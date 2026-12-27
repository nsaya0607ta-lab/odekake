/**
 * わんこバッティングセンターの進行と、画面（three.js）
 * =============================================================
 * ・React の外で動く。React からは start / pause / pointer… を呼び、出来事は callbacks で受けとる
 * ・球の場所は「はなれてからの時間」で決まる式、打球は打った瞬間に計算した記録。画面は、それをなぞるだけ
 * ・タップの時刻は、コマとコマのあいだでも正しく取る（event.timeStamp）
 */
import * as THREE from "three";
import type { BatSpec } from "@/lib/games/batting/bats";
import type { ThemeId } from "@/lib/games/batting/cages";
import { DOG_HOME, DOG_REACT, DOG_SPEED, fenceAt, SWING_LEAD, targetOf, targetPos } from "@/lib/games/batting/config";
import { meet } from "@/lib/games/batting/contact";
import { fly, flightAt } from "@/lib/games/batting/flight";
import { PITCH_KINDS, pitchAt, pitchTime } from "@/lib/games/batting/pitch";
import { derbyOuts, isGrand, NEW_RUN, scoreHit, scoreMiss, type Run } from "@/lib/games/batting/score";
import { slipOf, type Slip } from "@/lib/games/batting/slip";
import { SWINGS, type SwingId } from "@/lib/games/batting/swings";
import type { AimMode, BallResult, BatId, Contact, Flight, Hand, Pitch, TargetId } from "@/lib/games/batting/types";
import { Arc } from "./arc";
import type { BattingAudio } from "./audio";
import { Ball } from "./ball";
import { BatterBox, FOV, HOME_LOOK, HOME_POS, LAG } from "./box";
import type { HeroArt } from "./bat-view";
import { BACK_SRC, BUST_SHEET, BUST_SRC, HERO_SRC } from "./hero-art";
import { HeroPoster } from "./hero-poster";
import { loadSheet } from "./puppet";
import { Effects } from "./fx";
import { clearView, LandMark, Lane, splashBall, splashDown, splashGone, splashOf, spotOf, type Splash, type Spot } from "./landing";
import { DOG_POSES, type DogPictures, type DogPose } from "./poses";
import { dogTexture } from "./textures";
import { blendTheme, makeTheme, type Theme } from "./themes";
import { World } from "./world";

export type Plan = {
  mode: "cage" | "derby" | "daily";
  /** スコアボードに出す名前 */
  title: string;
  /** マシンの札 */
  plate: string;
  /** 球数。ダービーは null（はずれが outs になるまで） */
  count: number | null;
  outs: number;
  pitchOf: (i: number, homers: number) => Pitch;
  windowOf: (homers: number, pitch: Pitch) => number;
  wind: { x: number; z: number };
  aim: AimMode;
  hand: Hand;
  bat: BatSpec;
  /** はじめの振りかた（「ねらって打つ」では、打席で切りかえられる） */
  swing: SwingId;
  /** タイミングの輪を出すか（「かんたん」のときだけ） */
  ring: boolean;
  /** 速さを、球がマシンをはなれるまでかくす（マシンの札は、数字がくるくる回る） */
  secret: boolean;
};

export type { Slip };

/** 「きょうの1本」のために、とっておく1球 */
type Take = { index: number; pitch: Pitch; contact: Contact; flight: Flight; result: BallResult; splash: Splash | null; /** 当たったのは、はなれてから何秒か */ at: number; err: number; /** 当たったときの、お店の時計 */ clock: number; bat: { x: number; y: number; z: number } };

/** リプレイの画面に出すこと。shot は 0 が打席のそば、1 が球場ぜんたい */
export type ReplayInfo = { index: number; pitch: Pitch; result: BallResult; shot: 0 | 1 };

export type EngineEvents = {
  onIntro: () => void;
  onReady: (i: number, pitch: Pitch) => void;
  onRelease: () => void;
  onSwing: () => void;
  /** バットの形が出た・消えた（指をおいた・はなした） */
  onHold: (on: boolean) => void;
  /** キーで振りかたを変えた */
  onStyle: (id: SwingId) => void;
  onHit: (contact: Contact, slip: Slip) => void;
  onDistance: (m: number) => void;
  onOver: () => void;
  onTarget: (id: TargetId) => void;
  onResult: (r: BallResult, slip: Slip, all: readonly BallResult[]) => void;
  /** つぎの球へ（まえの球の表示を消す） */
  onClear: () => void;
  /** ぜんぶの球がおわった（このあと「きょうの1本」を見せる） */
  onDone: (all: BallResult[]) => void;
  /** リプレイの場面が変わった。null はおわり */
  onReplay: (info: ReplayInfo | null) => void;
  /** 見せるものが、ぜんぶおわった。again は、リプレイをもう一度見られるか */
  onEnd: (again: boolean) => void;
  onLost: () => void;
};

/** 同じ球場・同じ画面を借りて動く、もう1つの遊び（ピッチャー）。乗っているあいだ、打席の動きは止まる */
export type Guest = {
  camera: THREE.PerspectiveCamera;
  frame: (dt: number, stamp: number) => void;
  resize: (w: number, h: number) => void;
};
/** Guest に貸すもの */
export type Stage = { world: World; fx: Effects; mark: LandMark; ball: Ball; shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; theme: () => Theme; clock: () => number; face: HTMLImageElement | null; /** 打者の絵 */ hero: HeroArt | null; calm: boolean; audio: BattingAudio };

type Phase = "lobby" | "intro" | "ready" | "windup" | "pitch" | "freeze" | "follow" | "after" | "done";

const WINDUP = 1.25;
/** 速さがひみつの打席で、投げるまで出しておく札と、数字が1秒に回る数 */
const SECRET = "？？？";
const ROLL_HZ = 14;
/** プラチナメダルの花火の色（外・内） */
const PLATINUM = [["#f4fdff", "#8fe3ff"], ["#a9ecff", "#ffffff"], ["#d9ccff", "#ffffff"]] as const;
const ARM_THROW = 0.42;
const ARM_REST = ARM_THROW - 3.78;
const PIVOT = { x: -0.936, y: 1.625, z: -18.27, r: 1.378 };
/** カメラがとびこえるもの：[x, z, 高さ, この近さまでは高く, この遠さからは気にしない] */
const TALL = [[-15.5, -60.5, 19.5, 8, 24], [17, -60, 21.5, 8, 24], [0.6, -18.2, 4.6, 2.4, 9]] as const;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);
const V = () => new THREE.Vector3();

export class BattingEngine {
  private renderer: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2400);
  private world!: World;
  private fx!: Effects;
  private box = new BatterBox((on) => this.opts.events.onHold(on));
  private bat = this.box.bat;
  private ball = new Ball();
  private shadow!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private dog!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private dogShadow!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private dogMaps = new Map<DogPose, THREE.Texture>();
  private dogFace: HTMLImageElement | null = null;
  private pose: DogPose = "sit";

  private theme: Theme = makeTheme("hiru");
  private themeGoal: Theme | null = null;
  private frame = 0;
  private last = 0;
  private size = { w: 1, h: 1 };
  private ratio = 1;
  private slowFrames = 0;
  private ready = false;
  private guest: Guest | null = null;
  private dead = false;
  private paused = false;

  /** お店の時計（進行・景色・打球が、ぜんぶこれで動く） */
  private now = 6;
  private fxNow = 0;
  private phase: Phase = "lobby";
  private since = 0;
  private plan: Plan | null = null;
  private index = 0;
  private homers = 0;
  private outs = 0;
  private run: Run = NEW_RUN;
  private results: BallResult[] = [];
  private pitch: Pitch | null = null;
  /** はなれてからの秒（まえはマイナス） */
  private pt = 0;
  private swung = false;
  private contactAt = 0;
  private err: number | null = null;
  private slip: Slip = { n: 0, best: 0, why: null };
  private contact: Contact | null = null;
  private flight: Flight | null = null;
  private pending: { result: BallResult; run: Run } | null = null;
  private ft = 0;
  private eventAt = 0;
  private freeze = 0;
  private resultAt = 0;
  private endAt = 0;
  private hold = 0;
  private told = false;
  private thudded = false;
  private rush = false;
  /** この打球を、カメラが追いかけるか */
  private follow = false;
  /** 追いかけるカメラが止まるとき（秒）と、飛んでいく向き */
  private stopAt = 0;
  /** 止まるときの高さ */
  private stopY = 6;
  private toX = 0;
  private toZ = -1;
  /** 柵をこえた球が、客席・屋根・木・地面に着くところ */
  private splash: Splash | null = null;
  private splashed = false;
  /** 球が着くところ（落ちたところ。hit なら、当たった的か壁）。ここに、飛距離のふだを立てる */
  private spot: Spot | null = null;
  private mark!: LandMark;
  private marked = false;
  /** 追いかけるカメラの、町の上の通り道 */
  private lane = new Lane();
  /** 球を大きく見せる度合い（追いかけているあいだは、近くても大きく） */
  private big = 0;
  private signal = "";
  /** きょうの1本 */
  private best: Take | null = null;
  /** 打者の絵 */
  private hero: HeroArt | null = null;
  /** ロビーの、大きい打者 */
  private poster: HeroPoster | null = null;
  private gear: { bat: BatId; hand: Hand } = { bat: "wood", hand: "right" };
  private batAt = { x: 0, y: 0, z: 0 };
  private hitClock = 0;
  /** リプレイ中。shot は場面、t は場面がはじまってからの秒（じっさいの時間） */
  private replay: { shot: 0 | 1; t: number; started: boolean } | null = null;
  private arc = new Arc();
  /** リプレイで追いかけるのは、打ってから何秒まで・どこまでか */
  private replayEnd = 1;
  private endPos = V();
  /** おわりの画面を、もう知らせたか */
  private closed = false;

  /** リプレイをとばす指。ふれた瞬間に画面を切りかえると、その指のスワイプを止められない（guard.ts）ので、はなしたときにとばす */
  private skipper: number | null = null;
  private camPos = HOME_POS.clone();
  private camLook = HOME_LOOK.clone();
  /** 画面を横へずらしているわりあい（打者のいるほうを、広くあける） */
  private across = 0;
  private goalPos = V();
  private goalLook = V();
  private fov = FOV;
  private shake = 0;
  private p = V();
  private q = V();

  constructor(private canvas: HTMLCanvasElement, private opts: { dogs: DogPictures; font: string; audio: BattingAudio; calm: boolean; events: EngineEvents }) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NoToneMapping;
    canvas.addEventListener("webglcontextlost", this.onLost);
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    if (!this.dead) this.opts.events.onLost();
  };

  async load(theme: ThemeId): Promise<void> {
    const { font, dogs } = this.opts;
    let side: THREE.Texture | null = null;
    let back: THREE.Texture | null = null;
    let bust: THREE.Texture | null = null;
    const words = "ホームラン福祭大当たり必勝焼き広角打法速球変化夏まつりもみじランダム？0123456789kmhスコア残飛距離打席オーロラ着地到達";
    await Promise.all([
      Promise.race([document.fonts.load(`700 40px ${font}`, words).catch(() => []), new Promise((ok) => window.setTimeout(ok, 2500))]),
      loadSheet(HERO_SRC).then((t) => (side = t)),
      loadSheet(BACK_SRC).then((t) => (back = t)),
      loadSheet(BUST_SRC).then((t) => (bust = t)),
      ...DOG_POSES.map(async (pose) => {
        const image = new Image();
        image.src = dogs[pose];
        // 絵が1まい読めなくても、ゲームは動く
        await image.decode().then(
          () => {
            this.dogMaps.set(pose, dogTexture(image));
            if (pose === "smile") this.dogFace = image;
          },
          () => undefined,
        );
      }),
    ]);
    if (this.dead) return;
    this.hero = side && back ? { side, back } : null;
    if (this.hero) this.bat.setArt(this.hero);
    if (bust) this.poster = new HeroPoster(bust);
    this.world = new World(font);
    this.fx = new Effects((size) => this.opts.audio.boom(size));
    this.mark = new LandMark(font);
    const { scene } = this.world;

    const g = new THREE.PlaneGeometry(2.2 * (300 / 254), 2.2);
    g.translate(0, 1.04, 0);
    this.dog = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.dogMaps.get("sit") ?? null, transparent: true, alphaTest: 0.06, side: THREE.DoubleSide }));
    this.dog.renderOrder = 2;
    this.dog.visible = this.dogMaps.size > 0;
    this.dogShadow = this.world.blob(DOG_HOME.x, DOG_HOME.z, 2.2, 1.1, 0.6);
    this.shadow = this.world.blob(0, 0, 0.4, 0.4, 0.55);
    this.shadow.visible = false;
    scene.add(this.dog, this.dogShadow, this.shadow, this.ball.mesh, this.bat.root, this.fx.group, this.arc.group, this.mark.group);
    scene.add(this.box.guide);
    if (this.poster) {
      this.poster.setGear(this.gear.bat, this.gear.hand);
      scene.add(this.poster.root);
    }
    this.theme = makeTheme(theme);
    this.world.applyTheme(this.theme);
    this.tint();
    this.ready = true;
    this.placeDog(DOG_HOME.x, DOG_HOME.z);
    this.setPose("sit");
    this.drawBoard("ようこそ！");
    this.resize();
    // さいしょの1コマで、シェーダーをぜんぶ作っておく（打席に立ってから止まらないように）
    for (const t of [side, back, bust]) if (t) this.renderer.initTexture(t);
    this.renderer.compile(scene, this.camera);
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  /* ---------- 外から呼ぶもの ---------- */

  setTheme(id: ThemeId, instant = false): void {
    if (!this.ready) return;
    if (instant) {
      this.theme = makeTheme(id);
      this.themeGoal = null;
      this.world.applyTheme(this.theme);
      this.tint();
    } else {
      this.themeGoal = makeTheme(id);
    }
  }

  /** 絵の色を、景色の明るさに合わせる */
  private tint(): void {
    this.dog.material.color.copy(this.theme.dog);
    this.bat.tint(this.theme.dog);
    this.poster?.tint(this.theme.dog);
  }

  /** ロビーでえらんだ、バットと打席の左右 */
  setGear(bat: BatId, hand: Hand): void {
    if (this.gear.bat === bat && this.gear.hand === hand) return;
    this.gear = { bat, hand };
    this.poster?.setGear(bat, hand);
  }

  setPlate(text: string): void {
    if (this.ready) this.world.setPlate(text);
  }

  lobby(): void {
    if (!this.ready) return;
    this.plan = null;
    this.best = null;
    this.paused = false;
    this.leaveReplay();
    this.go("lobby");
    this.pitch = null;
    this.flight = null;
    this.follow = false;
    this.ball.mesh.visible = this.shadow.visible = false;
    this.fx.clearLater();
    this.world.refill(this.now);
    this.placeDog(DOG_HOME.x, DOG_HOME.z);
    this.setPose("sit");
    this.world.arm.rotation.x = ARM_REST;
    this.setSignal("red");
    this.drawBoard("ようこそ！");
    this.world.nets.visible = false;
    this.goLobbyCamera(1);
  }

  start(plan: Plan): void {
    if (!this.ready) return;
    this.world.nets.visible = true;
    this.plan = plan;
    this.best = null;
    this.paused = false;
    this.leaveReplay();
    this.index = 0;
    this.homers = 0;
    this.outs = 0;
    this.run = NEW_RUN;
    this.results = [];
    this.pitch = null;
    this.flight = null;
    this.box.enter(plan.bat, plan.hand, plan.aim === "self" ? plan.swing : "normal");
    this.world.setPlate(plan.plate);
    this.world.fresh();
    this.world.crowd.quiet();
    this.world.refill(this.now);
    this.world.arm.rotation.x = ARM_REST;
    this.placeDog(DOG_HOME.x, DOG_HOME.z);
    this.go("intro");
    this.opts.events.onIntro();
    this.drawBoard("プレイボール！");
  }

  /** 振りかたを変える。球が来ているとちゅうでも、振るまえなら変えられる */
  setStyle(id: SwingId): void {
    if (this.plan?.aim !== "self") return;
    this.box.setStyle(id, !this.swung);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.box.release();
    this.box.keys.clear();
    this.last = 0;
    // 球が来ているあいだに止めたら、その球は投げなおす
    if (paused && (this.phase === "windup" || this.phase === "pitch") && !this.swung) {
      this.opts.audio.hush();
      this.go("ready");
      this.beginBall();
    }
  }

  /** 球場を、ピッチャーの試合に貸す */
  lend(): Stage {
    return { world: this.world, fx: this.fx, mark: this.mark, ball: this.ball, shadow: this.shadow, theme: () => this.theme, clock: () => this.now, face: this.dogFace, hero: this.hero, calm: this.opts.calm, audio: this.opts.audio };
  }

  /** 試合をはじめる・おわる（null で、打席にもどる） */
  host(guest: Guest | null): void {
    if (this.guest === guest) return;
    this.guest = guest;
    this.paused = false;
    this.last = 0;
    const own = !guest;
    this.bat.root.visible = this.box.guide.visible = own;
    this.dog.visible = own && this.dogMaps.size > 0;
    this.dogShadow.visible = own;
    this.arc.group.visible = own;
    this.mark.hide();
    this.world.nets.visible = own && this.phase !== "lobby";
    if (guest && this.poster) this.poster.root.visible = false;
    this.world.setMatch(!own);
    this.world.fresh();
    this.fx.clearLater();
    if (guest) guest.resize(this.size.w, this.size.h);
    else this.lobby();
  }

  destroy(): void {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    if (this.world) this.world.dispose();
    for (const t of this.dogMaps.values()) t.dispose();
    this.hero?.side.dispose();
    this.hero?.back.dispose();
    this.bat.dispose();
    this.poster?.dispose();
    this.renderer.dispose();
  }

  resize = (): void => {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    if (!this.ratio || this.size.w === 1) this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.size = { w, h };
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.box.resize(w, h);
    this.guest?.resize(w, h);
    if (this.ready && this.phase === "lobby") this.goLobbyCamera(1);
  };

  /* ---------- 入力 ---------- */

  /** その時刻に、球がはなれてから何秒だったか */
  private pitchClock(stamp: number): number {
    return this.pt + clamp((stamp - this.last) / 1000, -0.05, 0.05) - LAG;
  }

  private get canSwing(): boolean {
    return !this.paused && this.phase === "pitch" && !this.swung && this.pt > 0.1;
  }

  /** 指がふれた：「ねらって打つ」ならバットの形を出し、「かんたん」ならその場で振る */
  pointerDown(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    if (this.paused || !this.plan) return;
    if (this.replay) {
      this.skipper = id;
      return;
    }
    const over = this.phase === "follow" || this.phase === "after";
    if (over && (this.ft > 0.5 || !this.flight)) this.rush = true;
    if (this.plan.aim === "auto" || this.box.holding) {
      // 「ねらって打つ」でも、もう1本の指でふれたら、その瞬間に振る
      if (!over) this.swingAt(stamp);
      return;
    }
    this.box.down(id, x, y, stamp, mouse, over);
  }

  pointerMove(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    if (this.plan?.aim !== "self" || this.paused) return;
    this.box.move(id, x, y, stamp, mouse);
  }

  /** 指をはなした：振る */
  pointerUp(id: number, stamp: number, cancel: boolean): void {
    if (this.skipper === id) {
      this.skipper = null;
      if (!cancel && !this.paused) this.skipReplay();
      return;
    }
    const d = this.box.up(id, stamp);
    if (!d || cancel || this.paused) return;
    if (this.canSwing) this.swingAt(stamp);
    else if (!d.skip && (this.phase === "ready" || (this.phase === "windup" && this.pt < -0.3))) {
      // 球が来るまえにはなしたら、素振り（球数はへらない）
      this.bat.swing(this.box.aim.x, this.box.aim.y, 0, SWING_LEAD, 0);
      this.opts.audio.whiff();
    }
  }

  /** 使ったキーなら true */
  key(code: string, down: boolean, stamp: number): boolean {
    if (!this.plan) return false;
    if (code === "Space" || code === "Enter") {
      if (down && !this.box.keys.has(code)) {
        this.box.keys.add(code);
        if (this.replay) this.skipReplay();
        else if (this.phase === "follow" || this.phase === "after") this.rush = true;
        else this.swingAt(stamp);
      } else if (!down) this.box.keys.delete(code);
      return true;
    }
    const pick = SWINGS[["Digit1", "Digit2", "Digit3"].indexOf(code)];
    if (pick && this.plan.aim === "self") {
      if (down) {
        this.setStyle(pick.id);
        this.opts.events.onStyle(pick.id);
      }
      return true;
    }
    return this.box.arrow(code, down);
  }

  private swingAt(stamp: number): void {
    if (!this.canSwing) return;
    const plan = this.plan!;
    const pitch = this.pitch!;
    const { aim, style } = this.box;
    this.swung = true;
    this.box.swungAim = { ...aim };
    this.contactAt = this.pitchClock(stamp) + SWING_LEAD;
    const err = this.contactAt - pitchTime(pitch);
    this.err = err;
    const swung = { pitch, err, mode: plan.aim, aim, hand: plan.hand, bat: plan.bat, swing: style, window: plan.windowOf(this.homers, pitch) };
    const contact = meet(swung);
    this.slip = slipOf(swung, contact);
    const at = pitchAt(pitch, this.contactAt, { x: 0, y: 0, z: 0 });
    at.z = clamp(at.z, -0.75, 0.45);
    const lead = Math.max(0.018, this.contactAt - this.pt);
    const self = plan.aim === "self";
    this.batAt = { x: self ? aim.x : at.x, y: self ? aim.y : at.y - (contact?.dy ?? 0), z: at.z };
    if (contact) {
      this.contact = contact;
      this.flight = fly(contact.launch, at, { wind: plan.wind, clock: this.now + lead });
      this.pending = scoreHit(pitch, contact, this.flight, err, this.run, plan.aim);
      this.bat.swing(self ? aim.x : at.x, self ? aim.y : at.y - contact.dy, at.z, lead, err);
    } else {
      this.contact = null;
      this.flight = null;
      this.pending = scoreMiss(pitch, err, this.run);
      this.bat.swing(self ? aim.x : at.x, self ? aim.y : at.y - 0.03, clamp(at.z, -0.5, 0.35), lead, err);
      this.opts.audio.whiff();
    }
    this.opts.events.onSwing();
  }

  /* ---------- 進行 ---------- */

  private go(phase: Phase): void {
    this.phase = phase;
    this.since = 0;
  }

  private nextBall(): void {
    const plan = this.plan!;
    const over = plan.count === null ? this.outs >= plan.outs : this.index >= plan.count;
    const { events } = this.opts;
    events.onClear();
    if (over) {
      this.go("done");
      this.closed = false;
      this.setPose("cheer");
      this.cut();
      this.placeDog(DOG_HOME.x, DOG_HOME.z);
      this.ball.mesh.visible = this.shadow.visible = false;
      this.drawBoard("おつかれさま！");
      this.world.crowd.cheer(0.7, 5);
      this.world.crowd.wave();
      events.onDone(this.results);
      return;
    }
    this.cut();
    this.box.center();
    this.pitch = plan.pitchOf(this.index, this.homers);
    this.go("ready");
    this.beginBall();
    events.onReady(this.index, this.pitch);
  }

  /** 打席の目線へ、ぱっともどる */
  private cut(): void {
    this.bat.reset(this.follow);
    if (this.follow) {
      this.across = this.box.across;
      this.camPos.copy(this.box.home).add(this.q.set(0, 0.22, 0.4));
      this.camLook.copy(this.box.look);
      this.fov = FOV + 3;
    }
    this.follow = false;
  }

  private beginBall(): void {
    this.seeThrough(false);
    this.mark.hide();
    this.marked = false;
    this.spot = null;
    this.slip = { n: 0, best: 0, why: null };
    this.swung = false;
    this.box.wear();
    this.err = null;
    this.contact = null;
    this.flight = null;
    this.pending = null;
    this.told = false;
    this.thudded = false;
    this.rush = false;
    this.ft = 0;
    this.eventAt = 0;
    this.pt = -WINDUP;
    this.ball.setGold(this.pitch!.gold);
    this.ball.mesh.visible = false;
    this.shadow.visible = false;
    this.world.refill(this.now);
    this.placeDog(DOG_HOME.x, DOG_HOME.z);
    this.setPose("stand");
    this.setSignal("red");
    if (this.plan!.secret) this.world.setPlate(SECRET);
    this.drawBoard("");
  }

  private step(dt: number): void {
    const { events, audio } = this.opts;
    this.since += dt;
    const { phase, since } = this;
    if (this.replay) {
      this.stepReplay(dt);
    } else if (phase === "done") {
      if (!this.closed && since >= 0.95) {
        if (this.best && !this.opts.calm) this.startReplay();
        else this.close();
      }
    } else if (phase === "intro") {
      this.setPose(since < 0.7 ? "wave" : since < 1.25 ? "bark" : "stand");
      if (since - dt < 0.75 && since >= 0.75) audio.bark(0, 0.96);
      if (since >= (this.opts.calm ? 1 : 1.9)) this.nextBall();
    } else if (phase === "ready") {
      if (since >= (this.index === 0 ? 0.55 : 0.32)) {
        this.go("windup");
        this.pt = -WINDUP;
        this.swung = false;
        audio.windup(WINDUP);
        if (this.pinch) {
          audio.clap();
          this.world.crowd.cheer(0.45, WINDUP);
        }
      }
    } else if (phase === "windup") {
      this.pt += dt;
      this.setSignal(this.pt < -0.7 ? "red" : this.pt < -0.28 ? "yellow" : "green");
      this.setPose(this.pt > -0.55 ? "bark" : "stand");
      if (this.plan!.secret) this.rollPlate(this.pt - dt);
      if (this.pt >= 0) {
        const p = this.pitch!;
        this.go("pitch");
        this.ball.mesh.visible = this.shadow.visible = true;
        const [ax, ay, az] = PITCH_KINDS[p.kind].spin;
        this.ball.setAxis(-ax, ay, az);
        this.fx.setTail(p.gold ? "#ffe07a" : "#ffffff", p.gold ? "#ff9f2e" : "#bfe2ff", 0.55);
        audio.release(pitchTime(p), p.gold);
        events.onRelease();
      }
    } else if (phase === "pitch") {
      this.pt += dt;
      if (this.swung && this.contact && this.pt >= this.contactAt) {
        this.pt = this.contactAt;
        this.beginHit();
        return;
      }
      const at = pitchAt(this.pitch!, this.pt, this.p);
      if (at.z > 3.1 && !this.thudded) {
        this.thudded = true;
        this.ball.mesh.visible = this.shadow.visible = false;
        audio.thud(this.pitch!.speed);
        this.pending ??= scoreMiss(this.pitch!, null, this.run);
        this.setPose("wonder");
        this.tell();
        this.go("after");
        this.hold = 0.75;
      }
    } else if (phase === "freeze") {
      this.freeze -= dt;
      if (this.freeze <= 0) {
        this.go("follow");
        this.ft = 0;
      }
    } else if (phase === "follow") {
      this.playFlight(dt);
    } else if (phase === "after") {
      if (this.flight) this.ft += dt * 0.9;
      if (since >= this.hold || (this.rush && since > 0.18)) this.nextBall();
    }
  }

  /** 速さがひみつの打席：マシンの札の数字が、くるくる回って、投げた瞬間に、ほんとうの速さで止まる */
  private rollPlate(before: number): void {
    if (this.pt >= 0) this.world.setPlate(`${this.pitch!.speed}km/h`);
    else if (!this.opts.calm && this.pt > -0.9 && Math.floor(this.pt * ROLL_HZ) !== Math.floor(before * ROLL_HZ)) this.world.setPlate(String(60 + Math.floor(Math.random() * 96)));
  }

  private beginHit(): void {
    const { events, audio, calm } = this.opts;
    const c = this.contact!;
    const f = this.flight!;
    const plan = this.plan!;
    const { result } = this.pending!;
    this.go("freeze");
    this.hitClock = this.now;
    const power = c.just ? 1 : c.quality * 0.75;
    this.freeze = calm ? 0.05 : 0.05 + power * 0.1;
    this.shake = calm ? 0 : power * (result.kind === "homer" ? 1 : 0.7);
    this.follow = !calm && f.fair && f.carry > 24;
    this.splash = f.homer ? splashOf(f, this.world) : null;
    this.splashed = false;
    this.spot = spotOf(f, this.splash);
    this.planChase(f);
    this.seeThrough(this.follow && this.hidden(f));
    this.flash(power, result.kind === "foul");
    audio.hit(plan.bat.sound, c.quality, c.just);
    try {
      navigator.vibrate?.(c.just ? [22, 14, 34] : Math.round(8 + power * 18));
    } catch {
      // ふるえない端末
    }
    // 結果をいつ出すか
    const lastHit = Math.max(0, ...f.events.filter((e) => e.type === "target").map((e) => e.t));
    if (f.homer) {
      // 球が落ちるまで見とどけてから、結果を出す
      this.resultAt = this.spot!.t + 0.22;
      this.endAt = this.resultAt + 0.45;
      // 豪華な曲のときは、曲の山がきけるように、すこし長く
      this.hold = isGrand(result) ? 2 : 1.5;
    } else if (!f.fair) {
      this.resultAt = 0.55;
      this.endAt = Math.min(f.time, 1.1);
      this.hold = 0.35;
    } else {
      this.resultAt = Math.min(f.time, Math.max(f.land.t + 0.08, lastHit ? lastHit + 0.25 : 0));
      this.endAt = f.caught ? f.land.t : Math.min(f.time, Math.max(this.resultAt + 0.75, 1.1));
      this.hold = f.caught ? 1.25 : 0.55;
    }
    events.onHit(c, this.slip);
  }

  /** 当たった瞬間の光と、打球のしっぽ */
  private flash(power: number, foul: boolean): void {
    const f = this.flight!;
    const [near, tip] = this.plan!.bat.trail;
    const gold = this.pitch!.gold;
    this.ball.setAxis(1, 0, 0);
    this.fx.impact(this.p.set(f.xs[0]!, f.ys[0]!, f.zs[0]!), power, near);
    if (this.plan!.bat.sound === "rocket" && !foul && !this.opts.calm) this.fx.blast(this.p, power);
    this.bat.glow(0.06 + power * 0.14);
    this.fx.setTail(gold ? "#fff0a8" : near, gold ? "#ffae2e" : tip, foul ? 0.4 : 0.62 + power * 0.3);
  }

  /** ここ一番の球か（さいごの1球・ダービーであとがない・金のボール） */
  private get pinch(): boolean {
    const p = this.plan!;
    return !!this.pitch?.gold || (p.count === null ? p.outs - this.outs === 1 : this.index === p.count - 1);
  }

  /** 打球を見せる速さ。長い打球はすこし早め。1つの打球のとちゅうでは変えない（ホームランのまえだけ遅くなる、などをしない） */
  private flightRate(): number {
    if (this.rush) return 3.4;
    return clamp(0.85 + this.endAt * 0.11, 1, 1.5);
  }

  private playFlight(dt: number): void {
    const { events } = this.opts;
    const f = this.flight!;
    this.ft += dt;
    this.playEvents(true);
    if (!this.told) events.onDistance(this.shownCarry(f));
    if (this.ft >= this.resultAt && !this.told) this.tell();
    if (this.ft >= this.endAt && this.told) this.go("after");
  }

  /** いま、どこまで飛んだか。屋根や客席に落ちるホームランでも、落ちた瞬間に、ちょうど飛距離になるように数える */
  private shownCarry(f: Flight): number {
    const s = this.spot;
    if (this.ft >= (s?.t ?? f.land.t)) return f.carry;
    return Math.min(f.carry, Math.hypot(...this.flat(f, this.ft)) * (f.homer && s ? f.carry / Math.hypot(s.x, s.z) : 1));
  }

  /** 着いたところに、飛距離のふだを立てる */
  private plant(): void {
    const f = this.flight!;
    const s = this.spot;
    if (!s || this.marked || this.ft < s.t) return;
    this.marked = true;
    // フレブルがくわえた球と、足もとのゴロには立てない（結果の字だけ）
    if (f.caught || f.carry < 12) return;
    this.mark.show(s, f.carry, f.homer, s.hit);
    this.opts.audio.landed(f.homer);
  }

  /** ここまでに起きたこと（はずむ・的に当たる・柵をこえる…）を、音と絵にする。リプレイでは、live を false に */
  private playEvents(live: boolean): void {
    const { audio, events } = this.opts;
    const f = this.flight!;
    this.plant();
    const down = this.splash;
    if (down && !this.splashed && this.ft >= down.t) {
      this.splashed = true;
      splashDown(down, this.fx, this.opts.audio, this.theme);
    }
    while (this.eventAt < f.events.length && f.events[this.eventAt]!.t <= this.ft) {
      const e = f.events[this.eventAt]!;
      this.eventAt += 1;
      const far = Math.hypot(e.x, e.z);
      if (down && e.t > down.t) continue;
      if (e.type === "bounce") {
        audio.bounce(e.speed * clamp(1.25 - far / 130, 0.3, 1));
        this.fx.dust(e.x, e.z, `#${(far > 86 || far < 29 ? this.theme.dirt : this.theme.grassB).getHexString()}`, clamp(e.speed / 30, 0.2, 1));
      } else if (e.type === "fence") {
        audio.fence();
        this.fx.sparkle(e.x, e.y, e.z, 14, 5, "#ffffff", 0.5);
      } else if (e.type === "target") {
        const id = e.target!;
        audio.target(id);
        this.world.hit(id, this.now, clamp(e.speed / 24, 0.5, 1.3));
        const near = id === "machine";
        this.fx.confetti(e.x, e.y, e.z, near ? 40 : 90, near ? 5 : 16, near ? 0.16 : 0.95);
        this.fx.sparkle(e.x, e.y, e.z, near ? 24 : 60, near ? 6 : 20, "#ffd257", near ? 0.2 : 1.4);
        audio.cheer(0.5, 1.3);
        this.world.crowd.cheer(0.8, 2);
        if (id === "machine") this.setPose("wonder");
        if (live) events.onTarget(id);
      } else if (e.type === "over") {
        this.homerun(e.x, e.z);
        if (live) {
          this.seeThrough(this.follow);
          events.onOver();
        }
      } else {
        audio.caught();
        audio.cheer(0.35, 1.1);
        this.world.crowd.cheer(0.6, 1.4);
        this.fx.sparkle(e.x, 1.4, e.z, 26, 3.6, "#ffe08a", 0.3);
      }
    }
  }

  /* ---------- きょうの1本 ---------- */

  /** いちばんいい打球を、とっておく */
  private keep(result: BallResult): void {
    const { pitch, contact, flight } = this;
    if (!pitch || !contact || !flight || result.kind === "foul" || (result.kind !== "homer" && result.carry < 60)) return;
    const rank = (r: BallResult) => (r.kind === "homer" ? 300 : 0) + r.carry + r.hits.length * 45 + (r.wide ? 30 : 0);
    if (this.best && rank(this.best.result) >= rank(result)) return;
    this.best = { index: this.results.length - 1, pitch, contact, flight, result, splash: this.splash, at: this.contactAt, err: this.err ?? 0, clock: this.hitClock, bat: this.batAt };
  }

  /** 「きょうの1本」をはじめる。まず、球が来るところから、打席のそばでゆっくり */
  startReplay(): void {
    const b = this.best;
    if (!b || !this.plan || this.opts.calm) return;
    this.replay = { shot: 0, t: 0, started: false };
    this.go("pitch");
    this.pitch = b.pitch;
    this.contact = b.contact;
    this.flight = b.flight;
    this.splash = b.splash;
    this.spot = spotOf(b.flight, b.splash);
    this.marked = false;
    this.mark.hide();
    this.pending = null;
    this.swung = true;
    this.splashed = false;
    this.eventAt = 0;
    this.ft = 0;
    this.pt = b.at - 0.3;
    // 風船の場所などが同じになるように、時計をあのときにもどす
    this.now = b.clock - 0.3;
    this.world.fresh();
    this.world.refill(this.now);
    this.world.celebrate(this.now);
    this.world.crowd.quiet();
    this.world.crowd.behind.visible = true;
    this.seeThrough(false);
    this.follow = false;
    this.ball.setGold(b.pitch.gold);
    this.ball.mesh.visible = true;
    const [ax, ay, az] = PITCH_KINDS[b.pitch.kind].spin;
    this.ball.setAxis(-ax, ay, az);
    this.fx.setTail(b.pitch.gold ? "#ffe07a" : "#ffffff", b.pitch.gold ? "#ff9f2e" : "#bfe2ff", 0.55);
    // 真横から：打者とマシンが向きあって見える
    this.bat.face(b.bat);
    this.bat.setAlpha(1);
    this.bat.reset(true);
    this.bat.tension = 1;
    this.bat.coming = this.pt / pitchTime(b.pitch);
    for (let i = 0; i < 40; i += 1) this.bat.update(0.02);
    this.placeDog(DOG_HOME.x, DOG_HOME.z);
    this.setPose("stand");
    this.drawBoard("きょうの1本");
    // 動かない的に当たったら、そこまで。そうでなければ、落ちるところまで
    const hit = b.flight.events.find((e) => e.type === "target" && !targetOf(e.target!).sway && Math.hypot(e.x, e.z) > 50);
    const end = Math.min(this.spot!.t, hit?.t ?? 99);
    this.replayEnd = end;
    flightAt(b.flight, end, this.endPos);
    this.arc.set((k, out) => flightAt(b.flight, k * end, out) as THREE.Vector3, b.pitch.gold ? "#ffc53a" : this.plan.bat.trail[0]);
    this.arc.group.visible = false;
    this.opts.audio.rewind();
    this.tellReplay();
  }

  private tellReplay(): void {
    const b = this.best!;
    this.opts.events.onReplay({ index: b.index, pitch: b.pitch, result: b.result, shot: this.replay!.shot });
  }

  /** リプレイの速さ */
  private replayRate(): number {
    if (this.phase === "pitch") return 0.32;
    if (this.replay!.shot === 0) return 0.24;
    return this.phase === "after" ? 1 : clamp(this.replayEnd / 3.3, 0.95, 1.7);
  }

  private stepReplay(dt: number): void {
    const r = this.replay!;
    const b = this.best!;
    const { audio, events } = this.opts;
    const power = b.contact.just ? 1 : b.contact.quality * 0.75;
    if (this.phase === "pitch") {
      this.pt += dt;
      if (!r.started && this.pt >= b.at - SWING_LEAD) {
        r.started = true;
        this.bat.swing(b.bat.x, b.bat.y, b.bat.z, Math.max(0.02, b.at - this.pt), b.err);
      }
      if (this.pt < b.at) return;
      this.pt = b.at;
      this.go("freeze");
      this.freeze = 0.16;
      this.shake = power * 0.7;
      this.flash(power, false);
      audio.hit(this.plan!.bat.sound, b.contact.quality, b.contact.just);
    } else if (this.phase === "freeze") {
      this.freeze -= dt;
      if (this.freeze <= 0) this.go("follow");
    } else if (this.phase === "follow") {
      this.ft += dt;
      if (r.shot === 0) {
        if (this.ft < 0.2) return;
        this.replay = { shot: 1, t: 0, started: true };
        this.follow = true;
        this.world.crowd.behind.visible = this.world.nets.visible = false;
        this.arc.group.visible = true;
        this.tellReplay();
      }
      this.playEvents(false);
      const end = this.replayEnd;
      this.arc.show(this.ft / end);
      events.onDistance(this.shownCarry(b.flight));
      if (this.ft >= end) {
        events.onDistance(b.result.carry);
        this.go("after");
      }
    } else {
      this.ft += dt * 0.9;
      if (this.since >= 1.7) this.skipReplay();
    }
  }

  /** リプレイを、おわりにする */
  skipReplay(): void {
    if (!this.replay || (this.replay.shot === 0 && this.replay.t < 0.25)) return;
    this.leaveReplay();
    this.pitch = this.flight = null;
    this.go("done");
    this.camPos.copy(this.box.home);
    this.camLook.copy(this.box.look);
    this.fov = FOV;
    this.placeDog(DOG_HOME.x, DOG_HOME.z);
    this.setPose("cheer");
    this.drawBoard("おつかれさま！");
    this.close();
  }

  private leaveReplay(): void {
    if (!this.replay) return;
    this.replay = null;
    this.bat.face(null);
    this.bat.reset(true);
    this.splash = null;
    this.follow = false;
    this.world.crowd.behind.visible = false;
    this.world.nets.visible = true;
    this.arc.group.visible = false;
    this.mark.hide();
    this.ball.mesh.visible = this.shadow.visible = false;
    this.opts.events.onReplay(null);
  }

  private close(): void {
    this.closed = true;
    this.opts.events.onEnd(!!this.best && !this.opts.calm);
  }

  /** リプレイのカメラ */
  private replayCamera(): void {
    const r = this.replay!;
    const wide = this.size.w > this.size.h;
    const s = this.plan!.hand === "right" ? 1 : -1;
    if (r.shot === 0) {
      // 打者のうしろ、真横から。すこしずつ近づく
      const k = smooth(clamp(r.t / 2.4, 0, 1));
      this.camPos.set(s * (-5.2 + k * 0.5), 0.8, (wide ? 0.3 : 0.6) - k * (wide ? 0.25 : 0.12));
      this.camLook.set(0, wide ? 0.95 : 0.7, (wide ? 0.35 : 0.62) - k * (wide ? 0.25 : 0.12));
      this.fov = (wide ? 32 : 46) - k * 3;
      return;
    }
    // 打席の上から、球を追って外野へ。落ちるところ（当たるところ）の手前で止まる
    const { x, y, z } = this.endPos;
    const go = smooth(clamp(this.ft / this.replayEnd, 0, 1));
    const len = Math.hypot(x, z) || 1;
    const stop = Math.max(12, Math.min(len - 27, fenceAt(Math.atan2(x, -z)) - 12)) / len;
    this.goalPos.set(x * stop, Math.max(10, y * 0.8 + 3), z * stop);
    this.camPos.set((x >= 0 ? -1 : 1) * (wide ? 19 : 13), 13, 17).lerp(this.goalPos, go);
    this.camPos.y = Math.max(this.camPos.y, this.floorAt(this.camPos.x, this.camPos.z));
    this.camLook.copy(this.ballAt(Math.min(this.ft, this.replayEnd), this.q)).lerp(this.endPos, 0.25 + 0.75 * go * go);
    this.fov = (wide ? 46 : 62) - 14 * go - 5 * smooth(clamp((this.ft - this.replayEnd) / 1.4, 0, 1));
  }

  /** もう打席をはなれて、追いかけているか（当たった瞬間のバットは、見せておく） */
  private get away(): boolean {
    return this.follow && !this.replay && (this.phase === "after" || (this.phase === "follow" && this.ft > 0.09));
  }

  private flat(f: Flight, t: number): [number, number] {
    flightAt(f, t, this.q);
    return [this.q.x, this.q.z];
  }

  private homerun(x: number, z: number): void {
    const { audio, calm } = this.opts;
    const next = this.homers + 1;
    const r = this.pending?.result ?? this.best?.result;
    audio.cheer(1, 3);
    audio.homer(!!r && isGrand(r));
    this.world.celebrate(this.now + 3.4);
    this.world.crowd.cheer(1, 3.4);
    this.world.crowd.focus(x, z, 4);
    this.setPose("cheer");
    const n = calm ? 2 : Math.min(7, 4 + Math.floor(next / 4));
    for (let i = 0; i < n; i += 1) {
      const a = (i / Math.max(1, n - 1) - 0.5) * 1.1 + Math.atan2(x, -z) * 0.75;
      const r = 118 + (i % 3) * 14;
      this.fx.firework(Math.sin(a) * r, 34 + ((i * 7) % 5) * 5, -Math.cos(a) * r, 0.75 + (i % 3) * 0.16, 0.12 + i * 0.2);
    }
  }

  /** プラチナメダルにとどいた：空いっぱいの、白と水色の花火 */
  salute(): void {
    const { audio, calm } = this.opts;
    audio.cheer(1, 4);
    audio.platinum();
    this.world.celebrate(this.now + 4);
    this.world.crowd.cheer(1, 4);
    this.setPose("cheer");
    // 打球を追っているカメラからは空が見えないので、まず目の前できらきら。花火は、打席にもどっても、しばらくつづく
    const ahead = this.camera.getWorldDirection(new THREE.Vector3());
    const { x, y, z } = this.camera.position;
    for (const [i, side] of [0, -1, 1].entries()) {
      this.fx.later_(0.05 + i * 0.22, () => this.fx.sparkle(x + ahead.x * 9 - ahead.z * side * 2.4, y + ahead.y * 9 + 1.2, z + ahead.z * 9 + ahead.x * side * 2.4, calm ? 16 : 60, 5, i ? "#8fe3ff" : "#f4fdff", 0.34));
    }
    const n = calm ? 3 : 12;
    for (let i = 0; i < n; i += 1) {
      const a = (((i * 5) % n) / (n - 1) - 0.5) * 1.1;
      this.fx.firework(Math.sin(a) * 128, 40 + ((i * 7) % 5) * 6, -Math.cos(a) * 128, 0.9 + (i % 3) * 0.18, 0.1 + i * 0.34, PLATINUM);
    }
  }

  /** 点を決めて、画面に知らせる */
  private tell(): void {
    this.told = true;
    const { result, run } = this.pending!;
    this.run = run;
    this.results.push(result);
    this.index += 1;
    if (result.kind === "homer") this.homers += 1;
    this.keep(result);
    this.outs = derbyOuts(this.results);
    const say = result.wide ? "広角打法！" : result.kind === "homer" ? "ホームラン！" : result.caught ? "ナイスキャッチ" : result.hits.length ? "大当たり！" : "";
    this.drawBoard(say);
    if (result.wide) this.world.crowd.wave();
    else if (result.kind === "miss" || result.kind === "take") this.world.crowd.sigh();
    if (result.kind === "miss" || result.kind === "foul") this.setPose("wonder");
    this.opts.events.onResult(result, this.slip, this.results);
  }

  private drawBoard(message: string): void {
    const p = this.plan;
    const total = this.results.reduce((n, r) => n + r.points, 0);
    const far = this.results.reduce((n, r) => (r.kind !== "foul" ? Math.max(n, r.carry) : n), 0);
    this.world.board.draw({
      title: p?.title ?? "わんこ打撃場",
      score: p?.mode === "derby" ? `${this.homers}本` : total.toLocaleString("ja-JP"),
      ball: !p ? "--" : p.count === null ? `${Math.max(0, p.outs - this.outs)}` : `${Math.max(0, p.count - this.index)}`,
      far: far ? `${Math.round(far)}m` : "--",
      speed: !this.pitch ? "--" : p?.secret && this.pt < 0 ? "？" : String(this.pitch.speed),
      message,
      dog: this.dogFace,
    });
  }

  private setSignal(c: "red" | "yellow" | "green"): void {
    if (this.signal === c) return;
    if (this.signal && c !== "red" && this.plan) this.opts.audio.beep(c === "green");
    this.signal = c;
    this.world.setSignal(c);
  }

  /* ---------- フレブル ---------- */

  private setPose(pose: DogPose): void {
    if (this.pose === pose) return;
    const map = this.dogMaps.get(pose);
    if (!map) return;
    this.pose = pose;
    this.dog.material.map = map;
  }

  private placeDog(x: number, z: number, hop = 0): void {
    this.dog.position.set(x, hop, z);
    this.dogShadow.position.set(x, 0.021, z + 0.05);
  }

  private moveDog(dt: number): void {
    const d = this.dog.position;
    let right = false;
    let hop = 0;
    if (this.phase === "lobby") {
      const k = this.now % 14;
      this.setPose(k < 5 ? "sit" : k < 7 ? "smile" : k < 9 ? "wave" : k < 12 ? "sit" : "cheer");
      hop = k >= 12 ? Math.abs(Math.sin(this.now * 8)) * 0.18 : 0;
    } else if (this.flight && (this.phase === "follow" || this.phase === "after")) {
      const f = this.flight;
      // どこへ走るか：取れる球は落ちる場所へ。ころがる球は、止まる場所へ。ホームランは柵のほうへ見おくりに
      let gx = f.xs[f.n - 1]!;
      let gz = f.zs[f.n - 1]!;
      let speed = DOG_SPEED;
      if (f.homer) {
        gx = DOG_HOME.x + f.land.x * 0.16;
        gz = DOG_HOME.z + f.land.z * 0.14;
        speed = 10;
      } else if (f.caught) {
        gx = f.land.x;
        gz = f.land.z;
        speed = Math.max(7, Math.hypot(gx - DOG_HOME.x, gz - DOG_HOME.z) / Math.max(0.2, f.land.t - DOG_REACT - 0.12));
      }
      const run = this.ft > DOG_REACT && f.fair;
      const dx = gx - d.x;
      const dz = gz - d.z;
      const left = Math.hypot(dx, dz);
      if (run && left > 0.25) {
        const go = Math.min(left, speed * dt);
        d.x += (dx / left) * go;
        d.z += (dz / left) * go;
        // 画面の右のほうへ走っているか（カメラから見て）
        this.q.set(dx, 0, dz);
        right = this.q.dot(this.p.set(1, 0, 0).applyQuaternion(this.camera.quaternion)) > 0;
        this.setPose(Math.floor(this.ft * 9) % 2 ? "trot" : "walk");
        hop = Math.abs(Math.sin(this.ft * 14)) * 0.22;
      } else if (run) {
        if (f.caught && this.ft >= f.land.t) {
          this.setPose("cheer");
          hop = Math.abs(Math.sin(this.now * 9)) * 0.3;
        } else if (f.homer) {
          this.setPose("cheer");
          hop = Math.abs(Math.sin(this.now * 9)) * 0.3;
        } else this.setPose(f.caught ? "bark" : "sit");
      }
    } else if (this.phase === "done") {
      this.setPose("cheer");
      hop = Math.abs(Math.sin(this.now * 7)) * 0.24;
    } else if (this.pose === "bark") {
      hop = Math.max(0, Math.sin(this.now * 16)) * 0.06;
    }
    this.placeDog(d.x, d.z, hop);
    const c = this.camera.position;
    this.dog.rotation.y = Math.atan2(c.x - d.x, c.z - d.z);
    this.dog.scale.x = right ? -1 : 1;
  }

  /* ---------- カメラ ---------- */

  private goLobbyCamera(snap: number): void {
    const { w, h } = this.size;
    const a = this.opts.calm ? 0.1 : Math.sin(this.now * 0.16) * 0.3;
    const wide = w > h * 1.05;
    // 下（横長なら右）に、えらぶカードが出る。のこったところに、手前の打者と、マシン・フレブルをならべる
    const free = wide ? { w: w - Math.min(w * 0.46, 430), h } : { w, h: clamp(h - 462, 180, h * 0.62) };
    const fov = wide ? 46 : 52;
    const zoom = wide ? h * 0.105 : 27 + free.h * 0.045;
    const r = h / (2 * Math.tan((fov * Math.PI) / 360) * zoom);
    // せなかを見せる絵なので、右打ちは左向き（投手が左）、左打ちは右向き
    const side = !this.poster || this.gear.hand === "left" ? 1 : -1;
    this.goalPos.set(1.2 + Math.sin(a) * r, 2.3 + Math.sin(this.now * 0.13) * 0.4, -18 + Math.cos(a) * r);
    this.goalLook.set(1.1, 1.45, -18.2);
    this.camPos.lerp(this.goalPos, snap);
    this.camLook.lerp(this.goalLook, snap);
    this.fov += (fov - this.fov) * snap;
    const across = this.poster ? 0.5 + side * (wide ? 0.25 : 0.265) : 0.5;
    const ox = w / 2 - free.w * across;
    const oy = h / 2 - free.h * (wide ? 0.62 : 0.66);
    this.camera.setViewOffset(w, h, ox, oy, w, h);
    this.lobbyView = { w, h, ox, oy };
    const scale = 0.245 + free.h * 0.00043;
    this.lobbyAt = { left: BUST_SHEET.w * scale * (wide ? -0.02 : -0.17), right: free.w, top: Math.max(wide ? 66 : 64, wide ? h - BUST_SHEET.h * scale + 6 : 0), scale };
  }
  private lobbyView = { w: 1, h: 1, ox: 0, oy: 0 };
  private lobbyAt = { left: 0, right: 1, top: 0, scale: 1 };

  /** 打ってから t 秒の、画面に出す球の場所（屋根や地面に落ちたら、ぽんとはねる） */
  private ballAt(t: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.splash;
    if (!s || t <= s.t) return flightAt(this.flight!, Math.min(t, this.flight!.time), out) as THREE.Vector3;
    return splashBall(s, t - s.t, out);
  }

  /** 客席や木に落ちた球は、もう見えない */
  private get gone(): boolean {
    const s = this.splash;
    return !!s && this.splashed && splashGone(s, this.ft - s.t);
  }

  /** 追いかけるカメラの、止まる場所を決める。落ちるところ（当たるところ）の、すこし手前で止まって見とどける */
  private planChase(f: Flight): void {
    const hit = f.events.find((e) => e.type === "target" && !targetOf(e.target!).sway && e.t > 0.6);
    const end = Math.min(this.splash?.t ?? f.land.t, hit?.t ?? 99);
    flightAt(f, end, this.p);
    const { x, y, z } = this.p;
    const len = Math.hypot(x, z) || 1;
    this.toX = x / len;
    this.toZ = z / len;
    const room = f.homer ? 19 : 12;
    let t = end;
    while (t > 0 && flightAt(f, t, this.q) && Math.hypot(this.q.x - x, this.q.y - y, this.q.z - z) < room) t -= 1 / 60;
    this.stopAt = Math.max(0.15, t);
    // ホームランは、柵をこえて町の上まで追いかけ、落ちるところがかくれずに見える高さで止まる
    const stop = Math.hypot(this.q.x, this.q.z) - 9;
    this.lane.plan(this.world, this.toX, this.toZ, 78, f.homer ? stop : 0);
    if (!f.homer) this.stopY = 5.5;
    else if (hit) this.stopY = Math.max(8.5, y * 0.75);
    else this.stopY = clearView(this.world, { x: this.q.x - this.toX * 9, z: this.q.z - this.toZ * 9 }, { x, y, z }, Math.max(y + 11, 15));
  }

  /** やぐら（太鼓）・お堂（鐘）の近くを通るか。当てたときは別 */
  private hidden(f: Flight): boolean {
    if (f.hits.includes("taiko") || f.hits.includes("bell")) return false;
    const { x, z } = f.land;
    const len = Math.hypot(x, z) || 1;
    return (["taiko", "bell"] as const).some((id) => {
      const p = targetOf(id).pos;
      const along = (p.x * x + p.z * z) / len;
      return along > 0 && along < len + 4 && Math.abs(p.x * z - p.z * x) / len < 9;
    });
  }

  /** カメラが通ってよい、いちばん低い高さ（やぐら・お堂・マシンの上は、とびこえる） */
  private floorAt(x: number, z: number): number {
    let y = 1.7;
    for (const [ox, oz, high, near, far] of TALL) {
      const d = Math.hypot(x - ox, z - oz);
      y = Math.max(y, 1.7 + (high - 1.7) * smooth(clamp((far - d) / (far - near), 0, 1)));
    }
    return y;
  }

  /** 球のすぐうしろ・すこし上を飛んで、追いかける */
  private chase(): number {
    const f = this.flight!;
    // 止まるところへ近づくと、なめらかにおそくなる
    const w = 0.3;
    const t = Math.max(0, this.stopAt - w * Math.log(1 + Math.exp((this.stopAt - this.ft) / w)));
    const k = smooth(smooth(clamp((this.ft - 0.05) / 0.95, 0, 1)));
    flightAt(f, t, this.p);
    const rest = smooth(clamp((this.ft - this.stopAt + 0.7) / 1.3, 0, 1));
    const goal = this.goalPos.set(this.p.x - this.toX * 9, this.p.y + 2.9 + (this.stopY - this.p.y - 2.9) * rest, this.p.z - this.toZ * 9);
    goal.lerpVectors(this.box.home, goal, k);
    for (const id of ["balloonA", "balloonB"] as const) {
      // アドバルーンの中は、通りぬけない
      const b = targetPos(targetOf(id), this.now);
      this.q.set(goal.x - b.x, goal.y - b.y, goal.z - b.z);
      const d = this.q.length();
      if (d < 7) goal.addScaledVector(this.q, (7 - d) / (d || 1));
    }
    goal.y = Math.max(goal.y, 1.75 + (this.floorAt(goal.x, goal.z) - 1.75) * Math.min(1, k * 6), f.homer ? this.lane.at(Math.hypot(goal.x, goal.z)) : 0);
    return k;
  }

  /** 球・影・しっぽを、建物ごしにも見えるようにする */
  private seeThrough(on: boolean): void {
    for (const m of [this.ball.mesh, this.shadow, this.fx.tail.mesh]) (m.material as THREE.Material).depthTest = !on;
  }

  private moveCamera(dt: number): void {
    const cam = this.camera;
    const { calm } = this.opts;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    if (this.phase === "lobby") {
      this.goLobbyCamera(ease(2.4));
    } else if (this.replay) {
      if (cam.view?.enabled) cam.clearViewOffset();
      this.replayCamera();
    } else {
      // 振ったあとは、打者のほうへ、すこしよせる
      const seen = this.swung && this.phase !== "pitch" ? 1 : 0;
      let across = this.box.across * (1 + seen * (this.flight ? 0.85 : 0.2));
      const posRate = 7;
      let lookRate = 7;
      let fov = FOV;
      this.goalPos.copy(this.box.home);
      this.goalLook.copy(this.box.look);
      if (this.phase === "intro" && !calm) {
        const k = smooth(clamp((this.since - 0.75) / 1.05, 0, 1));
        this.camPos.set(1.9 - k * 1.9, 1.35 + k * 0.4, -12.6 + k * 16);
        this.camLook.lerpVectors(this.q.set(1.1, 1.35, -18), this.box.look, k);
        this.fov = 40 + k * 10;
        this.across = across * k;
      } else {
        const f = this.flight;
        if (f && (this.phase === "follow" || this.phase === "after")) {
          if (this.follow) {
            const k = this.chase();
            across *= 1 - k;
            this.camPos.copy(this.goalPos);
            this.ballAt(this.ft, this.goalLook);
            // やぐらの上などで、球よりずっと高いときは、すこし遠くを見て、球場が見えるようにする
            // 落ちるときは、着くところを画面のまんなかに（下には、結果の字が出る）
            const wide = this.size.w > this.size.h;
            const near = smooth(clamp((this.ft - this.stopAt) / 0.9, 0, 1));
            this.goalLook.y += Math.max(0, this.camPos.y - this.goalLook.y - 4) * 0.3 * k * (f.homer ? 1 - near : 1);
            fov = FOV + (wide ? 2 : 11) * k - (wide ? 5 : f.homer ? 7 : 15) * near;
            lookRate = 10 + 8 * k;
            // 的や壁に当たったあとは、ふだと、落ちていく球を、いっしょに見せる
            if (this.marked && this.spot!.hit) this.goalLook.lerp(this.q.set(this.spot!.x, this.spot!.y + 0.6, this.spot!.z), 0.9);
            if (this.splashed && this.gone) this.goalLook.set(this.splash!.x, this.splash!.y + 0.8, this.splash!.z);
            // 横向きの画面では、着くところを左へよせる（右には、結果の字が出る）
            if (wide && !f.caught) {
              const d = this.camPos.distanceTo(this.goalLook);
              const side = d * Math.tan((this.fov * Math.PI) / 360) * (this.size.w / this.size.h) * 0.42 * near;
              this.goalLook.x -= this.toZ * side;
              this.goalLook.z += this.toX * side;
            }
            if (this.phase === "after" && f.caught) {
              this.goalLook.set(this.dog.position.x, 1.3, this.dog.position.z);
              fov = clamp(700 / Math.max(10, this.camPos.distanceTo(this.goalLook)), 12, 34);
              lookRate = 6;
            }
          } else {
            // その場から見送る（ファウル・ゴロ・動きをへらす設定のとき）
            const far = f.fair ? 1 : 0.5;
            this.ballAt(this.ft, this.q);
            this.goalLook.lerp(this.q.setZ(Math.min(this.q.z, -2)), calm ? 0.55 : far * 0.45);
            fov = calm && f.fair ? 40 : FOV;
            lookRate = 5;
          }
        }
        this.camPos.lerp(this.goalPos, ease(posRate));
        this.camLook.lerp(this.goalLook, ease(lookRate));
        this.fov += (fov - this.fov) * ease(5);
        this.across += (across - this.across) * ease(9);
      }
      const { w, h } = this.size;
      if (Math.abs(this.across) > 5e-4) cam.setViewOffset(w, h, w * this.across, 0, w, h);
      else if (cam.view?.enabled) cam.clearViewOffset();
    }
    this.shake = Math.max(0, this.shake - dt * 4.2);
    const s = this.shake * this.shake * 0.055;
    cam.position.copy(this.camPos);
    if (s > 0) cam.position.add(this.q.set(Math.sin(this.fxNow * 91) * s, Math.sin(this.fxNow * 73 + 1) * s, 0));
    cam.lookAt(this.camLook);
    if (s > 0) cam.rotateZ(Math.sin(this.fxNow * 60) * s * 0.35);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    const { poster } = this;
    if (poster) {
      const on = this.phase === "lobby";
      poster.shown = on ? (calm ? 1 : clamp(poster.shown + dt / 0.35, 0, 1)) : 0;
      poster.place(cam, this.lobbyView, this.lobbyAt, this.now, calm);
    }
  }

  /* ---------- 球・うで・枠 ---------- */

  private moveArm(): void {
    const { arm } = this.world;
    if (this.phase === "windup") {
      const t = this.pt;
      if (t < -0.3) arm.rotation.x = ARM_REST + smooth(clamp((t + WINDUP) / (WINDUP - 0.3), 0, 1)) * 1.62;
      else arm.rotation.x = ARM_REST + 1.62 + (3.78 - 1.62) * clamp((t + 0.3) / 0.3, 0, 1) ** 2.6;
    } else if (this.phase === "pitch" && this.pt < 0.6) {
      const k = clamp(this.pt / 0.55, 0, 1);
      arm.rotation.x = ARM_THROW + 2.5 * (1 - (1 - k) ** 2.4);
    } else if (this.phase !== "pitch") {
      arm.rotation.x = ARM_REST;
    }
    if (this.phase === "windup") {
      const a = arm.rotation.x;
      this.ball.mesh.visible = true;
      this.ball.mesh.position.set(PIVOT.x, PIVOT.y + Math.cos(a) * PIVOT.r, PIVOT.z + Math.sin(a) * PIVOT.r);
      this.ball.mesh.scale.setScalar(0.1);
    }
  }

  private moveBall(dt: number): void {
    const m = this.ball.mesh;
    const cam = this.camera.position;
    let tail = false;
    if (this.phase === "pitch" && m.visible) {
      const p = this.pitch!;
      pitchAt(p, this.pt, m.position);
      this.ball.spin(dt * 26);
      this.fx.tail.update((k, out) => void pitchAt(p, Math.max(0, this.pt - k * 0.0075), out), (at) => Math.max(0.05, at.distanceTo(cam) * 0.0052) * 0.9, cam);
      tail = true;
    } else if (this.flight && (this.phase === "freeze" || this.phase === "follow" || this.phase === "after")) {
      const f = this.flight;
      const t = this.phase === "freeze" ? 0 : this.ft;
      this.ballAt(t, m.position);
      m.visible = !this.gone;
      if (f.caught && this.ft >= f.land.t) {
        // フレブルが、くわえている
        const side = this.p.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
        m.position.set(this.dog.position.x - side.x * 0.75, this.dog.position.y + 1.02, this.dog.position.z - side.z * 0.75 + 0.05);
      } else if (this.phase === "follow") this.ball.spin(dt * 34);
      if (this.phase !== "freeze" && !(f.caught && this.ft >= f.land.t)) {
        this.fx.tail.update((k, out) => void this.ballAt(Math.max(0, t - k * 0.021), out), (at) => Math.max(0.055, at.distanceTo(cam) * (0.0052 + this.big * 0.0045)) * 0.95, cam);
        tail = !this.splashed && (this.phase === "follow" || this.ft < f.time);
      }
    }
    this.fx.tail.mesh.visible = tail;
    this.big += ((this.follow && this.flight ? 1 : 0) - this.big) * (this.follow ? 1 - Math.exp(-dt * 3) : 1);
    if (!m.visible) this.shadow.visible = false;
    if (m.visible) {
      const dist = m.position.distanceTo(cam);
      m.scale.setScalar(this.phase === "windup" ? 0.1 : Math.max(0.058, dist * (0.0052 + this.big * 0.0068)));
      this.shadow.visible = this.phase !== "windup" && m.position.y < 40 && !(this.splash && this.ft > this.splash.t);
      const s = Math.max(0.3, dist * 0.02) * (1 + m.position.y * 0.03);
      // 柵のむこうでは、屋根や客席の上に
      const top = this.splash && this.phase !== "pitch" ? this.world.topAt(m.position.x, m.position.z) : null;
      this.shadow.position.set(m.position.x, top && top.kind !== "ground" ? top.y : 0.024, m.position.z);
      this.shadow.scale.setScalar(s / 0.4);
      this.shadow.material.opacity = clamp(0.62 - m.position.y * 0.012, 0.16, 0.62);
    }
  }

  private moveGuide(dt: number): void {
    const { plan, pitch, pt, phase, swung } = this;
    const atBat = !!plan && (phase === "ready" || phase === "windup" || phase === "pitch" || phase === "freeze");
    // 空振り・見のがしのあとは、球が通ったところと、振ったところを見せる
    const review = plan?.aim === "self" && !this.flight && !!pitch && ((phase === "pitch" && pt > pitchTime(pitch) + 0.03) || phase === "after");
    // カメラが打者のところを通りぬけるときは、すきとおらせる
    const near = this.replay ? (this.replay.shot === 0 ? 1 : 0) : clamp((this.camPos.z - 0.7) / 1.3, 0, 1);
    this.bat.setAlpha(near);
    this.bat.root.visible = !!plan && phase !== "lobby" && near > 0.01;
    this.box.update(dt, plan && !this.replay && (atBat || review) ? { mode: plan.aim, pitch, pt, flying: phase === "pitch", review, swung, ring: plan.ring } : null);
  }

  /* ---------- 1コマ ---------- */

  private tick = (stamp: number): void => {
    if (this.dead) return;
    this.frame = requestAnimationFrame(this.tick);
    const raw = this.last ? (stamp - this.last) / 1000 : 0.016;
    this.last = stamp;
    if (this.paused) return;
    const dt = clamp(raw, 0, 0.05);
    this.watchSpeed(raw);

    if (this.themeGoal) {
      blendTheme(this.theme, this.themeGoal, 1 - Math.exp(-dt * 4.5));
      this.world.applyTheme(this.theme);
      this.tint();
    }
    if (this.guest) {
      const { camera } = this.guest;
      this.now += dt;
      this.fxNow += dt;
      this.guest.frame(dt, stamp);
      this.world.update(this.now, dt, camera.position);
      this.draw(camera);
      return;
    }
    // 打球のあいだは、お店の時計ごと早める（的の場所と、打球の計算がずれないように）
    const sim = this.phase === "freeze" ? 0 : this.replay ? dt * this.replayRate() : this.phase === "follow" ? dt * this.flightRate() : dt;
    if (this.replay) this.replay.t += dt;
    this.fxNow += this.replay?.shot === 0 ? dt * 0.5 : dt;
    this.now += sim;
    this.step(this.phase === "freeze" ? dt : sim);

    this.bat.coming = this.phase === "pitch" ? this.pt / pitchTime(this.pitch!) : -1;
    this.bat.tension = this.phase === "windup" ? smooth(clamp((this.pt + WINDUP) / WINDUP, 0, 1)) : this.phase === "pitch" ? 1 : 0;
    if (sim > 0) this.bat.update(this.replay ? sim : dt);
    this.moveArm();
    this.moveDog(sim);
    this.moveCamera(dt);
    this.moveBall(dt);
    this.moveGuide(dt);
    this.world.cage.visible = !this.replay && !this.away && this.phase !== "lobby" && this.camPos.z > 1;
    this.world.update(this.now, sim, this.camPos);
    this.draw(this.camera);
  };

  private draw(camera: THREE.PerspectiveCamera): void {
    const px = (this.size.h * this.ratio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.mark.update(this.fxNow, camera, this.size.w, this.size.h, this.opts.calm);
    this.fx.update(this.fxNow, px, camera.position, { petals: this.theme.petals, leaf: this.theme.leaf, snow: this.theme.snow, firefly: this.theme.firefly });
    this.renderer.render(this.world.scene, camera);
  }

  /** 重い端末では、絵の細かさを少しずつ下げる */
  private watchSpeed(raw: number): void {
    if (raw > 0.2) return;
    this.slowFrames = clamp(this.slowFrames + (raw > 0.024 ? 1 : -0.6), 0, 80);
    if (this.slowFrames < 70 || this.ratio <= 0.9) return;
    this.slowFrames = 0;
    this.ratio = Math.max(0.85, this.ratio - 0.35);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.size.w, this.size.h, false);
  }

  /** 1コマかいて、絵として取りだす（アイコンづくり用） */
  snapshot(): string {
    this.renderer.render(this.world.scene, this.camera);
    return this.canvas.toDataURL("image/png");
  }
}
