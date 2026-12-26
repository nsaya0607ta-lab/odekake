"use client";

/** ピッチャーと試合のシート（球種・スタンプ帳・あそびかた） */
import { useState, type CSSProperties } from "react";
import { PITCH_KINDS } from "@/lib/games/batting/pitch";
import { CAP, EXTRA, GAP } from "@/lib/games/batting/pitching/game";
import { GAME_STAMPS, type GameSave, type GameStamp } from "@/lib/games/batting/pitching/game-record";
import { INNINGS, MERCY } from "@/lib/games/batting/pitching/match";
import { knows, PITCHER_STAMPS, type PitcherSave, type PitcherStamp } from "@/lib/games/batting/pitching/record";
import { FORMS, THROWS } from "@/lib/games/batting/pitching/throwing";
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

export function ThrowSheet({ save, more, onClose }: { save: PitcherSave; /** 試合のスタンプの数 */ more: number; onClose: () => void }) {
  return (
    <Sheet title="球種" onClose={onClose} wide>
      <p className={styles.note}>
        ピッチャーと試合のスタンプが、いま<b>{save.stamps.length + more}</b>こ。あつめると、あたらしい球をおぼえます。
      </p>
      <ul className={own.throws}>
        {THROWS.map((t) => {
          const on = knows(save, t, more);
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

type Group = { id: string; title: string };
type Book = { title: string; groups: readonly Group[]; stamps: readonly (PitcherStamp | GameStamp)[]; got: readonly string[]; total: readonly (readonly [string, number])[] };

/** ピッチャーのスタンプ帳・試合のスタンプ帳 */
function StampBook({ title, groups, stamps, got, total, onClose }: Book & { onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const picked = stamps.find((s) => s.id === open);
  return (
    <Sheet title={title} onClose={onClose} wide>
      <p className={styles.note}>
        <b>{got.length}</b> / {stamps.length} こ。タップすると、もらいかたがわかります。
      </p>
      {groups.map((g) => (
        <section key={g.id} className={styles.stampGroup}>
          <h3>{g.title}</h3>
          <ul>
            {stamps.filter((s) => s.group === g.id).map((s) => {
              const on = got.includes(s.id);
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
        {total.map(([name, n]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{n}</dd>
          </div>
        ))}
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

export function PitcherStampSheet({ save, onClose }: { save: PitcherSave; onClose: () => void }) {
  const { games, pitches, ks, shutouts } = save.total;
  return <StampBook title="ピッチャーのスタンプ帳" groups={[{ id: "feat", title: "じまん" }, { id: "medal", title: "メダル" }]} stamps={PITCHER_STAMPS} got={save.stamps} total={[["試合", games], ["投げた球", pitches], ["三振", ks], ["完封", shutouts]]} onClose={onClose} />;
}

export function GameStampSheet({ save, onClose }: { save: GameSave; onClose: () => void }) {
  const all = Object.values(save.teams);
  const sum = (k: "win" | "lose" | "draw") => all.reduce((n, t) => n + t[k], 0);
  return <StampBook title="試合のスタンプ帳" groups={[{ id: "win", title: "勝ったチーム" }, { id: "feat", title: "じまん" }]} stamps={GAME_STAMPS} got={save.stamps} total={[["勝ち", sum("win")], ["負け", sum("lose")], ["引き分け", sum("draw")], ["さいこう連勝", save.longest]]} onClose={onClose} />;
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
        <li>
          <b>投げかたは、3つ</b>
          <dl className={own.forms}>
            {FORMS.map((f) => (
              <div key={f.id}>
                <dt>{f.name}</dt>
                <dd>{f.lead}</dd>
              </div>
            ))}
          </dl>
          <p>右上の設定でえらべます。球の出どころが変わるので、おなじ球種でも、曲がってくる道すじがちがいます。</p>
        </li>
      </ol>
      <p className={styles.note}>パソコンでは、マウスでねらって、クリックでふりかぶり、もう一度クリックで投げます。矢印キーとスペースキー、球の種類は数字キーでも選べます。</p>
    </Sheet>
  );
}

/** 表と裏の絵 */
function HalvesPicture() {
  const card = (x: number, title: string, lead: string, tone: string) => (
    <g transform={`translate(${x} 12)`}>
      <rect width="130" height="86" rx="13" fill="#fffaf0" />
      <path d="M0 13a13 13 0 0 1 13-13h104a13 13 0 0 1 13 13v15H0Z" fill={tone} />
      <text x="65" y="21" textAnchor="middle" fontSize="16" fontWeight="900" fill="#fff">
        {title}
      </text>
      <text x="65" y="80" textAnchor="middle" fontSize="13" fontWeight="900" fill="#17302c">
        {lead}
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 300 110" className={styles.howPicture} role="img" aria-label="表は投げる。裏は打つ。こうたいで、くりかえす">
      <rect width="300" height="110" rx="14" fill="#4f9a78" />
      {card(10, "表", "投げて、守る", "#2f6fae")}
      {card(160, "裏", "打って、点を取る", "#d9402f")}
      <circle cx="68" cy="60" r="9" fill="#fff" stroke="#17302c" strokeWidth="2" />
      <path d="M64 54q4 6 0 12M72 54q-4 6 0 12" fill="none" stroke="#e0402f" strokeWidth="1.600" />
      <path d="M46 54H28M50 61H34M48 68H30" stroke="#8fb0c8" strokeWidth="3" strokeLinecap="round" />
      <path d="m204 72 46-20q7-2 9 2t-3 7l-50 13Z" fill="#e2ab66" stroke="#17302c" strokeWidth="2" strokeLinejoin="round" />
      <path d="M142 47l9 8-9 8M158 63l-9 8 9 8" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GameHowSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="試合のあそびかた" onClose={onClose} wide>
      <ol className={styles.how}>
        <li>
          <b>表は投げて、裏は打つ</b>
          <HalvesPicture />
          <p>フレブルズの一員になって、相手チームと試合をします。表は<b>ピッチャー</b>、裏は<b>バッター</b>。アウト3つで、こうたいです。操作は「投げる」「打つ」と同じです。</p>
        </li>
        <li>
          <b>裏は、ボールをよく見て</b>
          <p>相手のピッチャーは、ストライクも<b>ボール球</b>も投げてきます。わくから外れる球は、振らずに見おくろう。ボール4つで、1塁へ出られます。</p>
          <p>追いこまれると、わくの外ににげていく球が来ます。ピッチャーの頭の上に、つぎの球が出てしまうこともあります。</p>
        </li>
        <li>
          <b>ランナーをためて、大きいのを</b>
          <p>ヒットのあとのホームランは、いちどに何点も入ります。ゴロやフライは、相手の守りにアウトにされます。守りのいないところへ、強い当たりを打とう。</p>
          <p>フレブルズの9ひきは、とくいなことがちがいます。<b>強打</b>と<b>主砲</b>はよく飛び、<b>巧打</b>は当てやすく、<b>俊足</b>はゴロでも間に合うことがあります。</p>
        </li>
        <li>
          <b>相手のエースも、5人5色</b>
          <p>遅い球のコタロー、横から投げるピノ、地面すれすれのシロウ、速球のゴロスケ、なんでも投げるカイザー。投げさせるほど、相手もつかれてきます。</p>
        </li>
        <li>
          <b>同点なら、延長戦</b>
          <p>延長は{EXTRA}回まで。ランナー2塁からはじまります。それでも同じなら、引き分けです。さいごの回の裏に勝ちこすと、その場で<b>サヨナラ勝ち</b>。</p>
          <p>{GAP}点の差がつくと、コールドでおわり。1つの回に{CAP}点入ると、そこでチェンジです。</p>
        </li>
        <li>
          <b>とちゅうでやめても、つづきから</b>
          <p>1球ごとに、試合をおぼえています。ロビーの「つづきから」で、同じところからはじめられます。</p>
        </li>
      </ol>
      <p className={styles.note}>1試合は、3回で7〜9分、1回だけなら3〜4分です。</p>
    </Sheet>
  );
}
