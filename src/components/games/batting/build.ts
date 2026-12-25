/** 小さな形をたくさん集めて、1つのメッシュにまとめる道具（描く回数をへらすため） */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

type Place = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number };

const euler = new THREE.Euler();
const quat = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scale = new THREE.Vector3();

export class Builder {
  private parts: THREE.BufferGeometry[] = [];
  /** これから置くものを、まとめて動かす行列 */
  frame = new THREE.Matrix4();

  at(x: number, y: number, z: number, ry = 0, s = 1): this {
    this.frame.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(0, ry, 0)), scale.set(s, s, s));
    return this;
  }

  /** color を1つ、または下と上の2つ（たてのグラデーション） */
  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation | [THREE.ColorRepresentation, THREE.ColorRepresentation], p: Place = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const name of Object.keys(g.attributes)) if (!["position", "normal"].includes(name)) g.deleteAttribute(name);
    const at = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(at.count * 3);
    const low = new THREE.Color(Array.isArray(color) ? color[0] : color);
    const high = new THREE.Color(Array.isArray(color) ? color[1] : color);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const c = new THREE.Color();
    for (let i = 0; i < at.count; i += 1) {
      c.lerpColors(low, high, (at.getY(i) - min.y) / (max.y - min.y || 1));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const m = new THREE.Matrix4().compose(pos.set(p.x ?? 0, p.y ?? 0, p.z ?? 0), quat.setFromEuler(euler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0)), scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1));
    g.applyMatrix4(m.premultiply(this.frame));
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, color: Parameters<Builder["add"]>[1], p?: Place): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, p);
  }
  round(w: number, h: number, d: number, r: number, color: Parameters<Builder["add"]>[1], p?: Place): this {
    return this.add(new RoundedBoxGeometry(w, h, d, 3, r), color, p);
  }
  cyl(top: number, bottom: number, h: number, color: Parameters<Builder["add"]>[1], p?: Place, seg = 16): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, seg), color, p);
  }
  ball(r: number, color: Parameters<Builder["add"]>[1], p?: Place, seg = 18): this {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7))), color, p);
  }
  /** 2点をむすぶ棒 */
  bar(a: [number, number, number], b: [number, number, number], r: number, color: Parameters<Builder["add"]>[1], seg = 6): this {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), seg, 1);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())));
    const mid = from.add(to).multiplyScalar(0.5);
    return this.add(g, color, { x: mid.x, y: mid.y, z: mid.z });
  }
  /** 三角屋根（棟は x の向き） */
  roof(w: number, h: number, d: number, color: Parameters<Builder["add"]>[1], p?: Place): this {
    const g = new THREE.BufferGeometry();
    const x = w / 2;
    const z = d / 2;
    const f = (...v: number[]) => v;
    const tri = [
      ...f(-x, 0, z, x, 0, z, x, h, 0), ...f(-x, 0, z, x, h, 0, -x, h, 0),
      ...f(x, 0, -z, -x, 0, -z, -x, h, 0), ...f(x, 0, -z, -x, h, 0, x, h, 0),
      ...f(-x, 0, -z, -x, 0, z, -x, h, 0), ...f(x, 0, z, x, 0, -z, x, h, 0),
    ];
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(tri), 3));
    g.computeVertexNormals();
    return this.add(g, color, p);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return g;
  }
}
