"use client";

import { useEffect, useRef, useState } from "react";
import { CAGES, cageOf, DERBY_MEDALS, type CageId } from "@/lib/games/batting/cages";
import { fenceAt } from "@/lib/games/batting/config";
import { boardOf, type FriendBook } from "@/lib/games/batting/friends";
import { countHomers, farthest, sumPoints, type GameMode, type Report } from "@/lib/games/batting/progress";
import { formatPoints, waysOf } from "@/lib/games/batting/score";
import type { AimMode, BallResult, BatId } from "@/lib/games/batting/types";
import type { BattingAudio } from "./audio";
import styles from "./batting.module.css";
import { FriendBox } from "./friends";
import { useCount } from "./hud";
import { BatPicture, Icon, MedalMark, MedalRow, StampMark, Tenth } from "./ui";

/** 打球マップ。上がセンター */
function SprayMap({ balls }: { balls: readonly BallResult[] }) {
  const at = (deg: number, r: number): string => {
    const a = (deg * Math.PI) / 180;
    return `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
  };
  const arc = Array.from({ length: 19 }, (_, i) => at(-45 + i * 5, fenceAt(((-45 + i * 5) * Math.PI) / 180)));
  const shown = balls.filter((b) => b.land);
  const best = shown.filter((b) => b.kind !== "foul").reduce<BallResult | null>((a, b) => (!a || b.carry > a.carry ? b : a), null);
  return (
    <svg viewBox="-92 -146 184 154" className={styles.map} role="img" aria-label={`打球マップ。ホームラン${countHomers(balls)}本`}>
      <path d={`M0 0L${arc.join("L")}Z`} className={styles.mapGrass} />
      {[60, 80].map((r) => (
        <path key={r} d={`M${at(-45, r)}A${r} ${r} 0 0 1 ${at(45, r)}`} className={styles.mapLine} />
      ))}
      <path d={`M0 0L${at(-45, 29)}A29 29 0 0 1 ${at(45, 29)}Z`} className={styles.mapDirt} />
      <path d={`M${arc.join("L")}`} className={styles.mapFence} />
      <path d={`M0 0L${arc[0]}M0 0L${arc[18]}`} className={styles.mapFoul} />
      {best ? <path d={`M0 0Q${(best.land!.x * 0.5).toFixed(1)} ${(best.land!.z * 0.72).toFixed(1)} ${best.land!.x.toFixed(1)} ${best.land!.z.toFixed(1)}`} className={styles.mapBest} /> : null}
      {shown.map((b, i) => (
        <circle key={i} cx={Math.max(-88, Math.min(88, b.land!.x))} cy={Math.max(-142, Math.min(4, b.land!.z))} r={b.kind === "homer" ? 3.8 : 2.9} data-kind={b.kind} className={styles.mapDot} style={{ animationDelay: `${0.5 + i * 0.045}s` }} />
      ))}
    </svg>
  );
}

/** つぎに気をつけること（いちばん効くものを1つだけ） */
export function adviceOf(balls: readonly BallResult[], aim: AimMode, mode: GameMode, cage: CageId): string {
  const swings = balls.filter((b) => b.err !== null);
  const takes = balls.length - swings.length;
  const misses = swings.filter((b) => b.kind === "miss").length;
  if (takes >= 5) return `見のがしが${takes}球。まよったら、思いきって振ってみよう。`;
  // 大きく外した数球に引っぱられないように、まんなかの値で見る
  const usual = swings.map((b) => b.err!).sort((a, b) => a - b)[swings.length >> 1] ?? 0;
  if (usual < -0.013) return "全体に、すこし早め。球をもうすこし引きつけてみよう。";
  if (usual > 0.013) return "全体に、すこしおそめ。気持ち早く振りはじめてみよう。";
  if (aim === "self" && misses >= 6) return "タイミングは合っています。球のとちゅうを見て、通る高さにバットを出してみよう。";
  if (aim === "self" && balls.filter((b) => b.kind === "ground").length >= 6) return "ゴロが多め。バットを、球の少し下に合わせると、上がりやすくなります。";
  const homers = countHomers(balls);
  const i = CAGES.findIndex((c) => c.id === cage);
  if (mode === "cage" && homers >= 8 && CAGES[i + 1]) return `絶好調！ つぎは「${CAGES[i + 1]!.name}」に挑戦してみよう。`;
  if (aim === "auto" && homers >= 10) return "名人の打ちっぷり！「ねらって打つ」なら、点が3倍です。";
  const ways = waysOf(balls);
  if (ways.length === 2 && !balls.some((b) => b.wide)) return `あと${ways.includes("left") ? (ways.includes("center") ? "右" : "まんなか") : "左"}へ1本で「広角打法」！ 内角は早めに、外角はおそめに振ると、左右へ飛びます。`;
  if (homers >= 3 && ways.length === 1) return "ホームランの向きが、同じほうに集まっています。内角は早めに、外角はおそめに振ってみよう。";
  if (balls.every((b) => b.hits.length === 0)) return "いいタイミング！ 引っぱって太鼓、流して鐘もねらってみよう。";
  return "いいタイミングです。この調子！";
}

export type Finished = { key: number; mode: GameMode; cage: CageId; title: string; /** 遊んだ日 */ date: string; aim: AimMode; balls: BallResult[]; report: Report };

export function ResultCard({ f, audio, pictures, hidden, book, posted, onFriends, onShare, onWatch, onAgain, onLobby }: { f: Finished; audio: BattingAudio | null; pictures: Map<BatId, string>; /** リプレイを見ているあいだは、かくす */ hidden: boolean; /** フレンドの記録（まだ読めていなければ null） */ book: FriendBook | null; /** もうSNSにのせたか */ posted: boolean; onFriends: () => void; onShare: () => void; onWatch: (() => void) | null; onAgain: () => void; onLobby: () => void }) {
  const { balls, report, mode } = f;
  const total = sumPoints(balls);
  const homers = countHomers(balls);
  const [go, setGo] = useState(false);
  const score = useCount(go ? (mode === "derby" ? homers * 10 : total) : 0, 1100);
  const far = farthest(balls);
  const just = balls.filter((b) => b.just).length;
  const fair = balls.filter((b) => b.land && b.kind !== "foul").length;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setGo(true), 260);
    const { medal, newStamps } = report;
    if (audio) {
      audio.result(report.best || medal > 0, Math.min(2, medal));
      newStamps.slice(0, 8).forEach((_, i) => audio.stamp(1.75 + i * 0.16));
    }
    return () => window.clearTimeout(t);
  }, [audio, report]);

  // リプレイからもどってきたら、カードにフォーカスをもどす
  useEffect(() => {
    if (!hidden) box.current?.focus({ preventScroll: true });
  }, [hidden]);

  const goals: readonly number[] | null = mode === "cage" ? cageOf(f.cage).medals : mode === "derby" ? DERBY_MEDALS : null;
  const next = goals && report.medal < goals.length ? goals[report.medal]! : null;
  const now = mode === "derby" ? homers : total;
  const unit = mode === "derby" ? "本" : "点";
  return (
    <div className={styles.resultBack} data-hidden={hidden || undefined} inert={hidden}>
      <div ref={box} className={styles.result} role="dialog" aria-label="けっか" tabIndex={-1}>
        <div className={styles.resultScroll}>
          <p className={styles.resultTitle}>{f.title}</p>
          <div className={styles.resultScore}>
            {mode === "daily" ? null : (
              <span className={styles.resultMedal} data-on={report.medal > 0 || undefined} data-level={report.medal}>
                <MedalMark level={report.medal} size={62} />
              </span>
            )}
            <p>
              <b>{mode === "derby" ? Math.round(score / 10) : formatPoints(score)}</b>
              <small>{unit}</small>
            </p>
          </div>
          <p className={styles.resultBest} data-best={report.best || undefined}>
            {report.best ? (report.before === null ? "はじめての記録！" : `自己ベスト！ ${unit === "点" ? `＋${formatPoints(now - report.before)}点` : `まえは${report.before}本`}`) : report.before !== null ? `ベスト ${formatPoints(report.before)}${unit}` : "\u00a0"}
          </p>
          {goals ? (
            <p className={styles.resultNext}>
              <MedalRow level={report.medal} />
              {next === null ? "いちばん上の、プラチナメダル！！" : `つぎのメダルまで、あと${formatPoints(next - now)}${unit}`}
            </p>
          ) : null}

          <div className={styles.resultBody}>
            <div className={styles.mapSide}>
              <SprayMap balls={balls} />
              {onWatch ? (
                <button type="button" className={styles.watch} onClick={onWatch}>
                  <Icon name="play" />
                  きょうの1本
                </button>
              ) : null}
            </div>
            <dl className={styles.stats}>
              <div><dt>ホームラン</dt><dd>{homers}<small>本</small></dd></div>
              <div><dt>いちばん遠く</dt><dd>{far ? <Tenth value={far} /> : "--"}<small>m</small></dd></div>
              <div><dt>ジャスト</dt><dd>{just}<small>回</small></dd></div>
              <div><dt>前に飛んだ</dt><dd>{fair}<small>/{balls.length}</small></dd></div>
            </dl>
          </div>
          {book ? <FriendBox book={book} board={boardOf(mode, f.cage)} before={report.before} now={now} onOpen={onFriends} /> : null}
          <p className={styles.advice}>{adviceOf(balls, f.aim, mode, f.cage)}</p>

          {report.newStamps.length ? (
            <section className={styles.news}>
              <h3>あたらしいスタンプ</h3>
              <ul>
                {report.newStamps.map((s, i) => (
                  <li key={s.id} style={{ animationDelay: `${1.65 + Math.min(i, 8) * 0.16}s` }}>
                    <StampMark stamp={s} on fresh />
                    <small>{s.name}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {report.newBats.map((b) => (
            <p key={b.id} className={styles.newBat}>
              <BatPicture id={b.id} pictures={pictures} />
              <span>
                <small>あたらしいバットがとどいた！</small>
                <b>{b.name}</b>
              </span>
            </p>
          ))}
        </div>
        <footer className={styles.resultFoot} data-three>
          <button type="button" className={styles.showButton} onClick={onShare} disabled={posted}>
            <Icon name="send" />
            {posted ? "見せた" : "見せる"}
          </button>
          <button type="button" className={styles.subButton} onClick={onLobby}>
            打席をえらぶ
          </button>
          <button type="button" className={styles.mainButton} onClick={onAgain}>
            <Icon name="retry" />
            もう1ゲーム
          </button>
        </footer>
      </div>
    </div>
  );
}
