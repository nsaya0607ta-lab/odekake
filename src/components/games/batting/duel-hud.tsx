"use client";

/** ピッチャーの試合の、画面の表示（点・カウント・球種ボタン・審判の声） */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Guess } from "@/lib/games/batting/pitching/batter-ai";
import { batterOf, INNINGS, type Match, type Turn } from "@/lib/games/batting/pitching/match";
import { turnNote } from "@/lib/games/batting/pitching/record";
import { TYPE_NAME } from "@/lib/games/batting/pitching/teams";
import { PERFECT, throwOf } from "@/lib/games/batting/pitching/throwing";
import type { PitchKind } from "@/lib/games/batting/types";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import { Icon } from "./ui";

export type DuelState = {
  match: Match;
  kind: PitchKind;
  /** おまかせリリース */
  ease: boolean;
  step: "wait" | "aim" | "windup" | "pitch" | "field";
  holding: boolean;
  guess: Guess | null;
  bubble: { x: number; y: number } | null;
  /** 投げた球 */
  thrown: { id: number; turn: Turn } | null;
  /** 大きな声（ストライク！ など） */
  shout: { id: number; text: string; tone: "good" | "bad" | "plain"; big: boolean } | null;
  note: { id: number; text: string; scored: number; good: boolean } | null;
  /** 打席に入った人の名前を、大きく出す */
  enter: number;
  change: { id: number; inning: number; lost: number } | null;
};

const PACE = { fast: "速い球ねらい", slow: "おそい球ねらい" } as const;
const GRADE = { perfect: "ナイスリリース！", good: "", off: "", wild: "すっぽぬけ！" } as const;

/** 塁のランナー（ホームから見た形） */
function Bases({ m }: { m: Match }) {
  const on = m.bases.map(Boolean);
  const names = ["1塁", "2塁", "3塁"].filter((_, i) => on[i]);
  return (
    <svg viewBox="0 0 44 34" className={own.bases} role="img" aria-label={names.length === 3 ? "満塁" : names.length ? `ランナー${names.join("・")}` : "ランナーなし"}>
      {([[34, 22], [22, 10], [10, 22]] as const).map(([x, y], i) => (
        <rect key={i} x={x - 6.500} y={y - 6.500} width="13" height="13" rx="2" transform={`rotate(45 ${x} ${y})`} data-on={on[i] || undefined} />
      ))}
    </svg>
  );
}

function Count({ m }: { m: Match }) {
  return (
    <div className={own.count} role="img" aria-label={`${m.balls}ボール${m.strikes}ストライク${m.outs}アウト`}>
      {([["B", m.balls, 3], ["S", m.strikes, 2], ["O", m.outs, 2]] as const).map(([k, n, max]) => (
        <span key={k} data-kind={k}>
          <b>{k}</b>
          {Array.from({ length: max }, (_, i) => (
            <i key={i} data-on={i < n || undefined} />
          ))}
        </span>
      ))}
    </div>
  );
}

/** とくいなコース（ピッチャーから見た、3×3のます） */
function Love({ m }: { m: Match }) {
  const { love } = batterOf(m);
  const cell = (v: number, step: number) => (v > step ? 1 : v < -step ? -1 : 0);
  const cx = -cell(love.x, 0.05);
  const cy = -cell(love.y, 0.06);
  const text = `${["高め", "まんなかの高さ", "低め"][cy + 1]}の${["左", "まんなか", "右"][cx + 1]}`;
  return (
    <svg viewBox="0 0 26 26" className={own.love} role="img" aria-label={`とくいなコースは、${text}`}>
      {[-1, 0, 1].flatMap((r) => [-1, 0, 1].map((c) => <rect key={`${r}${c}`} x={1 + (c + 1) * 8.300} y={1 + (r + 1) * 8.300} width="7.400" height="7.400" rx="1.500" data-hot={(r === cy && c === cx) || undefined} />))}
    </svg>
  );
}

/** リリースのずれ。まんなかの赤が「ナイスリリース」 */
function Release({ thrown }: { thrown: DuelState["thrown"] }) {
  const at = 50 + Math.max(-1.45, Math.min(1.45, thrown?.turn.timing ?? 0)) * 33;
  return (
    <div className={styles.timing} aria-hidden="true">
      <small>はやい</small>
      <span className={styles.timingBar}>
        <i style={{ left: "17%", right: "17%" }} data-zone="fair" />
        <i style={{ left: `${50 - PERFECT * 33}%`, right: `${50 - PERFECT * 33}%` }} data-zone="just" />
        {thrown ? <b key={thrown.id} style={{ left: `${at}%` }} /> : null}
      </span>
      <small>おそい</small>
    </div>
  );
}

/** 球種のボタン。ゾーンの横に、たてにならべる（画面の下は、指をおくところ） */
function Kinds({ m, value, quiet, locked, onPick }: { m: Match; value: PitchKind; quiet: boolean; /** ふりかぶっているあいだは、ボタンの上のタップも「投げる」になる */ locked: boolean; onPick: (k: PitchKind) => void }) {
  return (
    <div className={own.kinds} data-quiet={quiet || undefined} data-locked={locked || undefined} data-many={m.kinds.length > 5 || undefined} role="group" aria-label="投げる球" onMouseDown={(e) => e.preventDefault()}>
      {m.kinds.map((k) => {
        const t = throwOf(k);
        return (
          <button key={k} type="button" aria-pressed={value === k} aria-label={`${t.name}。${t.speed}km/h くらい。${t.lead}`} onPointerDown={() => onPick(k)} onClick={() => onPick(k)} style={{ "--tone": t.color } as CSSProperties}>
            <b>{t.short}</b>
            <small>{t.speed}</small>
          </button>
        );
      })}
    </div>
  );
}

export function DuelHud({ s, newcomer, onPause, onKind }: { s: DuelState; newcomer: boolean; onPause: () => void; onKind: (k: PitchKind) => void }) {
  const { match: m } = s;
  const b = batterOf(m);
  const inning = Math.min(m.inning, INNINGS);
  const turn = s.thrown?.turn;
  const early = m.tally.pitches < 6;
  const guide = newcomer && early;
  const hint = !guide || s.shout ? null
    : s.step === "aim" ? (s.holding ? "ミットをねらうところへ。はなすと、ふりかぶる！" : m.tally.pitches === 0 ? "画面の下に指をおいて、すべらせてね" : m.tally.pitches === 1 ? "ゾーンの横のボタンで、球の種類をかえられるよ" : null)
    : s.step === "windup" ? (s.ease ? "おまかせで、リリース！" : "わっかが重なったら、タップ！") : null;
  return (
    <div className={`${styles.hud} ${own.hud}`} data-hand={m.hand} data-bat={b.hand}>
      <header className={own.top}>
        <button type="button" className={styles.roundButton} onClick={onPause} aria-label="ひとやすみ">
          <Icon name="pause" />
        </button>
        <div className={own.bug}>
          <Bases m={m} />
          <p>
            <small>
              {inning}回<i>/{INNINGS}</i>
            </small>
            <b key={m.runs} data-hurt={m.runs > 0 || undefined}>
              <em>失点</em>
              {m.runs}
            </b>
          </p>
          <Count m={m} />
          <span className={own.stamina} data-low={m.stamina < 0.4 || undefined} role="img" aria-label={`スタミナ ${Math.round(m.stamina * 100)}パーセント`}>
            <small>スタミナ</small>
            <i>
              <u style={{ width: `${m.stamina * 100}%` }} />
            </i>
          </span>
        </div>
        <div key={s.thrown?.id ?? "none"} className={`${styles.speedChip} ${own.speed}`} data-on={turn ? true : undefined} data-gold={turn?.grade === "perfect" || undefined}>
          {turn ? (
            <>
              <b>
                {turn.pitch.speed}
                <small>km/h</small>
              </b>
              <span>{throwOf(turn.pitch.kind).short}</span>
            </>
          ) : null}
        </div>
      </header>

      {s.step !== "field" && !s.change && !(s.step === "wait" && m.tally.pitches === 0) ? (
        <div key={s.enter} className={own.batter}>
          <small>{m.order + 1}番</small>
          <b>{b.name}</b>
          <em data-type={b.type}>{TYPE_NAME[b.type]}</em>
          <Love m={m} />
        </div>
      ) : null}

      {s.step === "aim" && s.guess?.show && s.bubble && !s.shout ? (
        <p key={`g${m.tally.pitches}`} className={own.bubble} data-pace={s.guess.pace} style={{ "--x": `${s.bubble.x}px`, "--y": `${s.bubble.y}px` } as CSSProperties}>
          {PACE[s.guess.pace]}
        </p>
      ) : null}

      {turn && GRADE[turn.grade] && s.step === "pitch" ? (
        <p key={`r${s.thrown!.id}`} className={own.grade} data-grade={turn.grade} aria-hidden="true">
          {GRADE[turn.grade]}
        </p>
      ) : null}

      {s.shout ? (
        <p key={`s${s.shout.id}`} className={own.shout} data-tone={s.shout.tone} data-big={s.shout.big || undefined} style={{ "--n": [...s.shout.text].length } as CSSProperties} aria-hidden="true">
          {s.shout.text}
        </p>
      ) : null}

      {s.change ? (
        <div key={`c${s.change.id}`} className={own.change} aria-hidden="true">
          <b>チェンジ！</b>
          <p>
            {s.change.inning}回を<em>{s.change.lost ? `${s.change.lost}失点` : "無失点"}</em>
          </p>
        </div>
      ) : null}

      {s.note && (s.note.text || s.note.scored) ? (
        <div key={`n${s.note.id}`} className={own.note} data-good={s.note.good || undefined}>
          {s.note.scored ? <strong>{s.note.scored}点とられた</strong> : null}
          {s.note.text ? <p>{s.note.text}</p> : null}
        </div>
      ) : null}

      {hint ? <p className={own.hint}>{hint}</p> : null}
      {s.step === "aim" && early ? (
        <div className={own.pad} data-off={s.holding || undefined} aria-hidden="true">
          <svg viewBox="0 0 96 60">
            <circle cx="48" cy="30" r="17" />
            <path d="M20 22 12 30l8 8M76 22l8 8-8 8M42 6l6-5 6 5M42 54l6 5 6-5" />
          </svg>
          <small>すべらせて、はなす</small>
        </div>
      ) : null}

      {s.step !== "field" && !s.change && !(s.step === "wait" && m.tally.pitches === 0) ? <Kinds m={m} value={s.kind} quiet={s.step !== "aim" || s.holding} locked={s.step === "windup"} onPick={onKind} /> : null}

      {s.ease ? null : (
        <footer className={styles.hudBottom}>
          <Release thrown={s.thrown} />
        </footer>
      )}
      <Spoken s={s} />
    </div>
  );
}

/** 画面の読み上げ：打者が入ったとき・1球の結果 */
function Spoken({ s }: { s: DuelState }) {
  const [text, setText] = useState("");
  const last = useRef("");
  useEffect(() => {
    const b = batterOf(s.match);
    const now = s.shout ? `${s.shout.text} ${s.note?.text ?? ""}` : s.step === "aim" ? `${b.name}。${s.match.balls}ボール${s.match.strikes}ストライク。${s.guess?.show ? PACE[s.guess.pace] : ""}` : "";
    if (!now || now === last.current) return;
    last.current = now;
    setText(now);
  }, [s]);
  return (
    <p className="sr-only" aria-live="polite">
      {text}
    </p>
  );
}

/** 審判の声・打球の結果を、ことばに */
export function callOf(t: Turn): { text: string; tone: "good" | "bad" | "plain"; big: boolean } {
  if (t.finish === "strikeout") return { text: "空振り三振！", tone: "good", big: true };
  if (t.finish === "looking") return { text: "見のがし三振！", tone: "good", big: true };
  if (t.finish === "walk") return { text: "フォアボール", tone: "bad", big: false };
  if (t.call === "ball") return { text: "ボール", tone: "plain", big: false };
  if (t.call === "strike") return { text: "ストライク！", tone: "good", big: false };
  if (t.call === "swing") return { text: "空振り！", tone: "good", big: false };
  if (t.call === "foul") return { text: "ファウル", tone: "plain", big: false };
  const { play } = t;
  return { text: play!.outs.length > 1 ? "ダブルプレー！" : play!.name, tone: play!.hit ? "bad" : "good", big: play!.hit === 4 || play!.outs.length > 1 };
}
export const noteOf = (t: Turn): { text: string; scored: number; good: boolean } => ({ text: turnNote(t), scored: t.scored, good: t.call !== "ball" && t.finish !== "hit" });
