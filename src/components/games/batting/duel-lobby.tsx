"use client";

/** ロビーの「投げる」と「試合」：相手チームをえらぶ */
import { useEffect, useRef, type CSSProperties } from "react";
import { batOf } from "@/lib/games/batting/bats";
import type { ThemeId } from "@/lib/games/batting/cages";
import { GAME_STAMPS, type GameSave } from "@/lib/games/batting/pitching/game-record";
import { PITCHER_STAMPS, knownKinds, shownPitcherMedal, type PitcherSave } from "@/lib/games/batting/pitching/record";
import { TEAMS, teamOf, type TeamId } from "@/lib/games/batting/pitching/teams";
import { formOf, THROWS } from "@/lib/games/batting/pitching/throwing";
import { freshBats, type SaveData } from "@/lib/games/batting/progress";
import type { BatId } from "@/lib/games/batting/types";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import { BatPicture, Icon, MedalRow } from "./ui";
import type { DuelKind, Resume } from "./use-duel";

export type DuelSheetId = "throws" | "p-stamps" | "p-how" | "g-stamps" | "g-how";

/** 相手ごとの、これまでの成績（カードの下に出す） */
function Past({ kind, team, pitcher, games }: { kind: DuelKind; team: TeamId; pitcher: PitcherSave; games: GameSave }) {
  if (kind === "mound") {
    const r = pitcher.teams[team];
    return (
      <span className={styles.cageBest}>
        <MedalRow level={shownPitcherMedal(pitcher, team)} size={17} of={3} />
        <b>{r ? `${r.runs}点` : "--"}</b>
      </span>
    );
  }
  const v = games.teams[team];
  return (
    <span className={own.past} data-won={(v?.win ?? 0) > 0 || undefined}>
      {v ? (
        <>
          <b>{v.win}</b>勝<b>{v.lose}</b>敗{v.draw ? <><b>{v.draw}</b>分</> : null}
        </>
      ) : (
        "はじめて"
      )}
    </span>
  );
}

function pastText(kind: DuelKind, team: TeamId, { pitcher, game }: SaveData): string {
  if (kind === "mound") {
    const r = pitcher.teams[team];
    return r ? `。ベスト${r.runs}失点、三振${r.ks}` : "";
  }
  const v = game.teams[team];
  return v ? `。${v.win}勝${v.lose}敗${v.draw ? `${v.draw}引き分け` : ""}` : "";
}

type Props = {
  kind: DuelKind;
  save: SaveData;
  ready: boolean;
  faces: Map<TeamId, string>;
  pictures: Map<BatId, string>;
  sky: Record<ThemeId, string>;
  /** とちゅうの試合 */
  resume: Resume | null;
  onTeam: (id: TeamId) => void;
  onInnings: (n: 1 | 3) => void;
  onSheet: (s: DuelSheetId | "bats") => void;
  onStart: (more: boolean) => void;
};

export function DuelLobby({ kind, save, ready, faces, pictures, sky, resume, onTeam, onInnings, onSheet, onStart }: Props) {
  const row = useRef<HTMLDivElement>(null);
  const { pitcher, game } = save;
  const team = teamOf(pitcher.team);
  const { ace } = team;
  const bat = batOf(save.bat);
  const fresh = freshBats(save).length > 0;
  const isGame = kind === "game";
  useEffect(() => {
    const box = row.current;
    const card = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !card) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: card.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior: calm ? "auto" : "smooth" });
  }, [pitcher.team]);
  const stamps = isGame ? { got: game.stamps.length, all: GAME_STAMPS.length } : { got: pitcher.stamps.length, all: PITCHER_STAMPS.length };
  const seen = isGame ? game.seen : pitcher.seen;
  const throwing = `${formOf(pitcher.form).name}・${pitcher.hand === "right" ? "右投げ" : "左投げ"}`;
  return (
    <>
      {isGame ? (
        <div className={own.innings} role="group" aria-label="試合の長さ">
          {([[3, "3回", "じっくり"], [1, "1回だけ", "さくっと"]] as const).map(([n, name, lead]) => (
            <button key={n} type="button" aria-pressed={game.innings === n} onClick={() => game.innings === n || onInnings(n)}>
              {name}
              <small>{lead}</small>
            </button>
          ))}
        </div>
      ) : null}
      <div ref={row} className={styles.cages}>
        {TEAMS.map((t) => {
          const face = faces.get(t.id);
          return (
            <button key={t.id} type="button" className={`${styles.cageCard} ${own.teamCard}`} aria-pressed={pitcher.team === t.id} aria-label={`${t.name} つよさ${t.level}${pastText(kind, t.id, save)}`} onClick={() => onTeam(t.id)} style={{ "--sky": sky[t.theme] } as CSSProperties}>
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
              <Past kind={kind} team={t.id} pitcher={pitcher} games={game} />
            </button>
          );
        })}
      </div>
      <p className={styles.lead}>
        {isGame ? (
          <>
            エースの<b className={own.ace}>{ace.name}</b>：{ace.lead}
          </>
        ) : (
          team.lead
        )}
      </p>

      <div className={styles.shelf}>
        {isGame ? (
          <button type="button" onClick={() => onSheet("bats")} data-new={fresh || undefined}>
            {fresh ? <i>NEW</i> : null}
            <span className={styles.shelfBat}><BatPicture id={bat.id} pictures={pictures} /></span>
            <span>
              <small>バット</small>
              <b>{bat.name}</b>
            </span>
          </button>
        ) : (
          <button type="button" onClick={() => onSheet("throws")}>
            <span className={own.dots} aria-hidden="true">
              {THROWS.slice(0, 4).map((t) => (
                <i key={t.id} style={{ background: t.color }} />
              ))}
            </span>
            <span>
              <small>球種</small>
              <b>
                {knownKinds(pitcher, game.stamps.length).length}
                <em>/{THROWS.length}</em>
              </b>
            </span>
          </button>
        )}
        <button type="button" onClick={() => onSheet(isGame ? "g-stamps" : "p-stamps")}>
          <Icon name="stamp" />
          <span>
            <small>スタンプ</small>
            <b>
              {stamps.got}
              <em>/{stamps.all}</em>
            </b>
          </span>
        </button>
        <button type="button" onClick={() => onSheet(isGame ? "g-how" : "p-how")} data-new={!seen || undefined}>
          <Icon name="help" />
          <span>
            <small>はじめて？</small>
            <b>あそびかた</b>
          </span>
        </button>
      </div>

      <div className={own.go} data-two={(isGame && resume) ? true : undefined}>
        {isGame && resume ? (
          <button type="button" className={`${styles.mainButton} ${styles.startButton}`} onClick={() => onStart(true)} disabled={!ready}>
            つづきから
            <small>
              {teamOf(resume.foe).short}戦・{resume.inning}回{resume.half === "top" ? "表" : "裏"} {resume.them}-{resume.us}
            </small>
          </button>
        ) : null}
        <button type="button" className={`${isGame && resume ? styles.subButton : styles.mainButton} ${styles.startButton}`} onClick={() => onStart(false)} disabled={!ready}>
          {!ready ? "じゅんび中…" : isGame ? (resume ? "あたらしい試合" : "試合をはじめる") : "マウンドに上がる"}
          {ready ? <small>{isGame ? (resume ? `${team.short}戦・${game.innings}回` : `${throwing}・${save.hand === "right" ? "右打ち" : "左打ち"}${save.aim === "auto" ? "（かんたん）" : ""}`) : `3イニング・${throwing}${pitcher.ease ? "・おまかせ" : ""}`}</small> : null}
        </button>
      </div>
    </>
  );
}
