/** リプレイで、打球の通り道を見せる線と、地面までのうすい幕 */
import * as THREE from "three";

const STEPS = 120;
const SIDES = 6;

export class Arc {
  readonly group = new THREE.Group();
  private line = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: "#ffe27a", transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false }));
  private veil = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: "#fff3c0", transparent: true, opacity: 0.2, depthWrite: false, fog: false, side: THREE.DoubleSide }));

  constructor() {
    // 線は、近くでも遠くでも、画面で同じ太さに見せる
    this.line.material.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec3 aSide;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed += aSide * length((modelViewMatrix * vec4(position, 1.0)).xyz) * 0.0026;");
    };
    this.line.renderOrder = 7;
    this.veil.renderOrder = 6;
    this.line.frustumCulled = this.veil.frustumCulled = false;
    this.group.add(this.veil, this.line);
    this.group.visible = false;
  }

  /** at は 0（打ったところ）〜1（着いたところ）の場所を返す */
  set(at: (k: number, out: THREE.Vector3) => THREE.Vector3, color: string): void {
    const points = Array.from({ length: STEPS + 1 }, (_, i) => at(i / STEPS, new THREE.Vector3()));
    const pos: number[] = [];
    const off: number[] = [];
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();
    const go = new THREE.Vector3();
    points.forEach((p, i) => {
      go.subVectors(points[Math.min(STEPS, i + 1)]!, points[Math.max(0, i - 1)]!).normalize();
      side.set(-go.z, 0, go.x).normalize();
      up.crossVectors(side, go);
      for (let s = 0; s < SIDES; s += 1) {
        const a = (s / SIDES) * Math.PI * 2;
        pos.push(p.x, p.y, p.z);
        off.push(side.x * Math.cos(a) + up.x * Math.sin(a), up.y * Math.sin(a), side.z * Math.cos(a) + up.z * Math.sin(a));
      }
    });
    const idx: number[] = [];
    for (let i = 0; i < STEPS; i += 1) for (let s = 0; s < SIDES; s += 1) {
      const a = i * SIDES + s;
      const b = i * SIDES + ((s + 1) % SIDES);
      idx.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
    this.fill(this.line, pos, idx);
    this.line.geometry.setAttribute("aSide", new THREE.Float32BufferAttribute(off, 3));
    this.fill(this.veil, points.flatMap((p) => [p.x, p.y, p.z, p.x, 0.05, p.z]), Array.from({ length: STEPS }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.line.material.color.set(color);
    this.show(0);
  }

  private fill(m: THREE.Mesh, pos: number[], idx: number[]): void {
    m.geometry.dispose();
    m.geometry = new THREE.BufferGeometry();
    m.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    m.geometry.setIndex(idx);
  }

  /** ここまで（0〜1）を見せる */
  show(k: number): void {
    const n = Math.floor(Math.max(0, Math.min(1, k)) * STEPS);
    this.line.geometry.setDrawRange(0, n * SIDES * 6);
    this.veil.geometry.setDrawRange(0, n * 6);
  }
}
