/**
 * 打席の打者（2Dの絵。hero-art.ts・puppet.ts）と、手に持ったバット（3D）、ねらいの影
 * =============================================================
 * かまえ → 足を上げる → ふみこむ → 振りだし → 当たり（球の高さで3つの形）→ うでをのばす → ふりぬき、を絵でつなぐ。
 * 打席からは、キャッチャーのうしろから見た形（behind.ts）。バットは、手前 → 右（ベースの上）→ 奥 → 左の肩、と回る。
 * リプレイの真横からは、もらった絵の形のまま。
 * 当たる瞬間は、バットのしんが球の通るところに来るように、手の場所と立つ場所を合わせる。
 */
import * as THREE from "three";
import { BAT_TILT } from "@/lib/games/batting/config";
import type { SwingSpec } from "@/lib/games/batting/swings";
import type { BatId, Hand } from "@/lib/games/batting/types";
import { batGeometry, batMaterial, SWEET } from "./bat-shapes";
import { BEHIND, type CelId, CELS, isBack } from "./behind";
import { ART, BACK_SHEET, backArt, type FrameId, HEM, SHEET } from "./hero-art";
import { aim, blend, J, type Pose, reach, restOf, Sheet } from "./puppet";

/** 画面に出すバットの大きさ */
const SCALE = 1.06;
/** 根もとから、両手のまんなかまで（m） */
const GRIP = 0.105;

/**
 * 選手の大きさ（絵の1ピクセルが何 m か）・バットの大きさ・うしろ足をおく場所（stand は打席から、x は真横から見るとき）。
 * たて長の画面では、体も顔も見えるように、すこし小さくして、ホームベースの近くに立つ
 */
const FIT = {
  tall: { unit: 0.00222, bat: 0.9, x: -1.03, stand: -0.79 },
  wide: { unit: 0.0027, bat: 1, x: -1.4, stand: -1.1 },
} as const;
/** 選手の絵を立てるところ（ホームベースからの奥行き）。真横から見るときは、ベースの手前 */
const PLANE = { back: 0.32, side: 0.5 } as const;
/** 当たりの形。手がひくいほうから */
const CONTACTS = ["low", "mid", "level", "top"] as const satisfies readonly FrameId[];

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const smooth = (k: number) => k * k * (3 - 2 * k);
const rise = (n: number, a: number, b: number) => smooth(clamp((n - a) / (b - a), 0, 1));
/** 画面の中での、バットの向き（度。0 が右、90 が上） */
const lean = (deg: number, away = 0.06) => v(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), -away).normalize();

/** かまえ・足上げ・ふみこみの、バットの向き */
const REST = { stand: 108, kick: 114, load: 126 } as const;
/** 打席から見たときの、かまえの向き（度と、手前へのかたむき） */
const REST_BACK = { stand: [80, 0.2], kick: [84, 0.28], load: [95, 0.42] } as const;
/** 当たったあと、うでをのばしきるまで・ふりぬくまで（秒） */
const EXTEND = [0.035, 0.12] as const;
const WRAP = [0.12, 0.31] as const;
/** 打席から見たとき：当たったあと、手が奥へ行くまで・左へ出るまで（秒） */
const AWAY = [0.065, 0.13] as const;

const TRAIL = 14;
const SIZE = J.toeF + 2;
/** 絵の中の、もとのかたち（絵が読めなくても、バットが正しい場所に出るように、絵とは別に持つ） */
const REST_POSE = Object.fromEntries((Object.keys(ART) as FrameId[]).map((id) => [id, restOf(ART[id])])) as Record<FrameId, Pose>;
const pose = (): Pose => new Float32Array(SIZE);

/** 打者の絵 */
export type HeroArt = { side: THREE.Texture; back: THREE.Texture };

export class BatView {
  /** 右打ちの形で作ってあり、左打ちは左右をひっくり返す */
  readonly root = new THREE.Group();
  readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 球が来るまえのひねり：かまえ（0）から、投げる瞬間（1）まで */
  tension = 0;
  /** 球が、どこまで来たか（はなれたときが 0、ホームが 1。まだなら -1） */
  coming = -1;

  private body = new THREE.Group();
  private bat = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private material = batMaterial();
  private shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** 真横からの絵（全身）と、打席からの絵（上半身・下半身） */
  private full = new Map<FrameId, Sheet>();
  private ups = new Map<string, Sheet>();
  private lows = new Map<FrameId, Sheet>();
  private fit: (typeof FIT)[keyof typeof FIT] = FIT.tall;
  private thick = 1;
  private side = 1;
  private alpha = 1;
  private flash = 0;

  /** いまのかたち・立っているところ・絵の奥行き・バットの向き */
  private now = BEHIND.stand.slice();
  private x: number = FIT.tall.stand;
  private z: number = PLANE.back;
  private dir = v(0, 1, 0);
  private lift = 0;
  private stride = 0;
  private time = 0;

  /** いまのバットの大きさ。かまえでは体に合わせ、振るときは、ねらいの影と同じ大きさ（1）になる */
  private long: number = FIT.tall.bat;

  /** 振っているとき */
  private since = 99;
  private lead = 0.05;
  private from = { pose: pose(), dir: v(0, 1, 0), x: 0, z: 0, frame: "stand" as CelId };
  private hit = { pose: pose(), dir: v(1, 0, 0), x: 0, z: 0, frame: "mid" as FrameId };
  private swinging = false;
  /** いま見せている絵と、振りおわりからかまえにもどるとちゅう（0〜1） */
  private shown: CelId = "stand";
  private back = 1;

  private a = pose();
  private b = pose();
  private kicking = pose();
  private quat = new THREE.Quaternion();
  private to = new THREE.Quaternion();
  private up = v(0, 1, 0);
  private grip = v();
  private samples: number[] = [];
  private fade = 0;

  constructor() {
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { uAlpha: { value: 0.4 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform float uAlpha; varying vec2 vUv; void main() { float d = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.04, 0.06, 0.12, smoothstep(1.0, 0.15, d) * uAlpha); }",
        transparent: true,
        depthWrite: false,
      }),
    );
    this.shadow.position.y = 0.022;
    this.shadow.renderOrder = 3;
    this.root.add(this.shadow, this.body, this.bat);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const a = new Float32Array(TRAIL * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < TRAIL; i += 1) {
      a.set([i / (TRAIL - 1), 0, i / (TRAIL - 1), 1], i * 4);
      if (i < TRAIL - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute("uv", new THREE.BufferAttribute(a, 2));
    g.setIndex(idx);
    this.trail = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color("#ffffff") }, uFade: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 uColor; uniform float uFade; varying vec2 vUv; void main() { float a = pow(1.0 - vUv.x, 1.5) * smoothstep(0.0, 0.75, vUv.y) * uFade; gl_FragColor = vec4(mix(uColor, vec3(1.0), vUv.y * 0.5), a); \n#include <colorspace_fragment>\n }",
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 8;
    this.root.add(this.trail);
    this.setBat("wood", "#fff3d2");
  }

  /** 選手の絵をわたす（読みこめたら）。side は真横からの絵、back はうしろから見た上半身 */
  setArt({ side, back }: HeroArt): void {
    for (const id of Object.keys(ART) as FrameId[]) this.full.set(id, new Sheet(ART[id], SHEET, side));
    for (const { up, low } of Object.values(CELS)) {
      if (!this.ups.has(up)) this.ups.set(up, isBack(up) ? new Sheet(backArt(up), BACK_SHEET, back, { part: "up" }) : new Sheet(ART[up], SHEET, side, { part: "up", hem: HEM[up] }));
      if (!this.lows.has(low)) this.lows.set(low, new Sheet(ART[low], SHEET, side, { part: "low", hem: HEM[low] }));
    }
    for (const s of this.all()) this.body.add(s.mesh);
  }
  private all(): Sheet[] {
    return [...this.full.values(), ...this.lows.values(), ...this.ups.values()];
  }

  setBat(id: BatId, color: string): void {
    if (this.mesh) {
      this.bat.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new THREE.Mesh(batGeometry(id), this.material);
    this.bat.add(this.mesh);
    this.setThick(this.thick);
    (this.trail.material.uniforms.uColor!.value as THREE.Color).set(color);
  }

  /** 振りかたの太さ（ねらいの影と、同じ太さで振る） */
  setThick(thick: number): void {
    this.thick = thick;
    this.size(this.long);
  }

  private size(long: number): void {
    this.long = long;
    const s = SCALE * long;
    this.mesh?.scale.set(s * this.thick, s, s * this.thick);
  }

  setHand(hand: Hand): void {
    this.side = hand === "right" ? 1 : -1;
    this.face(null);
  }

  /** 画面の向きに合わせた、大きさと立つところ */
  setFit(tall: boolean): void {
    this.fit = tall ? FIT.tall : FIT.wide;
    if (this.swinging) return;
    this.x = this.foot;
    this.size(this.fit.bat);
  }

  /** 景色の明るさに合わせた、絵の色 */
  tint(color: THREE.Color): void {
    for (const s of this.all()) (s.mesh.material.uniforms.uTint!.value as THREE.Color).copy(color);
  }

  /** 真横から見せる（リプレイ）。at は、バットと球が当たるところ。null で、打席からの向きにもどす */
  face(at: { x: number; y: number; z: number } | null): void {
    // 真横からは、マシンのほうを向いて振る形に見せる
    this.root.scale.x = at ? -this.side : this.side;
    this.root.rotation.y = at ? (-this.side * Math.PI) / 2 : 0;
    if (at) this.root.position.set(at.x, 0, at.z + at.x * this.side);
    else this.root.position.set(0, 0, 0);
  }
  private get sideways(): boolean {
    return this.root.rotation.y !== 0;
  }

  /** カメラが近づいたら、すきとおらせる（0 で消える） */
  setAlpha(k: number): void {
    this.alpha = k;
    this.bat.visible = k > 0.55;
  }

  /** 当たった瞬間の光 */
  glow(k: number): void {
    this.flash = k;
  }

  private rest(id: CelId): Pose {
    return this.sideways ? REST_POSE[id === "reach" ? "top" : id === "wrap" ? "finish" : id] : BEHIND[id];
  }
  /** うしろ足をおくところ */
  private get foot(): number {
    return this.sideways ? this.fit.x : this.fit.stand;
  }
  /** 足を上げたかたち。真横からは、うしろ足はそのままで、体をすこし前にのこす（画面の外へ出ないように） */
  private get raised(): Pose {
    const p = this.kicking;
    p.set(this.rest("kick"));
    if (!this.sideways) return p;
    for (let i = 0; i < SIZE; i += 2) p[i]! += 58 * clamp(p[i + 1]! / 150, 0, 1);
    return p;
  }

  /** しんが（x, y, z）を、lead 秒後に通るように振る */
  swing(x: number, y: number, z: number, lead: number, err: number): void {
    const { unit } = this.fit;
    this.from.pose.set(this.now);
    this.from.dir.copy(this.dir);
    this.from.x = this.x;
    this.from.z = this.z;
    this.from.frame = this.shown;
    this.back = 1;
    this.since = 0;
    this.lead = lead;
    this.swinging = true;
    // 早ければ前で、おそければ手もとで。バットの向きも、それだけ回っている
    const turn = clamp(-err * 7, -0.7, 0.7);
    const { hit, grip } = this;
    if (this.sideways) hit.dir.set(0.55, -BAT_TILT, -0.83).normalize();
    else hit.dir.set(Math.cos(turn), -BAT_TILT, -Math.sin(turn)).normalize();
    grip.set(x * this.side, y, this.sideways ? 0 : z).addScaledVector(hit.dir, (GRIP - SWEET) * SCALE);
    // 手の高さに合わせて、当たりの形をえらんで混ぜる
    const high = grip.y / unit;
    let i = 0;
    while (i < CONTACTS.length - 2 && this.rest(CONTACTS[i + 1]!)[J.hand + 1]! < high) i += 1;
    const [lo, hi] = [CONTACTS[i]!, CONTACTS[i + 1]!];
    const [ly, hy] = [this.rest(lo)[J.hand + 1]!, this.rest(hi)[J.hand + 1]!];
    const k = clamp((high - ly) / (hy - ly || 1), 0, 1);
    blend(this.rest(lo), this.rest(hi), k, hit.pose);
    hit.frame = k < 0.5 ? lo : hi;
    // 打席からは、内角だけ、わきをしめた形（振りだしの絵）で打つ。体が画面の外へ出ない
    const inside = this.sideways ? 0 : clamp((-0.58 - grip.x) / 0.2, 0, 1);
    // 高い球では、こぶしが顔にかからないように、うでをのばした絵のまま
    const tuck = high < this.rest("level")[J.hand + 1]! - 6;
    if (inside > 0.45 && tuck) {
      hit.pose.set(this.rest("start"));
      hit.frame = "start";
    }
    // 内角はうでをたたみ、外角はのばす。のこりは、立つところをずらす（ひくい球は、ひじをたたむと、ぎこちない）
    const far = hit.pose[J.hand]!;
    const arm = far - hit.pose[J.s1]!;
    const fold = 0.06 + 0.28 * rise(high, this.rest("mid")[J.hand + 1]!, this.rest("level")[J.hand + 1]!);
    const want = (grip.x - this.foot) / unit;
    // 打席からは、うでは奥へのびているので、短く見える
    const hx = this.sideways ? clamp(want, far - arm * fold, far + arm * 0.06) : clamp(want, Math.min(far, far - arm * 0.34 + (hit.pose[0]! + (tuck ? 95 : 128) - far + arm * 0.34) * inside), far - arm * 0.06);
    if (this.sideways) reach(hit.pose, hx, high);
    else aim(hit.pose, hx, high);
    hit.x = grip.x - hx * unit;
    hit.z = grip.z + 0.03;
    this.samples = [];
    this.fade = 1;
  }

  /** 2つの向きのあいだ */
  private turn(a: THREE.Vector3, b: THREE.Vector3, k: number): void {
    this.dir.copy(a).applyQuaternion(this.quat.identity().slerp(this.to.setFromUnitVectors(a, b), k));
  }

  private static START = v(-0.7, 0.42, -0.58).normalize();
  private static BEHIND = v(-0.05, 0.04, -1).normalize();
  private static OVER = lean(72, 0.2);
  private static BACK = lean(156, 0.12);

  /** 打席から見たとき：バットは、体のまわりを、手前 → 右 → 奥 → 左 → せなか、と回る */
  private static LAY = v(0.12, 0.3, 0.95).normalize();
  private static SWEEP = v(0.78, -0.02, 0.62).normalize();
  private static AWAY = v(0.12, 0.04, -1).normalize();
  private static LEFT = v(-0.92, 0.3, -0.25).normalize();
  private static HIGH = v(-0.35, 0.85, 0.4).normalize();
  private static ROUND = v(0.66, -0.36, 0.66).normalize();

  private around(t: number): CelId {
    const { from, hit, now } = this;
    const B = BatView;
    const k = t / this.lead;
    if (k < 1) {
      const e = smooth(k);
      this.size(this.long + (1 - this.long) * e);
      this.x = from.x + (hit.x - from.x) * e;
      this.z = from.z + (hit.z - from.z) * e;
      if (k < 0.36) this.turn(from.dir, B.LAY, k / 0.36);
      else if (k < 0.72) this.turn(B.LAY, B.SWEEP, (k - 0.36) / 0.36);
      else this.turn(B.SWEEP, hit.dir, (k - 0.72) / 0.28);
      if (k < 0.34) {
        // 手を、わきの下へおろす
        now.set(from.pose);
        aim(now, now[J.hand]! + 14 * k, now[J.hand + 1]! - 90 * k);
        return from.frame;
      }
      blend(this.rest("start"), hit.pose, rise(k, 0.5, 1), now);
      return k < 0.76 ? "start" : hit.frame;
    }
    const after = t - this.lead;
    this.x = hit.x + (this.foot - hit.x) * rise(after, 0.03, 0.28);
    this.z = hit.z;
    const chest = 0.62;
    if (after < AWAY[0]) {
      // 手は投手のほう（奥）へ。体のむこうに、かくれていく
      const e = after / AWAY[0];
      now.set(hit.pose);
      const y = now[J.pelvis + 1]! + (now[J.neck + 1]! - now[J.pelvis + 1]!) * chest;
      aim(now, now[J.hand]! + (now[0]! + 120 - now[J.hand]!) * e * e, now[J.hand + 1]! + (y - now[J.hand + 1]!) * e);
      this.turn(hit.dir, B.AWAY, e);
      return hit.frame;
    }
    const left = this.rest("reach");
    if (after < AWAY[1]) {
      const e = (after - AWAY[0]) / (AWAY[1] - AWAY[0]);
      now.set(left);
      const y = now[J.pelvis + 1]! + (now[J.neck + 1]! - now[J.pelvis + 1]!) * chest;
      aim(now, now[0]! - 60 - 40 * e, y + (left[J.hand + 1]! - y) * e);
      this.turn(B.AWAY, B.LEFT, e);
      return "reach";
    }
    const e = 1 - (1 - clamp((after - AWAY[1]) / (WRAP[1] - AWAY[1]), 0, 1)) ** 2;
    blend(left, this.rest("wrap"), e, now);
    const wrap = this.rest("wrap")[J.hand]! - this.rest("wrap")[0]!;
    aim(now, now[0]! - 100 + (wrap + 100) * e, now[J.hand + 1]!);
    if (e < 0.5) this.turn(B.LEFT, B.HIGH, e / 0.5);
    else this.turn(B.HIGH, B.ROUND, (e - 0.5) / 0.5);
    return e < 0.4 ? "reach" : "wrap";
  }

  /** 振りはじめて t 秒の姿。もどり値は、見せる絵 */
  private pose(t: number): CelId {
    if (!this.sideways) return this.around(t);
    const { from, hit, now } = this;
    const k = t / this.lead;
    if (k < 1) {
      const start = this.rest("start");
      const e = smooth(k);
      this.size(this.long + (1 - this.long) * e);
      this.x = from.x + (hit.x - from.x) * e;
      this.z = from.z + (hit.z - from.z) * e;
      if (k < 0.45) this.turn(from.dir, BatView.START, k / 0.45);
      else if (k < 0.74) this.turn(BatView.START, BatView.BEHIND, (k - 0.45) / 0.29);
      else this.turn(BatView.BEHIND, hit.dir, (k - 0.74) / 0.26);
      if (k < 0.24) {
        blend(from.pose, start, (k / 0.24) * 0.35, now);
        return from.frame;
      }
      blend(start, hit.pose, rise(k, 0.5, 1), now);
      return k < 0.8 ? "start" : hit.frame;
    }
    const after = t - this.lead;
    // 内角を打つと体がはなれるので、ふりぬきながら、もとの場所へよる
    this.x = hit.x + Math.max(0, this.fit.x - hit.x) * rise(after, 0.02, 0.26);
    this.z = hit.z;
    if (after < WRAP[0]) {
      const e = rise(after, EXTEND[0], EXTEND[1]);
      blend(hit.pose, this.rest("top"), e, now);
      this.turn(hit.dir, BatView.OVER, e);
      return e < 0.45 ? hit.frame : "top";
    }
    const e = 1 - (1 - clamp((after - WRAP[0]) / (WRAP[1] - WRAP[0]), 0, 1)) ** 2;
    blend(this.rest("top"), this.rest("finish"), e, now);
    this.turn(BatView.OVER, BatView.BACK, e);
    return e < 0.4 ? "top" : "finish";
  }

  /** かまえているとき：いきをして、球が来ると足を上げ、ふみこむ */
  private stance(dt: number): void {
    const { now, a, b } = this;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const c = this.tension;
    const up = rise(c, 0.72, 1);
    const step = rise(this.coming, 0.1, 0.55);
    this.lift += (up - this.lift) * ease(up < this.lift ? 6 : 20);
    this.stride += (step - this.stride) * ease(step < this.stride ? 7 : 20);
    blend(this.rest("stand"), this.raised, this.lift, a);
    blend(a, this.rest("load"), this.stride, b);
    const t = this.time;
    const calm = 1 - 0.7 * Math.max(this.lift * (1 - this.stride), 0);
    const breath = Math.sin(t * 2.2);
    const coil = c * (1 - this.lift);
    const sway = Math.sin(t * 1.25) * 2.4 * calm * (1 - this.stride) - coil * 6;
    for (const [id, x, y] of [["pelvis", 0.6, 0.35], ["neck", 1, 1], ["head", 1.1, 1.15], ["s1", 1, 1], ["e1", 1.1, 1], ["s2", 1, 1], ["e2", 1.1, 1]] as const) {
      b[J[id]]! += sway * x;
      b[J[id] + 1]! += (breath * 1.7 - coil * 3) * y;
    }
    reach(b, b[J.hand]! + sway * 1.2 + Math.sin(t * 2.7) * 2.2 * calm, b[J.hand + 1]! + breath * 2 + Math.cos(t * 2.3) * 1.6 * calm + coil * 2);
    const e = ease(18);
    if (this.long !== this.fit.bat) this.size(this.fit.bat);
    for (let i = 0; i < SIZE; i += 1) now[i]! += (b[i]! - now[i]!) * e;
    this.x += (this.foot - this.x) * e;
    this.z += ((this.sideways ? PLANE.side : PLANE.back) - this.z) * e;
    const mix = (a: number, b: number, c: number) => a + (b - a) * this.lift + (c - b) * this.stride * this.lift;
    const wave = Math.sin(t * 2.5) * 4 * calm;
    const B = REST_BACK;
    const to = this.sideways ? lean(mix(REST.stand, REST.kick, REST.load) + wave + coil * 5) : lean(mix(B.stand[0], B.kick[0], B.load[0]) + wave + coil * 5, -mix(B.stand[1], B.kick[1], B.load[1]));
    this.dir.lerp(to, e).normalize();
  }

  update(dt: number): void {
    this.time += dt;
    const before = this.since;
    this.flash = Math.max(0, this.flash - dt * 7);
    this.since += dt;
    if (this.swinging && this.since > this.lead + 1 && !this.sideways) this.settle();
    if (this.swinging) {
      const until = this.lead + 0.2;
      // 速いので、1コマの中を細かく分けて、なめらかな跡を残す
      const steps = Math.min(6, Math.max(1, Math.ceil(dt / 0.005)));
      for (let i = 1; i <= steps; i += 1) {
        const t = before + (dt * i) / steps;
        this.shown = this.pose(t);
        this.hold();
        if (t < until) this.samples.unshift(...this.bat.position.clone().addScaledVector(this.dir, 0.42 * this.long).toArray(), ...this.bat.position.clone().addScaledVector(this.dir, 0.94 * this.long).toArray());
      }
      this.samples.length = Math.min(this.samples.length, TRAIL * 6);
      this.paint([[this.shown, this.now, 1]]);
    } else {
      this.stance(dt);
      const { lift, stride } = this;
      // 絵の入れかえは、ほんの少しかさねて
      const [a, b, k] = stride > 0.02 ? ([lift > 0.5 ? "kick" : "stand", "load", (stride - 0.4) / 0.2] as const) : (["stand", "kick", (lift - 0.4) / 0.2] as const);
      this.shown = k > 0.5 ? b : a;
      if (this.back < 1) {
        // 振りおわりの絵から、かまえの絵へ、かさねて入れかわる
        this.back = Math.min(1, this.back + dt / 0.16);
        this.paint([["stand", this.now, smooth(Math.min(1, this.back * 1.6))], ["wrap", this.rest("wrap"), 1 - smooth(clamp(this.back * 1.6 - 0.6, 0, 1))]]);
      } else this.paint(k >= 1 ? [[b, this.now, 1]] : k <= 0 ? [[a, this.now, 1]] : [[a, this.now, 1], [b, this.now, k]]);
      this.hold();
    }

    this.fade = Math.max(0, this.fade - dt * (this.since > this.lead + 0.08 ? 5 : 0));
    this.trail.material.uniforms.uFade!.value = this.fade * 0.75 * this.alpha;
    this.trail.visible = this.fade > 0.01 && this.samples.length >= 12;
    if (this.trail.visible) {
      const at = this.trail.geometry.attributes.position as THREE.BufferAttribute;
      const n = this.samples.length / 6;
      for (let i = 0; i < TRAIL; i += 1) {
        const k = Math.min(n - 1, i) * 6;
        at.setXYZ(i * 2, this.samples[k]!, this.samples[k + 1]!, this.samples[k + 2]!);
        at.setXYZ(i * 2 + 1, this.samples[k + 3]!, this.samples[k + 4]!, this.samples[k + 5]!);
      }
      at.needsUpdate = true;
    }
  }

  /** 体を立てて、手の中にバットをおく */
  private hold(): void {
    const { unit } = this.fit;
    const p = this.now;
    this.body.position.set(this.x, 0, this.z);
    this.body.scale.setScalar(unit);
    this.grip.set(this.x + p[J.hand]! * unit, p[J.hand + 1]! * unit, this.z - 0.03);
    this.bat.position.copy(this.grip).addScaledVector(this.dir, -GRIP * SCALE * this.long);
    this.bat.quaternion.setFromUnitVectors(this.up, this.dir);
  }

  /** 絵を、下から順にかさねる */
  private paint(layers: readonly (readonly [CelId, Pose, number])[]): void {
    const { unit } = this.fit;
    for (const s of this.all()) s.mesh.visible = false;
    layers.forEach(([id, p, k], i) => {
      const { up, low } = CELS[id];
      const parts = this.sideways ? [this.full.get(low)] : [this.lows.get(low), this.ups.get(up)];
      parts.forEach((s, n) => {
        // 上半身が同じ絵のときは、かさねずに、そのまま見せる
        if (!s || s.mesh.visible) return;
        s.show(p, k * this.alpha);
        s.mesh.renderOrder = 9 + i * 0.1 + n * 0.05;
        (s.mesh.material.uniforms.uFlash!.value as THREE.Color).setScalar(this.flash);
      });
    });
    const p = this.now;
    const l = Math.min(p[J.toeB]!, p[J.toeF]!) * unit;
    const r = Math.max(p[J.toeB]!, p[J.toeF]!) * unit;
    this.shadow.position.x = this.x + (l + r) / 2;
    // 打席から見ると、足は奥と手前にひらいている
    this.shadow.position.z = this.z + (this.sideways ? 0.02 : -0.2);
    this.shadow.scale.set(r - l + 0.5, 1, this.sideways ? 0.42 : 0.95);
    this.shadow.material.uniforms.uAlpha!.value = 0.42 * this.alpha;
  }

  /** 振りおわって、かまえにもどりはじめる */
  private settle(): void {
    this.swinging = false;
    this.lift = this.stride = 0;
    this.back = 0;
    this.now.set(this.rest("stand"));
    this.x = this.foot;
    this.z = this.sideways ? PLANE.side : PLANE.back;
  }

  /** つぎの球のために、かまえにもどる。snap は、画面が切りかわったとき */
  reset(snap = false): void {
    if (this.swinging) this.settle();
    if (snap) {
      this.back = 1;
      this.lift = this.stride = 0;
      this.now.set(this.rest("stand"));
      this.dir.copy(this.sideways ? lean(REST.stand) : lean(REST_BACK.stand[0], -REST_BACK.stand[1]));
      this.x = this.foot;
      this.z = this.sideways ? PLANE.side : PLANE.back;
    }
    this.coming = -1;
    this.fade = 0;
  }

  dispose(): void {
    for (const s of this.all()) s.dispose();
  }
}

/**
 * ねらいの影：当たる瞬間に、バットがどこを横切るか
 * =============================================================
 * 手に持っているのと同じ形を、当たる瞬間の向き・場所に、すきとおらせて出す。ここに球が重なれば当たる。
 * いちばん飛ぶところのしるしは出さない（打つまえに、結果がわかってしまうため）
 */
export class BatGhost {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private meshes: THREE.Mesh[];
  private mask = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
  private fill = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false });
  private rim = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color("#fff6c4") }, uAlpha: { value: 1 } },
    vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * 0.0085, 1.0); }",
    fragmentShader: "uniform vec3 uColor; uniform float uAlpha; void main() { gl_FragColor = vec4(uColor, uAlpha); \n#include <colorspace_fragment>\n }",
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });

  constructor() {
    const dir = v(1, -BAT_TILT, 0).normalize();
    this.body.position.copy(dir).multiplyScalar(-SWEET);
    this.body.quaternion.setFromUnitVectors(v(0, 1, 0), dir);
    // さきに奥行きだけをかいて、部品の重なりが濃く見えないようにする
    this.meshes = [this.mask, this.fill, this.rim].map((m, i) => {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
      mesh.renderOrder = 12 + i;
      mesh.scale.setScalar(SCALE);
      this.body.add(mesh);
      return mesh;
    });
    this.root.add(this.body);
    this.root.visible = false;
  }

  set(id: BatId, hand: Hand): void {
    this.meshes[0]!.geometry.dispose();
    const g = batGeometry(id);
    for (const m of this.meshes) m.geometry = g;
    this.root.scale.x = hand === "right" ? 1 : -1;
  }

  /** 振りかたで、太さ・ふちの色が変わる */
  setStyle(style: SwingSpec): void {
    for (const m of this.meshes) m.scale.set(SCALE * style.thick, SCALE, SCALE * style.thick);
    (this.rim.uniforms.uColor!.value as THREE.Color).set(style.color);
  }

  /** k は濃さ（0〜1） */
  show(x: number, y: number, k: number): void {
    this.root.visible = k > 0.03;
    this.root.position.set(x, y, 0);
    this.fill.opacity = 0.62 * k;
    this.rim.uniforms.uAlpha!.value = 0.95 * k;
  }
}
