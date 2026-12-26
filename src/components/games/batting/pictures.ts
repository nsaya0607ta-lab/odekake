/** バットの絵（3Dの形を、そのまま小さな絵にする） */
import * as THREE from "three";
import { BATS } from "@/lib/games/batting/bats";
import type { BatId } from "@/lib/games/batting/types";
import { batGeometry, batMaterial } from "./bat-shapes";

export function drawBats(size = 132): Map<BatId, string> {
  const out = new Map<BatId, string>();
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return out;
  }
  r.setPixelRatio(2);
  r.setSize(size, size, false);
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight("#fff4dc", 2.3);
  key.position.set(-1, 2, 3);
  scene.add(new THREE.HemisphereLight("#ffffff", "#b9a98c", 1.9), key);
  const cam = new THREE.OrthographicCamera(-0.42, 0.42, 0.42, -0.42, 0.1, 10);
  cam.position.z = 3;
  const mat = batMaterial();
  for (const b of BATS) {
    const g = batGeometry(b.id);
    g.computeBoundingBox();
    const m = new THREE.Mesh(g, mat);
    m.position.y = -(g.boundingBox!.max.y + g.boundingBox!.min.y) / 2;
    const turn = new THREE.Group();
    turn.add(m);
    turn.rotation.set(0.25, 0.3, -Math.PI / 4);
    scene.add(turn);
    r.render(scene, cam);
    out.set(b.id, r.domElement.toDataURL("image/png"));
    scene.remove(turn);
    g.dispose();
  }
  mat.dispose();
  r.dispose();
  r.forceContextLoss();
  return out;
}
