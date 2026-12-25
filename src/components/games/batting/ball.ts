/** 野球の球。赤いぬい目は、式で描く */
import * as THREE from "three";

const VERT = /* glsl */ `
varying vec3 vP, vN;
void main() { vP = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
uniform vec3 uColor, uSeam, uShade;
uniform float uGold;
varying vec3 vP, vN;
void main() {
  vec3 p = normalize(vP);
  float d = abs(p.z - 2.15 * p.x * p.y) / length(vec3(-2.15 * p.y, -2.15 * p.x, 1.0));
  float w = max(fwidth(d) * 0.8, 0.012);
  float seam = 1.0 - smoothstep(0.045, 0.045 + w * 1.6, d);
  float sun = clamp(dot(normalize(vN), normalize(vec3(-0.35, 0.8, 0.5))) * 0.5 + 0.62, 0.0, 1.0);
  vec3 c = mix(uColor, uSeam, seam * 0.92);
  c = mix(c * uShade, c, sun);
  c += uGold * pow(max(dot(normalize(vN), normalize(vec3(-0.3, 0.75, 0.6))), 0.0), 14.0) * 0.6;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export class Ball {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private axis = new THREE.Vector3(1, 0, 0);
  private turn = new THREE.Quaternion();
  constructor() {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 20),
      new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color("#fffdf6") }, uSeam: { value: new THREE.Color("#d8392c") }, uShade: { value: new THREE.Color("#a7b4cc") }, uGold: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG }),
    );
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
  }
  setGold(gold: boolean): void {
    const u = this.mesh.material.uniforms;
    (u.uColor!.value as THREE.Color).set(gold ? "#ffcb3a" : "#fffdf6");
    (u.uSeam!.value as THREE.Color).set(gold ? "#a8520c" : "#d8392c");
    (u.uShade!.value as THREE.Color).set(gold ? "#c98a3a" : "#a7b4cc");
    u.uGold!.value = gold ? 1 : 0;
  }
  setAxis(x: number, y: number, z: number): void {
    this.axis.set(x, y, z).normalize();
  }
  spin(angle: number): void {
    this.mesh.quaternion.premultiply(this.turn.setFromAxisAngle(this.axis, angle));
  }
}
