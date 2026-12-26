/**
 * バッティングセンターの景色：空・グラウンド・柵・町・的・マシン・灯り
 * =============================================================
 * ほとんどの形は、まとめて1つのメッシュにしてある。色は themes.ts の景色にあわせて、なめらかに変わる。
 */
import * as THREE from "three";
import { FENCE_HEIGHT, fenceAt, targetOf, targetPos } from "@/lib/games/batting/config";
import { BASES } from "@/lib/games/batting/pitching/field";
import type { TargetId } from "@/lib/games/batting/types";
import { Builder } from "./build";
import { Crowd, standDepth, standHeight } from "./crowd";
import { cloudTexture, bannerTexture, canvasTexture, drumTexture, fenceTexture, glowTexture, homerBoardTexture, lanternTexture, machineFaceTexture, netTexture, noiseTexture, Plate, ScoreBoard, shadowTexture } from "./textures";
import type { Theme } from "./themes";

const FAR = 1400;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop, uMid, uLow, uSun, uLit, uShade, uSunDir;
uniform float uSunSize, uSunGlow, uCloud, uStars, uAurora, uTime;
uniform sampler2D uNoise;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  vec3 c = mix(uLow, uMid, smoothstep(0.0, 0.26, y));
  c = mix(c, uTop, smoothstep(0.2, 0.72, y));
  float s = max(dot(d, uSunDir), 0.0);
  c += uSun * uSunGlow * (0.42 * pow(s, 9.0) + 0.5 * pow(s, 90.0));
  if (uStars > 0.01 && y > 0.02) {
    vec2 g = vec2(atan(d.x, -d.z) * 46.0, d.y * 58.0);
    vec2 id = floor(g);
    float h = hash(id);
    vec2 o = fract(g) - 0.5 - (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.7;
    float size = 0.05 + 0.1 * hash(id + 1.7);
    float tw = 0.66 + 0.34 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
    float star = smoothstep(size, 0.0, length(o)) * step(1.0 - 0.3 * min(uStars, 1.6), h) * tw;
    vec3 tint = mix(vec3(1.0, 0.9, 0.75), vec3(0.78, 0.88, 1.0), hash(id + 9.0));
    c += tint * star * min(uStars, 1.2) * smoothstep(0.03, 0.3, y);
    // 天の川
    float band = exp(-pow((d.x * 0.72 + d.y * 0.7 - 0.42) * 3.4, 2.0));
    float dust = texture2D(uNoise, d.xy * 1.3 + 0.2).r;
    c += vec3(0.42, 0.5, 0.86) * band * smoothstep(0.32, 0.8, dust) * max(uStars - 0.75, 0.0) * 0.55;
  }
  if (uAurora > 0.01 && y > 0.02) {
    // オーロラ：ゆれる幕を3まい。すそは明るい緑で、上へいくほど、むらさきにうすれる
    float a = atan(d.x, -d.z);
    for (int i = 0; i < 3; i++) {
      float n = float(i);
      float t = uTime * (0.05 + 0.015 * n);
      float wave = sin(a * (2.0 + n) + t * 1.7 + n * 2.1) * 0.055 + sin(a * (5.0 + n * 2.0) - t * 2.6 + n) * 0.022;
      float h = y - (0.2 + 0.13 * n + wave);
      float folds = texture2D(uNoise, vec2(a * (0.55 + 0.12 * n) + wave * 1.4 + t * 0.06, 0.13 + n * 0.31)).r;
      float rays = texture2D(uNoise, vec2(a * 4.2 + wave * 5.0 - t * 0.1, 0.57 + n * 0.17 + h * 0.05)).b;
      float veil = smoothstep(-0.02, 0.025, h) * exp(-max(h, 0.0) * (6.5 - n)) * smoothstep(0.3, 0.7, folds) * (0.45 + 0.9 * rays);
      vec3 tint = mix(vec3(0.16, 1.0, 0.56), vec3(0.52, 0.3, 1.0), smoothstep(0.03, 0.3, h));
      c += tint * veil * uAurora * (0.95 - 0.2 * n);
    }
  }
  // 太陽・月
  float disc = smoothstep(uSunSize, mix(uSunSize, 1.0, 0.28), s);
  c = mix(c, uSun * 1.12, disc);
  // 雲
  if (uCloud > 0.01 && d.y > 0.0) {
    vec2 q = d.xz / (d.y + 0.16);
    vec2 drift = vec2(uTime * 0.0035, uTime * 0.0012);
    vec2 k = q * 0.1 + drift;
    float body = texture2D(uNoise, k).r;
    float puff = texture2D(uNoise, q * 0.27 + drift * 1.4).b;
    float tiny = texture2D(uNoise, q * 0.85 + drift * 2.0).b;
    float n = body * 0.78 + puff * 0.17 + tiny * 0.075;
    float up = texture2D(uNoise, k + uSunDir.xz * 0.03).r * 0.78 + texture2D(uNoise, q * 0.27 + uSunDir.xz * 0.05 + drift * 1.4).b * 0.17 + tiny * 0.075;
    float cover = 0.735 - 0.26 * uCloud;
    float a = smoothstep(cover, cover + 0.035, n) * smoothstep(0.02, 0.13, d.y) * smoothstep(1.1, 0.45, d.y);
    float lit = clamp(0.62 + (n - up) * 6.0 - (n - cover) * 1.6, 0.0, 1.0);
    vec3 cc = mix(uShade, uLit, lit);
    cc += uSun * uSunGlow * 0.32 * pow(s, 6.0);
    c = mix(c, cc, a * 0.16);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const GROUND_VERT = /* glsl */ `
varying vec3 vPos;
varying float vDepth;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPos = w.xyz;
  vec4 v = viewMatrix * w;
  vDepth = -v.z;
  gl_Position = projectionMatrix * v;
}`;

const GROUND_FRAG = /* glsl */ `
uniform vec3 uGrassA, uGrassB, uDirt, uOutside, uLight, uFog;
uniform float uFogNear, uFogFar, uLamp, uSnow, uTime, uMatch;
uniform sampler2D uNoise;
varying vec3 vPos;
varying float vDepth;
float aa(float v, float w) { return clamp(0.5 - v / max(w, 1e-4), 0.0, 1.0); }
void main() {
  vec2 p = vPos.xz;
  float r = length(p);
  float ang = atan(p.x, -p.y);
  float px = max(fwidth(p.x), fwidth(p.y)) + 1e-4;
  float n1 = texture2D(uNoise, p * 0.021).r;
  float n2 = texture2D(uNoise, p * 0.33).g;
  float fine = smoothstep(26.0, 4.0, vDepth);

  // 刈りこみの、しまもよう
  float ring = r / 7.5;
  float w = fwidth(ring) + 1e-4;
  float stripe = clamp((abs(fract(ring * 0.5) - 0.5) - 0.25) / w * 0.5 + 0.5, 0.0, 1.0);
  float fan = ang * 9.0;
  float wf = fwidth(fan) + 1e-4;
  float stripe2 = clamp((abs(fract(fan * 0.5) - 0.5) - 0.25) / wf * 0.5 + 0.5, 0.0, 1.0);
  float mixS = mix(stripe, stripe2, 0.45);
  vec3 c = mix(uGrassA, uGrassB, mixS);
  c *= 0.9 + 0.2 * n1 + (n2 - 0.5) * 0.18 * mix(0.25, 1.0, fine);

  float wall = 91.0 + 11.0 * max(cos(ang * 2.0), 0.0);
  float white = 0.0;
  vec3 dirt = uDirt * (0.9 + 0.22 * n2 * mix(0.4, 1.0, fine));
  // 柵ぎわの土・マシンのまわりの土
  c = mix(c, dirt, aa(wall - 5.5 - r, px) );
  vec2 m = p - vec2(0.0, -18.4);
  c = mix(c, dirt, aa(length(m * vec2(1.0, 0.92)) - 3.7 - (n1 - 0.5) * 0.7, px) * (1.0 - uMatch));
  // 打席からマシンまでの、通り道
  c = mix(c, dirt, aa(abs(p.x) - 0.95, px) * step(-18.0, p.y) * step(p.y, -4.0) * (1.0 - uSnow * 0.5) * (1.0 - uMatch));
  if (uMatch > 0.5) {
    // 試合の内野：マウンドから29mまでの土。その中に、四角い芝（塁と塁をむすぶ線の内がわ）
    vec2 d1 = vec2(p.x + p.y, p.x - p.y) * 0.70711; // ファウルラインにそった向き
    float skin = max(length(p - vec2(0.0, -18.44)) - 29.0 - (n1 - 0.5) * 0.5, max(d1.x - 1.6, -d1.y - 1.6));
    vec2 sq = abs(vec2(-d1.x, d1.y) - 13.7);
    float lawn = max(sq.x, sq.y) - 12.2;
    // 塁のまわりは、まるく土
    vec2 corner = vec2(13.7) - sq;
    lawn = max(lawn, 3.4 - length(corner));
    vec3 clay = dirt * (0.95 + 0.1 * texture2D(uNoise, p * 0.11).r);
    c = mix(c, clay, aa(skin, px) * (1.0 - aa(lawn, px)));
    // ホームのまわり
    c = mix(c, clay, aa(length(p - vec2(0.0, 0.2)) - 4.1 - (n1 - 0.5) * 0.3, px));
    // マウンド：まんなかほど明るい、ゆるい山
    float hill = length(p - vec2(0.0, -17.9));
    float slope = clamp((p.y + 17.9) * 0.04, -0.1, 0.1) * smoothstep(2.9, 1.0, hill);
    c = mix(c, clay * (1.03 + 0.1 * smoothstep(2.75, 0.4, hill) - slope), aa(hill - 2.75, px));
  }
  // 柵の外
  c = mix(c, uOutside * (0.88 + 0.24 * n1), aa(wall - r, px));

  // 白い線：ファウルライン・50m・75m
  float field = step(r, wall);
  float foul = abs(abs(p.x) + p.y) * 0.7071 - 0.09;
  white = max(white, aa(foul, px) * step(p.y, -5.0) * field);
  float inside = step(abs(ang), 0.7854);
  white = max(white, aa(abs(r - 50.0) - 0.16, px) * inside * 0.85 * (1.0 - uMatch));
  white = max(white, aa(abs(r - 75.0) - 0.16, px) * inside * 0.85 * (1.0 - uMatch));
  if (uMatch > 0.5) {
    // 白い線は、ホームのすぐ前から。バッターボックスと、キャッチャーのいるところ
    white = max(white, aa(foul, px) * step(p.y, -0.75) * field);
    vec2 b1 = abs(vec2(abs(p.x) - 0.98, p.y - 0.1)) - vec2(0.56, 0.95);
    white = max(white, aa(abs(max(b1.x, b1.y)) - 0.03, px) * 0.92);
    float cx = max(aa(abs(abs(p.x) - 0.62) - 0.025, px) * step(1.05, p.y) * step(p.y, 2.7), aa(abs(p.y - 2.7) - 0.025, px) * step(abs(p.x), 0.645));
    white = max(white, cx * 0.8);
  }
  c = mix(c, vec3(0.94, 0.95, 0.9), white * mix(1.0, 0.45, uSnow));

  // 打席：人工芝のマットと、白いボックス
  vec2 q = abs(p - vec2(0.0, 0.4)) - vec2(1.75, 4.4);
  float mat = aa(max(q.x, q.y), px) * (1.0 - uMatch);
  float turf = texture2D(uNoise, p * 2.6).b * 0.5 + texture2D(uNoise, p * vec2(5.5, 1.4)).g * 0.5;
  vec3 matC = vec3(0.075, 0.27, 0.17) * (0.8 + 0.45 * turf);
  c = mix(c, matC, mat);
  float edge = aa(abs(max(q.x, q.y)) - 0.05, px) * (1.0 - uMatch);
  c = mix(c, vec3(0.93, 0.76, 0.22), edge * 0.9);
  vec2 b = abs(vec2(abs(p.x) - 0.86, p.y - 0.1)) - vec2(0.44, 0.92);
  float bx = aa(abs(max(b.x, b.y)) - 0.028, px);
  c = mix(c, vec3(0.86), bx * mat);

  // 夜は、照明塔のあかりがグラウンドのまんなかにあつまる
  float pool = exp(-pow(max(r - 20.0, 0.0) / 62.0, 2.0)) * field;
  vec3 light = uLight * mix(1.0, 0.6 + 0.85 * pool, uLamp);
  c *= light;
  float f = smoothstep(uFogNear, uFogFar, vDepth);
  c = mix(c, uFog, f);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

type Uniforms = Record<string, THREE.IUniform>;
const rand = (seed: number) => {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** 球が落ちたときの、町の高さ（家は屋根、木はこずえ）。飛んでいく球を、めりこませないためだけに使う */
export type Top = { y: number; kind: "stand" | "roof" | "tree" | "ground" };

/** 町と柵のまわりの、大きいもの：[x, z, 半径, 高さ]（まねきねこ・だるま・たこ・観覧車・照明塔・えんとつ） */
const BIG = [
  [targetOf("neko").pos.x, targetOf("neko").pos.z, 8, 18],
  [targetOf("daruma").pos.x, targetOf("daruma").pos.z, 7.4, 15.5],
  [targetOf("tako").pos.x, targetOf("tako").pos.z, 7.4, 16],
  ...[-14, -7, 0, 7, 14].map((d) => [targetOf("wheel").pos.x + d, targetOf("wheel").pos.z, 5, 18.5 + Math.sqrt(17.5 * 17.5 - d * d)] as const),
  [-66, -90, 5, 37], [66, -90, 5, 37], [-52, -46, 5, 34], [52, -46, 5, 34],
  [-27, -133, 3, 28],
] as const;

/** 当たった的の、ゆれ・光りかた */
type Hit = { at: number; power: number };

export class World {
  readonly scene = new THREE.Scene();
  readonly glow = glowTexture();
  readonly noise = noiseTexture();
  readonly shadow = shadowTexture();
  readonly board: ScoreBoard;
  /** 打席の枠（カメラが前へ出たら、かくす） */
  readonly cage = new THREE.Group();
  readonly arm = new THREE.Group();
  readonly machine = new THREE.Group();
  /** 試合（ピッチャー）のときだけ出す、塁とプレート */
  readonly diamond = new THREE.Group();
  /** 店の打席だけのもの（外野の中にある的・マシンの影・芝の数字）。試合のときは、守る人のじゃまになるのでしまう */
  private shop = new THREE.Group();
  /** 左右の高いネット（リプレイで、外から見るときはかくす） */
  readonly nets = new THREE.Group();
  readonly crowd: Crowd;

  private sky: Uniforms;
  private ground: Uniforms;
  private hemi = new THREE.HemisphereLight();
  private key = new THREE.DirectionalLight();
  private fog = new THREE.Fog("#ffffff", 80, 500);
  private lit = new THREE.MeshLambertMaterial({ vertexColors: true });
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private treeMat = new THREE.MeshLambertMaterial({ vertexColors: false });
  private treeTip = { value: new THREE.Color() };
  private snowRoof: THREE.MeshLambertMaterial;
  private mountain: Uniforms;
  private cloud: Uniforms = { uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uAmount: { value: 1 } };
  private clouds: THREE.Mesh[] = [];
  private lampSprites: THREE.Sprite[] = [];
  private beams: THREE.MeshBasicMaterial;
  private lanternMat: THREE.MeshBasicMaterial;
  private lanternGlow: THREE.PointsMaterial;
  private balloons: { id: TargetId; group: THREE.Group; banner: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>; line: THREE.Line; popped: number }[] = [];
  private bell = new THREE.Group();
  private drum = new THREE.Group();
  private neko = new THREE.Group();
  private nekoArm = new THREE.Group();
  private daruma = new THREE.Group();
  /** 当てると入る、だるまの目 */
  private darumaEye!: THREE.Mesh;
  private tako = new THREE.Group();
  private wheel = new THREE.Group();
  private cabins: THREE.Group[] = [];
  private wheelLights: THREE.Points;
  private homerDisc = new THREE.Group();
  private bulbs: THREE.InstancedMesh;
  private train = new THREE.Group();
  private smoke: THREE.Sprite[] = [];
  private signalMat: THREE.MeshBasicMaterial;
  private plate: Plate;
  private lanternRow: THREE.InstancedMesh;
  private cageLantern: THREE.MeshBasicMaterial;
  private hits = new Map<TargetId, Hit>();
  private party = 0;
  private color = new THREE.Color();
  private dummy = new THREE.Object3D();
  private wheelSpin = 0;
  private houses: { x: number; z: number; cos: number; sin: number; w: number; d: number; h: number; gable: number }[] = [];
  private trees: [number, number, number][] = [];

  constructor(private font: string) {
    const { scene } = this;
    scene.fog = this.fog;
    scene.add(this.hemi, this.key, this.key.target);
    this.board = new ScoreBoard(font);

    const u = (v: unknown): THREE.IUniform => ({ value: v });
    this.sky = { uTop: u(new THREE.Color()), uMid: u(new THREE.Color()), uLow: u(new THREE.Color()), uSun: u(new THREE.Color()), uLit: u(new THREE.Color()), uShade: u(new THREE.Color()), uSunDir: u(new THREE.Vector3()), uSunSize: u(1), uSunGlow: u(0), uCloud: u(0), uStars: u(0), uAurora: u(0), uTime: u(0), uNoise: u(this.noise) };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 40, 24), new THREE.ShaderMaterial({ uniforms: this.sky, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true }));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    scene.add(sky);

    this.ground = { uGrassA: u(new THREE.Color()), uGrassB: u(new THREE.Color()), uDirt: u(new THREE.Color()), uOutside: u(new THREE.Color()), uLight: u(new THREE.Color()), uFog: u(new THREE.Color()), uFogNear: u(80), uFogFar: u(500), uLamp: u(0), uSnow: u(0), uTime: u(0), uMatch: u(0), uNoise: u(this.noise) };
    const ground = new THREE.Mesh(new THREE.CircleGeometry(FAR * 0.6, 64), new THREE.ShaderMaterial({ uniforms: this.ground, vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG }));
    ground.rotation.x = -Math.PI / 2;
    ground.frustumCulled = false;
    scene.add(ground);

    this.snowRoof = new THREE.MeshLambertMaterial({ color: "#ffffff", transparent: true, opacity: 0 });
    this.mountain = { uBody: u(new THREE.Color()), uTop: u(new THREE.Color()), uFog: u(new THREE.Color()) };
    this.addClouds();
    this.addMountains();
    this.addFence();
    this.addNets();
    this.crowd = new Crowd(this.lit);
    scene.add(this.crowd.group);
    this.addTown();
    this.addTrees();
    this.addNumbers();

    this.beams = new THREE.MeshBasicMaterial({ color: "#fff3cf", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, map: canvasTexture(8, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "rgba(255,255,255,.95)");
      g.addColorStop(0.35, "rgba(255,255,255,.28)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }) });
    this.addLightTowers();
    this.bulbs = this.addScoreBoard();
    this.lanternMat = new THREE.MeshBasicMaterial({ map: lanternTexture("祭", font) });
    this.lanternGlow = new THREE.PointsMaterial({ map: this.glow, color: "#ff9a4a", size: 5.4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    this.lanternRow = this.addLanterns();
    this.addTaiko();
    this.addBell();
    this.addNeko();
    this.addDaruma();
    this.addTako();
    this.wheelLights = this.addWheel();
    this.addBalloons();
    this.addTrain();
    this.addSmoke();
    this.signalMat = new THREE.MeshBasicMaterial({ color: "#ff4b3a" });
    this.plate = new Plate(font);
    this.addMachine();
    this.addDiamond();
    this.cageLantern = new THREE.MeshBasicMaterial({ map: lanternTexture("打", font) });
    this.addCage();
  }

  /* ---------- 遠くの景色 ---------- */

  private addClouds(): void {
    const maps = [1, 2, 3, 5].map(cloudTexture);
    // [向き（度）, 高さ, 遠さ, 大きさ, 絵]
    const list = [[-4, 330, 1150, 520, 0], [31, 240, 1150, 430, 1], [-34, 205, 1150, 380, 2], [14, 150, 1150, 260, 3], [58, 330, 1100, 480, 2], [-62, 340, 1100, 520, 1], [-19, 440, 1100, 330, 3], [43, 500, 1050, 380, 0], [90, 220, 1050, 420, 0], [-95, 240, 1050, 440, 3], [135, 280, 1050, 460, 1], [-140, 260, 1050, 460, 2], [180, 300, 1050, 500, 0], [-14, 96, 840, 190, 1]] as const;
    list.forEach(([deg, y, far, size, map], i) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size / 2),
        new THREE.ShaderMaterial({
          uniforms: { ...this.cloud, uMap: { value: maps[map] } },
          vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
          fragmentShader: "uniform sampler2D uMap; uniform vec3 uLit, uShade; uniform float uAmount; varying vec2 vUv; void main() { vec4 t = texture2D(uMap, vUv); float a = t.a; gl_FragColor = vec4(mix(uShade, uLit, smoothstep(0.12, 0.92, t.r / max(a, 0.01))), smoothstep(0.02, 0.5, a) * uAmount); \n#include <colorspace_fragment>\n }",
          transparent: true,
          depthWrite: false,
        }),
      );
      m.userData = { a: (deg * Math.PI) / 180, y, far, speed: 0.0007 + (i % 3) * 0.0003 };
      m.renderOrder = -9 + (far < 900 ? 2 : 0);
      this.clouds.push(m);
      this.scene.add(m);
    });
  }

  private addMountains(): void {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.mountain,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform vec3 uBody, uTop, uFog; varying vec2 vUv;
        void main() {
          float zig = 0.035 * sin(vUv.x * 60.0) + 0.02 * sin(vUv.x * 141.0 + 1.0);
          vec3 c = mix(uBody, uTop, smoothstep(0.66, 0.69, vUv.y + zig));
          c = mix(uFog, c, smoothstep(-0.12, 0.55, vUv.y));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
    });
    // 富士山のような、すそのの長い山
    const outline = (w: number, h: number, flat: number, power: number) => {
      const n = 40;
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= n; i += 1) {
        const t = (i / n) * 2 - 1;
        const y = Math.min(1, Math.pow(Math.max(0, 1 - (Math.abs(t) - flat) / (1 - flat)), power));
        pos.push((t * w) / 2, -12, 0, (t * w) / 2, y * h, 0);
        uv.push(i / n, 0, i / n, y);
        if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      return g;
    };
    const fuji = new THREE.Mesh(outline(900, 205, 0.035, 1.75), mat);
    fuji.position.set(-150, 0, -900);
    this.scene.add(fuji);
    // 手前の低い山なみ（雪はかぶらない高さ）
    const low = outline(620, 62, 0.3, 0.9);
    const uv = low.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, uv.getY(i) * 0.42);
    for (const [x, z, s] of [[330, -760, 1], [-520, -700, 0.9], [90, -800, 0.8]] as const) {
      const m = new THREE.Mesh(low, mat);
      m.position.set(x, 0, z);
      m.scale.set(s, s, 1);
      this.scene.add(m);
    }
  }

  private addFence(): void {
    const n = 72;
    const span = 1.12;
    const pos: number[] = [];
    const uv: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    let along = 0;
    let px = 0;
    let pz = 0;
    for (let i = 0; i <= n; i += 1) {
      const a = -span + (i / n) * span * 2;
      const r = fenceAt(a);
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      if (i) along += Math.hypot(x - px, z - pz);
      px = x;
      pz = z;
      pos.push(x, 0, z, x, FENCE_HEIGHT, z);
      nor.push(-Math.sin(a), 0, Math.cos(a), -Math.sin(a), 0, Math.cos(a));
      uv.push(along / 118, 0, along / 118, 1);
      if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: fenceTexture(this.font), side: THREE.DoubleSide })));
  }

  /** 左右の、高いネット */
  private addNets(): void {
    const b = new Builder();
    const tex = netTexture();
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, color: "#e9f4ee" });
    for (const s of [-1, 1]) {
      const from = new THREE.Vector3(s * 4.4, 0, -2.5);
      const to = new THREE.Vector3(s * 78, 0, -62);
      const h = 15;
      const len = from.distanceTo(to);
      const g = new THREE.PlaneGeometry(len, h);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * len * 1.1, uv.getY(i) * h * 1.1);
      const net = new THREE.Mesh(g, mat);
      net.position.copy(from).lerp(to, 0.5).setY(h / 2);
      net.rotation.y = -Math.atan2(to.z - from.z, to.x - from.x);
      this.nets.add(net);
      for (let i = 0; i <= 8; i += 1) {
        const p = from.clone().lerp(to, i / 8);
        b.cyl(0.13, 0.17, h, "#3d6d5b", { x: p.x, y: h / 2, z: p.z }, 8);
      }
      b.bar([from.x, h, from.z], [to.x, h, to.z], 0.06, "#3d6d5b");
    }
    this.nets.add(new THREE.Mesh(b.build(), this.lit));
    this.scene.add(this.nets);
  }

  /* ---------- 町 ---------- */

  private addTown(): void {
    const solid = new Builder();
    const lights = new Builder();
    const snow = new Builder();
    const walls = ["#f2e2c6", "#e9cfae", "#dfe5dc", "#f0d3bb", "#cfdbe0", "#f5ead6", "#e6c6b0"];
    const roofs = ["#4b5b78", "#7a4a3c", "#5a6a58", "#8a5a44", "#3f4a5f", "#a0604a"];
    const windows = ["#ffdc8a", "#ffc766", "#ffe9b5", "#ffd27a"];
    const neko = targetOf("neko").pos;
    const wheel = targetOf("wheel").pos;
    const sides = [targetOf("daruma").pos, targetOf("tako").pos];
    /** まねきねこ・観覧車・だるま・たこ・スコアボードの前は、あけておく */
    const blocked = (x: number, z: number) => {
      const a = Math.atan2(x, -z);
      const r = Math.hypot(x, z);
      if (Math.abs(x) < 21 && r < 140) return true;
      if (Math.hypot(x - neko.x, z - neko.z) < 16) return true;
      if (Math.hypot(x - wheel.x, z - wheel.z) < 26) return true;
      if (sides.some((p) => Math.hypot(x - p.x, z - p.z) < 16)) return true;
      return Math.abs(a) > 1.5;
    };
    let seed = 1;
    for (let row = 0; row < 4; row += 1) {
      const n = 26 + row * 5;
      for (let i = 0; i < n; i += 1) {
        seed += 1;
        const a = -1.35 + (i / (n - 1)) * 2.7 + (rand(seed) - 0.5) * 0.06;
        const r = 121 + row * 16 + rand(seed + 9) * 8;
        const x = Math.sin(a) * r;
        const z = -Math.cos(a) * r;
        if (blocked(x, z)) continue;
        const w = 7 + rand(seed + 1) * 5;
        const d = 6.5 + rand(seed + 2) * 4;
        const tall = rand(seed + 3) > 0.74;
        const h = tall ? 9 + rand(seed + 4) * 9 : 4.6 + rand(seed + 4) * 3.4;
        const ry = -a + (rand(seed + 5) - 0.5) * 0.5;
        const wall = walls[Math.floor(rand(seed + 6) * walls.length)]!;
        const roof = roofs[Math.floor(rand(seed + 7) * roofs.length)]!;
        solid.at(x, 0, z, ry);
        lights.at(x, 0, z, ry);
        snow.at(x, 0, z, ry);
        this.houses.push({ x, z, cos: Math.cos(ry), sin: Math.sin(ry), w: w / 2 + 0.6, d: d / 2 + 0.7, h, gable: tall ? 0 : 2.7 });
        solid.box(w, h, d, wall, { y: h / 2 });
        if (tall) {
          solid.box(w + 0.5, 0.6, d + 0.5, roof, { y: h + 0.2 });
          snow.box(w + 0.3, 0.35, d + 0.3, "#ffffff", { y: h + 0.62 });
        } else {
          solid.roof(w + 1.6, 2.7, d + 1.8, roof, { y: h - 0.1 });
          snow.roof(w + 1.7, 2.6, d + 1.5, "#ffffff", { y: h + 0.22 });
        }
        const floors = Math.max(1, Math.floor(h / 3));
        const cols = tall ? 4 : 2;
        for (let f = 0; f < floors; f += 1) for (let k = 0; k < cols; k += 1) {
          const lit = rand(seed * 3.1 + f * 7 + k * 13);
          if (lit < 0.28) continue;
          const ww = tall ? 1.1 : 1.8;
          lights.box(ww, 1.35, 0.12, windows[Math.floor(lit * 97) % windows.length]!, { x: ((k + 0.5) / cols - 0.5) * (w - 1), y: 1.9 + f * 3, z: d / 2 + 0.04 });
        }
      }
    }
    // 遠くのビル
    for (let i = 0; i < 46; i += 1) {
      const a = -1.3 + (i / 45) * 2.6;
      const r = 330 + rand(i + 700) * 130;
      const h = 18 + rand(i + 800) ** 2 * 62;
      const w = 14 + rand(i + 900) * 16;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      if (Math.abs(a + 0.17) < 0.16) continue;
      solid.at(x, 0, z, -a);
      lights.at(x, 0, z, -a);
      solid.box(w, h, w, ["#8b93ad", "#a3a9bd"], { y: h / 2 });
      for (let f = 0; f < h / 5 - 1; f += 1) for (let k = 0; k < 4; k += 1) if (rand(i * 31 + f * 7 + k * 3) > 0.45) lights.box(1.9, 1.7, 0.2, windows[(f + k) % 4]!, { x: ((k + 0.5) / 4 - 0.5) * w * 0.86, y: 4 + f * 5, z: w / 2 + 0.1 });
    }
    // 銭湯のえんとつ
    solid.at(-27, 0, -133);
    solid.cyl(1.25, 1.75, 27, ["#e9e4da", "#d9d2c4"], { y: 13.5 }, 18);
    solid.cyl(1.32, 1.4, 2.2, "#c5483b", { y: 25 }, 18);
    solid.cyl(1.52, 1.56, 1.4, "#c5483b", { y: 9 }, 18);
    // 高架の線路
    solid.at(0, 0, 0);
    for (let i = -8; i <= 8; i += 1) solid.box(2, 8.4, 2.4, "#b3aea6", { x: i * 30 + 6, y: 4.2, z: -206 });
    solid.box(560, 1.3, 6, "#bdb8ae", { y: 8.9, z: -206 });
    solid.box(560, 0.9, 0.4, "#9fa6a0", { y: 9.9, z: -203.2 });
    // 電柱と電線
    for (let i = 0; i < 12; i += 1) {
      const a = -1.15 + i * 0.21;
      const r = 113;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      if (Math.abs(x) < 17) continue;
      solid.at(x, 0, z, -a);
      solid.cyl(0.13, 0.2, 10.5, "#8d7a66", { y: 5.25 }, 7);
      solid.box(2.4, 0.14, 0.14, "#6d6156", { y: 9.4 });
      solid.box(1.8, 0.14, 0.14, "#6d6156", { y: 8.5 });
    }
    this.scene.add(new THREE.Mesh(solid.build(), this.lit), new THREE.Mesh(lights.build(), this.glowMat), new THREE.Mesh(snow.build(), this.snowRoof));

    const yu = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 8.6), new THREE.MeshLambertMaterial({ map: bannerTexture("さくら湯", "#f6f0e2", "#b63a2f", this.font), transparent: true }));
    yu.position.set(-27, 17.5, -131.3);
    this.scene.add(yu);
  }

  private addTrees(): void {
    // もくもくした木を1本つくって、たくさん置く
    const parts = new Builder();
    for (const [x, y, z, r] of [[0, 4.2, 0, 2.5], [1.7, 3.5, 0.5, 1.8], [-1.6, 3.6, -0.3, 1.9], [0.3, 5.9, 0.1, 1.7], [-0.5, 3.3, 1.4, 1.6]] as const) parts.add(new THREE.IcosahedronGeometry(r, 2), "#ffffff", { x, y, z });
    const leaf = parts.build();
    const trunkB = new Builder();
    trunkB.cyl(0.28, 0.42, 3, "#7d5a3e", { y: 1.5 }, 7);
    const trunk = trunkB.build();
    const spots: [number, number, number][] = [];
    const neko = targetOf("neko").pos;
    const wheel = targetOf("wheel").pos;
    const sides = [targetOf("daruma").pos, targetOf("tako").pos];
    for (let i = 0; i < 92; i += 1) {
      const a = -1.32 + (i / 91) * 2.64 + (rand(i + 40) - 0.5) * 0.02;
      const r = fenceAt(a) + standDepth(a) + 4.2 + rand(i + 60) * 7;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      if (Math.abs(x) < 17 || Math.hypot(x - neko.x, z - neko.z) < 10 || Math.hypot(x - wheel.x, z - wheel.z) < 13 || sides.some((p) => Math.hypot(x - p.x, z - p.z) < 10.5)) continue;
      spots.push([x, z, 0.72 + rand(i + 20) * 0.55]);
    }
    this.trees = spots;
    this.treeMat.onBeforeCompile = (s) => {
      s.uniforms.uTip = this.treeTip;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vHigh;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvHigh = smoothstep(2.0, 7.4, position.y) * 0.72 + max(normal.y, 0.0) * 0.36;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vHigh;\nuniform vec3 uTip;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uTip, clamp(vHigh, 0.0, 1.0));");
    };
    const leaves = new THREE.InstancedMesh(leaf, this.treeMat, spots.length);
    const trunks = new THREE.InstancedMesh(trunk, this.lit, spots.length);
    spots.forEach(([x, z, s], i) => {
      this.dummy.position.set(x, 0, z);
      this.dummy.rotation.set(0, rand(i) * 6, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      leaves.setMatrixAt(i, this.dummy.matrix);
      trunks.setMatrixAt(i, this.dummy.matrix);
    });
    this.scene.add(leaves, trunks);
  }

  /** 地面に書いた、50・75 の数字 */
  private addNumbers(): void {
    for (const [text, r] of [["50", 50], ["75", 75]] as const) for (const a of [-0.52, 0, 0.52]) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(7.4, 9.5),
        new THREE.MeshBasicMaterial({ map: canvasTexture(256, 256, (c, w) => {
          c.fillStyle = "#ffffff";
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.font = `900 170px ${this.font}`;
          c.fillText(text, w / 2, w / 2 + 6);
        }), transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      );
      m.rotation.set(-Math.PI / 2, 0, -a);
      m.position.set(Math.sin(a) * (r - 6), 0.03, -Math.cos(a) * (r - 6));
      this.shop.add(m);
    }
    this.scene.add(this.shop);
  }

  /** 塁・ピッチャープレート */
  private addDiamond(): void {
    const b = new Builder();
    for (const p of BASES.slice(1, 4)) b.round(0.62, 0.13, 0.62, 0.045, ["#e8e4d8", "#ffffff"], { x: p.x, y: 0.055, z: p.z, ry: Math.PI / 4 });
    b.box(0.61, 0.05, 0.15, "#fffdf6", { y: 0.03, z: -18.44 });
    this.diamond.add(new THREE.Mesh(b.build(), this.lit));
    this.diamond.visible = false;
    this.scene.add(this.diamond);
  }

  /** 店の打席と、試合の球場を切りかえる */
  setMatch(on: boolean): void {
    this.ground.uMatch!.value = on ? 1 : 0;
    this.diamond.visible = on;
    this.shop.visible = this.machine.visible = !on;
    if (on) this.cage.visible = false;
    this.crowd.behind.visible = on;
  }

  private addLightTowers(): void {
    const b = new Builder();
    const heads = new Builder();
    const spots: [number, number, number][] = [[-52, 30, -46], [52, 30, -46], [-66, 33, -90], [66, 33, -90]];
    for (const [x, h, z] of spots) {
      const face = Math.atan2(-x, -20 - z);
      b.at(x, 0, z, face);
      for (const s of [-0.8, 0.8]) b.bar([s, 0, 0], [s * 0.6, h, 0], 0.16, "#c9d0d3", 7);
      for (let i = 1; i < 9; i += 1) b.bar([-0.78, (h * i) / 9, 0], [0.78, (h * (i + 0.8)) / 9, 0], 0.07, "#b3bcc0", 5);
      b.box(7, 4, 0.5, "#8d979c", { y: h + 1 });
      heads.at(x, 0, z, face);
      for (let i = 0; i < 4; i += 1) for (let k = 0; k < 2; k += 1) heads.cyl(0.66, 0.66, 0.3, "#fffbe8", { x: (i - 1.5) * 1.62, y: h + 0.1 + k * 1.8, z: 0.36, rx: Math.PI / 2 }, 14);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: "#fff2cc", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.position.set(x, h + 1, z).add(new THREE.Vector3(Math.sin(face), 0, Math.cos(face)).multiplyScalar(1.4));
      s.scale.set(26, 21, 1);
      this.lampSprites.push(s);
      this.scene.add(s);
      // 光のすじ
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 14, 56, 20, 1, true), this.beams);
      const from = new THREE.Vector3(x, h + 1, z);
      const to = new THREE.Vector3(x * 0.2, 0, -34 + z * 0.12);
      beam.position.copy(from).lerp(to, 0.42);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
      beam.renderOrder = 6;
      this.scene.add(beam);
    }
    this.scene.add(new THREE.Mesh(b.build(), this.lit), new THREE.Mesh(heads.build(), this.glowMat));
  }

  private addScoreBoard(): THREE.InstancedMesh {
    const s = targetOf("screen");
    const d = targetOf("board");
    const b = new Builder();
    const { x, y, z } = s.pos;
    for (const k of [-9, 9]) b.box(1.4, y - s.h!, 1.4, "#4b5a63", { x: x + k, y: (y - s.h!) / 2, z: z - 1.4 });
    b.round(s.r * 2 + 1.6, s.h! * 2 + 1.4, 1.6, 0.4, ["#2c5a4a", "#3b7560"], { x, y, z: z - 0.95 });
    b.roof(s.r * 2 + 4, 1.9, 4, "#8a3a30", { x, y: y + s.h! + 0.7, z: z - 0.9 });
    b.cyl(d.r + 0.35, d.r + 0.35, 1, "#8a2a22", { x: d.pos.x, y: d.pos.y, z: d.pos.z - 0.62, rx: Math.PI / 2 }, 40);
    this.scene.add(new THREE.Mesh(b.build(), this.lit));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(s.r * 2, s.h! * 2), new THREE.MeshBasicMaterial({ map: this.board.texture, fog: false }));
    screen.position.set(x, y, z - 0.1);
    this.scene.add(screen);

    const disc = new THREE.Mesh(new THREE.CircleGeometry(d.r - 0.3, 48), new THREE.MeshBasicMaterial({ map: homerBoardTexture(this.font), fog: false }));
    this.homerDisc.position.set(d.pos.x, d.pos.y, d.pos.z);
    this.homerDisc.add(disc);
    this.scene.add(this.homerDisc);
    const n = 28;
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 10, 8), new THREE.MeshBasicMaterial({ fog: false }), n);
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      this.dummy.position.set(Math.cos(a) * d.r, Math.sin(a) * d.r, 0.2);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      bulbs.setMatrixAt(i, this.dummy.matrix);
      bulbs.setColorAt(i, this.color.set("#fff2b0"));
    }
    this.homerDisc.add(bulbs);
    return bulbs;
  }

  /** 客席のうしろに、ずらりと並ぶちょうちん */
  private addLanterns(): THREE.InstancedMesh {
    const geo = new THREE.CylinderGeometry(0.62, 0.62, 1.5, 14, 1, true);
    const at: THREE.Vector3[] = [];
    for (let i = 0; i < 58; i += 1) {
      const a = -1.02 + (i / 57) * 2.04;
      const r = fenceAt(a) + standDepth(a) + 0.1;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      if (Math.abs(x) < 15 || (["daruma", "tako"] as const).some((id) => Math.hypot(x - targetOf(id).pos.x, z - targetOf(id).pos.z) < 9)) continue;
      at.push(new THREE.Vector3(x, FENCE_HEIGHT + 0.45 + standDepth(a) * 0.66 + Math.abs(Math.sin(i * 0.55)) * 0.7, z));
    }
    const mesh = new THREE.InstancedMesh(geo, this.lanternMat, at.length);
    at.forEach((p, i) => {
      this.dummy.position.copy(p);
      this.dummy.rotation.set(0, Math.atan2(-p.x, -p.z) - Math.PI / 2, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    });
    const glow = new THREE.Points(new THREE.BufferGeometry().setFromPoints(at), this.lanternGlow);
    this.scene.add(mesh, glow);
    return mesh;
  }

  /* ---------- 的 ---------- */

  private addTaiko(): void {
    const t = targetOf("taiko");
    const face = Math.atan2(-t.pos.x, -t.pos.z);
    const b = new Builder();
    b.at(t.pos.x, 0, t.pos.z, face);
    const deck = t.pos.y - t.r - 0.5;
    for (const x of [-4.4, 4.4]) for (const z of [-4.2, 0.6]) {
      b.bar([x * 1.12, 0, z], [x, deck, z], 0.24, "#a8573a", 8);
      b.bar([x, deck, z], [x * 0.98, t.pos.y + t.r + 2.2, z], 0.2, "#a8573a", 8);
    }
    b.box(10.6, 0.5, 7, "#c97a4b", { y: deck, z: -1.8 });
    b.box(10.8, 0.9, 0.2, "#fdf6e6", { y: deck - 0.1, z: 1.75 });
    for (let i = 0; i < 6; i += 1) b.box(0.9, 0.9, 0.24, "#cf3d30", { x: -4.5 + i * 1.8, y: deck - 0.1, z: 1.78 });
    b.roof(13, 3, 9, ["#33506f", "#46688c"], { y: t.pos.y + t.r + 2.1, z: -1.8 });
    b.box(5.4, 1.1, 3, "#8a4a32", { y: deck + 0.6, z: -2.4 });
    this.shop.add(new THREE.Mesh(b.build(), this.lit));
    // 太鼓そのもの（当たるとゆれる）
    const body = new Builder();
    const r = t.r;
    const barrel = new THREE.LatheGeometry([[r * 0.94, 0], [r * 1.02, 0.7], [r * 1.06, 2.3], [r * 1.02, 3.9], [r * 0.94, 4.6]].map(([a, h]) => new THREE.Vector2(a, h)), 36);
    body.add(barrel, "#b0402c", { rx: -Math.PI / 2 });
    const skin = new THREE.Mesh(new THREE.CircleGeometry(r * 0.96, 40), new THREE.MeshLambertMaterial({ map: drumTexture() }));
    skin.position.z = 0.02;
    this.drum.add(new THREE.Mesh(body.build(), this.lit), skin);
    this.drum.position.set(t.pos.x, t.pos.y, t.pos.z);
    this.drum.rotation.y = face;
    this.shop.add(this.drum);
  }

  private addBell(): void {
    const t = targetOf("bell");
    const face = Math.atan2(-t.pos.x, -t.pos.z);
    const b = new Builder();
    b.at(t.pos.x, 0, t.pos.z, face);
    b.box(10.4, 2.6, 10.4, ["#a9a395", "#c4beb0"], { y: 1.3 });
    b.box(9, 0.5, 9, "#d2ccbf", { y: 2.8 });
    for (const x of [-3.9, 3.9]) for (const z of [-3.9, 3.9]) b.bar([x * 1.04, 2.9, z * 1.04], [x * 0.92, 14, z * 0.92], 0.3, "#8a4a34", 9);
    b.box(8.8, 0.45, 0.45, "#8a4a34", { y: 12.8, z: 3.6 });
    b.box(8.8, 0.45, 0.45, "#8a4a34", { y: 12.8, z: -3.6 });
    b.box(0.45, 0.45, 8.8, "#8a4a34", { y: 12.8, x: 3.6 });
    b.box(0.45, 0.45, 8.8, "#8a4a34", { y: 12.8, x: -3.6 });
    b.add(new THREE.ConeGeometry(9.4, 3.8, 4, 1), ["#43586c", "#5d7890"], { y: 15.8, ry: Math.PI / 4 });
    b.ball(0.6, "#d8b24a", { y: 18 }, 10);
    this.shop.add(new THREE.Mesh(b.build(), this.lit));
    const g = new Builder();
    const r = t.r;
    const profile = [[r * 0.8, -r * 1.15], [r * 0.86, -r * 1.05], [r * 0.79, -r * 0.8], [r * 0.7, 0], [r * 0.62, r * 0.6], [r * 0.4, r * 0.92], [0.02, r * 1.02]].map(([a, h]) => new THREE.Vector2(a, h));
    g.add(new THREE.LatheGeometry(profile, 30), ["#4d7a6c", "#79a894"], { y: -r * 0.95 });
    for (const h of [-0.7, -0.3, 0.3]) g.add(new THREE.TorusGeometry(r * (0.76 - (h + 0.7) * 0.13), 0.07, 6, 30), "#3a5f54", { y: r * h - r * 0.95, rx: Math.PI / 2 });
    g.cyl(0.13, 0.13, r * 0.8, "#6b6254", { y: r * 0.35 }, 6);
    this.bell.add(new THREE.Mesh(g.build(), this.lit));
    this.bell.position.set(t.pos.x, t.pos.y + r * 0.95, t.pos.z);
    this.bell.rotation.y = face;
    this.shop.add(this.bell);
  }

  private addNeko(): void {
    const t = targetOf("neko");
    const g = new Builder();
    const cream = "#fffaf0";
    // 台座
    g.cyl(6.2, 6.8, 2.2, ["#a03a30", "#c5483b"], { y: -8 }, 30);
    g.cyl(6.35, 6.35, 0.5, "#e8c04f", { y: -6.9 }, 30);
    g.ball(5.2, cream, { y: -2.6, sy: 0.98 }, 30);
    g.ball(4.5, cream, { y: 3.9, sx: 1.1, sy: 0.94, sz: 0.95 }, 30);
    for (const s of [-1, 1]) {
      g.add(new THREE.ConeGeometry(1.5, 2.8, 18), cream, { x: s * 3, y: 7.7, rz: -s * 0.34 });
      g.add(new THREE.ConeGeometry(0.85, 1.7, 14), "#ff9d9d", { x: s * 3, y: 7.65, z: 0.72, rz: -s * 0.34 });
      g.ball(1.75, cream, { x: s * 2.3, y: -6.1, z: 3.5, sy: 0.72 }, 18);
      // にっこりした目
      g.add(new THREE.TorusGeometry(0.72, 0.16, 8, 16, Math.PI), "#3a2a26", { x: s * 1.75, y: 4.1, z: 4.02, rx: -0.05 });
      g.ball(0.62, "#ffb3ad", { x: s * 2.9, y: 2.9, z: 3.32, sy: 0.6, sz: 0.3 }, 12);
      for (const k of [-0.28, 0.12]) g.bar([s * 3, 3.2 + k, 3.4], [s * 5.4, 3.5 + k * 3, 2.6], 0.05, "#a89a88", 5);
    }
    g.ball(0.34, "#e8706e", { y: 3.25, z: 4.38, sy: 0.7 }, 10);
    for (const s of [-1, 1]) g.add(new THREE.TorusGeometry(0.42, 0.09, 6, 12, Math.PI), "#3a2a26", { x: s * 0.42, y: 2.85, z: 4.3, rz: Math.PI });
    g.add(new THREE.TorusGeometry(3.75, 0.5, 10, 34), "#d13a30", { y: 0.5, rx: Math.PI / 2 });
    g.ball(0.98, "#f2c84b", { y: -0.3, z: 3.98 }, 16);
    // 小判
    g.cyl(1.6, 1.6, 0.4, "#f4cf57", { x: -0.6, y: -3.3, z: 4.9, rx: Math.PI / 2 - 0.12, sx: 1, sz: 1.5 }, 26);
    g.ball(1.5, cream, { x: -2.5, y: -3, z: 4, sx: 1.1, sy: 0.9 }, 16);
    this.neko.add(new THREE.Mesh(g.build(), this.lit));
    const text = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3.7), new THREE.MeshLambertMaterial({ transparent: true, map: canvasTexture(128, 256, (c, w, h) => {
      c.fillStyle = "#7a4a12";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `900 100px ${this.font}`;
      c.fillText("大", w / 2, h * 0.28);
      c.fillText("福", w / 2, h * 0.7);
    }) }));
    text.position.set(-0.6, -3.3, 5.14);
    text.rotation.x = -0.12;
    this.neko.add(text);
    // まねく手
    const arm = new Builder();
    arm.add(new THREE.CapsuleGeometry(1.25, 3.4, 8, 18), cream, { y: 2.2 });
    arm.ball(1.5, cream, { y: 4.3, z: 0.25 }, 18);
    arm.ball(0.5, "#ffb3ad", { y: 4.4, z: 1.55, sz: 0.4 }, 10);
    this.nekoArm.add(new THREE.Mesh(arm.build(), this.lit));
    this.nekoArm.position.set(4.5, 0.4, 0.8);
    this.neko.add(this.nekoArm);
    this.neko.position.set(t.pos.x, t.pos.y, t.pos.z);
    this.neko.rotation.y = Math.atan2(-t.pos.x, -t.pos.z);
    this.scene.add(this.neko);
  }

  /** 左はしの大だるま。右の目は、当てると入る */
  private addDaruma(): void {
    const t = targetOf("daruma");
    const g = new Builder();
    const red = "#d8392e";
    const gold = "#f0c24a";
    // 起き上がりこぼしのように、下を中心にゆれる（原点は、いちばん下）
    const c = t.pos.y - 1;
    g.ball(6.5, [ "#b92a22", red ], { y: c, sy: 1, sz: 0.94 }, 36);
    g.ball(5, red, { y: c + 2.6, sy: 0.86, sz: 0.98 }, 30);
    // 顔
    g.ball(4.3, "#fff4e2", { y: c + 2, z: 2.75, sy: 0.74, sz: 0.86 }, 30);
    for (const s of [-1, 1]) {
      g.ball(1.25, "#ffffff", { x: s * 1.62, y: c + 2.35, z: 5.75, sz: 0.5 }, 18);
      g.add(new THREE.TorusGeometry(1.25, 0.16, 8, 24), "#2c211f", { x: s * 1.62, y: c + 2.35, z: 5.98 });
      // つるのまゆげと、かめのひげ
      g.add(new THREE.TorusGeometry(1.7, 0.36, 8, 18, Math.PI * 0.8), "#2c211f", { x: s * 1.75, y: c + 3.05, z: 5.55, rx: -0.25, rz: Math.PI * 0.1 });
      g.add(new THREE.TorusGeometry(1.15, 0.27, 8, 16, Math.PI * 0.85), "#2c211f", { x: s * 1.35, y: c + 1.05, z: 6.1, rx: 0.16, rz: Math.PI * 1.06 });
      // からだの金のもよう
      for (const [r, dy] of [[1.5, -1.7], [0.9, -1.7]] as const) g.add(new THREE.TorusGeometry(r, 0.14, 6, 22, Math.PI * 1.35), gold, { x: s * 3.7, y: c + dy, z: 4.95 - (1.5 - r) * -0.1, ry: s * 0.68, rz: s > 0 ? -0.5 : Math.PI * 0.8 });
    }
    g.ball(0.5, "#f1c9ae", { y: c + 1.75, z: 6.4, sy: 0.8 }, 12);
    g.add(new THREE.TorusGeometry(0.62, 0.15, 6, 14, Math.PI), "#c5372c", { y: c + 0.72, z: 6.32, rz: Math.PI, rx: 0.2 });
    g.ball(0.62, "#2c211f", { x: -1.62, y: c + 2.3, z: 6.24, sz: 0.4 }, 14);
    this.daruma.add(new THREE.Mesh(g.build(), this.lit));
    this.darumaEye = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10), new THREE.MeshLambertMaterial({ color: "#2c211f" }));
    this.darumaEye.position.set(1.62, c + 2.3, 6.24);
    this.darumaEye.scale.z = 0.4;
    this.darumaEye.visible = false;
    this.daruma.add(this.darumaEye);
    const text = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 4.9), new THREE.MeshLambertMaterial({ transparent: true, map: canvasTexture(128, 256, (k, w, h) => {
      k.fillStyle = "#ffdf7a";
      k.textAlign = "center";
      k.textBaseline = "middle";
      k.font = `900 108px ${this.font}`;
      k.fillText("必", w / 2, h * 0.27);
      k.fillText("勝", w / 2, h * 0.72);
    }) }));
    text.position.set(0, c - 2.35, 6.02);
    text.rotation.x = 0.4;
    this.daruma.add(text);
    this.daruma.position.set(t.pos.x, 1, t.pos.z);
    this.daruma.rotation.order = "YXZ";
    this.daruma.rotation.y = Math.atan2(-t.pos.x, -t.pos.z);
    const base = new Builder();
    base.at(t.pos.x, 0, t.pos.z, this.daruma.rotation.y);
    base.cyl(4.7, 5.4, 1.2, ["#6d4a35", "#8a5f43"], { y: 0.6 }, 28);
    base.add(new THREE.TorusGeometry(4.4, 0.75, 10, 32), "#e9c35a", { y: 1.35, rx: Math.PI / 2 });
    this.scene.add(this.daruma, new THREE.Mesh(base.build(), this.lit));
  }

  /** 右はしの、たこ焼き屋のたこ */
  private addTako(): void {
    const t = targetOf("tako");
    const face = Math.atan2(-t.pos.x, -t.pos.z);
    const g = new Builder();
    const skin = "#ee5a45";
    // 原点は、的のまんなか
    g.ball(5.3, ["#e04a38", "#f77a5e"], { y: 1.3, sy: 1.02 }, 34);
    g.ball(4.1, skin, { y: -2.9, sy: 0.6 }, 26);
    for (let i = 0; i < 8; i += 1) {
      // 足：下でくるんと外へまるまる
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      const at = (r: number, y: number): [number, number, number] => [Math.sin(a) * r, y, Math.cos(a) * r];
      const joints = [at(2.4, -3), at(3.6, -4.2), at(4.6, -4.7), at(5.3, -4.1), at(5.1, -3.2)];
      joints.forEach((p, k) => {
        const r = 1.15 - k * 0.16;
        g.ball(r, skin, { x: p[0], y: p[1], z: p[2] }, 12);
        if (k) g.bar(joints[k - 1]!, p, r + 0.02, skin, 10);
      });
      for (const [r, y] of [[3.8, -3.3], [4.6, -3.75]] as const) g.ball(0.34, "#ffd3c4", { x: Math.sin(a) * r, y, z: Math.cos(a) * r }, 8);
    }
    for (const s of [-1, 1]) {
      g.ball(1.35, "#ffffff", { x: s * 1.75, y: 1.9, z: 4.55, sz: 0.62 }, 20);
      g.ball(0.66, "#2a2020", { x: s * 1.6, y: 1.85, z: 5.3, sz: 0.4 }, 14);
      g.ball(0.22, "#ffffff", { x: s * 1.6 + 0.24, y: 2.12, z: 5.56 }, 8);
      g.ball(0.8, "#ff9d8c", { x: s * 3.05, y: 0.35, z: 4.35, sy: 0.6, sz: 0.3 }, 12);
    }
    g.cyl(0.62, 0.95, 1.5, "#f98a70", { y: -0.1, z: 5.75, rx: Math.PI / 2 }, 18);
    g.add(new THREE.TorusGeometry(0.66, 0.24, 8, 20), "#ffb09c", { y: -0.1, z: 6.5 });
    g.cyl(0.46, 0.46, 0.1, "#8e2a22", { y: -0.1, z: 6.52, rx: Math.PI / 2 }, 16);
    // ねじりはちまき
    for (let i = 0; i < 30; i += 1) {
      const a = (i / 30) * Math.PI * 2;
      g.ball(0.6, i % 3 ? "#ffffff" : "#4a78c9", { x: Math.sin(a) * 4.52, y: 4.15 + Math.cos(a) * 0.12, z: Math.cos(a) * 4.52, sy: 0.85 }, 9);
    }
    for (const s of [-1, 1]) g.add(new THREE.ConeGeometry(0.62, 2.1, 10), "#ffffff", { x: 3.5 + s * 0.6, y: 4.9 + (s > 0 ? 0 : 0.55), z: 3.5, rz: s > 0 ? -1.15 : -0.35 });
    // ようじにさした、たこ焼き
    g.bar([5.6, -1.2, 3.8], [6.6, 4.4, 4.2], 0.11, "#e8cf9a", 6);
    g.ball(1.5, ["#a86428", "#d99243"], { x: 6.4, y: 3.2, z: 4.1 }, 18);
    g.ball(1.52, "#5b2d18", { x: 6.4, y: 3.42, z: 4.1, sy: 0.88 }, 18);
    for (const [x, z] of [[-0.5, 0.7], [0.45, 0.9], [0, 1.2], [0.8, 0.2]] as const) g.ball(0.2, "#5aa04a", { x: 6.4 + x, y: 4.45 - z * 0.25, z: 4.1 + z }, 6);
    this.tako.add(new THREE.Mesh(g.build(), this.lit));
    this.tako.position.set(t.pos.x, t.pos.y, t.pos.z);
    this.tako.rotation.y = face;
    // 屋台の台
    const base = new Builder();
    base.at(t.pos.x, 0, t.pos.z, face);
    base.box(13, 2, 9.5, ["#7d4b33", "#9c6244"], { y: 1 });
    base.box(13.6, 0.5, 10.2, "#f3e3c3", { y: 2.1 });
    for (let i = 0; i < 9; i += 1) base.box(1.42, 1.3, 0.14, i % 2 ? "#fff6e6" : "#d8392e", { x: -5.7 + i * 1.425, y: 1.2, z: 5.02 });
    this.scene.add(this.tako, new THREE.Mesh(base.build(), this.lit));
  }

  private addWheel(): THREE.Points {
    const t = targetOf("wheel");
    const face = Math.atan2(-t.pos.x, -t.pos.z);
    const r = t.r;
    const base = new Builder();
    base.at(t.pos.x, 0, t.pos.z, face);
    for (const z of [-2, 2]) for (const x of [-8, 8]) base.bar([x, 0, z * 1.5], [0, t.pos.y, z], 0.42, "#e8eef0", 10);
    base.cyl(0.95, 0.95, 5.4, "#e05a4a", { y: t.pos.y, rx: Math.PI / 2 }, 18);
    base.box(20, 1.4, 9, "#c9c2b6", { y: 0.7 });
    this.scene.add(new THREE.Mesh(base.build(), this.lit));
    const g = new Builder();
    for (const z of [-1.5, 1.5]) {
      g.add(new THREE.TorusGeometry(r, 0.2, 8, 72), "#f3f6f7", { z });
      g.add(new THREE.TorusGeometry(r * 0.62, 0.12, 6, 60), "#f3f6f7", { z });
      for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        g.bar([0, 0, z * 0.6], [Math.cos(a) * r, Math.sin(a) * r, z], 0.1, "#e3e9ec", 5);
      }
    }
    this.wheel.add(new THREE.Mesh(g.build(), this.lit));
    const colors = ["#ef5b4c", "#f6a53b", "#f7d64f", "#6cc067", "#4aa6dc", "#a478d1"];
    for (let i = 0; i < 12; i += 1) {
      const c = new Builder();
      c.cyl(1.25, 1.05, 1.9, colors[i % 6]!, { y: -1.7 }, 14);
      c.ball(1.28, "#fdfdfd", { y: -0.9, sy: 0.55 }, 14);
      c.cyl(1.29, 1.29, 0.7, "#cfeaf5", { y: -1.25 }, 14);
      const cabin = new THREE.Group();
      cabin.add(new THREE.Mesh(c.build(), this.lit));
      const a = (i / 12) * Math.PI * 2;
      cabin.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      this.cabins.push(cabin);
      this.wheel.add(cabin);
    }
    const n = 96;
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      const ring = i % 3 === 2 ? 0.62 : 1;
      pos.push(Math.cos(a) * r * ring, Math.sin(a) * r * ring, 1.9);
      c.set(colors[i % 6]!);
      col.push(c.r, c.g, c.b);
    }
    const lights = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: this.glow, vertexColors: true, size: 2.6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    lights.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    lights.geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    this.wheel.add(lights);
    this.wheel.position.set(t.pos.x, t.pos.y, t.pos.z);
    this.wheel.rotation.y = face;
    this.scene.add(this.wheel);
    return lights;
  }

  private addBalloons(): void {
    for (const [id, a, b, text] of [["balloonA", "#e8463a", "#fff6ea", "大当たり"], ["balloonB", "#f7c23c", "#fff9e6", "ホームラン"]] as const) {
      const t = targetOf(id);
      const g = new THREE.SphereGeometry(t.r, 32, 22);
      const at = g.attributes.position as THREE.BufferAttribute;
      const col = new Float32Array(at.count * 3);
      const ca = new THREE.Color(a);
      const cb = new THREE.Color(b);
      for (let i = 0; i < at.count; i += 1) {
        const k = Math.floor(((Math.atan2(at.getZ(i), at.getX(i)) / (Math.PI * 2)) * 8 + 8.001) % 8) % 2;
        const c = k ? ca : cb;
        col.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const group = new THREE.Group();
      const ball = new THREE.Mesh(g, this.lit);
      ball.scale.y = 1.06;
      const skirt = new Builder();
      skirt.cyl(0.9, 0.5, 1.1, a, { y: -t.r - 0.6 }, 14);
      group.add(ball, new THREE.Mesh(skirt.build(), this.lit));
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(3, 12), new THREE.MeshLambertMaterial({ map: bannerTexture(text, a === "#e8463a" ? "#fff8ea" : "#d8342c", a === "#e8463a" ? "#d8342c" : "#fff3c9", this.font), side: THREE.DoubleSide, transparent: true }));
      banner.position.y = -t.r - 7.6;
      group.add(banner);
      group.rotation.y = Math.atan2(-t.pos.x, -t.pos.z);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: "#f3efe4", transparent: true, opacity: 0.6 }));
      line.frustumCulled = false;
      this.shop.add(group, line);
      this.balloons.push({ id, group, banner, line, popped: -99 });
    }
  }

  private addTrain(): void {
    const b = new Builder();
    const w = new Builder();
    for (let i = 0; i < 4; i += 1) {
      const x = i * 19;
      b.round(18, 4, 3, 0.5, "#f4efe2", { x, y: 2.2 });
      b.box(18.02, 0.9, 3.04, "#e2683c", { x, y: 1.1 });
      b.box(16, 0.4, 2.4, "#8e979c", { x, y: 4.3 });
      for (let k = 0; k < 6; k += 1) w.box(1.9, 1.25, 3.08, "#fff0bd", { x: x - 6.9 + k * 2.76, y: 2.8 });
    }
    this.train.add(new THREE.Mesh(b.build(), this.lit), new THREE.Mesh(w.build(), this.glowMat));
    this.train.position.set(-400, 9.5, -206);
    this.scene.add(this.train);
  }

  private addSmoke(): void {
    for (let i = 0; i < 5; i += 1) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
      this.smoke.push(s);
      this.scene.add(s);
    }
  }

  /* ---------- マシンと、打席 ---------- */

  private addMachine(): void {
    const b = new Builder();
    // 台車
    b.round(1.66, 0.24, 1.36, 0.08, "#3f4a52", { y: 0.34 });
    for (const x of [-0.66, 0.66]) for (const z of [-0.5, 0.5]) b.cyl(0.19, 0.19, 0.14, "#2a2f35", { x, y: 0.2, z, rz: Math.PI / 2 }, 16);
    // からだ（上はクリーム、下は赤）
    b.round(1.12, 1.24, 0.98, 0.2, "#fff3dc", { y: 1.08 });
    b.round(1.16, 0.5, 1.02, 0.16, "#e2513f", { y: 0.7 });
    b.box(1.17, 0.05, 1.03, "#ffd257", { y: 0.97 });
    // 球のかご
    b.cyl(0.6, 0.36, 0.5, "#4aa3b8", { x: 0.12, y: 1.94, z: -0.06 }, 20);
    b.add(new THREE.TorusGeometry(0.6, 0.045, 8, 26), "#2f7f94", { x: 0.12, y: 2.19, z: -0.06, rx: Math.PI / 2 });
    for (const [x, y, z] of [[0, 2.2, 0.1], [0.28, 2.2, 0.12], [0.1, 2.21, -0.18], [-0.2, 2.2, -0.12], [0.4, 2.19, -0.14], [0.1, 2.38, 0], [0.26, 2.33, -0.06], [-0.1, 2.33, 0.04]] as const) b.ball(0.13, "#fffdf4", { x: x + 0.02, y, z: z - 0.06 }, 12);
    // 球がころがる、とい
    b.bar([-0.22, 1.92, -0.05], [-0.6, 1.56, -0.3], 0.06, "#9fb1b8", 8);
    // うでの根もと
    b.cyl(0.24, 0.24, 0.2, "#46545c", { x: -0.62, y: 1.25, z: 0.1, rz: Math.PI / 2 }, 20);
    b.cyl(0.11, 0.11, 0.3, "#ffd257", { x: -0.7, y: 1.25, z: 0.1, rz: Math.PI / 2 }, 14);
    // ランプの台
    b.cyl(0.05, 0.05, 0.34, "#46545c", { x: 0.46, y: 1.84, z: 0.34 }, 8);
    const body = new THREE.Mesh(b.build(), this.lit);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.7), new THREE.MeshLambertMaterial({ map: machineFaceTexture(), transparent: true }));
    face.position.set(0, 1.32, 0.495);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.31), new THREE.MeshBasicMaterial({ map: this.plate.texture }));
    plate.position.set(0, 0.7, 0.52);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), this.signalMat);
    lamp.position.set(0.46, 2.06, 0.34);

    // うで：根もとを中心に、たてに回る。先のかごに球をのせる
    const a = new Builder();
    a.box(0.1, 1.02, 0.13, "#c2ccd1", { y: 0.5 });
    a.box(0.12, 0.3, 0.15, "#e2513f", { y: -0.18 });
    a.cyl(0.13, 0.08, 0.13, "#46545c", { y: 1.05 }, 14);
    for (let i = 0; i < 6; i += 1) a.add(new THREE.TorusGeometry(0.075, 0.016, 6, 12), "#8d999f", { x: 0.02, y: 0.12 + i * 0.07, z: -0.12, rx: Math.PI / 2 });
    this.arm.add(new THREE.Mesh(a.build(), this.lit));
    this.arm.position.set(-0.72, 1.25, 0.1);

    this.machine.add(body, face, plate, lamp, this.arm);
    this.machine.position.set(0, 0, -18.4);
    this.machine.scale.setScalar(1.3);
    this.scene.add(this.machine);
    this.shop.add(this.blob(0, -18.4, 4.3, 3.6, 0.75));
  }

  /** まるい影 */
  blob(x: number, z: number, w: number, d: number, opacity: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: this.shadow, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.02, z);
    m.renderOrder = 1;
    return m;
  }

  private addCage(): void {
    const b = new Builder();
    const z = -4.1;
    for (const s of [-1, 1]) {
      b.cyl(0.075, 0.075, 3.7, "#3d6d5b", { x: s * 1.62, y: 1.85, z }, 12);
      b.cyl(0.12, 0.12, 1.3, "#f0c63c", { x: s * 1.62, y: 0.75, z }, 14);
      for (let i = 0; i < 3; i += 1) b.cyl(0.122, 0.122, 0.16, "#2b3032", { x: s * 1.62, y: 0.36 + i * 0.38, z }, 14);
      b.bar([s * 1.62, 3.66, z], [s * 1.62, 3.66, 4], 0.05, "#3d6d5b");
    }
    b.bar([-1.62, 3.68, z], [1.62, 3.68, z], 0.075, "#3d6d5b", 10);
    const poles = b.build();
    // ホームベース（わくを消しても、のこる）
    const base = new THREE.Shape([[-0.216, 0], [0.216, 0], [0.216, 0.216], [0, 0.432], [-0.216, 0.216]].map(([x, y]) => new THREE.Vector2(x, y)));
    b.add(new THREE.ExtrudeGeometry(base, { depth: 0.03, bevelEnabled: false }), "#fdfcf6", { y: 0.035, rx: Math.PI / 2 });
    const plate = b.build();
    this.cage.add(new THREE.Mesh(poles, this.lit));
    this.scene.add(new THREE.Mesh(plate, this.lit));
    const net = new THREE.MeshBasicMaterial({ map: netTexture(), transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, color: "#e4efe9" });
    for (const s of [-1, 1]) {
      const g = new THREE.PlaneGeometry(8, 3.6);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 40, uv.getY(i) * 18);
      const m = new THREE.Mesh(g, net);
      m.rotation.y = Math.PI / 2;
      m.position.set(s * 1.64, 1.85, -0.1);
      this.cage.add(m);
    }
    for (const i of [0, 1, 3, 4]) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.36, 16, 1, true), this.cageLantern);
      l.position.set(-1.16 + i * 0.58, 3.38, z);
      l.rotation.y = -Math.PI / 2;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: "#ff9a4a", transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.position.copy(l.position);
      s.scale.setScalar(1.05);
      s.name = "lantern-glow";
      this.cage.add(l, s);
    }
    this.scene.add(this.cage);
  }

  /** その場所で、上から落ちてきた球が当たる高さ */
  topAt(x: number, z: number): Top {
    const stand = standHeight(x, z);
    if (stand) return { y: stand + 1.1, kind: "stand" };
    let top: Top = { y: 0.05, kind: "ground" };
    for (const o of this.houses) {
      const dx = x - o.x;
      const dz = z - o.z;
      const lx = dx * o.cos - dz * o.sin;
      const lz = dx * o.sin + dz * o.cos;
      if (Math.abs(lx) > o.w || Math.abs(lz) > o.d) continue;
      const y = o.h + 0.5 + o.gable * (1 - Math.abs(lz) / o.d);
      if (y > top.y) top = { y, kind: "roof" };
    }
    for (const [tx, tz, s] of this.trees) {
      const d = Math.hypot(x - tx, z - tz) / (3.1 * s);
      const y = d < 1 ? (4.2 + 2.8 * Math.sqrt(1 - d * d)) * s : 0;
      if (y > top.y) top = { y, kind: "tree" };
    }
    return top;
  }

  /** カメラがよけるもの（家・木・客席に、スコアボード・観覧車・照明塔・えんとつなどを足したもの）の高さ */
  tallAt(x: number, z: number): number {
    let y = this.topAt(x, z).y;
    for (const [ox, oz, r, high] of BIG) if (high > y && Math.hypot(x - ox, z - oz) < r) y = high;
    if (Math.abs(x) < 15.5 && z > -115.5 && z < -110) y = Math.max(y, Math.abs(x) < 6 ? 28 : 20);
    return y;
  }

  /** 柵のむこうの大きなもの（まねきねこ・だるま・たこ・スコアボードと、その上の丸い看板）の中か。球は、そこで止まる */
  solidAt(x: number, y: number, z: number): boolean {
    for (const id of ["neko", "daruma", "tako"] as const) {
      const { pos, r } = targetOf(id);
      if (Math.hypot(x - pos.x, y - pos.y, z - pos.z) < r) return true;
    }
    if (z > -110.4 || z < -114) return false;
    const { pos, r } = targetOf("board");
    return Math.hypot(x - pos.x, y - pos.y) < r || (Math.abs(x) < 15 && y < 19 && y > 4);
  }

  /** マシンの前の札 */
  setPlate(text: string): void {
    this.plate.write(text);
  }

  setSignal(color: "red" | "yellow" | "green"): void {
    this.signalMat.color.set(color === "red" ? "#ff4b3a" : color === "yellow" ? "#ffc83a" : "#4dff8a");
  }

  /* ---------- 的に当たったとき ---------- */

  hit(id: TargetId, time: number, power = 1): void {
    this.hits.set(id, { at: time, power });
    const balloon = this.balloons.find((b) => b.id === id);
    if (balloon) balloon.popped = time;
    if (id === "daruma") this.darumaEye.visible = true;
    if (id === "board" || id === "screen" || id === "wheel") this.party = Math.max(this.party, time + 4);
  }

  /** ホームラン：看板の電球が、おどる */
  celebrate(until: number): void {
    this.party = Math.max(this.party, until);
  }

  /** ゲームのはじめに、だるまの目をもどす */
  fresh(): void {
    this.hits.clear();
    this.darumaEye.visible = false;
  }

  /** つぎの球の前に、割れたアドバルーンをもどす */
  refill(time: number): void {
    for (const b of this.balloons) if (time - b.popped < 60) b.popped = Math.min(b.popped, time - 2.4);
  }

  private swing(id: TargetId, time: number, speed: number, fade: number): number {
    const h = this.hits.get(id);
    if (!h) return 0;
    const t = time - h.at;
    return t < 0 || t > 6 ? 0 : Math.sin(t * speed) * Math.exp(-t * fade) * h.power;
  }

  /* ---------- 1コマ ---------- */

  applyTheme(t: Theme): void {
    const s = this.sky;
    (s.uTop!.value as THREE.Color).copy(t.skyTop);
    (s.uMid!.value as THREE.Color).copy(t.skyMid);
    (s.uLow!.value as THREE.Color).copy(t.skyLow);
    (s.uSun!.value as THREE.Color).copy(t.sun);
    (s.uLit!.value as THREE.Color).copy(t.cloudLit);
    (s.uShade!.value as THREE.Color).copy(t.cloudShade);
    (s.uSunDir!.value as THREE.Vector3).copy(t.sunDir);
    s.uSunSize!.value = t.sunSize;
    s.uSunGlow!.value = t.sunGlow;
    s.uCloud!.value = t.cloud;
    (this.cloud.uLit!.value as THREE.Color).copy(t.cloudLit);
    (this.cloud.uShade!.value as THREE.Color).copy(t.cloudShade);
    this.cloud.uAmount!.value = Math.min(1, Math.max(0, (t.cloud - 0.08) / 0.4));
    s.uStars!.value = t.stars;
    s.uAurora!.value = t.aurora;
    this.hemi.color.copy(t.hemiSky);
    this.hemi.groundColor.copy(t.hemiGround);
    this.hemi.intensity = t.hemi;
    this.key.color.copy(t.key);
    this.key.intensity = t.keyPower;
    this.key.position.copy(t.keyDir).multiplyScalar(100);
    this.fog.color.copy(t.fog);
    this.fog.near = t.fogNear;
    this.fog.far = t.fogFar;
    const g = this.ground;
    (g.uGrassA!.value as THREE.Color).copy(t.grassA);
    (g.uGrassB!.value as THREE.Color).copy(t.grassB);
    (g.uDirt!.value as THREE.Color).copy(t.dirt);
    (g.uOutside!.value as THREE.Color).copy(t.outside);
    (g.uFog!.value as THREE.Color).copy(t.fog);
    g.uFogNear!.value = t.fogNear;
    g.uFogFar!.value = t.fogFar;
    g.uLamp!.value = t.lamp;
    g.uSnow!.value = t.roofSnow;
    // 地面だけは自分の式でぬるので、空とおひさまの明るさをまとめておく
    this.color.copy(t.hemiSky).multiplyScalar(t.hemi * 0.3);
    (g.uLight!.value as THREE.Color).copy(t.key).multiplyScalar(t.keyPower * 0.27).add(this.color);
    this.treeMat.color.copy(t.tree);
    this.treeTip.value.copy(t.treeTip);
    this.snowRoof.opacity = t.roofSnow;
    this.snowRoof.visible = t.roofSnow > 0.02;
    (this.mountain.uBody!.value as THREE.Color).copy(t.mountain);
    (this.mountain.uTop!.value as THREE.Color).copy(t.mountainTop);
    (this.mountain.uFog!.value as THREE.Color).copy(t.fog);
    this.glowMat.color.setScalar(0.32 + 0.8 * t.glow);
    for (const l of this.lampSprites) l.material.opacity = t.lamp * 0.95;
    this.beams.opacity = t.lamp * 0.16;
    const lantern = 0.72 + 0.4 * t.glow;
    this.lanternMat.color.setScalar(lantern);
    this.cageLantern.color.setScalar(lantern);
    this.lanternGlow.opacity = Math.max(0, t.glow - 0.15) * 0.62;
    for (const o of this.cage.children) if (o.name === "lantern-glow") (o as THREE.Sprite).material.opacity = Math.max(0, t.glow - 0.1) * 0.5;
    (this.wheelLights.material as THREE.PointsMaterial).opacity = Math.max(0, t.glow - 0.1);
    for (const m of this.smoke) m.material.color.copy(t.cloudLit);
  }

  update(time: number, dt: number, cam: THREE.Vector3): void {
    this.crowd.update(time, dt);
    this.sky.uTime!.value = time;
    this.ground.uTime!.value = time;
    for (const c of this.clouds) {
      const { a, y, far, speed } = c.userData as { a: number; y: number; far: number; speed: number };
      const w = a + time * speed;
      c.position.set(Math.sin(w) * far, y, -Math.cos(w) * far);
      c.rotation.y = -w;
    }

    // 観覧車（当たると、うれしくて速く回る）
    const w = this.hits.get("wheel");
    const boost = w && time - w.at < 5 ? 1 + 9 * Math.exp(-(time - w.at) * 0.7) : 1;
    this.wheelSpin += dt * 0.09 * boost;
    this.wheel.rotation.z = this.wheelSpin;
    for (const c of this.cabins) c.rotation.z = -this.wheelSpin + this.swing("wheel", time, 5, 0.8) * 0.3;

    this.drum.position.z = targetOf("taiko").pos.z - Math.abs(this.swing("taiko", time, 26, 3.2)) * 0.5;
    this.drum.scale.setScalar(1 + this.swing("taiko", time, 40, 4) * 0.045);
    this.bell.rotation.x = this.swing("bell", time, 3.4, 0.55) * -0.42;
    this.nekoArm.rotation.x = Math.max(0, Math.sin(time * 2.4)) * 0.62 + Math.abs(this.swing("neko", time, 9, 0.7)) * 0.7;
    this.neko.rotation.z = this.swing("neko", time, 8, 1.3) * 0.09;
    this.daruma.rotation.z = this.swing("daruma", time, 5.2, 0.62) * 0.3;
    this.daruma.rotation.x = -Math.abs(this.swing("daruma", time, 2.6, 0.7)) * 0.2;
    const dizzy = this.hits.get("tako");
    const turns = dizzy && time - dizzy.at < 5 ? (1 - Math.exp(-(time - dizzy.at) * 1.3)) * Math.PI * 6 : 0;
    this.tako.rotation.y = Math.atan2(-this.tako.position.x, -this.tako.position.z) + turns;
    const squash = this.swing("tako", time, 13, 1.9) * 0.16 + Math.sin(time * 1.7) * 0.012;
    this.tako.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
    const spin = this.hits.get("board");
    this.homerDisc.rotation.y = spin && time - spin.at < 3 ? (1 - Math.exp(-(time - spin.at) * 1.7)) * Math.PI * 6 : 0;
    this.machine.rotation.z = this.swing("machine", time, 22, 2.4) * 0.2;

    for (const b of this.balloons) {
      const t = targetOf(b.id);
      const p = targetPos(t, time);
      const ago = time - b.popped;
      const size = ago < 2.4 ? 0 : Math.min(1, (ago - 2.4) * 1.2);
      b.group.visible = size > 0.01;
      b.group.scale.setScalar(Math.max(0.01, size));
      b.group.position.set(p.x, p.y, p.z);
      b.group.rotation.z = Math.sin(time * 0.7 + t.pos.x) * 0.05;
      // 追いかけるカメラの目の前に来た幕は、すきとおらせる（球がかくれないように）
      const near = Math.hypot(cam.x - p.x, (cam.y - p.y + t.r + 7.6) * 0.6, cam.z - p.z);
      b.banner.material.opacity = Math.min(1, Math.max(0.08, (near - 11) / 9));
      const at = b.line.geometry.attributes.position as THREE.BufferAttribute;
      at.setXYZ(0, p.x, size > 0.5 ? p.y - (t.r + 13.6) * size : 0.4, p.z);
      at.setXYZ(1, t.pos.x, 0, t.pos.z);
      at.needsUpdate = true;
    }

    // 看板の電球
    const fast = time < this.party;
    const n = this.bulbs.count;
    const step = Math.floor(time * (fast ? 16 : 4));
    for (let i = 0; i < n; i += 1) {
      const on = (i + step) % 4 < (fast ? 2 : 1);
      this.bulbs.setColorAt(i, this.color.set(on ? (fast && i % 2 ? "#ff7a5a" : "#fff3b8") : "#8a5a3a"));
    }
    this.bulbs.instanceColor!.needsUpdate = true;

    // 電車
    const lap = (time * 26) % 1300;
    this.train.position.x = -560 + lap;

    // えんとつのけむり
    this.smoke.forEach((s, i) => {
      const k = (time * 0.09 + i / this.smoke.length) % 1;
      s.position.set(-27 + k * 9 + Math.sin(k * 7 + i) * 1.2, 27.5 + k * 13, -133);
      s.scale.setScalar(3.5 + k * 9);
      s.material.opacity = 0.34 * Math.sin(k * Math.PI);
    });
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      }
    });
    this.glow.dispose();
    this.noise.dispose();
    this.shadow.dispose();
  }
}
