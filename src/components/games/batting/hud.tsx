"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { BatSpec } from "@/lib/games/batting/bats";
import { targetOf, TOUCH_RATIO, JUST_RATIO } from "@/lib/games/batting/config";
import { PITCH_KINDS } from "@/lib/games/batting/pitch";
import { LINER_HEIGHT, MOON_HEIGHT, type Medal } from "@/lib/games/batting/progress";
import { derbyOuts, formatPoints, GRAND_CARRY, overFence, POINTS, waysOf } from "@/lib/games/batting/score";
import { SWINGS, type SwingId } from "@/lib/games/batting/swings";
import type { AimMode, BallResult, Hand, Pitch, Way } from "@/lib/games/batting/types";
import styles from "./batting.module.css";
import type { ReplayInfo, Slip } from "./engine";
import { Icon, MEDAL_NAME, MedalMark, Tenth } from "./ui";

export type HudState = {
  title: string;
  mode: "cage" | "derby" | "daily";
  count: number | null;
  outs: number;
  aim: AimMode;
  hand: Hand;
  swing: SwingId;
  index: number;
  pitch: Pitch | null;
  released: boolean;
  /** 速さを、投げるまでかくす */
  secret: boolean;
  balls: readonly BallResult[];
  /** 打った瞬間の音の文字 */
  word: { id: number; text: string; power: number } | null;
  /** 1球の結果 */
  call: { id: number; result: BallResult; slip: Slip; /** この球で、とどいたメダル */ medal: Medal } | null;
  shout: { id: number; text: string } | null;
  slip: { id: number; slip: Slip } | null;
  flying: boolean;
  /** 指をおいている（バットの形が出ている） */
  holding: boolean;
  /** この球を、もう振った */
  swung: boolean;
  windText: string;
  /** メダルの点（銅・銀・金・プラチナ）。日替わりにはない */
  goals: readonly number[] | null;
};

/** 数字を、ぱらぱらっと数えあげる */
export function useCount(value: number, ms = 550): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = value;
      setShown(value);
      return;
    }
    const at = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - at) / ms);
      const v = Math.round((start + (value - start) * (1 - (1 - k) ** 3)) / (k < 1 ? 10 : 1)) * (k < 1 ? 10 : 1);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** 当たりの文字。バットの音と、当たりのよさで決まる */
export function hitWord(bat: BatSpec, quality: number, just: boolean): string {
  const words: Record<BatSpec["sound"], [string, string, string]> = {
    wood: ["ボコッ", "カキン！", "カキーン！！"],
    metal: ["ギンッ", "カキィン！", "カキィーン！！"],
    bread: ["ポフッ", "ポコッ！", "パコーン！！"],
    daikon: ["ボクッ", "ドスッ！", "ズドーン！！"],
    bone: ["コツッ", "カンッ！", "カコーン！！"],
    negi: ["ペシッ", "パシッ！", "スパーン！！"],
    iron: ["ゴッ", "ガキン！", "ガキィーン！！"],
    gold: ["ギンッ", "キラーン！", "カッキーン！！"],
    bamboo: ["コッ", "カコン！", "カッコーン！！"],
    roll: ["ムギュ", "ボフッ！", "ボフーン！！"],
    board: ["コンッ", "カンッ！", "カーン！！"],
    paper: ["ペチッ", "スパン！", "スッパーン！！"],
    ice: ["カチッ", "カチン！", "カッチーン！！"],
    rocket: ["ボスッ", "ドカン！", "ドッカーン！！"],
    spring: ["ビヨッ", "ビヨン！", "ビヨーン！！"],
    star: ["シャラ", "キランッ！", "シャラーン！！"],
  };
  return words[bat.sound][just ? 2 : quality > 0.62 ? 1 : 0];
}

export function resultTitle(r: BallResult): string {
  if (r.kind === "homer") {
    if (r.carry >= GRAND_CARRY) return "特大ホームラン！";
    if (r.apex <= LINER_HEIGHT) return "弾丸ホームラン！";
    return r.apex >= MOON_HEIGHT ? "お月さまホームラン！" : "ホームラン！";
  }
  if (r.caught) return "ナイスキャッチ！";
  if (r.kind === "long") return r.carry >= 90 ? "フェンスまで、もう少し！" : "長打コース！";
  if (r.kind === "hit") return "ヒット！";
  if (r.kind === "fly") return "高いフライ";
  if (r.kind === "ground") return "ゴロ";
  if (r.kind === "foul") return "ファウル";
  return r.kind === "miss" ? "空振り" : "見のがし";
}

const WAY_NAME: Record<Way, string> = { left: "左", center: "まんなか", right: "右" };

/** 飛んだ向き。早く振って横へ飛べば「引っぱり」、おそければ「流し打ち」 */
export function wayText(r: BallResult): string {
  if (!r.way) return "";
  return r.way === "center" ? "まんなかへ" : `${(r.err ?? 0) < 0 ? "引っぱって" : "流して"}${WAY_NAME[r.way]}へ`;
}

/** ずれのひとこと。miss は空振り */
export function slipText({ n, best, why }: Slip, miss: boolean): string {
  const far = Math.abs(n) > 1;
  const off = Math.abs(n - best);
  if (why === "early") return far ? "早すぎ！" : off < 0.45 ? "" : best > 0.25 ? "外角は、もうすこし引きつけて" : "すこし早い";
  if (why === "late") return far ? "おそすぎ！" : off < 0.45 ? "" : best < -0.25 ? "内角は、もっと早めに" : "すこしおそい";
  if (why === "under") return miss ? "球の下を振った" : "球の下をたたいた";
  if (why === "over") return miss ? "球の上を振った" : "球の上をたたいた";
  if (why === "level") return "もうすこし下をねらうと、高く上がる";
  if (why === "tip") return miss ? "先がとどかない" : "先っぽに当たった";
  if (why === "grip") return miss ? "近すぎて、当たらない" : "根もとで、つまった";
  return "";
}

export function Timing({ slip }: { slip: HudState["slip"] }) {
  const w = 50 / (TOUCH_RATIO + 0.15);
  // 赤いところ（いちばん飛ぶタイミング）は、コースで左右に動く
  const best = slip?.slip.best ?? 0;
  const at = (n: number) => 50 + Math.max(-TOUCH_RATIO - 0.1, Math.min(TOUCH_RATIO + 0.1, n)) * w;
  return (
    <div className={styles.timing} aria-hidden="true">
      <small>はやい</small>
      <span className={styles.timingBar}>
        <i style={{ left: `${at(-1)}%`, right: `${100 - at(1)}%` }} data-zone="fair" />
        <i style={{ left: `${at(best - JUST_RATIO)}%`, right: `${100 - at(best + JUST_RATIO)}%` }} data-zone="just" />
        {slip ? <b key={slip.id} style={{ left: `${at(slip.slip.n)}%` }} /> : null}
      </span>
      <small>おそい</small>
    </div>
  );
}

/** 打ち分けのしるし。左・まんなか・右のホームランで、1つずつつく */
function Ways({ s }: { s: HudState }) {
  const done = !!s.call?.result.wide;
  const on = waysOf(s.balls);
  return (
    <ul className={styles.ways} data-done={done || undefined} aria-label={`打ち分け。${done ? "3つそろった" : on.length ? `${on.map((w) => WAY_NAME[w]).join("と")}に、しるしがついている` : "まだ、しるしがない"}`}>
      {(["left", "center", "right"] as const).map((w) => (
        <li key={w} data-on={done || on.includes(w) || undefined}>
          {w === "center" ? "中" : WAY_NAME[w]}
        </li>
      ))}
    </ul>
  );
}

/** つぎのメダルまでの、のこり。いっぱいになったら、つぎの色へ */
function Goal({ goals, value }: { goals: readonly number[]; value: number }) {
  const got = goals.filter((g) => value >= g).length;
  const from = got ? goals[got - 1]! : 0;
  const to = goals[got];
  const next = Math.min(4, got + 1) as Medal;
  const k = to === undefined ? 1 : (value - from) / (to - from);
  return (
    <div className={styles.goal} data-level={next} data-full={to === undefined || undefined} role="img" aria-label={to === undefined ? "プラチナメダルまで、ぜんぶとどいた" : `${MEDAL_NAME[next]}まで、あと${formatPoints(to - value)}`}>
      <span>
        <i key={got} style={{ width: `${Math.max(0, k) * 100}%` }} />
      </span>
      <MedalMark key={`m${got}`} level={next} size={17} dim />
    </div>
  );
}

/** 振りかたの切りかえ。指をおくところをあけるために、バッターのいないほうのはしに、たてにならべる。もう片方の指でさわっても、振らない */
export function Swings({ value, quiet, onPick }: { value: SwingId; quiet: boolean; onPick: (id: SwingId) => void }) {
  return (
    <div className={styles.swings} data-quiet={quiet || undefined} role="group" aria-label="振りかた" onMouseDown={(e) => e.preventDefault()}>
      {SWINGS.map((w) => (
        <button key={w.id} type="button" data-swing={w.id} aria-pressed={value === w.id} aria-label={`${w.name}。${w.lead}`} onPointerDown={() => onPick(w.id)} onClick={() => onPick(w.id)}>
          {w.id === "full" ? (
            <>
              フル
              <br />
              スイング
            </>
          ) : (
            w.name
          )}
        </button>
      ))}
    </div>
  );
}

export function Hud({ s, distance, onPause, onSwing, newcomer }: { s: HudState; distance: RefObject<HTMLElement | null>; onPause: () => void; onSwing: (id: SwingId) => void; newcomer: boolean }) {
  const total = s.balls.reduce((n, b) => n + b.points, 0);
  const score = useCount(total);
  const homers = s.balls.filter((b) => b.kind === "homer").length;
  const outs = derbyOuts(s.balls);
  const last = s.call?.result;
  const lastRate = s.balls[s.balls.length - 1]?.streak ?? 1;
  const good = !!last && last.points > 0;
  /** ホームランが、柵をこえた長さ（1m ごとの点が、ぐんと大きくなるところ） */
  const over = last?.kind === "homer" && last.land ? overFence(last.land, last.carry) : 0;
  const tip = last && last.kind !== "homer" && (!last.just || s.call!.slip.why === "level") ? slipText(s.call!.slip, last.kind === "miss") : "";
  const waiting = !s.flying && !s.call && !!s.pitch;
  const guide = newcomer && s.index < 4 && !s.flying && !s.call && !s.swung;
  return (
    <div className={styles.hud} data-hand={s.hand}>
      <header className={styles.hudTop}>
        <button type="button" className={styles.roundButton} onClick={onPause} aria-label="ひとやすみ">
          <Icon name="pause" />
        </button>
        <div className={styles.scorePlate}>
          {s.mode === "derby" ? (
            <>
              <small>ホームラン</small>
              <b>
                {homers}
                <em>本</em>
              </b>
            </>
          ) : (
            <>
              <small>{s.title}</small>
              <b>{formatPoints(score)}</b>
            </>
          )}
          {s.goals ? <Goal goals={s.goals} value={s.mode === "derby" ? homers : total} /> : null}
        </div>
        <div key={s.secret ? `${s.index}${s.released}` : "speed"} className={styles.speedChip} data-open={(s.secret && s.released) || undefined} data-on={s.pitch ? true : undefined} data-gold={s.pitch?.gold || undefined}>
          {s.pitch ? (
            <>
              <b>
                {s.secret && !s.released ? "？？" : s.pitch.speed}
                <small>km/h</small>
              </b>
              <span>{s.pitch.gold ? "金のボール 2倍" : s.released ? PITCH_KINDS[s.pitch.kind].name : "\u00a0"}</span>
            </>
          ) : null}
        </div>
      </header>

      {s.count === null ? (
        <ul className={styles.lamps} data-kind="out" aria-label={`あと${Math.max(0, s.outs - outs)}球はずれたらおしまい`}>
          {Array.from({ length: s.outs }, (_, i) => (
            <li key={i} data-used={i < outs || undefined} />
          ))}
        </ul>
      ) : (
        <ul className={styles.lamps} aria-label={`${s.count}球のうち${s.balls.length}球おわり`}>
          {Array.from({ length: s.count }, (_, i) => {
            const b = s.balls[i];
            return <li key={i} data-kind={b?.kind} data-now={(i === s.index && !b) || undefined} data-gold={(!b && (i === 9 || i === 19)) || undefined} />;
          })}
        </ul>
      )}
      <div className={styles.hudRow}>
        <Ways s={s} />
        <div>
          {lastRate > 1 && s.mode !== "derby" && !s.call ? <p className={styles.streak}>れんぞく ×<Tenth value={lastRate} /></p> : null}
          {s.windText ? (
            <p className={styles.windChip}>
              <Icon name="wind" />
              {s.windText}
            </p>
          ) : null}
        </div>
      </div>

      {s.word ? (
        <p key={`w${s.word.id}`} className={styles.word} data-power={s.word.power > 0.9 ? "3" : s.word.power > 0.55 ? "2" : "1"} aria-hidden="true">
          {s.word.text}
        </p>
      ) : null}

      {s.shout ? (
        <p key={`s${s.shout.id}`} className={styles.shout} style={{ "--n": [...s.shout.text].length } as CSSProperties} aria-hidden="true">
          {s.shout.text}
        </p>
      ) : null}

      <div className={styles.flying} data-on={(s.flying && !s.call) || undefined} aria-hidden="true">
        <b ref={distance as RefObject<HTMLElement>}>0</b>
        <small>m</small>
      </div>

      {last ? (
        <div key={`c${s.call!.id}`} className={styles.call} data-kind={last.kind} data-side={(last.land && last.kind !== "foul" && !last.caught) || undefined} data-good={good || undefined}>
          <strong>{resultTitle(last)}</strong>
          {last.land && last.kind !== "foul" ? (
            <p className={styles.callCarry}>
              {last.caught ? null : <span>飛距離</span>}
              <b><Tenth value={last.carry} /></b>
              <small>m</small>
            </p>
          ) : null}
          {tip ? <p className={styles.callTip}>{tip}</p> : null}
          {good && s.mode !== "derby" ? <p className={styles.callPoints}>＋{formatPoints(last.points)}</p> : null}
          <ul className={styles.callTags}>
            {s.call!.medal ? <li data-tag={s.call!.medal === 4 ? "platinum" : "gold"}>{MEDAL_NAME[s.call!.medal]}にとどいた！</li> : null}
            {last.just ? <li data-tag="just">ジャスト！</li> : null}
            {last.kind === "homer" ? <li data-tag="way">{wayText(last)}</li> : null}
            {over && s.mode !== "derby" ? <li data-tag="over">柵ごえ <Tenth value={over} />m</li> : null}
            {last.wide ? <li data-tag="gold">{s.mode === "derby" ? "広角打法 はずれが1つもどる" : `広角打法 ＋${formatPoints(s.aim === "auto" ? POINTS.wide / 3 : POINTS.wide)}`}</li> : null}
            {last.hits.map((id) => (
              <li key={id} data-tag="target">
                {targetOf(id).name}
              </li>
            ))}
            {last.gold && good ? <li data-tag="gold">金のボール ×2</li> : null}
            {last.streak > 1 && s.mode !== "derby" ? <li>れんぞく ×<Tenth value={last.streak} /></li> : null}
          </ul>
        </div>
      ) : null}

      {guide ? <p className={styles.tapHint}>{s.aim === "auto" ? "球がホームベースに来る瞬間に、タップ！" : s.holding ? "球のしるしに合わせてすべらせて、来たらはなす！" : "わくの中に、指をおいてね"}</p> : null}
      {s.aim === "self" && waiting ? (
        <>
          <div className={styles.pad} data-off={s.holding || s.swung || undefined} data-new={guide || undefined} aria-hidden="true">
            <svg viewBox="0 0 96 60">
              <circle cx="48" cy="30" r="17" />
              <path d="M20 22 12 30l8 8M76 22l8 8-8 8M42 6l6-5 6 5M42 54l6 5 6-5" />
            </svg>
            {s.index < 5 ? <small>指をおいて、すべらせる</small> : null}
          </div>
          <Swings value={s.swing} quiet={s.released && (s.holding || s.swung)} onPick={onSwing} />
        </>
      ) : null}

      <footer className={styles.hudBottom}>
        <Timing slip={s.slip} />
      </footer>
      <p className="sr-only" aria-live="polite">
        {last ? `${resultTitle(last)} ${last.land && last.kind !== "foul" ? `${Math.round(last.carry)}メートル` : ""} ${tip} ${last.points ? `${last.points}点` : ""}` : ""}
      </p>
    </div>
  );
}

/** 「きょうの1本」のあいだの画面 */
export function ReplayView({ info, distance, onSkip }: { info: ReplayInfo; distance: RefObject<HTMLElement | null>; onSkip: () => void }) {
  const { result: r, pitch, shot } = info;
  return (
    <section className={styles.replay} data-shot={shot} aria-label="きょうの1本。いちばんの打球のリプレイ">
      <header>
        <strong>きょうの1本</strong>
        <small>
          {info.index + 1}球め {pitch.speed}km/h {PITCH_KINDS[pitch.kind].name}
        </small>
      </header>
      <footer>
        {shot === 1 ? (
          <>
            <p className={styles.replayCarry}>
              <b ref={distance as RefObject<HTMLElement>}>0</b>
              <small>m</small>
            </p>
            <dl>
              <div><dt>打球の速さ</dt><dd>{Math.round(r.ev)}<small>km/h</small></dd></div>
              <div><dt>角度</dt><dd>{Math.round(r.la)}<small>度</small></dd></div>
              <div><dt>高さ</dt><dd>{Math.round(r.apex)}<small>m</small></dd></div>
            </dl>
          </>
        ) : null}
      </footer>
      <button type="button" onClick={onSkip} autoFocus>
        とばす
      </button>
    </section>
  );
}
