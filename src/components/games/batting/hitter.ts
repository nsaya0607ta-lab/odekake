/** ピッチャーの試合の、相手の打者（体 figure.ts と、バット）。右打ちの形で作り、左打ちは左右をひっくり返す */
import * as THREE from "three";
import { BAT_TILT } from "@/lib/games/batting/config";
import type { Hand } from "@/lib/games/batting/types";
import { batGeometry, batMaterial, SWEET } from "./bat-shapes";
import { Figure } from "./figure";
import { hitting, mix, pose, running, type Pose } from "./poses3d";

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** 打者が立つところ（右打ち） */
const STAND = { x: -1.0, z: 0.12 };
/** 打席に歩いてくる、はじめの場所 */
const FROM = { x: -4.6, z: 1.9 };

type Key = { t: number; hand: THREE.Vector3; dir: THREE.Vector3; turn: number };
/** かまえ：右肩の上に、バットを立てる */
const REST = { hand: v(-0.86, 1.08, 0.36), dir: v(-0.24, 0.93, 0.28).normalize() };
const LOAD = { hand: v(-0.92, 1.12, 0.5), dir: v(-0.12, 0.84, 0.52).normalize() };
const DOWN = { hand: v(-0.74, 0.72, 0.12), dir: v(0.6, -0.76, -0.1).normalize() };

export type HitterMood = "walk" | "stand" | "swing" | "sad";

export class Hitter {
  readonly root = new THREE.Group();
  readonly figure: Figure;
  private bat = new THREE.Group();
  private side = 1;
  private keys: Key[] = [];
  private since = 0;
  private lead = 0.1;
  private mood: HitterMood = "stand";
  private at = 0;
  /** 球を待つときのひねり（0〜1）と、待っている球の速さ（バットのゆれの速さ） */
  tension = 0;
  waggle = 1;
  private hand = v();
  private dir = v(0, 1, 0);
  private turn = 0;
  private quat = new THREE.Quaternion();
  private to = new THREE.Quaternion();
  private up = v(0, 1, 0);
  private last: Pose = pose({});

  constructor(body: THREE.BufferGeometry, material: THREE.Material, shadow: THREE.Object3D) {
    this.figure = new Figure(body, material, shadow);
    this.bat.add(new THREE.Mesh(batGeometry("wood"), batMaterial()));
    this.bat.scale.setScalar(1.06);
    this.root.add(this.figure.root, this.bat);
  }

  setHand(hand: Hand): void {
    this.side = hand === "right" ? 1 : -1;
    this.root.scale.x = this.side;
  }

  set(mood: HitterMood): void {
    this.mood = mood;
    this.at = 0;
    if (mood !== "swing") this.keys = [];
  }

  /** しんが（x, y）を、lead 秒後に通るように振る。err が早いほど、バットは前へ回っている */
  swing(x: number, y: number, lead: number, err: number): void {
    this.set("swing");
    this.since = 0;
    this.lead = lead;
    const turn = Math.max(-0.7, Math.min(0.7, -err * 7));
    const d1 = v(Math.cos(turn), -BAT_TILT, -Math.sin(turn)).normalize();
    const hand = v(x * this.side, y, 0).addScaledVector(d1, -SWEET);
    this.keys = [
      { t: 0, hand: this.hand.clone(), dir: this.dir.clone(), turn: 0 },
      { t: 0.55, hand: v(-0.78, 0.99, 0.42), dir: v(0.5, 0.12, 0.86).normalize(), turn: 0.22 },
      { t: 1, hand, dir: d1, turn: 0.62 },
      { t: 1.9, hand: v(-0.62, 1.0, -0.36), dir: v(0.1, 0.16, -0.98).normalize(), turn: 0.86 },
      { t: 3.1, hand: v(-0.84, 1.18, -0.32), dir: v(-0.86, 0.42, -0.28).normalize(), turn: 1 },
      { t: 6, hand: v(-0.96, 1.22, -0.24), dir: v(-0.72, 0.62, 0.3).normalize(), turn: 0.97 },
    ];
  }

  update(dt: number, time: number): void {
    this.at += dt;
    this.since += dt;
    let stand = v(STAND.x, 0, STAND.z);
    let yaw = Math.PI / 2;
    let body: Pose | null = null;
    if (this.mood === "swing") {
      this.follow();
    } else if (this.mood === "sad") {
      const k = Math.min(1, this.at / 0.4);
      this.aim(DOWN, 1 - Math.exp(-dt * 9));
      this.turn += (0.05 - this.turn) * k;
    } else {
      this.turn += (0 - this.turn) * (1 - Math.exp(-dt * 10));
      const w = Math.sin(time * 3.4 * this.waggle) * 0.05 * (1 - this.tension);
      const rest = { hand: REST.hand.clone().lerp(LOAD.hand, this.tension), dir: REST.dir.clone().lerp(LOAD.dir, this.tension).add(v(w, 0, w * 0.6)).normalize() };
      this.aim(rest, 1 - Math.exp(-dt * 14));
      if (this.mood === "walk") {
        const k = Math.min(1, this.at / 0.85);
        const e = k * (2 - k);
        stand = v(FROM.x + (STAND.x - FROM.x) * e, 0, FROM.z + (STAND.z - FROM.z) * e);
        const left = Math.hypot(STAND.x - FROM.x, STAND.z - FROM.z) * e;
        const go = Math.atan2(STAND.x - FROM.x, STAND.z - FROM.z);
        const settle = Math.max(0, (k - 0.72) / 0.28);
        yaw = go + (Math.PI / 2 - go) * settle;
        body = running(left, 0.75);
        this.figure.place(stand.x, stand.z, yaw);
        // 肩にバットをかついで、歩いてくる
        const near = this.world(v(-0.3, 1.02, 0.18), yaw, stand);
        this.hand.copy(near).lerp(rest.hand, settle);
        this.dir.copy(v(-0.5, 0.72, -0.35).normalize().applyAxisAngle(this.up, yaw - Math.PI / 2)).lerp(rest.dir, settle).normalize();
        if (k >= 1) this.set("stand");
        if (settle > 0) body = mix(body, this.stance(stand, yaw, time), settle);
        else body = this.hold(body, stand, yaw);
      }
    }
    this.figure.place(stand.x, stand.z, yaw);
    this.last = body ?? this.stance(stand, yaw, time);
    if (this.mood === "sad") {
      const o = [...this.last];
      o[9] = 0.55 * Math.min(1, this.at / 0.5);
      o[10] = 0.35;
      this.last = o;
    }
    this.figure.pose(this.last);
    this.bat.position.copy(this.hand);
    this.bat.quaternion.setFromUnitVectors(this.up, this.dir);
  }

  private stance(stand: THREE.Vector3, yaw: number, time: number): Pose {
    const [a, b] = this.grips(stand, yaw);
    return hitting(this.turn, this.mood === "stand" ? this.tension : 0, time, a, b);
  }
  private hold(p: Pose, stand: THREE.Vector3, yaw: number): Pose {
    const o = [...p];
    const [, b] = this.grips(stand, yaw);
    o.splice(15, 3, ...b);
    return o;
  }

  /** にぎりの2か所を、体の中の場所に */
  private grips(stand: THREE.Vector3, yaw: number): [readonly [number, number, number], readonly [number, number, number]] {
    const local = (up: number) => {
      const p = this.hand.clone().addScaledVector(this.dir, up).sub(stand).applyAxisAngle(this.up, -yaw);
      return [p.x, p.y, p.z] as const;
    };
    return [local(0.085), local(0.19)];
  }
  private world(p: THREE.Vector3, yaw: number, stand: THREE.Vector3): THREE.Vector3 {
    return p.applyAxisAngle(this.up, yaw).add(stand);
  }

  private aim(goal: { hand: THREE.Vector3; dir: THREE.Vector3 }, k: number): void {
    this.hand.lerp(goal.hand, k);
    this.dir.lerp(goal.dir, k).normalize();
  }

  private follow(): void {
    const t = this.since;
    const k = t <= this.lead ? t / this.lead : 1 + (t - this.lead) / 0.052;
    const last = this.keys[this.keys.length - 1]!;
    if (k >= last.t) {
      this.hand.copy(last.hand);
      this.dir.copy(last.dir);
      this.turn = last.turn;
      return;
    }
    let i = 0;
    while (this.keys[i + 1]!.t < k) i += 1;
    const a = this.keys[i]!;
    const b = this.keys[i + 1]!;
    const u = (k - a.t) / (b.t - a.t);
    const e = i >= 4 ? 1 - (1 - u) ** 2 : u;
    this.hand.lerpVectors(a.hand, b.hand, e);
    this.turn = a.turn + (b.turn - a.turn) * e;
    this.dir.copy(a.dir).applyQuaternion(this.quat.identity().slerp(this.to.setFromUnitVectors(a.dir, b.dir), e));
  }
}
