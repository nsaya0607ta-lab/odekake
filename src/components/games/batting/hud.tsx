"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { BatSpec } from "@/lib/games/batting/bats";
import { targetOf, TOUCH_RATIO, JUST_RATIO } from "@/lib/games/batting/config";
import { PITCH_KINDS } from "@/lib/games/batting/pitch";
import { formatPoints } from "@/lib/games/batting/score";
import type { AimMode, BallResult, Pitch } from "@/lib/games/batting/types";
import styles from "./batting.module.css";
import type { Slip } from "./engine";
import { Icon, Tenth } from "./ui";

export type HudState = {
  title: string;
  mode: "cage" | "derby" | "daily";
  count: number | null;
  outs: number;
  aim: AimMode;
  index: number;
  pitch: Pitch | null;
  released: boolean;
  balls: readonly BallResult[];
  /** 打った瞬間の音の文字 */
  word: { id: number; text: string; power: number } | null;
  /** 1球の結果 */
  call: { id: number; result: BallResult; slip: Slip } | null;
  shout: { id: number; text: string } | null;
  slip: { id: number; slip: Slip } | null;
  flying: boolean;
  windText: string;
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
    wood: ["ボコッ", "カッ！", "カコーン！！"],
    metal: ["キンッ", "キィン！", "カキーン！！"],
    bread: ["ポフッ", "ポコッ！", "パコーン！！"],
    daikon: ["ボクッ", "ドスッ！", "ズドーン！！"],
    bone: ["コツッ", "カンッ！", "カコーン！！"],
    negi: ["ペシッ", "パシッ！", "スパーン！！"],
    iron: ["ゴッ", "ゴンッ！", "ドゴォーン！！"],
    gold: ["キンッ", "キラーン！", "カッキーン！！"],
  };
  return words[bat.sound][just ? 2 : quality > 0.62 ? 1 : 0];
}

export function resultTitle(r: BallResult): string {
  if (r.kind === "homer") return r.carry >= 125 ? "特大ホームラン！" : "ホームラン！";
  if (r.caught) return "ナイスキャッチ！";
  if (r.kind === "long") return r.carry >= 90 ? "フェンスまで、もう少し！" : "長打コース！";
  if (r.kind === "hit") return "ヒット！";
  if (r.kind === "fly") return "高いフライ";
  if (r.kind === "ground") return "ゴロ";
  if (r.kind === "foul") return "ファウル";
  return r.kind === "miss" ? "空振り" : "見のがし";
}

/** ずれのひとこと */
export function slipText(slip: Slip, aim: AimMode): string {
  const far = Math.abs(slip.n) > 1;
  if (slip.why === "early") return far ? "早すぎ！" : "すこし早い";
  if (slip.why === "late") return far ? "おそすぎ！" : "すこしおそい";
  if (aim === "self") {
    if (slip.why === "under") return "球の下を振った";
    if (slip.why === "over") return "球の上を振った";
    if (slip.why === "side") return "横がとどかない";
  }
  return "";
}

function Timing({ slip }: { slip: HudState["slip"] }) {
  const w = 50 / (TOUCH_RATIO + 0.15);
  const at = (n: number) => 50 + Math.max(-TOUCH_RATIO - 0.1, Math.min(TOUCH_RATIO + 0.1, n)) * w;
  return (
    <div className={styles.timing} aria-hidden="true">
      <small>はやい</small>
      <span className={styles.timingBar}>
        <i style={{ left: `${at(-1)}%`, right: `${100 - at(1)}%` }} data-zone="fair" />
        <i style={{ left: `${at(-JUST_RATIO)}%`, right: `${100 - at(JUST_RATIO)}%` }} data-zone="just" />
        {slip ? <b key={slip.id} style={{ left: `${at(slip.slip.n)}%` }} /> : null}
      </span>
      <small>おそい</small>
    </div>
  );
}

export function Hud({ s, distance, onPause, newcomer }: { s: HudState; distance: RefObject<HTMLElement | null>; onPause: () => void; newcomer: boolean }) {
  const total = s.balls.reduce((n, b) => n + b.points, 0);
  const score = useCount(total);
  const homers = s.balls.filter((b) => b.kind === "homer").length;
  const outs = s.balls.length - homers;
  const last = s.call?.result;
  const lastRate = s.balls[s.balls.length - 1]?.streak ?? 1;
  const good = !!last && last.points > 0;
  const tip = slipText(s.call?.slip ?? { n: 0, why: null }, s.aim);
  return (
    <div className={styles.hud}>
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
        </div>
        <div className={styles.speedChip} data-on={s.pitch ? true : undefined} data-gold={s.pitch?.gold || undefined}>
          {s.pitch ? (
            <>
              <b>
                {s.pitch.speed}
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
      {s.windText ? (
        <p className={styles.windChip}>
          <Icon name="wind" />
          {s.windText}
        </p>
      ) : null}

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
        <div key={`c${s.call!.id}`} className={styles.call} data-kind={last.kind} data-good={good || undefined}>
          <strong>{resultTitle(last)}</strong>
          {last.land && last.kind !== "foul" ? (
            <p className={styles.callCarry}>
              <b><Tenth value={last.carry} /></b>
              <small>m</small>
            </p>
          ) : null}
          {tip && !last.just && (last.kind === "miss" || last.kind === "foul" || Math.abs(s.call!.slip.n) > 0.45) ? <p className={styles.callTip}>{tip}</p> : null}
          {good && s.mode !== "derby" ? <p className={styles.callPoints}>＋{formatPoints(last.points)}</p> : null}
          <ul className={styles.callTags}>
            {last.just ? <li data-tag="just">ジャスト！</li> : null}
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

      <footer className={styles.hudBottom}>
        {newcomer && s.index < 3 && !s.flying && !s.call ? (
          <p className={styles.tapHint}>{s.aim === "self" ? "指をすべらせて赤い輪を球へ。はなすと振ります" : "黄色い輪がまんなかの円に重なったら、タップ！"}</p>
        ) : lastRate > 1 && !s.call && !s.flying && s.mode !== "derby" ? (
          <p className={styles.streak}>れんぞく ×<Tenth value={lastRate} /></p>
        ) : null}
        <Timing slip={s.slip} />
      </footer>
      <p className="sr-only" aria-live="polite">
        {last ? `${resultTitle(last)} ${last.land && last.kind !== "foul" ? `${Math.round(last.carry)}メートル` : ""} ${tip} ${last.points ? `${last.points}点` : ""}` : ""}
      </p>
    </div>
  );
}
