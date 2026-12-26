"use client";

/** ピッチャーの試合の結果 */
import { useEffect, useRef, useState } from "react";
import { INNINGS, type Turn } from "@/lib/games/batting/pitching/match";
import { pitcherAdvice } from "@/lib/games/batting/pitching/record";
import { teamOf } from "@/lib/games/batting/pitching/teams";
import { FRAME, throwOf, THROWS } from "@/lib/games/batting/pitching/throwing";
import type { BattingAudio } from "./audio";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import type { DuelFinished } from "./use-duel";
import { MedalMark, MedalRow, StampMark } from "./ui";

/** 投げたコース（ピッチャーから見た向き）。打たれた球は、赤いわく */
function Courses({ turns }: { turns: readonly Turn[] }) {
  const X = (x: number) => 80 - x * 100;
  const Y = (y: number) => 138 - y * 100;
  const hits = turns.filter((t) => t.finish === "hit").length;
  return (
    <svg viewBox="0 0 160 132" className={own.courses} role="img" aria-label={`投げたコース。${turns.length}球のうち、打たれたのは${hits}球`}>
      <rect x={X(FRAME.x)} y={Y(FRAME.high)} width={FRAME.x * 200} height={(FRAME.high - FRAME.low) * 100} className={own.frame} />
      <path d={`M68 126h24v-3l-12-5-12 5Z`} fill="#fff" opacity=".85" />
      {turns.map((t, i) => {
        const cx = Math.max(6, Math.min(154, X(t.pitch.x)));
        const cy = Math.max(6, Math.min(122, Y(t.pitch.y)));
        const hit = t.finish === "hit";
        return <circle key={i} cx={cx} cy={cy} r={hit ? 5.500 : 4} fill={throwOf(t.pitch.kind).color} data-hit={hit || undefined} className={own.course} style={{ animationDelay: `${0.4 + i * 0.02}s` }} />;
      })}
    </svg>
  );
}

export function DuelResult({ f, audio, onAgain, onLobby }: { f: DuelFinished; audio: BattingAudio | null; onAgain: () => void; onLobby: () => void }) {
  const { match: m, turns, report, diary } = f;
  const team = teamOf(m.team);
  const box = useRef<HTMLDivElement>(null);
  const [book, setBook] = useState(false);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    if (!audio) return;
    audio.result(report.best || report.medal > 0, Math.min(2, report.medal));
    report.newStamps.slice(0, 8).forEach((_, i) => audio.stamp(1.75 + i * 0.16));
  }, [audio, report]);
  const next = (team.medals as readonly number[])[report.medal] ?? null;
  const n = Math.max(1, turns.length);
  const title = m.runs === 0 && m.line.length === INNINGS ? (m.tally.hits === 0 ? (m.tally.walks === 0 ? "パーフェクト！！" : "ノーヒットノーラン！！") : "完封！") : report.medal ? "ナイスピッチング！" : "おつかれさま！";
  return (
    <div className={styles.resultBack}>
      <div ref={box} className={styles.result} role="dialog" aria-label="けっか" tabIndex={-1}>
        <div className={styles.resultScroll}>
          <p className={styles.resultTitle}>{team.name} 戦</p>
          <div className={styles.resultScore}>
            <span className={styles.resultMedal} data-on={report.medal > 0 || undefined}>
              <MedalMark level={report.medal} size={62} />
            </span>
            <p>
              <b>{m.runs}</b>
              <small>失点</small>
            </p>
          </div>
          <p className={styles.resultBest} data-best={(report.best && report.medal > 0) || undefined}>
            {title}
            {report.best && report.before ? " 自己ベスト！" : report.before && !report.best ? ` ベスト ${report.before.runs}失点・三振${report.before.ks}` : ""}
          </p>
          <p className={styles.resultNext}>
            <MedalRow level={report.medal} />
            {next === null ? "金メダルの投球！" : `つぎのメダルは、${next ? `${next}失点まで` : "0点におさえる"}`}
          </p>

          <table className={own.line}>
            <thead>
              <tr>
                <th scope="col">回</th>
                {Array.from({ length: INNINGS }, (_, i) => (
                  <th key={i} scope="col">
                    {i + 1}
                  </th>
                ))}
                <th scope="col">計</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{team.short}</th>
                {Array.from({ length: INNINGS }, (_, i) => (
                  <td key={i} data-hurt={(m.line[i] ?? 0) > 0 || undefined}>
                    {m.line[i] ?? "-"}
                  </td>
                ))}
                <td>{m.runs}</td>
              </tr>
            </tbody>
          </table>

          <div className={styles.resultBody}>
            <div>
              <Courses turns={turns} />
              <ul className={own.legend} aria-label="投げた球の数">
                {THROWS.filter((t) => turns.some((x) => x.pitch.kind === t.id)).map((t) => (
                  <li key={t.id}>
                    <i style={{ background: t.color }} />
                    {t.short}
                    <b>{turns.filter((x) => x.pitch.kind === t.id).length}</b>
                  </li>
                ))}
              </ul>
            </div>
            <dl className={styles.stats}>
              <div><dt>三振</dt><dd>{m.tally.ks}<small>こ</small></dd></div>
              <div><dt>打たれたヒット</dt><dd>{m.tally.hits}<small>本</small></dd></div>
              <div><dt>フォアボール</dt><dd>{m.tally.walks}<small>こ</small></dd></div>
              <div><dt>球数</dt><dd>{m.tally.pitches}<small>球</small></dd></div>
              <div><dt>最高球速</dt><dd>{m.tally.top}<small>km/h</small></dd></div>
              <div><dt>ナイスリリース</dt><dd>{Math.round((m.tally.perfect / n) * 100)}<small>%</small></dd></div>
            </dl>
          </div>
          <p className={styles.advice}>{pitcherAdvice(m, turns)}</p>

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
          {report.newThrows.map((t) => (
            <p key={t.id} className={`${styles.newBat} ${own.newThrow}`}>
              <i style={{ background: t.color }} aria-hidden="true" />
              <span>
                <small>あたらしい球をおぼえた！</small>
                <b>{t.name}</b>
                <small>{t.lead}</small>
              </span>
            </p>
          ))}

          <section className={own.book}>
            <button type="button" aria-expanded={book} onClick={() => setBook(!book)}>
              打席ごとの記録
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {book ? (
              <ol>
                {diary.book.map((b, i) => (
                  <li key={i} data-good={b.good || undefined} data-first={(i === 0 || diary.book[i - 1]!.inning !== b.inning) || undefined}>
                    <small>{b.inning}回</small>
                    <span>{b.name}</span>
                    <b>{b.what}</b>
                    {b.scored ? <em>{b.scored}点</em> : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </section>
        </div>
        <footer className={styles.resultFoot}>
          <button type="button" className={styles.subButton} onClick={onLobby}>
            相手をえらぶ
          </button>
          <button type="button" className={styles.mainButton} onClick={onAgain}>
            もう1試合
          </button>
        </footer>
      </div>
    </div>
  );
}
