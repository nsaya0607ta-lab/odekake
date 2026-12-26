"use client";

/** ロビーの「投げる」：相手チームをえらぶ */
import { useEffect, useRef, type CSSProperties } from "react";
import { PITCHER_STAMPS, knownKinds, shownPitcherMedal, type PitcherSave } from "@/lib/games/batting/pitching/record";
import { TEAMS, teamOf, type TeamId } from "@/lib/games/batting/pitching/teams";
import { THROWS } from "@/lib/games/batting/pitching/throwing";
import type { ThemeId } from "@/lib/games/batting/cages";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import { Icon, MedalRow } from "./ui";

export type DuelSheetId = "throws" | "p-stamps" | "p-how";

export function DuelLobby({ save, ready, faces, sky, onTeam, onSheet, onStart }: { save: PitcherSave; ready: boolean; faces: Map<TeamId, string>; sky: Record<ThemeId, string>; onTeam: (id: TeamId) => void; onSheet: (s: DuelSheetId) => void; onStart: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  const team = teamOf(save.team);
  useEffect(() => {
    const box = row.current;
    const card = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !card) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: card.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior: calm ? "auto" : "smooth" });
  }, [save.team]);
  return (
    <>
      <div ref={row} className={styles.cages}>
        {TEAMS.map((t) => {
          const r = save.teams[t.id];
          const face = faces.get(t.id);
          return (
            <button key={t.id} type="button" className={`${styles.cageCard} ${own.teamCard}`} aria-pressed={save.team === t.id} aria-label={`${t.name} つよさ${t.level}${r ? ` ベスト${r.runs}失点、三振${r.ks}` : ""}`} onClick={() => onTeam(t.id)} style={{ "--sky": sky[t.theme] } as CSSProperties}>
              <span className={own.face}>
                {/* その場で描いた絵（data URL）なので、next/image は使わない */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {face ? <img src={face} alt="" draggable={false} /> : null}
              </span>
              <span className={styles.cageName}>{t.short}</span>
              <span className={styles.cageLevel} aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => (
                  <i key={n} data-on={n <= t.level || undefined} />
                ))}
              </span>
              <span className={styles.cageBest}>
                <MedalRow level={shownPitcherMedal(save, t.id)} size={17} />
                <b>{r ? `${r.runs}点` : "--"}</b>
              </span>
            </button>
          );
        })}
      </div>
      <p className={styles.lead}>{team.lead}</p>

      <div className={styles.shelf}>
        <button type="button" onClick={() => onSheet("throws")}>
          <span className={own.dots} aria-hidden="true">
            {THROWS.slice(0, 4).map((t) => (
              <i key={t.id} style={{ background: t.color }} />
            ))}
          </span>
          <span>
            <small>球種</small>
            <b>
              {knownKinds(save).length}
              <em>/{THROWS.length}</em>
            </b>
          </span>
        </button>
        <button type="button" onClick={() => onSheet("p-stamps")}>
          <Icon name="stamp" />
          <span>
            <small>スタンプ</small>
            <b>
              {save.stamps.length}
              <em>/{PITCHER_STAMPS.length}</em>
            </b>
          </span>
        </button>
        <button type="button" onClick={() => onSheet("p-how")} data-new={!save.seen || undefined}>
          <Icon name="help" />
          <span>
            <small>はじめて？</small>
            <b>あそびかた</b>
          </span>
        </button>
      </div>

      <button type="button" className={`${styles.mainButton} ${styles.startButton}`} onClick={onStart} disabled={!ready}>
        {ready ? "マウンドに上がる" : "じゅんび中…"}
        {ready ? <small>3イニング・{save.hand === "right" ? "右投げ" : "左投げ"}{save.ease ? "・おまかせリリース" : ""}</small> : null}
      </button>
    </>
  );
}
