/** 光のつぶ・花火・紙ふぶき・球のしっぽ・当たりの星・雪や花びら */
import * as THREE from "three";
import { burstTexture, ringTexture } from "./textures";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/* ---------- つぶ（動きはぜんぶシェーダーの中で計算する） ---------- */

const DOT_VERT = /* glsl */ `
attribute vec3 aVel, aCol;
attribute vec4 aInfo; // 生まれた時刻・寿命・大きさ・重力
attribute vec2 aKind; // 空気のブレーキ・形（0 光 / 1 紙 / 2 火花）
uniform float uTime, uScale;
varying vec4 vCol;
varying float vKind, vSpin;
void main() {
  float t = uTime - aInfo.x;
  float k = t / aInfo.y;
  if (t < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float drag = aKind.x;
  vec3 p = position + aVel * (1.0 - exp(-drag * t)) / drag;
  p.y -= aInfo.w * t * t * 0.5;
  if (aKind.y > 0.5 && aKind.y < 1.5) p.x += sin(t * 6.0 + aInfo.x * 90.0) * 0.12 * t;
  vec4 v = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * v;
  float twinkle = aKind.y > 1.5 ? 0.55 + 0.45 * sin(t * 34.0 + aInfo.x * 173.0) : 1.0;
  gl_PointSize = clamp(aInfo.z * uScale / -v.z, 1.0, 160.0) * (aKind.y > 0.5 && aKind.y < 1.5 ? 1.0 : 1.0 - k * 0.55);
  vCol = vec4(aCol, (1.0 - k * k) * mix(1.0, twinkle, smoothstep(0.3, 0.7, k)));
  vKind = aKind.y;
  vSpin = t * 9.0 + aInfo.x * 70.0;
}`;

const DOT_FRAG = /* glsl */ `
varying vec4 vCol;
varying float vKind, vSpin;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a;
  vec3 c = vCol.rgb;
  if (vKind > 0.5 && vKind < 1.5) {
    float s = sin(vSpin), k = cos(vSpin);
    p = mat2(k, -s, s, k) * p;
    p.y /= 0.35 + 0.65 * abs(sin(vSpin * 0.7));
    a = step(max(abs(p.x), abs(p.y) * 1.5), 0.32);
    c *= 0.82 + 0.3 * abs(sin(vSpin * 0.7));
  } else {
    float d = length(p) * 2.0;
    a = smoothstep(1.0, 0.0, d);
    a = a * a * 0.75 + smoothstep(0.38, 0.12, d);
    c = mix(c, vec3(1.0), smoothstep(0.4, 0.0, d) * 0.6);
  }
  if (a * vCol.a < 0.01) discard;
  gl_FragColor = vec4(c, a * vCol.a);
  #include <colorspace_fragment>
}`;

class Dots {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private next = 0;
  private color = new THREE.Color();
  private dirty = false;
  constructor(private max: number, additive: boolean) {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [["position", 3], ["aVel", 3], ["aCol", 3], ["aInfo", 4], ["aKind", 2]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(max * size).fill(name === "aInfo" ? -99 : 1), size).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uScale: { value: 800 } }, vertexShader: DOT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: string, birth: number, life: number, size: number, gravity: number, drag: number, kind: 0 | 1 | 2): void {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const a = this.points.geometry.attributes as Record<string, THREE.BufferAttribute>;
    a.position!.setXYZ(i, x, y, z);
    a.aVel!.setXYZ(i, vx, vy, vz);
    this.color.set(color);
    a.aCol!.setXYZ(i, this.color.r, this.color.g, this.color.b);
    a.aInfo!.setXYZW(i, birth, life, size, gravity);
    a.aKind!.setXY(i, drag, kind);
    this.dirty = true;
  }
  update(time: number, scale: number): void {
    this.points.material.uniforms.uTime!.value = time;
    this.points.material.uniforms.uScale!.value = scale;
    if (!this.dirty) return;
    this.dirty = false;
    for (const a of Object.values(this.points.geometry.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
}

/* ---------- 雪・花びら（もみじの葉）・ほたる（カメラのまわりだけに、くり返し出す） ---------- */

const AIR_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCam;
uniform vec3 uBox;
uniform float uTime, uScale, uKind, uLeaf;
varying float vFade, vSpin, vTint;
void main() {
  vec3 fall = uKind < 0.5 ? vec3(0.55, -0.85, 0.25) : uKind < 1.5 ? vec3(0.2, -1.25, 0.1) : vec3(0.05, 0.03, 0.04);
  vec3 p = aSeed.xyz * uBox + fall * uTime * (0.7 + aSeed.w * 0.7);
  p.x += sin(uTime * (0.8 + aSeed.w) + aSeed.y * 40.0) * (uKind > 1.5 ? 1.6 : 0.5);
  p.y += uKind > 1.5 ? sin(uTime * 0.6 + aSeed.x * 50.0) * 0.8 : 0.0;
  p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  if (uKind > 1.5) p.y = 0.4 + aSeed.y * 3.4 + sin(uTime * 0.7 + aSeed.x * 50.0) * 0.5;
  vec4 v = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * v;
  float size = uKind < 0.5 ? mix(0.1, 0.21, uLeaf) : uKind < 1.5 ? 0.085 : 0.2;
  gl_PointSize = clamp(size * (0.7 + aSeed.w * 0.6) * uScale / -v.z, 0.0, 60.0);
  vFade = smoothstep(0.7, 2.0, -v.z) * smoothstep(uBox.z * 0.5, uBox.z * 0.3, length(v.xyz)) * step(0.0, p.y);
  if (uKind > 1.5) vFade *= 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (1.1 + aSeed.w) + aSeed.z * 60.0), 2.0);
  vSpin = uTime * (1.4 + aSeed.w * 2.0) * (1.0 - 0.35 * uLeaf) + aSeed.x * 40.0;
  vTint = fract(aSeed.z * 17.0);
}`;
const AIR_FRAG = /* glsl */ `
uniform float uKind, uAmount, uLeaf;
varying float vFade, vSpin, vTint;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a;
  vec3 c;
  if (uKind < 0.5) {
    float s = sin(vSpin), k = cos(vSpin);
    p = mat2(k, -s, s, k) * p;
    p.x /= 0.4 + 0.6 * abs(cos(vSpin * 0.8));
    if (uLeaf < 0.5) {
      a = smoothstep(0.42, 0.36, length(p * vec2(1.0, 1.75)));
      c = mix(vec3(1.0, 0.62, 0.74), vec3(1.0, 0.86, 0.9), p.x + 0.5);
    } else {
      // もみじ：とがった先が7つ（まんなかが長く、柄のほうほど短い）と、細い柄
      float r = length(p);
      float t = atan(p.x, -p.y);
      float tip = 1.0 - abs(sin(t * 3.6));
      float edge = min(0.2, 0.5 - 0.055 * t * t) + max(0.3 - 0.055 * t * t, 0.0) * tip;
      float stem = smoothstep(0.03, 0.012, abs(p.x)) * step(0.0, p.y) * step(p.y, 0.46);
      a = max(smoothstep(edge, edge - 0.05, r), stem);
      vec3 red = mix(vec3(0.62, 0.035, 0.02), vec3(0.93, 0.2, 0.025), smoothstep(0.1, 0.6, vTint));
      c = mix(red, vec3(1.0, 0.52, 0.06), smoothstep(0.62, 0.95, vTint)) * (0.86 + 0.5 * r);
    }
  } else if (uKind < 1.5) {
    a = smoothstep(0.5, 0.15, length(p)) * 0.92;
    c = vec3(1.0);
  } else {
    float d = length(p) * 2.0;
    a = pow(max(1.0 - d, 0.0), 2.0) + smoothstep(0.24, 0.1, d);
    c = vec3(0.82, 1.0, 0.42);
  }
  gl_FragColor = vec4(c, a * vFade * uAmount);
  #include <colorspace_fragment>
}`;

class Air {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(kind: 0 | 1 | 2, count: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uScale: { value: 800 }, uCam: { value: new THREE.Vector3() }, uBox: { value: kind === 2 ? new THREE.Vector3(44, 8, 44) : new THREE.Vector3(26, 14, 34) }, uKind: { value: kind }, uAmount: { value: 0 }, uLeaf: { value: 0 } }, vertexShader: AIR_VERT, fragmentShader: AIR_FRAG, transparent: true, depthWrite: false, blending: kind === 2 ? THREE.AdditiveBlending : THREE.NormalBlending }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  update(time: number, scale: number, cam: THREE.Vector3, amount: number, leaf = 0): void {
    const u = this.points.material.uniforms;
    u.uLeaf!.value = leaf > 0.5 ? 1 : 0;
    this.points.visible = amount > 0.02;
    u.uTime!.value = time;
    u.uScale!.value = scale;
    u.uAmount!.value = amount;
    (u.uCam!.value as THREE.Vector3).copy(cam);
  }
}

/* ---------- 球のしっぽ ---------- */

const TAIL = 34;

class Tail {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private side = new THREE.Vector3();
  private seg = new THREE.Vector3();
  private look = new THREE.Vector3();
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TAIL * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(TAIL * 4);
    const idx: number[] = [];
    for (let i = 0; i < TAIL; i += 1) {
      uv.set([i / (TAIL - 1), -1, i / (TAIL - 1), 1], i * 4);
      if (i < TAIL - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uPower: { value: 1 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 uA, uB; uniform float uPower; varying vec2 vUv; void main() { float k = 1.0 - vUv.x; float a = k * k * smoothstep(1.0, 0.1, abs(vUv.y)) * uPower; gl_FragColor = vec4(mix(uB, uA, k), a); \n#include <colorspace_fragment>\n }",
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  /** at(k, out) は、k 個前の球の場所。width(場所) は太さ */
  update(at: (k: number, out: THREE.Vector3) => void, width: (p: THREE.Vector3) => number, cam: THREE.Vector3): void {
    const attr = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const pts = this.points;
    for (let i = 0; i < TAIL; i += 1) at(i, pts[i]!);
    for (let i = 0; i < TAIL; i += 1) {
      const p = pts[i]!;
      this.seg.subVectors(pts[Math.max(0, i - 1)]!, pts[Math.min(TAIL - 1, i + 1)]!);
      this.look.subVectors(cam, p);
      this.side.crossVectors(this.seg, this.look);
      const len = this.side.length();
      const w = (width(p) * (1 - (i / TAIL) * 0.75)) / (len || 1);
      this.side.multiplyScalar(len > 1e-7 ? w : 0);
      attr.setXYZ(i * 2, p.x - this.side.x, p.y - this.side.y, p.z - this.side.z);
      attr.setXYZ(i * 2 + 1, p.x + this.side.x, p.y + this.side.y, p.z + this.side.z);
    }
    attr.needsUpdate = true;
  }
  private points = Array.from({ length: TAIL }, () => new THREE.Vector3());
}

/* ---------- まとめ ---------- */

const FIREWORK = [["#ffd257", "#ff8a4a"], ["#8fe3ff", "#4f8dff"], ["#ff9ecb", "#ff4f8b"], ["#c9ff8a", "#4fd67a"], ["#e6b8ff", "#9a6bff"], ["#fff4c9", "#ffb03a"]] as const;
const PAPER = ["#ff6f61", "#ffd257", "#6fd3a5", "#6fb7ff", "#ff9ecb", "#ffffff"];

export class Effects {
  readonly group = new THREE.Group();
  readonly tail = new Tail();
  private light = new Dots(1500, true);
  private paper = new Dots(520, false);
  private petals = new Air(0, 150);
  private snow = new Air(1, 420);
  private fireflies = new Air(2, 42);
  private star: THREE.Sprite;
  private ring: THREE.Sprite;
  private starAt = -9;
  private starSize = 1;
  private later: { at: number; go: () => void }[] = [];
  private time = 0;

  constructor(private onBoom: (size: number) => void) {
    this.star = new THREE.Sprite(new THREE.SpriteMaterial({ map: burstTexture(), transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), transparent: true, depthTest: false, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    this.star.renderOrder = 20;
    this.ring.renderOrder = 19;
    this.star.visible = this.ring.visible = false;
    this.group.add(this.light.points, this.paper.points, this.petals.points, this.snow.points, this.fireflies.points, this.star, this.ring, this.tail.mesh);
  }

  /** 当たった瞬間。power は 0〜1 */
  impact(p: THREE.Vector3, power: number, color: string): void {
    this.star.position.copy(p);
    this.ring.position.copy(p);
    this.starAt = this.time;
    this.starSize = 0.34 + power * 0.72;
    this.star.material.rotation = Math.random() * 6;
    const n = Math.round(8 + power * 34);
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = rnd(1.2, 3 + power * 6);
      this.light.add(p.x, p.y, p.z, Math.cos(a) * s, Math.sin(a) * s, rnd(-3, 1), i % 3 ? color : "#ffffff", this.time, rnd(0.25, 0.6), rnd(0.03, 0.075), 3, 4, 2);
    }
  }

  /** ロケットバット：当たった所から、火とけむりが、うしろへふき出す */
  blast(p: THREE.Vector3, power: number): void {
    const n = Math.round(16 + power * 30);
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = rnd(0.4, 2.6) * (0.5 + power);
      this.light.add(p.x, p.y, p.z, Math.cos(a) * s, Math.sin(a) * s, rnd(0.6, 5) * -(0.6 + power), ["#ffe27a", "#ff9a2e", "#ff5a1f"][i % 3]!, this.time, rnd(0.25, 0.7), rnd(0.07, 0.2), -1.5, 2.4, 2);
    }
  }

  /** 地面についたときの、土や草 */
  dust(x: number, z: number, color: string, power: number, y = 0.12): void {
    const n = Math.round(6 + power * 10);
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = rnd(0.8, 2.6) * (0.6 + power);
      this.paper.add(x, y, z, Math.cos(a) * s, rnd(1.4, 4.2) * (0.6 + power * 0.6), Math.sin(a) * s, color, this.time, rnd(0.35, 0.75), rnd(0.12, 0.3), 9, 1.6, 0);
    }
  }

  /** 的に当たったときの、紙ふぶき */
  confetti(x: number, y: number, z: number, n: number, speed: number, size = 0.75): void {
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const u = rnd(-0.3, 1);
      const s = speed * rnd(0.4, 1);
      const k = Math.sqrt(Math.max(0, 1 - u * u));
      this.paper.add(x, y, z, Math.cos(a) * k * s, u * s, Math.sin(a) * k * s, PAPER[i % PAPER.length]!, this.time, rnd(1.6, 3), size * rnd(0.7, 1.3), 2.6, 1.5, 1);
    }
  }

  sparkle(x: number, y: number, z: number, n: number, speed: number, color: string, size = 1): void {
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const u = rnd(-1, 1);
      const k = Math.sqrt(1 - u * u);
      const s = speed * rnd(0.5, 1);
      this.light.add(x, y, z, Math.cos(a) * k * s, u * s, Math.sin(a) * k * s, i % 4 ? color : "#ffffff", this.time, rnd(0.6, 1.3), size * rnd(0.6, 1.2), 3, 1.8, 2);
    }
  }

  /** colors は、外と内の色（なければ、いろいろな色から） */
  firework(x: number, y: number, z: number, scale: number, delay = 0, colors?: readonly (readonly [string, string])[]): void {
    this.later.push({
      at: this.time + delay,
      go: () => {
        const list = colors ?? FIREWORK;
        const [a, b] = list[Math.floor(Math.random() * list.length)]!;
        const n = 120;
        for (let i = 0; i < n; i += 1) {
          const u = 1 - ((i + 0.5) / n) * 2;
          const t = i * 2.39996;
          const k = Math.sqrt(1 - u * u);
          const inner = i % 3 === 0;
          const s = scale * (inner ? 14 : 27) * rnd(0.94, 1.06);
          this.light.add(x, y, z, Math.cos(t) * k * s, u * s, Math.sin(t) * k * s, inner ? b : a, this.time, rnd(1.35, 1.95), scale * 2.1, 3.6, 2.3, 2);
        }
        this.onBoom(scale);
      },
    });
  }

  later_(delay: number, go: () => void): void {
    this.later.push({ at: this.time + delay, go });
  }

  setTail(a: string, b: string, power: number): void {
    const u = this.tail.mesh.material.uniforms;
    (u.uA!.value as THREE.Color).set(a);
    (u.uB!.value as THREE.Color).set(b);
    u.uPower!.value = power;
  }

  clearLater(): void {
    this.later = [];
  }

  update(time: number, scale: number, cam: THREE.Vector3, air: { petals: number; leaf: number; snow: number; firefly: number }): void {
    this.time = time;
    for (let i = this.later.length - 1; i >= 0; i -= 1) {
      const l = this.later[i]!;
      if (l.at > time) continue;
      this.later.splice(i, 1);
      l.go();
    }
    this.light.update(time, scale);
    this.paper.update(time, scale);
    this.petals.update(time, scale, cam, air.petals, air.leaf);
    this.snow.update(time, scale, cam, air.snow);
    this.fireflies.update(time, scale, cam, air.firefly);
    const k = (time - this.starAt) / 0.2;
    this.star.visible = k >= 0 && k < 1;
    if (this.star.visible) {
      this.star.scale.setScalar(this.starSize * (0.62 + 0.5 * Math.min(1, k * 3)));
      this.star.material.opacity = 1 - Math.max(0, k - 0.45) / 0.55;
    }
    const r = (time - this.starAt) / 0.36;
    this.ring.visible = r >= 0 && r < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(this.starSize * (0.5 + 3.4 * (1 - (1 - r) ** 3)));
      this.ring.material.opacity = (1 - r) * 0.85;
    }
  }
}
