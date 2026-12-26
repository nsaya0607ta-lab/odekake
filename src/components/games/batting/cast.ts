/** 試合に出る人たちの体と服（守る9人・打者・ランナー・審判）。表と裏で、守るチームと打つチームが入れかわる */
import * as THREE from "three";
import { NINE, POSITIONS, type PosId } from "@/lib/games/batting/pitching/field";
import { type SideId, TEAMS, teamOf, type TeamId } from "@/lib/games/batting/pitching/teams";
import type { Hand } from "@/lib/games/batting/types";
import { bodyOf, Figure, type Look } from "./figure";
import { Hitter } from "./hitter";
import { boasting } from "./poses3d";
import type { World } from "./world";

export type Man = { id: PosId; fig: Figure; step: number; x: number; z: number; yaw: number };

/** なかまのフレブルの毛色：クリーム・フォーン・ブリンドル */
const FURS = {
  cream: { fur: "#fbf1e0", shade: "#e3d2bd", patch: "#b5a79e" },
  fawn: { fur: "#e9c795", shade: "#cfa670", patch: "#8e6d52" },
  brindle: { fur: "#8b7d78", shade: "#6d605c", patch: "#fbf1e0" },
} as const;
type Fur = keyof typeof FURS;
const FUR_OF: Record<PosId, Fur> = { p: "cream", c: "fawn", "1b": "brindle", "2b": "cream", "3b": "fawn", ss: "brindle", lf: "fawn", cf: "cream", rf: "brindle" };
/** 打順ごとの毛色（チョビ・モナカ・ポテト・ボス・ダンゴ・プク・ゴマ・ブヒ・マロ） */
const FUR_ORDER: readonly Fur[] = ["cream", "fawn", "cream", "brindle", "fawn", "cream", "brindle", "fawn", "cream"];

export class Cast {
  readonly root = new THREE.Group();
  readonly men: Record<PosId, Man>;
  readonly hitter: Hitter;
  readonly runners: { fig: Figure; step: number }[] = [];
  readonly judge: Figure;
  readonly ballShadow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private bodies = new Map<string, THREE.BufferGeometry>();
  private batting: SideId = "neko";

  constructor(world: World) {
    const blob = (w = 1, d = 0.8) => {
      const b = world.blob(0, 0, w, d, 0.6);
      this.root.add(b);
      return b;
    };
    const add = (body: THREE.BufferGeometry, w?: number, d?: number) => {
      const fig = new Figure(body, this.mat, blob(w, d));
      this.root.add(fig.root);
      return fig;
    };
    this.men = Object.fromEntries(POSITIONS.map((id) => [id, { id, fig: add(this.fielder("wanko", id, "right")), step: 0, x: NINE[id].home.x, z: NINE[id].home.z, yaw: 0 }])) as Record<PosId, Man>;
    const away = this.batter("neko", 0);
    this.hitter = new Hitter(away, this.mat, blob());
    this.root.add(this.hitter.root);
    for (let i = 0; i < 4; i += 1) this.runners.push({ fig: add(away), step: 0 });
    this.judge = add(this.body("judge", { species: "panda", coat: "#3a4350", dark: "#232a34", pants: "#7d8794", fur: "#fbf9f3", shade: "#e8e4da", hat: "cap", glove: null }), 1.1, 0.8);
    this.ballShadow = blob(0.4, 0.4) as unknown as typeof this.ballShadow;
  }

  private body(key: string, look: Look): THREE.BufferGeometry {
    let g = this.bodies.get(key);
    if (!g) this.bodies.set(key, (g = bodyOf(look)));
    return g;
  }

  /** 守る人（左投げのピッチャーは、右手にグラブ） */
  private fielder(side: SideId, id: PosId, hand: Hand): THREE.BufferGeometry {
    const glove: Look["glove"] = id === "c" ? "mitt" : id === "p" && hand === "left" ? "right" : "left";
    const team = teamOf(side);
    const fur = side === "wanko" ? FUR_OF[id] : null;
    return this.body(`${side}-${fur}-${glove}`, { species: team.species, ...team.colors, ...(fur ? FURS[fur] : null), hat: id === "c" ? "mask" : "cap", glove });
  }

  /** 打つ人・走る人。order は打順（0〜8） */
  private batter(side: SideId, order: number): THREE.BufferGeometry {
    const team = teamOf(side);
    const fur = side === "wanko" ? FUR_ORDER[order % 9]! : null;
    return this.body(`${side}-${fur}-bat`, { species: team.species, ...team.colors, ...(fur ? FURS[fur] : null), hat: "helmet", glove: null });
  }

  /** 守るチームと、打つチームの服を着せる。hand は、投手の利き手 */
  dress(field: SideId, bat: SideId, hand: Hand): void {
    this.batting = bat;
    for (const id of POSITIONS) this.men[id].fig.wear(this.fielder(field, id, hand));
    const body = this.batter(bat, 0);
    this.hitter.figure.wear(body);
    for (const r of this.runners) r.fig.wear(body);
  }

  /** ランナーに、その人の毛色を着せる */
  runnerAs(i: number, order: number): Figure {
    const { fig } = this.runners[i]!;
    fig.wear(this.batter(this.batting, order));
    return fig;
  }

  dispose(): void {
    for (const g of this.bodies.values()) g.dispose();
    this.mat.dispose();
  }

  /** 相手チームの顔（カードにはる絵） */
  portraits(size = 120): Map<TeamId, string> {
    const out = new Map<TeamId, string>();
    let r: THREE.WebGLRenderer;
    try {
      r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      return out;
    }
    r.setPixelRatio(2);
    r.setSize(size, size, false);
    const scene = new THREE.Scene();
    const key = new THREE.DirectionalLight("#fff4dc", 2.2);
    key.position.set(-1.4, 2.4, 3);
    scene.add(new THREE.HemisphereLight("#ffffff", "#a99a84", 1.8), key);
    const cam = new THREE.OrthographicCamera(-0.46, 0.46, 0.46, -0.46, 0.1, 10);
    cam.position.set(0, 1.36, 4);
    for (const t of TEAMS) {
      const fig = new Figure(this.batter(t.id, 0), this.mat);
      fig.place(0, 0, -0.3);
      fig.pose(boasting(0.6));
      scene.add(fig.root);
      r.render(scene, cam);
      out.set(t.id, r.domElement.toDataURL("image/png"));
      scene.remove(fig.root);
    }
    r.dispose();
    r.forceContextLoss();
    return out;
  }
}
