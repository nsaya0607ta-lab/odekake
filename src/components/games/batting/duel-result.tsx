"use client";

/** 試合の結果（投げるだけの3イニングと、表と裏のある試合） */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { type Game, score } from "@/lib/games/batting/pitching/game";
import type { GameDiary, GameStamp } from "@/lib/games/batting/pitching/game-record";
import { foeOf, INNINGS, type Turn } from "@/lib/games/batting/pitching/match";
import { pitcherAdvice, type PitcherStamp } from "@/lib/games/batting/pitching/record";
import { teamOf } from "@/lib/games/batting/pitching/teams";
import { FRAME, throwOf, THROWS, type ThrowSpec } from "@/lib/games/batting/pitching/throwing";
import type { BatId } from "@/lib/games/batting/types";
import type { BattingAudio } from "./audio";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import { LineScore } from "./duel-hud";
import type { GameFinished, MoundFinished } from "./use-duel";
import { BatPicture, MedalMark, MedalRow, StampMark } from "./ui";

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

type Row = { inning: number; name: string; what: string; good: boolean; scored: number };

/** あたらしいスタンプ・球・打席ごとの記録・下のボタンは、どちらの結果も同じ */
function Frame({ audio, good, medal, stamps, throws, books, onAgain, onLobby, extra, children }: { audio: BattingAudio | null; good: boolean; medal: number; stamps: readonly (PitcherStamp | GameStamp)[]; throws: readonly ThrowSpec[]; books: readonly { title: string; rows: readonly Row[] }[]; onAgain: () => void; onLobby: () => void; extra?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [book, setBook] = useState(false);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    if (!audio) return;
    audio.result(good, medal);
    stamps.slice(0, 8).forEach((_, i) => audio.stamp(1.75 + i * 0.16));
  }, [audio, good, medal, stamps]);
  return (
    <div className={styles.resultBack}>
      <div ref={box} className={styles.result} role="dialog" aria-label="けっか" tabIndex={-1}>
        <div className={styles.resultScroll}>
          {children}

          {stamps.length ? (
            <section className={styles.news}>
              <h3>あたらしいスタンプ</h3>
              <ul>
                {stamps.map((s, i) => (
                  <li key={s.id} style={{ animationDelay: `${1.65 + Math.min(i, 8) * 0.16}s` }}>
                    <StampMark stamp={s} on fresh />
                    <small>{s.name}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {throws.map((t) => (
            <p key={t.id} className={`${styles.newBat} ${own.newThrow}`}>
              <i style={{ background: t.color }} aria-hidden="true" />
              <span>
                <small>あたらしい球をおぼえた！</small>
                <b>{t.name}</b>
                <small>{t.lead}</small>
              </span>
            </p>
          ))}
          {extra}

          <section className={own.book}>
            <button type="button" aria-expanded={book} onClick={() => setBook(!book)}>
              打席ごとの記録
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {book
              ? books.map((b) => (
                  <div key={b.title}>
                    {books.length > 1 ? <h3>{b.title}</h3> : null}
                    <ol>
                      {b.rows.map((r, i) => (
                        <li key={i} data-good={r.good || undefined} data-first={(i === 0 || b.rows[i - 1]!.inning !== r.inning) || undefined}>
                          <small>{r.inning}回</small>
                          <span>{r.name}</span>
                          <b>{r.what}</b>
                          {r.scored ? <em>{r.scored}点</em> : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))
              : null}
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

type Props = { audio: BattingAudio | null; onAgain: () => void; onLobby: () => void };

/** 投げるだけの3イニングの結果 */
export function MoundResult({ f, ...rest }: Props & { f: MoundFinished }) {
  const { match: m, turns, report, diary } = f;
  const team = foeOf(m);
  const next = (team.medals as readonly number[])[report.medal] ?? null;
  const n = Math.max(1, turns.length);
  const title = m.runs === 0 && m.line.length === INNINGS ? (m.tally.hits === 0 ? (m.tally.walks === 0 ? "パーフェクト！！" : "ノーヒットノーラン！！") : "完封！") : report.medal ? "ナイスピッチング！" : "おつかれさま！";
  return (
    <Frame {...rest} good={report.best || report.medal > 0} medal={Math.min(2, report.medal)} stamps={report.newStamps} throws={report.newThrows} books={[{ title: "", rows: diary.book }]}>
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
        <MedalRow level={report.medal} of={3} />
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
    </Frame>
  );
}

/** ひとことアドバイス（いちばん効くものを1つだけ） */
function gameAdvice(g: Game, d: GameDiary, top: readonly Turn[], bottom: readonly Turn[]): string {
  const { us, foe } = score(g);
  const balls = bottom.filter((t) => t.reaction.swing && (t.call === "swing" || t.finish === "out") && (Math.abs(t.pitch.x) > FRAME.x + 0.03 || t.pitch.y < FRAME.low - 0.03 || t.pitch.y > FRAME.high + 0.03)).length;
  const looks = bottom.filter((t) => t.finish === "looking").length;
  const swings = Math.max(1, bottom.filter((t) => t.reaction.swing).length);
  const miss = bottom.filter((t) => t.call === "swing").length;
  if (us > foe) return d.homers ? "投げて、打っての、いい試合でした！ つぎの相手にも、どうぞ。" : "しっかり守って、つなぐ野球で勝ちました！";
  if (foe >= 4) return pitcherAdvice(g.top, top);
  if (balls >= 3 && balls / swings > 0.24) return "ボール球を振らされています。わくから外れる球は、見おくろう。フォアボールも、ヒットと同じくらいうれしい。";
  if (looks >= 2) return "見のがし三振が多めです。追いこまれたら、はしの球にも手を出そう。";
  if (miss / swings > 0.45) return "空振りが多めです。「ミート」に切りかえると、バットに当てやすくなります。";
  if (d.hits >= 3) return "ヒットは出ています。ランナーがいるときに「フルスイング」で、大きいのをねらってみよう。";
  return "投手の球の速さは、体が少しずつおぼえます。はじめの1球は、よく見てみよう。";
}

/** 表と裏のある試合の結果 */
export function GameResult({ f, pictures, ...rest }: Props & { f: GameFinished; pictures: Map<BatId, string> }) {
  const { game: g, diary: d, top, bottom, report } = f;
  const { us, foe } = score(g);
  const team = teamOf(g.foe);
  const won = g.end?.winner === "us";
  const draw = g.end?.winner === "draw";
  const v = report.save.teams[g.foe]!;
  const t = g.top.tally;
  const row = report.save.row;
  const title = won ? (g.end?.how === "walkoff" ? "サヨナラ勝ち！！" : g.end?.how === "mercy" ? "コールド勝ち！" : foe === 0 ? "完封勝ち！" : "勝利！") : draw ? "引き分け" : g.end?.how === "mercy" ? "コールド負け…" : us + 1 === foe ? "あと1点…！" : "つぎは、勝とう！";
  return (
    <Frame
      {...rest}
      good={won}
      medal={won ? Math.min(2, team.level - 1) : 0}
      stamps={report.newStamps}
      throws={f.newThrows}
      books={[{ title: `${team.short}の攻撃`, rows: d.book.filter((b) => b.half === "top") }, { title: "フレブルの攻撃", rows: d.book.filter((b) => b.half === "bottom") }]}
      extra={f.newBats.map((b) => (
        <p key={b.id} className={styles.newBat}>
          <BatPicture id={b.id} pictures={pictures} />
          <span>
            <small>あたらしいバットがとどいた！</small>
            <b>{b.name}</b>
            <small>{b.lead}</small>
          </span>
        </p>
      ))}
    >
      <p className={styles.resultTitle}>{team.name} 戦</p>
      <div className={own.final} data-won={won || undefined} role="img" aria-label={`${team.short} ${foe}、フレブル ${us}`}>
        <p>
          <small>{team.short}</small>
          <b>{foe}</b>
        </p>
        <i>-</i>
        <p data-us>
          <small>フレブル</small>
          <b>{us}</b>
        </p>
      </div>
      <p className={styles.resultBest} data-best={won || undefined}>
        {title}
      </p>
      <p className={own.versus}>
        {team.short}と <b>{v.win}</b>勝<b>{v.lose}</b>敗{v.draw ? <><b>{v.draw}</b>分</> : null}
        {row >= 2 ? <em>{row}連勝中！</em> : null}
      </p>
      <LineScore g={g} />
      <div className={styles.resultBody}>
        <dl className={styles.stats}>
          <div><dt>打ったヒット</dt><dd>{d.hits}<small>本</small></dd></div>
          <div><dt>ホームラン</dt><dd>{d.homers}<small>本</small></dd></div>
          <div><dt>いちばん遠く</dt><dd>{d.far ? Math.round(d.far) : "--"}<small>m</small></dd></div>
        </dl>
        <dl className={styles.stats}>
          <div><dt>とった三振</dt><dd>{t.ks}<small>こ</small></dd></div>
          <div><dt>打たれたヒット</dt><dd>{t.hits}<small>本</small></dd></div>
          <div><dt>最高球速</dt><dd>{t.top}<small>km/h</small></dd></div>
        </dl>
      </div>
      <p className={styles.advice}>{gameAdvice(g, d, top, bottom)}</p>
    </Frame>
  );
}
