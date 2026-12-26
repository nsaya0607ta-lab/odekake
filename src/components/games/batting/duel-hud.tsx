"use client";

/** 試合の、画面の表示（点・カウント・球種や振りかたのボタン・審判の声）。投げるときも、打つときも */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { bendOf } from "@/lib/games/batting/pitch";
import type { Guess, Pace } from "@/lib/games/batting/pitching/batter-ai";
import { type Game, type Half, isExtra, lineOf, score, skipped } from "@/lib/games/batting/pitching/game";
import { batterOf, INNINGS, type Match, type Turn } from "@/lib/games/batting/pitching/match";
import { turnNote } from "@/lib/games/batting/pitching/record";
import { HOME, teamOf, type TeamId, TYPE_NAME } from "@/lib/games/batting/pitching/teams";
import { type Grade, PERFECT, throwOf } from "@/lib/games/batting/pitching/throwing";
import type { Slip } from "@/lib/games/batting/slip";
import type { SwingId } from "@/lib/games/batting/swings";
import type { AimMode, Hand, Pitch, PitchKind } from "@/lib/games/batting/types";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import { slipText, Swings, Timing } from "./hud";
import { Icon } from "./ui";

export type DuelState = {
  /** いま打っているほうの状況 */
  match: Match;
  /** 表と裏のある試合。投げるだけの試合なら null */
  game: Game | null;
  /** 打つほうの設定 */
  bat: { aim: AimMode; hand: Hand; swing: SwingId } | null;
  kind: PitchKind;
  /** おまかせリリース */
  ease: boolean;
  step: "wait" | "aim" | "windup" | "pitch" | "field";
  holding: boolean;
  /** この球を、もう振った */
  swung: boolean;
  guess: Guess | null;
  /** 相手の投手の顔に出ている、つぎの球の速さ */
  tell: Pace | null;
  /** 打者（投手）の頭の上 */
  bubble: { x: number; y: number } | null;
  /** 投げた球。grade は、こちらが投げたときだけ */
  thrown: { id: number; pitch: Pitch; grade: Grade | null; timing: number } | null;
  slip: { id: number; slip: Slip } | null;
  /** 打った瞬間の音の文字 */
  word: { id: number; text: string; power: number } | null;
  /** 大きな声（ストライク！ など） */
  shout: { id: number; text: string; tone: "good" | "bad" | "plain"; big: boolean } | null;
  note: { id: number; text: string; scored: string; good: boolean } | null;
  /** 打席に入った人の名前を、大きく出す */
  enter: number;
  /** こわい打者が、チャンスで出てきた */
  star: number | null;
  /** 三振の球を、スローで見せている */
  slow: { id: number; pitch: Pitch; /** 打者の打つがわ（横長の画面では、打者のいないほうに説明を出す） */ hand: Hand } | null;
  change: { id: number; inning: number; lost: number } | null;
};

const PACE = { fast: "速い球ねらい", slow: "おそい球ねらい" } as const;
/** 相手の投手の、顔に出てしまった球 */
const TELL = { fast: "速い球でいくぞ…", slow: "ゆるい球でいくぞ…" } as const;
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
  const at = 50 + Math.max(-1.45, Math.min(1.45, thrown?.timing ?? 0)) * 33;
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

/** 得点板の点：いま打っているほうは、match のほうが新しい */
function scoreNow({ game, match }: Pick<DuelState, "game" | "match">): { us: number; foe: number } {
  if (!game) return { us: 0, foe: match.runs };
  return game.half === "top" ? { ...score(game), foe: match.runs } : { ...score(game), us: match.runs };
}

const HALF: Record<Half, string> = { top: "表", bottom: "裏" };
const inningName = (g: Game) => `${isExtra(g) ? "延長 " : ""}${g.inning}回${HALF[g.half]}`;

/** スコアボードの表（チェンジと、試合の結果） */
export function LineScore({ g }: { g: Game }) {
  const now = score(g);
  const rows = [
    { half: "top" as const, name: teamOf(g.foe).short, sum: now.foe },
    { half: "bottom" as const, name: HOME.short, sum: now.us },
  ];
  const cols = lineOf(g, "top").length;
  return (
    <table className={own.line}>
      <thead>
        <tr>
          <th scope="col">回</th>
          {Array.from({ length: cols }, (_, i) => (
            <th key={i} scope="col">
              {i + 1}
            </th>
          ))}
          <th scope="col">計</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.half}>
            <th scope="row">{r.name}</th>
            {lineOf(g, r.half).map((n, i) => (
              <td key={i} data-run={(n ?? 0) > 0 || undefined}>
                {n ?? (r.half === "bottom" && skipped(g) && i === g.inning - 1 ? "×" : "")}
              </td>
            ))}
            <td>{r.sum}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 得点板：塁・点・カウント・スタミナ */
function Bug({ s }: { s: DuelState }) {
  const { match: m, game } = s;
  const now = scoreNow(s);
  const inning = Math.min(m.inning, INNINGS);
  return (
    <div className={own.bug} data-game={game ? true : undefined}>
      <Bases m={m} />
      {game ? (
        <dl className={own.teams}>
          <div data-up={game.half === "top" || undefined}>
            <dt>{teamOf(game.foe).short}</dt>
            <dd key={`f${now.foe}`}>{now.foe}</dd>
          </div>
          <div data-up={game.half === "bottom" || undefined} data-us>
            <dt>{HOME.short}</dt>
            <dd key={`u${now.us}`}>{now.us}</dd>
          </div>
        </dl>
      ) : (
        <p>
          <small>
            {inning}回<i>/{INNINGS}</i>
          </small>
          <b key={m.runs} data-hurt={m.runs > 0 || undefined}>
            <em>失点</em>
            {m.runs}
          </b>
        </p>
      )}
      <Count m={m} />
      <span className={own.stamina} data-low={m.stamina < 0.4 || undefined} role="img" aria-label={`${s.game ? `${inningName(s.game)}。` : ""}${s.game?.half === "bottom" ? "相手の投手の" : ""}スタミナ ${Math.round(m.stamina * 100)}パーセント`}>
        <small>{game ? <b>{inningName(game)}</b> : null}{game?.half === "bottom" ? "相手投手" : "スタミナ"}</small>
        <i>
          <u style={{ width: `${m.stamina * 100}%` }} />
        </i>
      </span>
    </div>
  );
}

/** 指をおくところの絵 */
function PadPicture() {
  return (
    <svg viewBox="0 0 96 60">
      <circle cx="48" cy="30" r="17" />
      <path d="M20 22 12 30l8 8M76 22l8 8-8 8M42 6l6-5 6 5M42 54l6 5 6-5" />
    </svg>
  );
}

/** はじめての人への、ひとこと */
function hintOf(s: DuelState, batting: boolean): string | null {
  const n = s.match.tally.pitches;
  if (s.shout || s.star) return null;
  if (batting) {
    if (s.step === "field" || s.swung) return null;
    if (n === 3 && s.step === "aim") return "わくから外れる球は、振らずに見おくろう";
    if (s.bat!.aim === "auto") return s.step === "windup" || s.step === "pitch" ? "球が来た瞬間に、タップ！" : null;
    return s.holding ? "しるしに合わせてすべらせて、来たらはなす！" : "画面の下に、指をおいてね";
  }
  if (s.step === "aim") return s.holding ? "ミットをねらうところへ。はなすと、ふりかぶる！" : n === 0 ? "画面の下に指をおいて、すべらせてね" : n === 1 ? "ゾーンの横のボタンで、球の種類をかえられるよ" : null;
  return s.step === "windup" ? (s.ease ? "おまかせで、リリース！" : "わっかが重なったら、タップ！") : null;
}

export function DuelHud({ s, faces, newcomer, onPause, onKind, onSwing }: { s: DuelState; faces: Map<TeamId, string>; newcomer: boolean; onPause: () => void; onKind: (k: PitchKind) => void; onSwing: (id: SwingId) => void }) {
  const { match: m, game, thrown } = s;
  const b = batterOf(m);
  const batting = game?.half === "bottom" && !!s.bat;
  const early = m.tally.pitches < 6;
  const hint = newcomer && early ? hintOf(s, batting) : null;
  /** 1球を待っているあいだ（打球・チェンジ・はじまるまえ・スローのとき以外） */
  const plate = s.step !== "field" && !s.change && !s.slow && !(s.step === "wait" && m.tally.pitches === 0);
  const self = batting && s.bat!.aim === "self";
  const swing = s.bat?.swing ?? "normal";
  const bend = s.slow ? bendOf(s.slow.pitch) : null;
  const face = game ? faces.get(game.foe) : faces.get(m.team as TeamId);
  return (
    <div className={`${styles.hud} ${own.hud}`} data-hand={batting ? s.bat!.hand : m.hand} data-bat={batting ? undefined : b.hand} data-side={batting ? "bat" : "mound"}>
      <header className={own.top}>
        <button type="button" className={styles.roundButton} onClick={onPause} aria-label="ひとやすみ">
          <Icon name="pause" />
        </button>
        <Bug s={s} />
        <div key={thrown?.id ?? "none"} className={`${styles.speedChip} ${own.speed}`} data-on={thrown ? true : undefined} data-gold={thrown?.grade === "perfect" || undefined}>
          {thrown ? (
            <>
              <b>
                {thrown.pitch.speed}
                <small>km/h</small>
              </b>
              <span>{throwOf(thrown.pitch.kind).short}</span>
            </>
          ) : null}
        </div>
      </header>

      {plate ? (
        <div key={s.enter} className={own.batter} data-us={batting || undefined}>
          <small>{m.order + 1}番</small>
          <b>{b.name}</b>
          <em data-type={b.type}>{TYPE_NAME[b.type]}</em>
          {batting ? null : <Love m={m} />}
        </div>
      ) : null}

      {s.step === "aim" && s.bubble && !s.shout && (batting ? s.tell : s.guess?.show) ? (
        <p key={`g${m.tally.pitches}`} className={own.bubble} data-pace={batting ? s.tell! : s.guess!.pace} style={{ "--x": `${s.bubble.x}px`, "--y": `${s.bubble.y}px` } as CSSProperties}>
          {batting ? TELL[s.tell!] : PACE[s.guess!.pace]}
        </p>
      ) : null}

      {thrown?.grade && GRADE[thrown.grade] && s.step === "pitch" ? (
        <p key={`r${thrown.id}`} className={own.grade} data-grade={thrown.grade} aria-hidden="true">
          {GRADE[thrown.grade]}
        </p>
      ) : null}

      {s.word ? (
        <p key={`w${s.word.id}`} className={styles.word} data-power={s.word.power > 0.9 ? "3" : s.word.power > 0.55 ? "2" : "1"} aria-hidden="true">
          {s.word.text}
        </p>
      ) : null}

      {s.star ? (
        <div key={`b${s.star}`} className={own.star} aria-hidden="true">
          {/* その場で描いた絵（data URL）なので、next/image は使わない */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {face ? <img src={face} alt="" draggable={false} /> : null}
          <p>
            <small>{m.bases.some(Boolean) ? "ピンチで、主砲！" : "主砲、登場！"}</small>
            <b>{b.name}</b>
          </p>
        </div>
      ) : null}

      {s.slow && bend ? (
        <div key={`l${s.slow.id}`} className={own.slow} data-batter={s.slow.hand} style={{ "--tone": throwOf(s.slow.pitch.kind).color } as CSSProperties} aria-hidden="true">
          <small>三振をとった球</small>
          <b>{throwOf(s.slow.pitch.kind).name}</b>
          <ul>
            <li>
              {s.slow.pitch.speed}
              <i>km/h</i>
            </li>
            {bend.side >= 4 ? (
              <li>
                <i>横に</i>
                {bend.side}
                <i>cm</i>
              </li>
            ) : null}
            {Math.abs(bend.drop) >= 4 ? (
              <li>
                <i>{bend.drop > 0 ? "下に" : "上に"}</i>
                {Math.abs(bend.drop)}
                <i>cm</i>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {s.shout ? (
        <p key={`s${s.shout.id}`} className={own.shout} data-tone={s.shout.tone} data-big={s.shout.big || undefined} style={{ "--n": [...s.shout.text].length } as CSSProperties} aria-hidden="true">
          {s.shout.text}
        </p>
      ) : null}

      {s.change ? (
        <div key={`c${s.change.id}`} className={own.change} aria-hidden="true">
          <b>チェンジ！</b>
          {game ? (
            <>
              <p data-us={batting || undefined}>
                {inningName(game)}
                <em>{batting ? "フレブルの攻撃！" : "しっかり守ろう！"}</em>
              </p>
              <LineScore g={game} />
            </>
          ) : (
            <p>
              {s.change.inning}回を<em>{s.change.lost ? `${s.change.lost}失点` : "無失点"}</em>
            </p>
          )}
        </div>
      ) : null}

      {s.note && (s.note.text || s.note.scored) ? (
        <div key={`n${s.note.id}`} className={own.note} data-good={s.note.good || undefined}>
          {s.note.scored ? <strong>{s.note.scored}</strong> : null}
          {s.note.text ? <p>{s.note.text}</p> : null}
        </div>
      ) : null}

      {hint ? <p className={own.hint}>{hint}</p> : null}
      {!batting && s.step === "aim" && early ? (
        <div className={own.pad} data-off={s.holding || undefined} aria-hidden="true">
          <PadPicture />
          <small>すべらせて、はなす</small>
        </div>
      ) : null}
      {self && plate ? (
        <>
          <div className={styles.pad} data-off={s.holding || s.swung || !!s.shout || undefined} aria-hidden="true">
            <PadPicture />
            {early ? <small>指をおいて、すべらせる</small> : null}
          </div>
          <Swings value={swing} quiet={s.step === "pitch" && (s.holding || s.swung)} onPick={onSwing} />
        </>
      ) : null}
      {!batting && plate ? <Kinds m={m} value={s.kind} quiet={s.step !== "aim" || s.holding} locked={s.step === "windup"} onPick={onKind} /> : null}

      {batting ? (
        <footer className={styles.hudBottom}>
          <Timing slip={s.slip} />
        </footer>
      ) : s.ease ? null : (
        <footer className={styles.hudBottom}>
          <Release thrown={thrown} />
        </footer>
      )}
      <Spoken s={s} batting={batting} />
    </div>
  );
}

/** 画面の読み上げ：打者が入ったとき・1球の結果 */
function Spoken({ s, batting }: { s: DuelState; batting: boolean }) {
  const [text, setText] = useState("");
  const last = useRef("");
  useEffect(() => {
    const b = batterOf(s.match);
    const hint = batting ? (s.tell ? TELL[s.tell] : "") : s.guess?.show ? PACE[s.guess.pace] : "";
    const now = s.change && s.game ? `チェンジ。${inningName(s.game)}。` : s.shout ? `${s.shout.text} ${s.note?.scored ?? ""} ${s.note?.text ?? ""}` : s.step === "aim" ? `${b.name}。${s.match.balls}ボール${s.match.strikes}ストライク。${hint}` : "";
    if (!now || now === last.current) return;
    last.current = now;
    setText(now);
  }, [s, batting]);
  return (
    <p className="sr-only" aria-live="polite">
      {text}
    </p>
  );
}

/** 審判の声・打球の結果を、ことばに。batting は、こちらが打っているとき（いい・わるいが、反対になる） */
export function callOf(t: Turn, batting = false): NonNullable<Omit<NonNullable<DuelState["shout"]>, "id">> {
  const good = batting ? "bad" : "good";
  const bad = batting ? "good" : "bad";
  if (t.finish === "strikeout") return { text: batting ? "空振り三振…" : "空振り三振！", tone: good, big: !batting };
  if (t.finish === "looking") return { text: batting ? "見のがし三振…" : "見のがし三振！", tone: good, big: !batting };
  if (t.finish === "walk") return { text: "フォアボール", tone: bad, big: false };
  if (t.call === "ball") return { text: "ボール", tone: "plain", big: false };
  if (t.call === "strike") return { text: "ストライク！", tone: good, big: false };
  if (t.call === "swing") return { text: "空振り！", tone: good, big: false };
  if (t.call === "foul") return { text: "ファウル", tone: "plain", big: false };
  const { play } = t;
  const two = play!.outs.length > 1;
  const grand = play!.hit === 4 && t.scored === 4;
  return { text: two ? "ダブルプレー！" : grand ? "満塁ホームラン！" : `${play!.name}${batting && play!.hit && !play!.name.endsWith("！") ? "！" : ""}`, tone: play!.hit ? bad : good, big: play!.hit === 4 || (two && !batting) };
}

export function noteOf(t: Turn, slip: Slip | null, batting = false): Omit<NonNullable<DuelState["note"]>, "id"> {
  const scored = t.scored ? (batting ? `${t.scored}点入った！` : `${t.scored}点とられた`) : "";
  if (!batting) return { text: turnNote(t), scored, good: t.call !== "ball" && t.finish !== "hit" };
  const safe = t.finish === "hit" || t.finish === "walk";
  const text =
    t.play?.hit === 4 ? `${Math.round(t.flight!.carry)}メートル！`
    : t.call === "ball" ? (t.finish ? "よくえらんだ！" : "よく見た！")
    : t.call === "strike" ? "わくの中だった"
    : t.finish === "hit" || !slip ? "" : slipText(slip, t.call === "swing");
  return { text, scored, good: safe || t.call === "ball" };
}
