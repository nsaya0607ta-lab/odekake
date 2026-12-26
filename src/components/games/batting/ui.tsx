"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Medal, Stamp } from "@/lib/games/batting/progress";
import type { GameStamp } from "@/lib/games/batting/pitching/game-record";
import type { PitcherStamp } from "@/lib/games/batting/pitching/record";
import type { BatId } from "@/lib/games/batting/types";
import styles from "./batting.module.css";

export type IconName = "back" | "close" | "pause" | "gear" | "help" | "stamp" | "lock" | "retry" | "play" | "wind" | "friends" | "send";

export function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    back: <path d="M15 5l-7 7 7 7" />,
    close: <path d="M6 6l12 12M18 6 6 18" />,
    pause: <path d="M8.500 5.500v13M15.500 5.500v13" />,
    gear: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800v4.400M9 14.800v4.400" />,
    help: <path d="M8.600 9a3.500 3.500 0 1 1 5.200 3c-1.300.8-1.800 1.400-1.800 2.700M12 18.400v.1" />,
    stamp: <path d="M5 20h14M6.500 16.500h11v-3h-3.700c-.7-1.500.9-3.200.9-5.500a2.700 2.700 0 0 0-5.400 0c0 2.300 1.600 4 .9 5.500H6.500v3Z" />,
    lock: <path d="M7 11V8.500a5 5 0 0 1 10 0V11M5.500 11h13v9h-13v-9Z" />,
    retry: <path d="M5 12a7 7 0 1 0 2.200-5.100M5 4v4.200h4.200" />,
    play: <path d="M8 5.500v13l10.500-6.500L8 5.500Z" />,
    friends: <path d="M8.700 11.200a3.100 3.100 0 1 0 0-6.200 3.100 3.100 0 0 0 0 6.200ZM2.800 19c.3-3.300 2.600-5.300 5.900-5.300s5.600 2 5.900 5.300M15.300 5.200a3 3 0 0 1 0 5.800M17.300 14c2.300.6 3.700 2.300 3.900 5" />,
    send: <path d="M12 15V4.500M7.800 8.500 12 4.300l4.200 4.200M5 12.500V19h14v-6.500" />,
    wind: <path d="M3.500 9h10a2.700 2.700 0 1 0-2.600-3.500M3.500 13h14a2.700 2.700 0 1 1-2.600 3.500M3.500 17h6.500" />,
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.300" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function Sheet({ title, onClose, children, wide, tall }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; tall?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "Tab") {
        // 開いているあいだは、シートの中だけをまわる
        const list = ref.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input, textarea");
        if (!list?.length) return;
        const first = list[0]!;
        const last = list[list.length - 1]!;
        const at = document.activeElement;
        if (e.shiftKey ? at === first || at === ref.current : at === last) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={styles.sheetBack} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={styles.sheet} data-wide={wide || undefined} data-tall={tall || undefined} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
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

export const MEDAL_NAME = ["メダルなし", "銅メダル", "銀メダル", "金メダル", "プラチナメダル"] as const;

/** 1まいのメダル（ふちがギザギザの、おみせのメダル） */
export function MedalMark({ level, size = 22, dim }: { level: Medal; size?: number; dim?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={styles.medal} data-level={level} data-dim={dim || undefined} role={dim ? undefined : "img"} aria-label={dim ? undefined : MEDAL_NAME[level]} aria-hidden={dim || undefined}>
      <circle cx="20" cy="20" r="17" className={styles.medalRim} strokeDasharray="4.450 4.450" />
      {level === 4 ? <circle cx="20" cy="20" r="17" className={styles.medalGlow} strokeDasharray="4.450 13.350" /> : null}
      <circle cx="20" cy="20" r="14.500" className={styles.medalFace} />
      {/* プラチナは、宝石のように、光る面がある */}
      {level === 4 ? <path d="M20 20 14.450 6.600A14.500 14.500 0 0 1 25.550 6.600ZM20 20 33.400 25.550A14.500 14.500 0 0 1 25.550 33.400ZM20 20 6.600 25.550A14.500 14.500 0 0 1 6.600 14.450Z" className={styles.medalShine} /> : null}
      <circle cx="20" cy="20" r="11" className={styles.medalLine} />
      {/* 交差したバットとボール */}
      <path d="M13.500 26.500 25 14.500M26.500 26.500 15 14.500" className={styles.medalBat} />
      <circle cx="20" cy="13.400" r="2.500" className={styles.medalBall} />
    </svg>
  );
}

/** 取ったメダルと、まだのメダル。投げるほうのメダルは、金まで（of = 3） */
export function MedalRow({ level, size = 20, of = 4 }: { level: Medal; size?: number; of?: 3 | 4 }) {
  return (
    <span className={styles.medalRow} data-of={of} role="img" aria-label={MEDAL_NAME[level]}>
      {([1, 2, 3, 4] as const).slice(0, of).map((m) => (
        <MedalMark key={m} level={level >= m ? m : 0} size={size} dim />
      ))}
    </span>
  );
}

const GLYPH: Record<string, string> = {
  "t-machine": "機", "t-taiko": "鼓", "t-bell": "鐘", "t-balloonA": "風", "t-balloonB": "船", "t-screen": "板", "t-board": "的", "t-neko": "福", "t-daruma": "起", "t-tako": "八", "t-wheel": "輪",
  "p-look": "見", "p-fish": "釣", "p-three": "三", "p-clean": "凡", "p-double": "併", "p-pinch": "満", "p-just": "針", "p-top": "145", "p-colors": "色", "p-k5": "K5", "p-k8": "K8", "p-shut": "封", "p-nohit": "無", "p-perfect": "完", "p-teams": "旅",
  "g-first": "勝", "g-come": "逆", "g-walk": "別", "g-shut": "零", "g-close": "逃", "g-extra": "延", "g-mercy": "倒", "g-grand": "満", "g-hr3": "花", "g-two": "刀", "g-big": "攻", "g-row3": "連", "g-all": "天",
  "f-first": "初", "f-row3": "三", "f-130": "130", "f-140": "140", "f-twin": "双", "f-wide": "広", "f-oppo": "流", "f-liner": "弾", "f-moon": "月", "f-all": "全", "f-catch": "犬", "f-100": "百", "f-cages": "巡", "f-days3": "日",
};
const LABEL: Record<string, string> = { c70: "70", c90: "90", cmix: "変化", c110: "110", c130: "130", c150: "150", c160: "160", cany: "？", derby: "祭", neko: "猫", usagi: "兎", shiba: "柴", kuma: "熊", tora: "虎" };

/** 朱肉でおした、まるいスタンプ */
export function StampMark({ stamp, on, fresh }: { stamp: Pick<Stamp, "id" | "group"> | PitcherStamp | GameStamp; on: boolean; fresh?: boolean }) {
  const [, where, level] = stamp.id.split("-");
  const medal = stamp.group === "medal" || stamp.group === "win";
  const text = medal ? LABEL[where!]! : GLYPH[stamp.id]!;
  // おした向きは、スタンプごとに少しずつちがう
  const tilt = ((stamp.id.length * 37 + stamp.id.charCodeAt(2) * 11) % 21) - 10;
  return (
    <span className={styles.stamp} data-on={on || undefined} data-fresh={fresh || undefined} data-level={medal ? (level ?? "3") : undefined} style={{ rotate: on ? `${tilt}deg` : undefined }} aria-hidden="true">
      <svg viewBox="0 0 60 60">
        <circle cx="30" cy="30" r="27" />
        <circle cx="30" cy="30" r="22.500" strokeWidth="1.400" />
        <text x="30" y={medal ? 32 : 31} textAnchor="middle" dominantBaseline="central" fontSize={medal ? (text.length > 2 ? 17 : 20) : text.length > 2 ? 18 : text.length > 1 ? 24 : 29}>
          {text}
        </text>
        {medal ? (
          <text x="30" y="16.500" textAnchor="middle" dominantBaseline="central" fontSize="9">
            {level ? ["", "銅", "銀", "金", "白金"][Number(level)] : "勝"}
          </text>
        ) : null}
      </svg>
    </span>
  );
}

/** バットの絵。まだ持っていないときは影だけ */
export function BatPicture({ id, pictures, shadow }: { id: BatId; pictures: Map<BatId, string>; shadow?: boolean }) {
  const src = pictures.get(id);
  if (!src) return null;
  // その場で描いた絵（data URL）なので、next/image は使わない
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" draggable={false} data-shadow={shadow || undefined} />;
}

/** 137.4 のような数。手書きの字は小数点がせまくて読みちがえやすいので、点のまわりをあける */
export function Tenth({ value }: { value: number }) {
  const [whole, rest] = value.toFixed(1).split(".");
  return (
    <>
      {whole}
      <span className={styles.tenth}>.{rest}</span>
    </>
  );
}
