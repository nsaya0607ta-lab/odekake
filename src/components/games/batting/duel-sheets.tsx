"use client";

/** ピッチャーのシート（球種・スタンプ帳・あそびかた） */
import { useState, type CSSProperties } from "react";
import { PITCH_KINDS } from "@/lib/games/batting/pitch";
import { INNINGS, MERCY } from "@/lib/games/batting/pitching/match";
import { knows, PITCHER_STAMPS, type PitcherSave } from "@/lib/games/batting/pitching/record";
import { THROWS } from "@/lib/games/batting/pitching/throwing";
import type { Hand, PitchKind } from "@/lib/games/batting/types";
import styles from "./batting.module.css";
import own from "./duel.module.css";
import { Icon, Sheet, StampMark } from "./ui";

/** 曲がりかたの絵（ピッチャーから見た向き）。うすい線は、曲がらなかったとき */
function Bend({ kind, hand, color }: { kind: PitchKind; hand: Hand; color: string }) {
  const k = PITCH_KINDS[kind];
  const side = hand === "right" ? 1 : -1;
  const dx = -k.bx * side * 52;
  const dy = -k.by * 46 + (kind === "slow" ? 20 : 0);
  const top = kind === "slow" ? -6 : 14;
  return (
    <svg viewBox="0 0 76 62" className={own.bend} aria-hidden="true">
      <rect x="24" y="14" width="28" height="32" rx="2" />
      <path d={`M38 ${top + 2}V${kind === "straight" ? 30 : 24}`} strokeDasharray="2 4" />
      <path d={`M38 ${top}Q38 ${20 + dy * 0.12} ${38 + dx} ${Math.min(54, 24 + dy + (kind === "straight" ? 6 : 0))}`} stroke={color} strokeWidth="4" />
      <circle cx={38 + dx} cy={Math.min(54, 24 + dy + (kind === "straight" ? 6 : 0))} r="5.500" fill="#fff" stroke={color} strokeWidth="2.500" />
    </svg>
  );
}

export function ThrowSheet({ save, onClose }: { save: PitcherSave; onClose: () => void }) {
  return (
    <Sheet title="球種" onClose={onClose} wide>
      <p className={styles.note}>
        ピッチャーのスタンプが、いま<b>{save.stamps.length}</b>こ。あつめると、あたらしい球をおぼえます。
      </p>
      <ul className={own.throws}>
        {THROWS.map((t) => {
          const on = knows(save, t);
          return (
            <li key={t.id} data-off={!on || undefined} style={{ "--tone": t.color } as CSSProperties}>
              {on ? <Bend kind={t.id} hand={save.hand} color={t.color} /> : <span className={own.locked}><Icon name="lock" /></span>}
              <div>
                <b>{on ? t.name : "？？？"}</b>
                <p>{on ? t.lead : `スタンプ ${t.need}こで、おぼえる`}</p>
              </div>
              {on ? (
                <em>
                  {t.speed}
                  <small>km/h</small>
                </em>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

const GROUPS = [
  { id: "feat", title: "じまん" },
  { id: "medal", title: "メダル" },
] as const;

export function PitcherStampSheet({ save, onClose }: { save: PitcherSave; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const picked = PITCHER_STAMPS.find((s) => s.id === open);
  return (
    <Sheet title="ピッチャーのスタンプ帳" onClose={onClose} wide>
      <p className={styles.note}>
        <b>{save.stamps.length}</b> / {PITCHER_STAMPS.length} こ。タップすると、もらいかたがわかります。
      </p>
      {GROUPS.map((g) => (
        <section key={g.id} className={styles.stampGroup}>
          <h3>{g.title}</h3>
          <ul>
            {PITCHER_STAMPS.filter((s) => s.group === g.id).map((s) => {
              const on = save.stamps.includes(s.id);
              return (
                <li key={s.id}>
                  <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} aria-label={`${s.name}${on ? "（もらった）" : "（まだ）"}`} aria-pressed={open === s.id}>
                    <StampMark stamp={s} on={on} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <dl className={own.total}>
        <div><dt>試合</dt><dd>{save.total.games}</dd></div>
        <div><dt>投げた球</dt><dd>{save.total.pitches}</dd></div>
        <div><dt>三振</dt><dd>{save.total.ks}</dd></div>
        <div><dt>完封</dt><dd>{save.total.shutouts}</dd></div>
      </dl>
      <p className={styles.stampTell} aria-live="polite" data-open={picked ? true : undefined}>
        {picked ? (
          <>
            <b>{picked.name}</b>
            <span>{picked.lead}</span>
          </>
        ) : null}
      </p>
    </Sheet>
  );
}

/* ---------- あそびかた ---------- */

/** 1球の流れ：ねらう → はなす → わっかでタップ */
function StepsPicture() {
  const zone = (x: number) => <rect x={x + 26} y="16" width="44" height="50" fill="rgba(255,255,255,.2)" stroke="#fff" strokeWidth="2.500" />;
  const dot = (x: number, y: number, r = 6) => (
    <>
      <circle cx={x} cy={y} r={r + 3} fill="none" stroke="#fff" strokeWidth="2.500" />
      <circle cx={x} cy={y} r={r} fill="#ff5b45" />
    </>
  );
  const hand = (x: number, y: number) => <path d={`M${x - 8} ${y + 46}v-38q0-8 8-8t8 8v22q10-1 17 4 4 4 4 12Z`} fill="#ffe3cf" stroke="#17302c" strokeWidth="2.500" strokeLinejoin="round" />;
  return (
    <svg viewBox="0 0 300 150" className={styles.howPicture} role="img" aria-label="指をすべらせてねらい、はなすとふりかぶり、わっかが重なったらタップで投げる">
      <rect width="300" height="150" rx="14" fill="#4f9a78" />
      <path d="M100 8v134M200 8v134" stroke="rgba(255,255,255,.4)" strokeWidth="2" strokeDasharray="4 6" />
      {zone(2)}
      {dot(62, 58)}
      <path d="M28 104h34M54 96l9 8-9 8" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {hand(28, 104)}
      {zone(102)}
      {dot(162, 58)}
      <circle cx="162" cy="58" r="27" fill="none" stroke="#fff" strokeWidth="3" />
      <path d="M150 126v-22M141 112l9-9 9 9" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {zone(202)}
      {dot(262, 58)}
      <circle cx="262" cy="58" r="12.500" fill="none" stroke="#6dffa0" strokeWidth="4" />
      <path d="M226 98l-7-7M240 92v-9M254 98l7-7" fill="none" stroke="#ffe07a" strokeWidth="4" strokeLinecap="round" />
      {hand(240, 104)}
      {(["ねらう", "はなす", "タップ！"] as const).map((t, i) => (
        <text key={t} x={i * 100 + 50} y="86" textAnchor="middle" fontSize="14" fontWeight="900" fill="#fff" stroke="#17302c" strokeWidth="4" paintOrder="stroke">
          {i + 1} {t}
        </text>
      ))}
    </svg>
  );
}

export function PitcherHowSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="ピッチャーのあそびかた" onClose={onClose} wide>
      <ol className={styles.how}>
        <li>
          <b>ねらって、はなして、タップ！</b>
          <StepsPicture />
          <p>画面の下に指をおいて<b>すべらせる</b>と、ミットが動きます。指をはなすと、ふりかぶります。</p>
          <p>大きなわっかがちぢんで、きいろい帯に重なったところで<b>タップ</b>。ぴったりだと「ナイスリリース」で、速く、よく曲がります。早いと高めに、おそいと低めにずれて、大きくはずすとまんなかへの「すっぽぬけ」です。</p>
        </li>
        <li>
          <b>おなじ球ばかりだと、打たれる</b>
          <p>球の種類は、ゾーンの横のボタンでえらびます。打者は、さっき見た速さとコースに目がなれていきます。<b>速い球とおそい球</b>、<b>内と外</b>をまぜて投げよう。</p>
          <p>点線は、球が曲がってくる道すじです。ストライクのはしからボールへにげる球は、空振りをとりやすくなります。</p>
        </li>
        <li>
          <b>打者をよく見る</b>
          <p>打者の上に「速い球ねらい」「おそい球ねらい」と出たら、<b>反対の速さ</b>の球がよくききます。強いチームほど、顔に出しません。バットのゆれかたにも、ヒントがあります。</p>
          <p>名前の横の9つのますは、とくいなコース。赤いところは、さけたほうが安全です。</p>
        </li>
        <li>
          <b>打たれたら、守りにおまかせ</b>
          <p>なかまのフレブルが、捕って投げてアウトをとります。ランナーが1塁にいるときのゴロは、ダブルプレーのチャンス。低めの球は、ゴロになりやすくなります。</p>
        </li>
        <li>
          <b>{INNINGS}回を、何点におさえるか</b>
          <p>取られた点が少ないほど、いいメダルです。{MERCY}点取られると、そこで試合はおわり。投げるほどスタミナがへって、ナイスリリースの帯がせまくなります。回がかわると、少しもどります。</p>
        </li>
        <li>
          <b>むずかしいときは「おまかせリリース」</b>
          <p>右上の設定から切りかえられます。ねらうだけで、タップしなくても投げてくれます。ナイスリリースは出ません。</p>
        </li>
      </ol>
      <p className={styles.note}>パソコンでは、マウスでねらって、クリックでふりかぶり、もう一度クリックで投げます。矢印キーとスペースキー、球の種類は数字キーでも選べます。</p>
    </Sheet>
  );
}
