"use client";

/**
 * 軌道の地図：はじめの場所から打てる「向き × 強さ」を全部ためして、1マスずつ色にしたもの
 * =============================================================
 * 横が向き、縦が強さ。色は、その打ち方で球がどこへ着いたか。重力のゲームでは、境目がどこまでも細かい
 * フラクタルになる（ほんの少しの違いで、行き先ががらっと変わる）。指でなぞると、上の銀河にその軌道が出る。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { POWER_STEPS, STAR_COUNT, type BodyKind } from "@/lib/games/galaxy-golf/config";
import { canShoot, createWorld, fly, teeLie } from "@/lib/games/galaxy-golf/physics";
import { angleStepsOf, countBits, wrapAngle } from "@/lib/games/galaxy-golf/solver";
import type { Course, Flight, Shot } from "@/lib/games/galaxy-golf/types";
import styles from "./galaxy-golf.module.css";
import { Icon } from "./ui";

const W = 176;
const H = 112;
/** 横はしは、地面すれすれ（±87度） */
const HALF = 870;
/** あらいところから、だんだん細かく */
const PASSES = [8, 4, 2, 1];

const COLORS: Record<BodyKind, [number, number, number]> = {
  mikan: [255, 150, 52],
  suika: [66, 168, 92],
  daifuku: [255, 196, 214],
  temari: [226, 74, 124],
  dango: [255, 232, 176],
  ume: [205, 50, 66],
  mame: [88, 52, 132],
  home: [255, 255, 255],
};

type View = { a: number; p: number; zoom: number };

function colorOf(course: Course, f: Flight): [number, number, number] {
  // 飛んでいた時間を、うすい等高線にする
  const wave = 0.8 + 0.2 * Math.cos(f.time * 5.2);
  const paint = (c: [number, number, number], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];
  if (f.end === "goal") {
    const n = countBits(f.stars);
    if (n >= STAR_COUNT) return [255, 255, 255];
    return paint([[255, 214, 92], [255, 226, 128], [255, 238, 176]][n] as [number, number, number], 0.9 + 0.1 * wave);
  }
  if (f.end === "hole") return paint(COLORS.mame, wave);
  if (f.end === "lost") return paint([30, 38, 86], 0.62 + 0.5 * wave);
  const kind = course.bodies[f.lie!.body]!.k;
  return paint(COLORS[kind], (0.44 + 0.34 * wave) * (f.lie!.body === 0 ? 0.62 : 1));
}

function describe(course: Course, f: Flight | null, names: Record<BodyKind, string>): string {
  if (!f) return "地面のほうを向いています";
  const stars = countBits(f.stars);
  if (f.end === "goal") return stars === STAR_COUNT ? "一筆書き！ 金平糖ぜんぶ" : `ゴール（金平糖 ${stars}つ）`;
  if (f.end === "hole") return "くろまめホールに、すいこまれる";
  if (f.end === "lost") return "まいごになる";
  return `${names[course.bodies[f.lie!.body]!.k]}に着地`;
}

export function ShotMap({ course, mine, names, onProbe, onClose }: { course: Course; mine: Shot | null; names: Record<BodyKind, string>; onProbe: (shot: Shot | null) => void; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const world = useMemo(() => createWorld(course), [course]);
  const tee = useMemo(() => teeLie(course), [course]);
  const up = useMemo(() => angleStepsOf(tee.nx, tee.ny), [tee]);
  const [view, setView] = useState<View>({ a: 0, p: POWER_STEPS / 2, zoom: 1 });
  const [point, setPoint] = useState<{ a: number; p: number } | null>(() => {
    if (!mine) return null;
    const d = ((mine.a - up + 5400) % 3600) - 1800;
    return { a: d, p: mine.p };
  });
  const [done, setDone] = useState(0);
  const dragging = useRef(false);

  // a は「地面から見たまん中からのずれ」、p は強さ
  const spanA = (HALF * 2) / view.zoom;
  const spanP = POWER_STEPS / view.zoom;
  const left = Math.max(-HALF, Math.min(HALF - spanA, view.a - spanA / 2));
  const low = Math.max(0, Math.min(POWER_STEPS - spanP, view.p - spanP / 2));

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    const filled = new Uint8Array(W * H);
    let pass = 0;
    let i = 0;
    let count = 0;
    let timer = 0;
    let stopped = false;
    const step = () => {
      if (stopped) return;
      const until = performance.now() + 10;
      while (pass < PASSES.length && performance.now() < until) {
        const size = PASSES[pass]!;
        const cols = Math.ceil(W / size);
        const rows = Math.ceil(H / size);
        if (i >= cols * rows) {
          pass += 1;
          i = 0;
          continue;
        }
        const x = (i % cols) * size;
        const y = Math.floor(i / cols) * size;
        i += 1;
        if (filled[y * W + x]) continue;
        filled[y * W + x] = 1;
        count += 1;
        const shot = { a: wrapAngle(up + left + ((x + 0.5) / W) * spanA), p: low + (1 - (y + 0.5) / H) * spanP };
        const c = canShoot(tee, shot) ? colorOf(course, fly(world, tee, shot)) : ([18, 22, 52] as const);
        for (let yy = y; yy < Math.min(H, y + size); yy += 1) {
          for (let xx = x; xx < Math.min(W, x + size); xx += 1) {
            if (filled[yy * W + xx] && !(xx === x && yy === y)) continue;
            const o = (yy * W + xx) * 4;
            img.data[o] = c[0];
            img.data[o + 1] = c[1];
            img.data[o + 2] = c[2];
            img.data[o + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      setDone(count);
      if (pass < PASSES.length) timer = window.setTimeout(step, 6);
    };
    step();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [course, world, tee, up, left, low, spanA, spanP]);

  const shot = useMemo<Shot | null>(() => (point ? { a: wrapAngle(up + point.a), p: point.p } : null), [point, up]);
  const flight = useMemo(() => (shot && canShoot(tee, shot) ? fly(createWorld(course), tee, shot) : null), [course, shot, tee]);

  useEffect(() => {
    onProbe(shot && flight ? shot : null);
  }, [shot, flight, onProbe]);
  useEffect(() => () => onProbe(null), [onProbe]);

  const pick = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const box = e.currentTarget.getBoundingClientRect();
      const fx = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
      const fy = Math.max(0, Math.min(1, (e.clientY - box.top) / box.height));
      setPoint({ a: left + fx * spanA, p: low + (1 - fy) * spanP });
    },
    [left, low, spanA, spanP],
  );

  const zoomBy = (k: number) => setView((v) => ({ a: point?.a ?? v.a, p: point?.p ?? v.p, zoom: Math.max(1, Math.min(256, v.zoom * k)) }));
  const markX = point ? ((point.a - left) / spanA) * 100 : -10;
  const markY = point ? (1 - (point.p - low) / spanP) * 100 : -10;
  const kinds = [...new Set(course.bodies.map((b) => b.k))].filter((k) => k !== "home" && k !== "ume");

  return (
    <section className={styles.mapPanel} aria-label="軌道の地図">
      <header className={styles.mapHead}>
        <span>
          <b>軌道の地図</b>
          <small>{done.toLocaleString("ja-JP")}通りの打ち方を計算{done < W * H ? "中…" : "しました"}</small>
        </span>
        <button type="button" className={styles.smallButton} onClick={() => zoomBy(1 / 4)} disabled={view.zoom <= 1} aria-label="地図を小さく">
          <Icon name="minus" />
        </button>
        <span className={styles.mapZoom}>{view.zoom}倍</span>
        <button type="button" className={styles.smallButton} onClick={() => zoomBy(4)} disabled={view.zoom >= 256} aria-label="えらんだところを大きく">
          <Icon name="plus" />
        </button>
        <button type="button" className={styles.smallButton} onClick={onClose} aria-label="地図をとじる">
          <Icon name="close" />
        </button>
      </header>
      <div
        className={styles.mapBox}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => dragging.current && pick(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <canvas ref={canvasRef} width={W} height={H} aria-label="向きと強さごとの、球の行き先の色分け" role="img" />
        <span className={styles.mapAxisY}>強い</span>
        <span className={styles.mapAxisY2}>弱い</span>
        {point && markX >= 0 && markX <= 100 && markY >= 0 && markY <= 100 ? <span className={styles.mapMark} style={{ left: `${markX}%`, top: `${markY}%` }} /> : null}
      </div>
      <p className={styles.mapRead} aria-live="polite">
        {shot ? (
          <>
            <b>{describe(course, flight, names)}</b>
            <span>
              向き {(shot.a / 10).toFixed(1)}°・強さ {Math.round(shot.p)}
              {flight ? `・${flight.time.toFixed(1)}秒` : ""}
            </span>
          </>
        ) : (
          <span>地図をなぞると、その打ち方の軌道が上に出ます</span>
        )}
      </p>
      <p className={styles.mapLegend}>
        <span><i style={{ background: "#fff" }} />一筆書き</span>
        <span><i style={{ background: "rgb(255,214,92)" }} />ゴール</span>
        {kinds.map((k) => (
          <span key={k}>
            <i style={{ background: `rgb(${COLORS[k].map((v) => Math.round(v * 0.8)).join(",")})` }} />
            {names[k]}
          </span>
        ))}
        <span><i style={{ background: "rgb(34,42,92)" }} />まいご</span>
      </p>
    </section>
  );
}
