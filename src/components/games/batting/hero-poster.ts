/**
 * ロビーの手前に大きく立つ打者（上半身の絵）。えらんでいるバットを持っている
 * =============================================================
 * カメラのすぐ前に、画面のピクセルで場所を決めておく（下は、えらぶカードでかくれる）。
 */
import * as THREE from "three";
import type { BatId, Hand } from "@/lib/games/batting/types";
import { batGeometry, batMaterial } from "./bat-shapes";
import { BUST, BUST_SHEET } from "./hero-art";
import { J, type Pose, reach, Sheet } from "./puppet";

/** カメラからの距離（m） */
const FAR = 1.2;
/** 絵の 1px が、バットの大きさでは何 m か */
const METER = 0.00092;
const GRIP = 0.12;

export class HeroPoster {
  readonly root = new THREE.Group();
  /** 出ているわりあい（0 で、画面の横へかくれる） */
  shown = 0;
  private sheet: Sheet;
  private bat = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private material = batMaterial();
  private now: Pose;
  private side = 1;
  private up = new THREE.Vector3(0, 1, 0);
  private dir = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor(map: THREE.Texture) {
    this.sheet = new Sheet(BUST, BUST_SHEET, map);
    this.now = this.sheet.rest.slice();
    this.bat.scale.setScalar(1 / METER);
    this.root.add(this.sheet.mesh, this.bat);
    this.root.visible = false;
  }

  setGear(bat: BatId, hand: Hand): void {
    // もとの絵は、左打ち。右打ちは、左右をひっくり返す
    this.side = hand === "left" ? 1 : -1;
    if (this.mesh) {
      this.bat.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new THREE.Mesh(batGeometry(bat), this.material);
    this.bat.add(this.mesh);
  }

  tint(color: THREE.Color): void {
    (this.sheet.mesh.material.uniforms.uTint!.value as THREE.Color).copy(color);
  }

  /**
   * camera の前におく。ox, oy は画面のずらし（setViewOffset）、left・top は絵の左上（px。左打ちでは、right からの右はし）、scale は絵の倍率
   */
  place(camera: THREE.PerspectiveCamera, view: { w: number; h: number; ox: number; oy: number }, at: { left: number; right: number; top: number; scale: number }, time: number, calm: boolean): void {
    this.root.visible = this.shown > 0.01;
    if (!this.root.visible) return;
    const { rest } = this.sheet;
    const { now, side } = this;
    now.set(rest);
    const breath = calm ? 0 : Math.sin(time * 1.9);
    const sway = calm ? 0 : Math.sin(time * 1.1);
    for (const [id, x, y] of [["neck", 2, 4], ["head", 4, 5], ["s1", 2, 5], ["e1", 3, 4], ["s2", 2, 5], ["e2", 3, 5]] as const) {
      now[J[id]]! += sway * x;
      now[J[id] + 1]! += breath * y;
    }
    reach(now, rest[J.hand]! + sway * 6, rest[J.hand + 1]! + breath * 6);
    this.sheet.show(now, 1);

    const m = (2 * FAR * Math.tan((camera.fov * Math.PI) / 360)) / view.h;
    // ロビーにもどると、横からすっと入ってくる
    const out = (1 - this.shown) ** 2 * BUST_SHEET.w * at.scale;
    const ix = at.left - out + BUST.at.toeB[0] * at.scale;
    const x = side > 0 ? ix : at.right - ix;
    const y = at.top + BUST.ground * at.scale;
    this.p.set((x + view.ox - view.w / 2) * m, -(y + view.oy - view.h / 2) * m, -FAR);
    this.root.position.copy(this.p).applyQuaternion(camera.quaternion).add(camera.position);
    this.root.quaternion.copy(camera.quaternion);
    this.root.scale.set(at.scale * m * side, at.scale * m, at.scale * m);
    const lean = ((101 + (calm ? 0 : Math.sin(time * 2.3) * 3)) * Math.PI) / 180;
    this.dir.set(Math.cos(lean), Math.sin(lean), -0.12).normalize();
    this.bat.position.set(now[J.hand]!, now[J.hand + 1]!, -40).addScaledVector(this.dir, -GRIP / METER);
    this.bat.quaternion.setFromUnitVectors(this.up, this.dir);
  }

  dispose(): void {
    this.sheet.mesh.material.uniforms.uMap!.value.dispose();
    this.sheet.dispose();
    this.mesh?.geometry.dispose();
    this.material.dispose();
  }
}
