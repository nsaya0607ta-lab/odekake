"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { BallId, Flag } from "@/lib/games/galaxy-golf/progress";
import { drawBall } from "./ball-art";
import styles from "./galaxy-golf.module.css";

/** 花丸（先生が赤ペンでくるくるっと描く、あれ） */
export function Hanamaru({ on, className }: { on: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={`${styles.hanamaru} ${on ? styles.hanamaruOn : ""} ${className ?? ""}`} aria-hidden="true">
      <path d="M24 24c0-2.4 3.6-2.4 3.6.6 0 4-6.6 4.6-7.8.2-1.3-5.2 4-9 8.6-7 6.6 2.8 6.4 12.6-.4 15.4-7.8 3.2-15.4-3.4-14-11.4C15.400 13.800 24 10 31 13" />
      <path d="M31 13c3.200-4.800 9-1.400 6.800 3.800 5.800-.4 7.200 6 2.200 8.200 4.600 3 2 9.400-3.400 8.200 1.400 5.600-5 8.600-8.600 4.200-1.800 5.400-9 4.600-9.200-1.200-4.800 3-9.800-1.800-7-6.800-5.600.4-7.800-6.400-3-9.400-4.600-3-1.800-9.400 3.600-8.400-1-5.600 5.600-8.200 9-3.800 2-5 9-4.200 9.600.8" />
    </svg>
  );
}

export function HanamaruRow({ count, label = true }: { count: number; label?: boolean }) {
  return (
    <span className={styles.hanamaruRow} role={label ? "img" : undefined} aria-label={label ? `花丸 ${count}つ` : undefined}>
      {[0, 1, 2].map((i) => (
        <Hanamaru key={i} on={i < count} />
      ))}
    </span>
  );
}

/** 1打ゴールの旗。一筆書きなら、金平糖のついた金の旗 */
export function GoalFlag({ level, className }: { level: Flag; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${styles.goalFlag} ${className ?? ""}`} data-level={level} aria-hidden="true">
      <path d="M6 3.500c4-1.800 8 1.800 13 0v9.500c-5 1.800-9-1.800-13 0Z" />
      {level === 2 ? <circle cx="12.500" cy="8.300" r="1.900" /> : null}
      <path d="M6 2.500v19" />
    </svg>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={styles.sheetBack} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className={styles.sheetHead}>
          <h2>{title}</h2>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="とじる">
            <Icon name="close" />
          </button>
        </header>
        <div className={styles.sheetBody}>{children}</div>
      </div>
    </div>
  );
}

/** ボールの絵（止まった絵） */
export function BallPicture({ id, size = 44 }: { id: BallId; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const c = canvas?.getContext("2d");
    if (!canvas || !c) return;
    const k = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = size * k;
    canvas.height = size * k;
    c.setTransform(k, 0, 0, k, 0, 0);
    drawBall(c, id, size / 2, size / 2, size * 0.27, 0.6, 1.1);
  }, [id, size]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}

export function Icon({ name }: { name: "retry" | "hint" | "play" | "map" | "lock" | "send" | "back" | "sound" | "close" | "plus" | "minus" }) {
  const paths: Record<typeof name, ReactNode> = {
    close: <path d="M6 6l12 12M18 6 6 18" />,
    plus: <path d="M12 5v14M5 12h14" />,
    minus: <path d="M5 12h14" />,
    retry: <path d="M5 12a7 7 0 1 0 2.200-5.100M5 4v4.200h4.200" />,
    hint: <path d="M9.500 18.500h5M10.300 21h3.400M8.200 13.800A6 6 0 1 1 15.800 13.800c-.8.7-1 1.400-1 2.200H9.200c0-.8-.2-1.500-1-2.200Z" />,
    play: <path d="M4.500 19c2-8 6-13 14.500-13.500M19 5.500l-4.500-1.700M19 5.500l-2.300 4.200M4.500 19a1.200 1.200 0 1 0 0-.01" />,
    map: <path d="M4 6.500 9 4.500l6 2 5-2v13l-5 2-6-2-5 2v-13ZM9 4.500v13M15 6.500v13" />,
    lock: <path d="M7 11V8.500a5 5 0 0 1 10 0V11M5.500 11h13v9h-13v-9Z" />,
    send: <path d="M4 12 20 4.500 15.500 20l-4-6.500L4 12ZM11.500 13.500 20 4.500" />,
    back: <path d="M15 5l-7 7 7 7" />,
    sound: <path d="M4.500 9.500h3.500l4.500-4v13l-4.500-4H4.500v-5ZM16 9a4 4 0 0 1 0 6M18.500 6.500a7.600 7.600 0 0 1 0 11" />,
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
