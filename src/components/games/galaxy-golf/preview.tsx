"use client";

/**
 * 銀河の小さな見本（ロビー用）
 * WebGL の画面は、たくさん作るとスマホで消えてしまうので、1つを使いまわして、ふつうの canvas に写す。
 */
import { useEffect, useRef } from "react";
import { FIELD } from "@/lib/games/galaxy-golf/config";
import { createWorld, liePoint, setClock, teeLie } from "@/lib/games/galaxy-golf/physics";
import type { BallId } from "@/lib/games/galaxy-golf/progress";
import type { Course } from "@/lib/games/galaxy-golf/types";
import { drawBall } from "./ball-art";
import { GalaxyGL } from "./gl";

type Job = { target: HTMLCanvasElement; course: Course; sky: readonly [string, string, string]; accent: string; seed: number; w: number; h: number; ball: BallId | null; fit: "cover" | "right" };

let shared: { canvas: HTMLCanvasElement; gl: GalaxyGL | null; size: string } | null = null;
let queue: Job[] = [];
let timer = 0;
let users = 0;

function run(): void {
  timer = 0;
  const job = queue.shift();
  if (!job) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (!shared || shared.gl?.isLost) {
    const canvas = document.createElement("canvas");
    shared = { canvas, gl: GalaxyGL.create(canvas), size: "" };
  }
  const size = `${job.w}x${job.h}`;
  if (shared.size !== size) {
    shared.gl?.resize(job.w, job.h, dpr);
    shared.size = size;
  }
  const { target } = job;
  target.width = Math.round(job.w * dpr);
  target.height = Math.round(job.h * dpr);
  const c = target.getContext("2d");
  if (c) {
    // cover：はみ出すくらい大きめに写す（星が主役に見える）。right：銀河の全部を、右によせて写す（左に文字がのる）
    const s = job.fit === "right" ? job.h / (FIELD.h + 24) : Math.max(job.w / FIELD.w, job.h / (FIELD.h - 40));
    const cam = { s, ox: job.fit === "right" ? job.w - FIELD.w * s - 8 : job.w / 2 - (FIELD.w / 2) * s, oy: job.h / 2 - (FIELD.h / 2) * s };
    const world = createWorld(job.course);
    const lie = teeLie(job.course);
    const ball = liePoint(world, lie);
    setClock(world, 0);
    if (shared.gl) {
      shared.gl.setSky(job.sky, job.accent, job.seed);
      shared.gl.render(job.course, world.x, world.y, cam, dpr, 1.4, 0);
      c.drawImage(shared.canvas, 0, 0, target.width, target.height);
    } else {
      const g = c.createLinearGradient(0, 0, 0, target.height);
      job.sky.forEach((color, i) => g.addColorStop(i / 2, color));
      c.fillStyle = g;
      c.fillRect(0, 0, target.width, target.height);
    }
    if (job.ball) {
      c.setTransform(s * dpr, 0, 0, s * dpr, cam.ox * dpr, cam.oy * dpr);
      drawBall(c, job.ball, ball.x, ball.y, 8, 0.4, 1);
    }
  }
  if (queue.length) timer = window.setTimeout(run, 16);
}

export function GalaxyPreview({ course, sky, accent, seed, w, h, ball = null, fit = "cover", className }: Omit<Job, "target" | "ball" | "fit"> & { ball?: BallId | null; fit?: Job["fit"]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    users += 1;
    return () => {
      users -= 1;
      // ロビーをはなれたら、画面1つぶんの資源を返す（遊ぶ画面が使えるように）
      window.setTimeout(() => {
        if (users > 0 || !shared) return;
        shared.gl?.destroy();
        shared = null;
        queue = [];
      }, 0);
    };
  }, []);
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    queue = queue.filter((j) => j.target !== target);
    queue.push({ target, course, sky, accent, seed, w, h, ball, fit });
    if (!timer) timer = window.setTimeout(run, 16);
    return () => {
      queue = queue.filter((j) => j.target !== target);
    };
  }, [course, sky, accent, seed, w, h, ball, fit]);
  return <canvas ref={ref} className={className} style={{ aspectRatio: `${w} / ${h}` }} aria-hidden="true" />;
}
