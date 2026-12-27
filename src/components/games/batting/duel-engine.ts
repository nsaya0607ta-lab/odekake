/**
 * 試合の進行と、画面（three.js）。投げるほう（マウンド）も、打つほう（打席）も、ここで動かす
 * =============================================================
 * ・球場・音・球・花火は、打席のエンジン（engine.ts）から借りる（lend / host）。カメラと人は、こちらで持つ
 * ・1球の結果（打者の振り・打球・守備・点）は、投げた瞬間（打つほうでは、振った瞬間）に全部決まっている（match.ts の throwPitch）。画面は、それをなぞるだけ
 * ・投げる操作は打席と同じ考えかた：指をすべらせたぶんだけねらいが動き、はなすと投げはじめる。もう一度タップした瞬間に、球が手をはなれる
 * ・打つ操作は「打つ」とまったく同じ道具（box.ts）
 */
import * as THREE from "three";
import type { BatSpec } from "@/lib/games/batting/bats";
import { SWING_LEAD } from "@/lib/games/batting/config";
import { flightAt } from "@/lib/games/batting/flight";
import { PITCH_KINDS, pitchAt, pitchTime } from "@/lib/games/batting/pitch";
import type { Guess, Pace, Swing } from "@/lib/games/batting/pitching/batter-ai";
import { along, ballAt, type Play } from "@/lib/games/batting/pitching/defense";
import { BASES, NINE, POSITIONS } from "@/lib/games/batting/pitching/field";
import { aceOf, advance, type Game, nowOf, score } from "@/lib/games/batting/pitching/game";
import { matchWindow, swung as swungBy } from "@/lib/games/batting/pitching/hands";
import { batterOf, foeOf, guessOf, lineupOf, newMatch, pitchOf, throwPitch, type Match, type ThrowInput, type Turn } from "@/lib/games/batting/pitching/match";
import { callPitch, type Sign } from "@/lib/games/batting/pitching/pitcher-ai";
import { HOME, type TeamId } from "@/lib/games/batting/pitching/teams";
import { type FormId, type Grade, releaseWindow, throwOf, TOO_LATE, windupTime } from "@/lib/games/batting/pitching/throwing";
import { slipOf, type Slip } from "@/lib/games/batting/slip";
import { SWINGS, type SwingId } from "@/lib/games/batting/swings";
import type { AimMode, Hand, Pitch, PitchKind } from "@/lib/games/batting/types";
import { BatterBox, LAG } from "./box";
import { Cast, type Man } from "./cast";
import { ballShot, camOf, changeShot, dropShot, finaleShot, fistShot, introShot, lobbyShot, moundShot, newShot, plateShot, slowShot, welcomeShot } from "./duel-shots";
import { clearView, Lane, splashBall, splashDown, splashGone, splashOf, spotOf, type Splash, type Spot as Drop } from "./landing";
import type { Guest, Stage } from "./engine";
import { Mound } from "./mound";
import { boasting, catching, cheer, facing, GUARD, gutsy, judging, leading, mirror, pitching, ready, running, setting, sorry, squat, throwing, type Pose } from "./poses3d";

/** 試合のあいだ変わらない、打つほうの設定 */
export type BatPlan = { aim: AimMode; hand: Hand; bat: BatSpec; swing: SwingId };
export type DuelPlan = {
  team: TeamId;
  hand: Hand;
  form: FormId;
  kinds: readonly PitchKind[];
  kind: PitchKind;
  ease: boolean;
  seed: number;
  /** 表と裏のある試合。from は、はじめる（つづける）ところ、seen は、エースがここまでに投げた球 */
  game: { bat: BatPlan; from: Game; seen: readonly Turn[] } | null;
};
/** 1球ぶんの、決まったこと。move は、した操作（見のがしは null） */
export type Done = { turn: Turn; move: ThrowInput | Swing | null; game: Game | null; next: Game | null };
type Spot = { x: number; y: number };

export type DuelEvents = {
  /** 投げるほう：つぎの1球を投げられる。bubble は、打者の頭の上（画面の px） */
  onAim: (m: Match, g: Game | null, guess: Guess, bubble: Spot) => void;
  /** 打つほう：投手がかまえた。tell は、つぎの球の速さが顔に出ているとき */
  onSign: (m: Match, g: Game, tell: Pace | null, bubble: Spot) => void;
  onHold: (on: boolean) => void;
  onWindup: () => void;
  onKind: (k: PitchKind) => void;
  onStyle: (id: SwingId) => void;
  onRelease: (pitch: Pitch, grade: Grade | null, timing: number) => void;
  onSwing: () => void;
  /** 1球の結果が決まった（画面で見せるのは、このあと） */
  onDone: (d: Done) => void;
  /** 打った（打たれた）瞬間 */
  onHit: (t: Turn, slip: Slip | null) => void;
  /** 審判の声・打球の結果 */
  onCall: (t: Turn, m: Match, slip: Slip | null) => void;
  /** 三振のあと。スローで見せるなら、その球。ガッツポーズなら null */
  onShow: (t: Turn | null) => void;
  onClear: () => void;
  /** 打席に新しい人。star は、こわい打者がチャンスで出てきたとき */
  onBatter: (m: Match, g: Game | null, star: boolean) => void;
  onChange: (m: Match, g: Game | null) => void;
  onOver: (m: Match, turns: readonly Turn[], g: Game | null) => void;
  onEnd: () => void;
};

type Phase = "off" | "lobby" | "intro" | "enter" | "aim" | "sign" | "windup" | "pitch" | "mitt" | "freeze" | "field" | "slow" | "fist" | "welcome" | "change" | "finale";

/** ミットのまんなか（手首から） */
const POCKET = 0.09;
/** ミットに入るところ */
const MITT_Z = 0.74;
const MOUND_Z = -18.44;
/** 相手の打者が、バットを振りはじめてから当たるまで（秒） */
const LEAD = 0.17;
/** 投手がかまえてから、ふりかぶるまで（秒） */
const SIGN = 0.95;
/** スローで見せる速さと、はなす何秒まえから見せるか */
const SLOW = { rate: 0.3, before: 0.16 };
/** 打席から見て、球がうしろへぬけるところ */
const PAST_Z = 3.1;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);
const V = () => new THREE.Vector3();

export class DuelEngine implements Guest {
  readonly camera = new THREE.PerspectiveCamera(6, 1, 0.5, 2400);
  private root = new THREE.Group();
  private cast: Cast;
  private mound = new Mound();
  private box = new BatterBox((on) => this.events.onHold(on));

  private plan: DuelPlan | null = null;
  private match!: Match;
  private next: Match | null = null;
  private game: Game | null = null;
  private nextGame: Game | null = null;
  private turn: Turn | null = null;
  private turns: Turn[] = [];
  /** エースが投げた球（配球は、これを見て決まる） */
  private seen: Turn[] = [];
  private phase: Phase = "off";
  private since = 0;
  private time = 0;
  private last = 0;
  private size = { w: 1, h: 1 };
  /** 投げている人の、利き手（右が 1）と投げかた */
  private side = 1;
  private form: FormId = "over";
  private guess: Guess | null = null;
  private sign: Sign | null = null;
  /** 飛んでいる球 */
  private pitch: Pitch | null = null;
  private slip: Slip | null = null;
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
  /** ホームランの、落ちるところと、そこを見とどけるカメラ */
  private drop: { splash: Splash; spot: Drop; eye: { x: number; y: number; z: number }; down: boolean; marked: boolean } | null = null;
  private lane = new Lane();
  /** 打球を見せる速さ（長いホームランは、すこし早め。「打つ」と同じ） */
  private pace = 1;
  private eventAt = 0;
  private tossAt = 0;
  private outAt = 0;
  private freeze = 0;
  private strike = 0;
  private out = 0;
  private shake = 0;
  private mitt = V();
  private mittGoal = V();
  private ballPos = V();
  private p = V();
  private q = V();
  private shot = newShot();
  private want = newShot();
  private cut = true;
  private rush = false;
  private closed = false;
  private ended = false;
  private rival: TeamId | null = null;
  /** 相手が入れかわるときの、ひとはね（0〜1） */
  private hop = 1;

  constructor(private stage: Stage, private events: DuelEvents) {
    this.cast = new Cast(stage.world);
    if (stage.hero) this.box.bat.setArt(stage.hero);
    this.root.add(this.cast.root, this.mound.root, this.box.guide, this.box.bat.root);
    this.root.visible = false;
    stage.world.scene.add(this.root);
  }

  /** いま、こちらが打っているか */
  private get batting(): boolean {
    return this.game?.half === "bottom";
  }
  /** 打つ人の利き手 */
  private get batHand(): Hand {
    return this.batting ? this.plan!.game!.bat.hand : batterOf(this.match).hand;
  }

  /* ---------- 外から呼ぶもの ---------- */

  start(plan: DuelPlan): void {
    this.plan = plan;
    this.game = plan.game?.from ?? null;
    this.match = this.game ? nowOf(this.game) : newMatch(plan.team, plan.seed, plan.hand, plan.kinds, { form: plan.form });
    this.seen = [...(plan.game?.seen ?? [])];
    this.next = this.nextGame = this.turn = this.pitch = null;
    this.turns = [];
    this.closed = this.ended = false;
    this.rush = false;
    this.mound.start(plan.hand, plan.form);
    this.mound.setKind(plan.kind);
    this.root.visible = true;
    this.stage.ball.setGold(false);
    this.stage.world.crowd.quiet();
    this.suit();
    this.go("intro");
    this.cut = true;
    this.cast.hitter.set("stand");
    this.board("プレイボール！");
    this.events.onBatter(this.match, this.game, false);
  }

  /** 表と裏で、服と持ち場を入れかえる */
  private suit(): void {
    const plan = this.plan!;
    if (this.batting) {
      const ace = aceOf(this.game!);
      const { bat, hand, swing, aim } = plan.game!.bat;
      this.cast.dress(plan.team, HOME.id, ace.hand);
      this.side = ace.hand === "right" ? 1 : -1;
      this.form = ace.form;
      this.box.enter(bat, hand, aim === "self" ? swing : "normal");
      for (let i = 0; i < 30; i += 1) this.box.bat.update(0.03);
    } else {
      this.cast.dress(HOME.id, plan.team, plan.hand);
      this.side = plan.hand === "right" ? 1 : -1;
      this.form = plan.form;
      this.mound.clear();
    }
    this.cast.hitter.setHand(this.batHand);
    this.home();
  }

  leave(): void {
    this.plan = this.game = null;
    this.phase = "off";
    this.root.visible = false;
    this.stage.ball.mesh.visible = this.stage.shadow.visible = false;
    this.stage.fx.tail.mesh.visible = false;
  }

  /** ひとやすみ：投げはじめていたら、かまえにもどす（球が来ているあいだに止めたら、同じ球を投げなおす） */
  rest(): void {
    this.mound.drop();
    this.box.release();
    this.box.keys.clear();
    this.last = 0;
    if (this.phase !== "windup" && !(this.phase === "pitch" && this.batting && !this.swung)) return;
    this.stage.audio.hush();
    this.toAim();
  }

  /** 投げる球をえらぶ。投げている最中は、変えられない（false） */
  setKind(kind: PitchKind): boolean {
    if (this.phase === "windup" || this.phase === "pitch") return false;
    this.mound.setKind(kind);
    return true;
  }

  /** 振りかたをえらぶ（もう振ったあとなら、つぎの球から） */
  setStyle(id: SwingId): void {
    this.box.setStyle(id, !this.swung);
  }

  dispose(): void {
    this.stage.mark.hide();
    this.stage.world.scene.remove(this.root);
    this.cast.dispose();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (m.isMesh && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh) m.geometry.dispose();
    });
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.camera.aspect = w / h;
    this.box.resize(w, h);
    this.cut = true;
  }

  /** ロビー：マウンドで、相手とにらみあう */
  lobby(team: TeamId, hand: Hand): void {
    const change = this.phase === "lobby" && this.rival !== team;
    this.plan = this.game = null;
    this.match = newMatch(team, 1, hand, []);
    this.side = hand === "right" ? 1 : -1;
    this.rival = team;
    this.cast.dress(HOME.id, team, hand);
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

  portraits(): Map<TeamId, string> {
    return this.cast.portraits();
  }

  /* ---------- 入力 ---------- */

  private late(stamp: number): number {
    return clamp((stamp - this.last) / 1000, -0.05, 0.05) - LAG;
  }

  pointerDown(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    if (this.batting && this.phase !== "intro" && this.phase !== "change" && this.phase !== "finale") {
      const over = this.phase === "mitt" || this.phase === "field" || this.phase === "welcome";
      if (over) this.skip();
      if (this.plan!.game!.bat.aim === "auto" || this.box.holding) {
        // 「ねらって打つ」でも、もう1本の指でふれたら、その瞬間に振る
        if (!over) this.swingAt(stamp);
        return;
      }
      this.box.down(id, x, y, stamp, mouse, over);
      return;
    }
    if (this.phase === "windup") this.fire(stamp);
    else if (this.phase !== "aim") this.skip();
    else if (mouse) this.windup();
    else if (!this.mound.holding) {
      this.mound.down(id, x, y, stamp);
      this.events.onHold(true);
    }
  }

  pointerMove(id: number, x: number, y: number, stamp: number, mouse: boolean): void {
    if (this.batting) {
      if (this.plan!.game!.bat.aim === "self") this.box.move(id, x, y, stamp, mouse);
    } else this.mound.move(id, x, y, stamp, mouse, this.phase === "aim");
  }

  pointerUp(id: number, stamp: number, cancelled: boolean): void {
    // 投げるほうでおいた指を、チェンジのあとではなすこともある
    if (this.mound.up(id)) {
      this.events.onHold(false);
      if (!cancelled && this.phase === "aim") this.windup();
      return;
    }
    const d = this.box.up(id, stamp);
    if (!d || cancelled || !this.batting) return;
    if (this.canSwing) this.swingAt(stamp);
    else if (!d.skip && (this.phase === "sign" || (this.phase === "windup" && this.wt < this.dur - 0.3))) {
      // 球が来るまえにはなしたら、素振り
      this.box.bat.swing(this.box.aim.x, this.box.aim.y, 0, SWING_LEAD, 0);
      this.stage.audio.whiff();
    }
  }

  key(code: string, down: boolean, stamp: number): boolean {
    if (code.startsWith("Arrow")) {
      if (this.batting) return this.box.arrow(code, down);
      if (down) this.mound.keys.add(code);
      else this.mound.keys.delete(code);
      return true;
    }
    if (!down) return false;
    const n = Number(/^Digit([1-9])$/.exec(code)?.[1] ?? 0);
    if (n && this.batting) {
      const w = SWINGS[n - 1];
      if (w && this.plan!.game!.bat.aim === "self") {
        this.setStyle(w.id);
        this.events.onStyle(w.id);
      }
      return true;
    }
    if (n) {
      const k = this.plan?.kinds[n - 1];
      if (k && this.phase === "aim") {
        this.mound.setKind(k);
        this.events.onKind(k);
      }
      return true;
    }
    if (code !== "Space" && code !== "Enter") return false;
    if (this.batting && this.phase === "pitch") this.swingAt(stamp);
    else if (this.batting) this.skip();
    else if (this.phase === "windup") this.fire(stamp);
    else if (this.phase === "aim") this.windup();
    else this.skip();
    return true;
  }

  /** 待ち時間をとばす（結果を見たあとだけ） */
  private skip(): void {
    const { phase } = this;
    if (phase === "intro" || phase === "fist" || phase === "slow" || phase === "welcome" || (phase === "change" && this.since > 0.5) || (phase === "finale" && this.since > 1.2)) this.since += 9;
    else if (phase === "mitt" || phase === "field") this.rush = true;
  }

  /* ---------- 進行 ---------- */

  private go(phase: Phase): void {
    this.phase = phase;
    if (phase !== "field") this.stage.mark.hide();
    this.since = 0;
  }

  /** みんなを、守るところへ */
  private home(): void {
    for (const id of POSITIONS) {
      const m = this.cast.men[id];
      const h = NINE[id].home;
      m.x = h.x;
      m.z = h.z;
      m.step = 0;
      m.yaw = id === "c" ? Math.PI : Math.atan2(-h.x, -h.z);
      m.fig.gloveDir = null;
    }
    this.arm = -1;
  }

  /** こわい打者が、チャンスで出てきたか */
  private get star(): boolean {
    const { match: m } = this;
    return !this.batting && batterOf(m).type === "ace" && (m.bases.some(Boolean) || (!!this.game && this.game.inning >= this.game.innings));
  }

  private walkIn(): void {
    const { hitter } = this.cast;
    hitter.setHand(this.batHand);
    hitter.set("walk");
    hitter.tension = 0;
    this.mound.clear();
    this.home();
    this.cut = true;
    this.board("");
    const { star } = this;
    this.events.onBatter(this.match, this.game, star);
    if (star) this.stage.audio.clap();
    this.go("enter");
  }

  /** 画面の、どこに見えるか */
  private seenAt(p: THREE.Vector3): Spot {
    this.moveCamera(0);
    p.project(this.camera);
    return { x: ((p.x + 1) / 2) * this.size.w, y: ((1 - p.y) / 2) * this.size.h };
  }

  private toAim(): void {
    const { hitter, men } = this.cast;
    this.go(this.batting ? "sign" : "aim");
    this.arm = -1;
    this.home();
    this.rush = false;
    this.swung = false;
    this.turn = this.batting ? null : this.turn;
    this.pitch = this.slip = null;
    const m = this.match;
    if (this.batting) {
      this.box.wear();
      this.box.center();
      this.box.bat.reset();
      this.sign = callPitch(aceOf(this.game!), m, this.seen);
      men.p.fig.place(0, MOUND_Z, 0);
      men.p.fig.pose(this.pitcherPose());
      men.p.fig.root.updateWorldMatrix(true, true);
      this.events.onSign(m, this.game!, this.sign.tell, this.seenAt(men.p.fig.top(this.p)));
      if (m.outs === 2 && (m.bases[1] || m.bases[2])) this.stage.audio.clap();
      return;
    }
    hitter.tension = 0;
    hitter.set("stand");
    this.guess = guessOf(m);
    // 待っている球が顔に出る人は、バットのゆれにも出る
    hitter.waggle = !this.guess.show ? 1 : this.guess.pace === "fast" ? 1.9 : 0.55;
    hitter.figure.root.updateWorldMatrix(true, true);
    this.events.onAim(m, this.game, this.guess, this.seenAt(hitter.figure.top(this.p)));
    if (m.strikes === 2 && (m.balls === 3 || m.outs === 2)) this.stage.audio.clap();
  }

  private windup(): void {
    this.go("windup");
    this.wt = 0;
    this.arm = 0;
    this.gap = 0;
    this.dur = windupTime(this.batting ? "straight" : this.mound.kind, this.match.bases.some(Boolean)) * (this.batting ? 1.1 : 1);
    this.stage.audio.wind(this.dur);
    this.events.onWindup();
  }

  private fire(stamp: number): void {
    const err = this.wt + this.late(stamp) - this.dur;
    // ふりかぶってすぐの、二度おしは気にしない
    if (this.plan!.ease || err < -0.3) return;
    this.release(err > TOO_LATE ? null : err);
  }

  /** こちらが投げた */
  private release(err: number | null): void {
    const move: ThrowInput = { kind: this.mound.kind, aim: { ...this.mound.aim }, err };
    this.settle(throwPitch(this.match, move), move);
    const turn = this.turn!;
    const { flight, grade, reaction } = turn;
    this.send(turn.pitch, grade);
    const late = reaction.swing?.err ?? 0;
    this.contactAt = this.flightTime + (flight ? clamp(late, -0.03, 0.03) : Math.max(late, LEAD - this.flightTime));
    this.mound.released(grade);
    this.events.onRelease(turn.pitch, grade, turn.timing);
  }

  /** 相手のエースが投げた。結果は、振ったとき（見のがしたとき）に決まる */
  private deliver(): void {
    const { pitch, grade } = pitchOf(this.match, this.sign!);
    this.send(pitch, grade);
    this.events.onRelease(pitch, null, 0);
  }

  private send(pitch: Pitch, grade: Grade): void {
    const { fx, audio, ball } = this.stage;
    this.pitch = pitch;
    this.gap = this.dur - this.wt;
    this.pt = 0;
    this.swung = this.called = false;
    this.flightTime = pitchTime(pitch);
    const perfect = grade === "perfect";
    if (this.batting) fx.setTail("#ffffff", "#bfe2ff", 0.55);
    else {
      const { color } = throwOf(pitch.kind);
      fx.setTail(perfect ? "#fff6cf" : "#ffffff", color, perfect ? 1 : 0.62);
      if (perfect) fx.sparkle(pitch.from!.x, pitch.from!.y, pitch.from!.z, 14, 1.6, "#ffe9a0", 0.06);
    }
    audio.sling(this.flightTime, perfect && !this.batting);
    const [ax, ay, az] = PITCH_KINDS[pitch.kind].spin;
    ball.setAxis(-ax, ay * this.side, az);
    this.go("pitch");
  }

  /** 1球の結果を、とっておく */
  private settle({ match, turn }: { match: Match; turn: Turn }, move: Done["move"]): void {
    this.next = match;
    this.turn = turn;
    if (this.batting) this.seen.push(turn);
    else this.turns.push(turn);
    this.nextGame = this.game ? advance(this.game, match, turn) : null;
    this.events.onDone({ turn, move, game: this.game, next: this.nextGame });
  }

  /* ---------- 打つ ---------- */

  private get canSwing(): boolean {
    return this.batting && this.phase === "pitch" && !this.swung && this.pt > 0.1;
  }

  private resolve(s: Swing | null): void {
    const { bat, hand, aim } = this.plan!.game!.bat;
    const batter = batterOf(this.match);
    this.settle(throwPitch(this.match, this.sign!, (p) => swungBy(p, s, batter, { hand, mode: aim, bat })), s);
  }

  private swingAt(stamp: number): void {
    if (!this.canSwing) return;
    const { box } = this;
    const pitch = this.pitch!;
    const { bat, hand, aim: mode } = this.plan!.game!.bat;
    const aim = { ...box.aim };
    this.swung = true;
    box.swungAim = aim;
    this.contactAt = this.pt + this.late(stamp) + SWING_LEAD;
    const err = this.contactAt - this.flightTime;
    this.resolve({ err, aim, swing: box.style.id });
    const contact = this.turn!.contact;
    this.slip = slipOf({ pitch, err, mode, aim, hand, bat, swing: box.style, window: matchWindow(pitch, batterOf(this.match)) }, contact);
    const at = pitchAt(pitch, this.contactAt, { x: 0, y: 0, z: 0 });
    const lead = Math.max(0.018, this.contactAt - this.pt);
    const self = mode === "self";
    box.bat.swing(self ? aim.x : at.x, self ? aim.y : at.y - (contact?.dy ?? 0.03), clamp(at.z, -0.6, 0.4), lead, err);
    if (!contact) this.stage.audio.whiff();
    this.events.onSwing();
  }

  /** この1球のあと、どこへ進むか */
  private after(): void {
    const t = this.turn!;
    const far = this.phase !== "mitt";
    this.match = this.nextGame ? nowOf(this.nextGame) : this.next!;
    const over = this.nextGame ? !!this.nextGame.end : this.match.over;
    const mine = this.batting;
    if (over) this.match = this.next!;
    this.game = this.nextGame;
    this.next = this.nextGame = null;
    this.rush = false;
    this.events.onClear();
    if (over) {
      this.finale();
      return;
    }
    if (t.change) {
      if (this.game) this.suit();
      this.home();
      this.cut = true;
      this.go("change");
      const { audio, world } = this.stage;
      if (!mine) audio.praise(1);
      audio.cheer(mine ? 0.3 : 0.5, 1.4);
      world.crowd.cheer(mine ? 0.4 : 0.7, 1.8);
      this.board("チェンジ！");
      this.events.onChange(this.match, this.game);
      return;
    }
    if (t.finish) this.walkIn();
    else {
      this.cut = far;
      this.toAim();
    }
  }

  /** 勝ったか（おさえたか）。引き分けは null */
  private get good(): boolean | null {
    const end = this.game?.end;
    if (end) return end.winner === "draw" ? null : end.winner === "us";
    return this.match.runs <= foeOf(this.match).medals[0];
  }

  private finale(): void {
    const { good, game, match, plan } = this;
    const shut = game ? good === true : match.runs === 0;
    this.cut = true;
    this.go("finale");
    // 試合では、勝ったチームがマウンドに集まる
    if (game) {
      const us = good !== false;
      this.cast.dress(us ? HOME.id : plan!.team, us ? plan!.team : HOME.id, us ? plan!.hand : aceOf(game).hand);
      this.side = (us ? plan!.hand : aceOf(game).hand) === "right" ? 1 : -1;
    }
    this.home();
    if (!this.closed) {
      this.closed = true;
      this.events.onOver(match, this.turns, game);
    }
    this.board(game ? (good === null ? "引き分け" : good ? "勝利！！" : "ゲームセット") : match.runs === 0 ? "完封！" : good ? "ナイスピッチ！" : "ゲームセット");
    const { audio, fx, world, calm } = this.stage;
    if (!good) {
      if (good === null) audio.cheer(0.5, 1.6);
      else audio.groan();
      return;
    }
    audio.praise(shut ? 3 : 2);
    audio.cheer(1, 3);
    world.crowd.cheer(1, 4);
    world.celebrate(this.stage.clock() + 4);
    fx.confetti(0, 5, MOUND_Z, calm ? 40 : 160, 6, 0.2);
    if (shut) for (let i = 0; i < (calm ? 2 : 6); i += 1) fx.firework((i - 2.5) * 26, 44 + (i % 3) * 10, -150, 0.9, 0.2 + i * 0.3);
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
    const { phase, batting } = this;
    const slow = phase === "slow" ? SLOW.rate : 1;
    this.moveMen(dt * slow);
    this.moveCamera(dt);
    this.moveBall(dt);
    this.moveBat(phase === "freeze" ? 0 : dt);
    const step = phase === "aim" || phase === "windup" || phase === "pitch" ? phase : phase === "enter" ? "wait" : phase === "mitt" || phase === "freeze" ? "after" : null;
    if (phase === "slow") this.mound.replay(this.pitch!, this.pt, this.camera.position);
    else this.mound.update(dt, step && !batting ? { step, time: this.time, pt: this.pt, wt: this.wt, dur: this.dur, ease: this.plan.ease, stamina: this.match.stamina } : null);
  }

  /** 打席の道具（ゾーン・バットの影・手に持ったバット） */
  private moveBat(dt: number): void {
    const { box, phase, batting, pitch, pt } = this;
    const plate = batting && (phase === "enter" || phase === "sign" || phase === "windup" || phase === "pitch" || phase === "mitt" || phase === "freeze");
    // 打ったあとも、ふりぬくところまで見せて、すっと消す
    const past = batting && phase === "field" ? 1 - clamp((this.ft - 0.14) / 0.18, 0, 1) : 0;
    box.bat.setAlpha(plate ? 1 : past);
    box.bat.root.visible = plate || past > 0.01;
    if (!plate) {
      if (past > 0.01 && dt > 0) box.bat.update(dt);
      box.update(dt, null);
      return;
    }
    const mode = this.plan!.game!.bat.aim;
    box.bat.tint(this.stage.theme().dog);
    box.bat.coming = phase === "pitch" && pitch ? pt / this.flightTime : -1;
    box.bat.tension = phase === "windup" ? smooth(clamp(this.wt / this.dur, 0, 1)) : phase === "pitch" ? 1 : 0;
    if (dt > 0) box.bat.update(dt);
    const review = mode === "self" && !this.turn?.flight && !!pitch && (phase === "mitt" || (phase === "pitch" && pt > this.flightTime + 0.03));
    box.update(dt, phase === "mitt" && !review ? null : { mode, pitch, pt, flying: phase === "pitch", review, swung: this.swung, ring: mode === "auto" });
  }

  private greet(dt: number): void {
    const { men, hitter, runners, judge, ballShadow } = this.cast;
    this.hop = Math.min(1, this.hop + dt / 0.42);
    const jump = Math.sin(this.hop * Math.PI);
    for (const id of POSITIONS) men[id].fig.show(id === "p");
    runners.forEach((r, i) => r.fig.show(i === 0));
    hitter.root.visible = hitter.figure.shadow!.visible = false;
    judge.show(false);
    this.mound.root.visible = this.box.guide.visible = this.box.bat.root.visible = ballShadow.visible = false;
    this.stage.ball.mesh.visible = this.stage.shadow.visible = this.stage.fx.tail.mesh.visible = false;
    this.face(jump);
    this.moveCamera(dt);
  }

  /** マウンドで、相手と向かいあう */
  private face(jump = 0): void {
    const p = this.cast.men.p.fig;
    p.place(-0.72, MOUND_Z, 0.3);
    p.pose(this.side > 0 ? facing(this.time) : mirror(facing(this.time)));
    const r = this.cast.runners[0]!.fig;
    r.place(0.72, MOUND_Z, -0.3 + (1 - this.hop) * 3, jump * 0.34);
    r.pose(boasting(this.time));
  }

  private step(dt: number): void {
    const s = this.since;
    const t = this.turn;
    const { batting } = this;
    if (this.arm >= 0 && this.phase !== "slow") this.arm += dt;
    this.shake = Math.max(0, this.shake - dt * 4);
    if (this.phase === "intro") {
      if (s > 2.1) {
        this.cut = true;
        this.walkIn();
      }
    } else if (this.phase === "enter") {
      if (s > (this.star ? 1.7 : batting ? 0.55 : 0.9)) this.toAim();
    } else if (this.phase === "sign") {
      if (s > SIGN) this.windup();
    } else if (this.phase === "windup") {
      this.wt += dt;
      if (batting) {
        if (this.wt >= this.dur) this.deliver();
        return;
      }
      this.cast.hitter.tension = smooth(clamp(this.wt / this.dur, 0, 1));
      if (this.plan!.ease && this.wt >= this.dur) this.release(releaseWindow(this.match.stamina) * 0.42);
      else if (this.wt > this.dur + TOO_LATE + LAG) this.release(null);
    } else if (this.phase === "pitch") {
      this.pt += dt;
      if (!batting) this.foeSwing();
      if (this.turn?.flight) {
        if (this.pt >= this.contactAt) this.crack();
      } else if (this.pt >= this.mittAt) {
        if (!this.turn) this.resolve(null);
        this.catchBall();
      }
    } else if (this.phase === "mitt") {
      if (!this.called && s > (t!.reaction.swing ? 0.16 : 0.24)) this.call();
      const k = t!.finish === "strikeout" || t!.finish === "looking";
      const wait = k && !batting ? 0.55 : t!.finish ? 1.35 : 0.98;
      if (this.called && (s > wait || (this.rush && s > 0.4))) {
        if (k && !batting && !this.stage.calm && !this.rush) this.celebrateOut();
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
      this.field(dt * this.pace);
    } else if (this.phase === "slow") {
      this.pt += dt * SLOW.rate * (this.pt < 0 ? 1.6 : 1);
      this.arm = this.dur + this.pt;
      this.foeSwing();
      if (s > 9 || this.pt > this.mittAt + 0.14) this.after();
    } else if (this.phase === "fist") {
      if (s > 1.6) this.after();
    } else if (this.phase === "welcome") {
      if (s > 2.3) this.after();
    } else if (this.phase === "change") {
      if (s > (this.game ? 3 : 2.2)) this.walkIn();
    } else if (this.phase === "finale" && s > 4.4 && !this.ended) {
      this.ended = true;
      this.events.onEnd();
    }
  }

  /** 相手の打者が振る */
  private foeSwing(): void {
    const swing = this.turn!.reaction.swing;
    if (!swing || this.swung || this.pt < this.contactAt - LEAD) return;
    this.swung = true;
    this.cast.hitter.swing(swing.aim.x, swing.aim.y, LEAD, swing.err);
    if (!this.turn!.flight) this.stage.audio.whiff();
  }

  private get mittAt(): number {
    return this.flightTime * (this.batting ? 1.17 : 1.045);
  }

  /** ミットに入った */
  private catchBall(): void {
    const { audio, fx, calm } = this.stage;
    const t = this.turn!;
    const perfect = t.grade === "perfect" && !this.batting;
    this.go("mitt");
    audio.mitt(t.pitch.speed, perfect);
    if (this.batting) return;
    this.ballAtMitt(this.p);
    if (perfect) fx.impact(this.p, 0.34, throwOf(t.pitch.kind).color);
    fx.sparkle(this.p.x, this.p.y, this.p.z - 0.12, perfect ? 16 : 7, 1, "#fff0c4", 0.05);
    this.mound.mark(t.pitch, t.pitches - 1);
    if (perfect && !calm) this.shake = 0.5;
  }

  private call(): void {
    const { audio, world } = this.stage;
    const t = this.turn!;
    const k = t.finish === "strikeout" || t.finish === "looking";
    this.called = true;
    this.strike = t.call === "ball" ? 0 : 1;
    this.out = k ? 1 : 0;
    audio.umpire(k ? 2 : t.call === "ball" ? 0 : 1);
    if (k && this.batting) audio.groan();
    else if (k) {
      this.cast.hitter.set("sad");
      audio.cheer(0.65, 1.7);
      audio.praise(this.next!.tally.ks >= 5 || t.change ? 2 : 1);
      world.crowd.cheer(0.85, 2);
    } else if (t.finish === "walk") {
      if (this.batting) {
        audio.cheer(0.35, 1.2);
        world.crowd.cheer(0.5, 1.2);
      } else audio.groan();
    }
    if (t.finish) this.board(t.finish === "looking" ? "見のがし三振" : t.finish === "walk" ? "フォアボール" : "空振り三振！");
    this.events.onCall(t, this.next!, this.slip);
  }

  /** 三振のあと：いい球なら、キャッチャーの目からスローで。そうでなければ、ガッツポーズ */
  private celebrateOut(): void {
    const t = this.turn!;
    this.cut = true;
    if (t.grade === "perfect") {
      this.go("slow");
      this.board("");
      this.pt = -SLOW.before;
      this.swung = false;
      this.cast.hitter.set("stand");
      this.cast.hitter.tension = 1;
      const { color } = throwOf(t.pitch.kind);
      this.stage.fx.setTail(color, color, 1);
      this.stage.audio.rewind();
      this.events.onShow(t);
      return;
    }
    this.go("fist");
    this.events.onShow(null);
    this.stage.fx.sparkle(this.side * 0.2, 1.7, MOUND_Z + 0.5, 30, 2.4, "#ffe08a", 0.09);
  }

  /** 打った（打たれた）瞬間 */
  private crack(): void {
    const { audio, fx, calm } = this.stage;
    const t = this.turn!;
    const c = t.contact!;
    const { ev, la } = c.launch;
    const good = ev > 128 && la > -4;
    const play = t.play!;
    this.go("freeze");
    this.freeze = calm ? 0.05 : good ? 0.15 : 0.08;
    if (!calm) this.shake = this.batting && good ? 1 : good ? 0.6 : 0.3;
    if (this.batting) audio.hit(this.plan!.game!.bat.bat.sound, c.quality, c.just);
    else audio.hit("wood", clamp((ev - 60) / 90, 0.2, 1), good && la > 12 && ev > 142);
    const trail = this.batting ? this.plan!.game!.bat.bat.trail : (["#ffd9a0", "#ffd9a0"] as const);
    fx.impact(this.p.set(t.pitch.x, t.pitch.y, 0), good ? 0.5 : 0.22, trail[0]);
    if (this.batting && this.plan!.game!.bat.bat.sound === "rocket" && play.kind !== "foul" && !calm) fx.blast(this.p, good ? 1 : 0.5);
    this.box.bat.glow(good ? 0.18 : 0.08);
    if (this.batting) fx.setTail(trail[0], trail[1], play.kind === "foul" ? 0.4 : 0.8);
    else this.mound.mark(t.pitch, t.pitches - 1);
    this.eventAt = this.tossAt = this.outAt = 0;
    this.called = false;
    this.resultAt = play.kind === "homer" ? (t.flight!.events.find((e) => e.type === "over")?.t ?? 2) + 0.1 : play.kind === "foul" ? 0.35 : play.outs.length ? play.outs[play.outs.length - 1]!.t + 0.08 : play.at.t + 0.25;
    this.planDrop(play.kind === "homer" ? t.flight : null);
    for (const r of this.cast.runners) r.step = 0;
    if (play.kind !== "foul") [...play.runs].sort((a, b) => b.from - a.from).forEach((r, i) => this.cast.runnerAs(i, r.runner.id));
    for (const id of POSITIONS) this.cast.men[id].step = 0;
    this.board("");
    this.events.onHit(t, this.slip);
  }

  /** ホームランの、落ちるところと、カメラの止まるところを決めておく */
  private planDrop(f: Turn["flight"] | null): void {
    const { world } = this.stage;
    this.drop = null;
    this.pace = 1;
    if (!f) return;
    const splash = splashOf(f, world);
    const spot = spotOf(f, splash)!;
    const far = Math.hypot(spot.x, spot.z);
    const k = (far - 27) / far;
    const eye = { x: spot.x * k, y: 0, z: spot.z * k };
    eye.y = spot.hit ? Math.max(8.5, spot.y * 0.8) : clearView(world, eye, spot, Math.max(spot.y + 11, 15));
    this.lane.plan(world, spot.x / far, spot.z / far, 60, far * k);
    this.drop = { splash, spot, eye, down: false, marked: false };
    this.pace = clamp(0.85 + spot.t * 0.11, 1, 1.5);
  }

  /** 落ちた音と光、飛距離のふだ */
  private playDrop(): void {
    const d = this.drop;
    if (!d) return;
    const { fx, audio, theme, mark, calm } = this.stage;
    if (!d.marked && this.ft >= d.spot.t) {
      d.marked = true;
      mark.show(d.spot, this.turn!.flight!.carry, this.batting, d.spot.hit);
      audio.landed(this.batting);
    }
    if (!d.down && this.ft >= d.splash.t) {
      d.down = true;
      splashDown(d.splash, fx, audio, theme());
      if (d.splash.kind === "stand" && !calm) this.stage.world.crowd.focus(d.splash.x, d.splash.z, 2);
    }
  }

  private field(dt: number): void {
    const { audio, fx, world, theme } = this.stage;
    const t = this.turn!;
    const play = t.play!;
    const f = t.flight!;
    const { batting } = this;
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
      } else if (e.type === "over") this.homerun(e.x, e.y, e.z);
    }
    this.playDrop();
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
      const outs = play.outs.length;
      const two = outs > 1;
      // こちらにとって、いいことだったか
      const good = batting ? play.hit > 0 : outs > 0;
      if (play.kind === "foul" || play.kind === "homer") {
        // ホームランの歓声は、柵をこえたときに
      } else if (good) {
        const big = batting ? t.scored > 0 || play.hit > 1 : two;
        audio.cheer(big ? 0.8 : 0.4, 1.4);
        world.crowd.cheer(big ? 1 : 0.6, 1.6);
        if (big || play.kind === "liner") audio.praise(big ? 2 : 1);
        fx.sparkle(this.ballPos.x, this.ballPos.y + 0.4, this.ballPos.z, 20, 3, "#ffe08a", 0.3);
      } else audio.groan();
      this.board(two ? "ダブルプレー" : outs ? "アウト" : play.kind === "homer" ? "ホームラン！" : play.kind === "foul" ? "ファウル" : "ヒット！");
      this.events.onCall(t, this.next!, this.slip);
    }
    const mine = batting && play.kind === "homer";
    // ホームランは、落ちるまで見とどけて、飛距離のふだを読む時間をとる
    const { drop } = this;
    const stay = play.kind === "foul" ? 0.75 : drop ? (mine ? 1.7 : 1.3) * this.pace : 1.15;
    const end = play.kind === "foul" ? this.resultAt : drop ? drop.spot.t : Math.max(this.resultAt, Math.min(play.end, this.resultAt + 3.2));
    if (!this.called || (this.ft <= end + stay && !(this.rush && this.ft > this.resultAt + 0.45))) return;
    if (mine && !this.rush) {
      this.go("welcome");
      this.cut = true;
      for (const r of this.cast.runners) r.step = 0;
    } else this.after();
  }

  /** 柵をこえた */
  private homerun(x: number, y: number, z: number): void {
    const { audio, fx, world, calm } = this.stage;
    if (!this.batting) {
      // 相手のホームラン。応援席の一角だけが、わっとわく
      audio.groan();
      audio.cheer(0.35, 1.8);
      world.crowd.focus(x, z, 3);
      fx.confetti(x, y + 2, z, 40, 9, 0.8);
      return;
    }
    const t = this.turn!;
    audio.cheer(1, 3);
    audio.homer(t.scored === 4 || this.nextGame?.end?.how === "walkoff");
    world.celebrate(this.stage.clock() + 3.4);
    world.crowd.cheer(1, 3.4);
    world.crowd.focus(x, z, 4);
    fx.confetti(x, y + 3, z, calm ? 40 : 110, 14, 0.95);
    const n = calm ? 2 : 4 + t.scored;
    for (let i = 0; i < n; i += 1) {
      const a = (i / Math.max(1, n - 1) - 0.5) * 1.1 + Math.atan2(x, -z) * 0.75;
      const r = 118 + (i % 3) * 14;
      fx.firework(Math.sin(a) * r, 34 + ((i * 7) % 5) * 5, -Math.cos(a) * r, 0.75 + (i % 3) * 0.16, 0.12 + i * 0.2);
    }
  }

  /* ---------- 人の動き ---------- */

  private pitcherPose(): Pose {
    // 早くはなしたときは、うでを追いつかせる
    const catchUp = this.phase === "windup" || this.phase === "slow" ? 0 : this.gap * Math.min(1, this.pt / 0.07 + (this.phase === "pitch" ? 0 : 1));
    const pose = this.arm < 0 ? setting(this.time, this.match.bases.some(Boolean) ? clamp((this.since - 0.7) * 2, 0, 1) : 0) : pitching(this.arm + catchUp, this.dur, this.form);
    return this.side > 0 ? pose : mirror(pose);
  }

  private moveMen(dt: number): void {
    const { phase, turn, batting } = this;
    const { men, hitter, judge } = this.cast;
    const play = turn?.play ?? null;
    const live = phase === "field" && !!play;
    const plate = batting && (phase === "enter" || phase === "sign" || phase === "windup" || phase === "pitch" || phase === "mitt" || phase === "freeze");
    const wide = live || plate || phase === "intro" || phase === "change" || phase === "finale" || phase === "slow" || phase === "welcome";

    /* ---- 野手 ---- */
    for (const id of POSITIONS) {
      const m = men[id];
      // 打席から見るときは、キャッチャーが目の前をふさぐので、かくす
      const on = id === "p" ? true : id === "c" ? !plate && phase !== "slow" && phase !== "welcome" : wide;
      m.fig.show(on);
      if (!on) continue;
      if (phase === "finale") this.gather(m);
      else if (live) this.defend(m, play, dt);
      else if (phase === "change") this.takeField(m);
      else if (id === "p") {
        m.fig.place(0, MOUND_Z, 0);
        if (phase === "fist") m.fig.pose(this.side > 0 ? this.offset(gutsy(this.since), 1.12) : mirror(this.offset(gutsy(this.since), 1.12)));
        else m.fig.pose(this.pitcherPose());
      } else if (id === "c") this.moveCatcher(dt);
      else {
        m.fig.place(m.x, m.z, m.yaw);
        m.fig.pose(ready(this.time, m.x));
      }
    }

    /* ---- 打者・ランナー ---- */
    const walked = phase === "mitt" && turn?.finish === "walk" && this.since > 0.7;
    const up = !batting && !walked && phase !== "field" && phase !== "change" && phase !== "finale" && phase !== "fist";
    hitter.root.visible = hitter.figure.shadow!.visible = up;
    if (up) {
      hitter.update(phase === "freeze" ? 0 : dt, this.time);
      hitter.figure.shadow!.position.x = hitter.figure.root.position.x * hitter.root.scale.x;
    }
    if (phase === "welcome") this.welcome(dt);
    else this.moveRunners(live ? play : null, dt, phase === "change" || phase === "finale");

    /* ---- 審判 ---- */
    judge.show(!plate && phase !== "slow" && phase !== "welcome");
    this.strike = Math.max(0, this.strike - (phase === "mitt" ? 0 : dt * 3));
    this.out = Math.max(0, this.out - (phase === "mitt" ? 0 : dt * 3));
    const raise = phase === "mitt" && this.called ? Math.min(1, (this.since - 0.16) / 0.16) : 1;
    judge.place(live ? 2.6 : 0.42 * hitter.root.scale.x, live ? 3.4 : 2.35, live ? Math.PI * 0.9 : Math.PI);
    judge.pose(judging(this.strike * raise, this.out * raise, this.time));
  }

  /** チェンジ：つぎに守る人たちが、ベンチから走ってくる */
  private takeField(m: Man): void {
    const h = NINE[m.id].home;
    if (!this.game) {
      m.fig.place(h.x, m.id === "p" ? MOUND_Z : h.z, m.yaw);
      m.fig.pose(cheer(this.time, m.x));
      return;
    }
    const bench = this.batting ? 1 : -1;
    const k = 0.25 + 0.75 * Math.min(1, this.since / (this.stage.calm ? 0.1 : 1.9));
    const x = bench * 13 + (h.x - bench * 13) * k;
    const z = -4 + (h.z + 4) * k;
    m.step += Math.hypot(x - m.x, z - m.z) * (this.since < 0.05 ? 0 : 1);
    m.x = x;
    m.z = z;
    const there = k >= 1;
    m.fig.place(x, z, there ? Math.atan2(-h.x, -h.z) : Math.atan2(h.x - bench * 13, h.z + 4));
    m.fig.pose(there ? ready(this.time, m.x) : running(m.step));
  }

  /** ホームランを打った人を、ホームベースでおでむかえ */
  private welcome(dt: number): void {
    const { runners } = this.cast;
    const spots = [[0, -0.1], [0.92, 0.45], [-0.92, 0.5], [0.5, 1.35]] as const;
    runners.forEach((r, i) => {
      r.fig.show(true);
      const id = i === 0 ? this.match.order : (this.match.order + 9 - i) % 9;
      this.cast.runnerAs(i, id);
      const [sx, sz] = spots[i]!;
      const k = i === 0 ? Math.min(1, this.since / 0.62) : 1;
      const x = sx - (1 - k) * 2.6;
      const z = sz - (1 - k) * 3;
      if (k < 1) r.step += 6.4 * dt;
      r.fig.place(x, z, k < 1 ? Math.atan2(2.6, 3) : Math.PI + (i === 0 ? 0 : sx * 0.35));
      r.fig.pose(k < 1 ? running(r.step) : cheer(this.time, i * 1.7, i === 0));
    });
    if (this.since > 0.6 && this.since - dt <= 0.6) this.stage.fx.confetti(0, 2.6, -0.4, this.stage.calm ? 20 : 70, 3.4, 0.1);
  }

  /** 投げおわった場所（マウンドの前）に、体の形をずらす */
  private offset(p: Pose, z: number): Pose {
    const o = [...p];
    for (const i of [2, 14, 17, 20, 23]) o[i]! += z;
    return o;
  }

  private moveCatcher(dt: number): void {
    const m = this.cast.men.c;
    const { pitch } = this;
    const { aim } = this.mound;
    // ねらいにミットをかまえて、球が来たら、ほんとうに来るところへ動かす
    // （カメラから見て、ねらいのしるしとぴったり重なるところ）
    const eye = camOf(this.size.h > this.size.w);
    this.mittGoal.set(aim.x + (eye.x * this.side * MITT_Z) / -eye.z, aim.y - (eye.y * MITT_Z) / -eye.z, MITT_Z);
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
    const { runners } = this.cast;
    const used = new Set<number>();
    if (play && play.kind !== "foul") {
      [...play.runs].sort((a, b) => b.from - a.from).forEach((r, i) => {
        const o = runners[i]!;
        used.add(i);
        const at = along(r.path, this.ft, { x: 0, z: 0 });
        const was = along(r.path, Math.max(0, this.ft - 0.04), { x: 0, z: 0 });
        const next = along(r.path, this.ft + 0.05, { x: 0, z: 0 });
        const moving = Math.hypot(next.x - was.x, next.z - was.z) > 0.12;
        const home = r.to === 4 && Math.hypot(at.x, at.z) < 0.4 && this.ft > 2;
        o.fig.show(!home || this.ft < r.path[r.path.length - 1]!.t + 1);
        // 打者は、打席から走りだす
        const start = r.from === 0 ? Math.exp(-this.ft * 1.7) : 0;
        const x = at.x + (this.batHand === "right" ? -0.9 : 0.9) * start;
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
        const fig = this.cast.runnerAs(i, r.id);
        fig.show(true);
        fig.place(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, Math.atan2(-a.x, -a.z));
        fig.pose(leading(this.time, 1));
      });
    }
    runners.forEach((o, i) => !used.has(i) && o.fig.show(false));
  }

  /** 試合のおわり：マウンドに集まる（打たれすぎたら、ぽつんと）。引き分けは、たがいに向かいあう */
  private gather(m: Man): void {
    const { good, game } = this;
    // 試合に負けたら、相手チームがよろこぶ
    const happy = good === true || (good === false && !!game);
    const infield = m.id === "1b" || m.id === "2b" || m.id === "3b" || m.id === "ss" || m.id === "c";
    if (good === null) {
      m.fig.show(m.id === "p");
      if (m.id !== "p") return;
      this.face();
      this.cast.runners[0]!.fig.show(true);
      return;
    }
    if (m.id === "p") {
      m.fig.place(0, MOUND_Z, 0);
      m.fig.pose(this.offset(happy ? cheer(this.time, 0, !!game || this.match.runs === 0) : sorry(this.since, this.time), 0.4));
      return;
    }
    m.fig.show(happy && infield);
    if (!happy || !infield) return;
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
  }

  /* ---------- 球 ---------- */

  private ballAtMitt(out: THREE.Vector3): THREE.Vector3 {
    pitchAt(this.pitch!, this.mittAt, out);
    out.z = MITT_Z;
    return out;
  }

  private moveBall(dt: number): void {
    const { ball, fx, shadow } = this.stage;
    const { phase, turn, pitch, batting } = this;
    const { ballShadow } = this.cast;
    const cam = this.camera.position;
    const mesh = ball.mesh;
    const tail = fx.tail.mesh;
    let size = 0.05;
    shadow.visible = tail.visible = ballShadow.visible = false;
    mesh.visible = true;
    if (phase === "pitch" || phase === "freeze" || (phase === "mitt" && batting)) {
      const t = phase === "freeze" ? this.contactAt : phase === "mitt" ? this.mittAt + this.since : this.pt;
      pitchAt(pitch!, t, this.ballPos);
      ball.spin(dt * (batting ? 26 : 34));
      mesh.visible = !batting || this.ballPos.z < PAST_Z;
      tail.visible = mesh.visible;
      if (batting) {
        const wide = (at: THREE.Vector3) => Math.max(0.05, at.distanceTo(cam) * 0.0052) * 0.9;
        fx.tail.update((k, out) => void pitchAt(pitch!, Math.max(0, t - k * 0.0075), out), wide, cam);
        const far = this.ballPos.distanceTo(cam);
        size = Math.max(0.058, far * 0.0052);
        shadow.visible = mesh.visible;
        shadow.position.set(this.ballPos.x, 0.024, this.ballPos.z);
        shadow.scale.setScalar((Math.max(0.3, far * 0.02) * (1 + this.ballPos.y * 0.03)) / 0.4);
        shadow.material.opacity = clamp(0.62 - this.ballPos.y * 0.012, 0.16, 0.62);
      } else fx.tail.update((k, out) => void pitchAt(pitch!, Math.max(0, t - k * 0.011), out), () => 0.05, cam);
    } else if (phase === "slow") {
      const t = Math.min(this.pt, this.mittAt + 0.1);
      if (t < 0) this.inHand();
      else {
        pitchAt(pitch!, t, this.ballPos);
        ball.spin(dt * 9);
        tail.visible = true;
        // 通ってきた道を、ぜんぶ見せる
        fx.tail.update((k, out) => void pitchAt(pitch!, Math.max(0, t - (k * t) / 33), out), (at) => at.distanceTo(cam) * 0.0075, cam);
      }
      size = Math.max(0.05, this.ballPos.distanceTo(cam) * 0.0062);
    } else if (phase === "mitt") {
      this.ballAtMitt(this.ballPos);
      // 通ってきた道を、少しのあいだ見せる
      if (this.since < 0.8) {
        tail.visible = true;
        const step = this.mittAt / 33;
        fx.tail.update((k, out) => void pitchAt(pitch!, Math.max(0, this.mittAt - k * step), out), () => 0.04 * (1 - this.since / 0.8), cam);
      }
    } else if (phase === "field") {
      const { drop } = this;
      if (drop && this.ft > drop.splash.t) splashBall(drop.splash, this.ft - drop.splash.t, this.ballPos);
      else ballAt(turn!.play!, turn!.flight!, this.ft, this.ballPos);
      if (drop && splashGone(drop.splash, this.ft - drop.splash.t)) mesh.visible = false;
      const d = cam.distanceTo(this.ballPos);
      const px = this.size.h / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * d);
      size = Math.max(0.05, 3.4 / px);
      ball.spin(dt * 26);
      if (drop ? this.ft < drop.splash.t + 0.25 : turn!.play!.by === null || this.ft < turn!.play!.at.t) {
        tail.visible = true;
        fx.tail.update((k, out) => void flightAt(turn!.flight!, Math.max(0, this.ft - k * 0.016), out), () => size * 0.9, cam);
      }
      ballShadow.visible = !drop || this.ft < drop.splash.t;
      const y = Math.max(0, this.ballPos.y);
      ballShadow.position.set(this.ballPos.x, 0.03, this.ballPos.z);
      ballShadow.scale.setScalar(clamp(1.4 + y * 0.12, 1.4, 5));
      ballShadow.material.opacity = clamp(0.75 - y * 0.02, 0.25, 0.75);
    } else if (phase === "finale" || phase === "change" || phase === "fist" || phase === "intro" || phase === "welcome") mesh.visible = false;
    else {
      this.inHand();
      size = batting ? 0.07 : 0.042;
    }
    mesh.position.copy(this.ballPos);
    mesh.scale.setScalar(size);
  }

  /** まだ手の中 */
  private inHand(): void {
    this.cast.men.p.fig.hand(this.side > 0 ? "right" : "left", this.ballPos);
    this.ballPos.y += 0.03;
  }

  /* ---------- カメラ ---------- */

  private moveCamera(dt: number): void {
    const { w, h } = this.size;
    const { want, shot, phase, batting } = this;
    const view = { w, h, tall: h > w, calm: this.stage.calm, time: this.time, since: this.since, side: this.side };
    if (phase === "field") {
      ballShot(want, view, this.ballPos, this.ft, this.turn!.play!);
      if (this.drop && !this.stage.calm) dropShot(want, view, this.ft, this.drop, this.lane);
    }
    else if (phase === "fist") fistShot(want, view);
    else if (phase === "slow") slowShot(want, view, this.batHand === "right" ? 1 : -1, this.ballPos);
    else if (phase === "welcome") welcomeShot(want, view);
    else if (phase === "change") changeShot(want, view);
    else if (phase === "finale") finaleShot(want, view, this.good !== false || !!this.game);
    else if (phase === "lobby") lobbyShot(want, view);
    else if (phase === "intro") introShot(want, view);
    else if (batting) plateShot(want, this.box);
    else moundShot(want, view, phase === "pitch" || phase === "mitt" ? this.pt / this.flightTime : 0);
    const k = this.cut || dt === 0 || (phase === "intro" && this.stage.calm) ? 1 : 1 - Math.exp(-dt * want.speed);
    this.cut = false;
    shot.pos.lerp(want.pos, k);
    shot.look.lerp(want.look, k);
    shot.fov += (want.fov - shot.fov) * k;
    const c = this.camera;
    c.position.copy(shot.pos);
    c.lookAt(shot.look);
    // 当たった瞬間・いい球がミットに入った瞬間に、ぐらっと
    const s = this.shake * this.shake;
    if (s > 0) {
      const a = shot.fov * 0.00016 * s;
      c.rotateX(Math.sin(this.time * 91) * a);
      c.rotateY(Math.sin(this.time * 73 + 1) * a);
    }
    c.fov = shot.fov;
    c.near = batting ? 0.05 : 0.6;
    c.aspect = w / h;
    c.setViewOffset(w, h, w * want.across, h * want.shift, w, h);
    c.updateMatrixWorld();
  }

  /* ---------- スコアボード ---------- */

  private board(message: string): void {
    const m = this.next ?? this.match;
    const g = this.nextGame ?? this.game;
    const now = g ? score(g) : null;
    this.stage.world.board.draw({
      title: lineupOf(m).name,
      score: now ? `${now.foe}-${now.us}` : String(m.runs),
      ball: g ? `${g.inning}回${g.half === "top" ? "表" : "裏"}` : `${Math.min(m.inning, 3)}回`,
      speed: this.turn && this.plan ? String(this.turn.pitch.speed) : "--",
      far: String(now ? m.outs : m.tally.ks),
      message,
      dog: this.stage.face,
      labels: now ? ["相手 - フレブル", "イニング", "球速", "アウト"] : ["失点", "イニング", "球速", "三振"],
    });
  }
}
