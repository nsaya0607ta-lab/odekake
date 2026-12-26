"use client";

import { useEffect, useState } from "react";
import { BATS } from "@/lib/games/batting/bats";
import { TARGETS } from "@/lib/games/batting/config";
import type { PitcherSave } from "@/lib/games/batting/pitching/record";
import { FORMS, type FormId } from "@/lib/games/batting/pitching/throwing";
import { batStamps, freshBats, hasBat, stampsFor, type SaveData } from "@/lib/games/batting/progress";
import { SWINGS } from "@/lib/games/batting/swings";
import { formatPoints, POINTS } from "@/lib/games/batting/score";
import type { AimMode, BatId, Hand } from "@/lib/games/batting/types";
import { getBgmVolume, getTapVolume, setBgmVolume, setTapVolume } from "@/lib/sound-settings";
import styles from "./batting.module.css";
import { BatPicture, Icon, Sheet, StampMark } from "./ui";

/* ---------- バット ---------- */

/** 力の目もり（1〜5）。数字の小さなちがいを、見てわかる長さに */
const grade = (v: number, low: number, high: number) => Math.max(1, Math.min(5, Math.round(1 + ((v - low) / (high - low)) * 4)));

function Meter({ label, value }: { label: string; value: number }) {
  return (
    <span className={styles.meter} role="img" aria-label={`${label} 5のうち${value}`}>
      <small>{label}</small>
      <i>
        {[1, 2, 3, 4, 5].map((n) => (
          <b key={n} data-on={n <= value || undefined} />
        ))}
      </i>
    </span>
  );
}

export function BatSheet({ save, pictures, onPick, onSeen, onClose }: { save: SaveData; pictures: Map<BatId, string>; onPick: (id: BatId) => void; /** ひらいた（「NEW」を消す） */ onSeen: () => void; onClose: () => void }) {
  // ひらいたときに新しかったものは、とじるまで「NEW」のまま
  const [fresh] = useState(() => new Set(freshBats(save).map((b) => b.id)));
  useEffect(() => onSeen(), [onSeen]);
  const have = BATS.filter((b) => hasBat(save, b)).length;
  return (
    <Sheet title="バットだな" onClose={onClose} wide>
      <p className={styles.note}>
        <b>{have}</b> / {BATS.length}本。スタンプが集まると、バットがふえます（いま <b>{batStamps(save)}こ</b>。試合のスタンプも、数に入ります）。
      </p>
      <ul className={styles.batList}>
        {BATS.map((b) => {
          const open = hasBat(save, b);
          const on = save.bat === b.id;
          return (
            <li key={b.id}>
              <button type="button" className={styles.batCard} aria-pressed={on} disabled={!open} onClick={() => onPick(b.id)}>
                <span className={styles.batPicture}>
                  <BatPicture id={b.id} pictures={pictures} shadow={!open} />
                  {!open ? <Icon name="lock" /> : null}
                </span>
                <span className={styles.batText}>
                  <b>
                    {open ? b.name : "？？？"}
                    {open && b.trait ? <i className={styles.trait}>{b.trait}</i> : null}
                    {fresh.has(b.id) ? <i className={styles.fresh}>NEW</i> : null}
                  </b>
                  {open ? (
                    <>
                      <small>{b.lead}</small>
                      <span className={styles.meters}>
                        <Meter label="飛ぶ" value={grade(b.power, 0.955, 1.1)} />
                        <Meter label="しん" value={grade(b.meet, 0.76, 1.24)} />
                        <Meter label="太さ" value={grade(b.thick, 0.033, 0.069)} />
                        <Meter label="タイミング" value={grade(b.timing, 0.86, 1.14)} />
                      </span>
                    </>
                  ) : (
                    <small>スタンプ {b.need}こで届く</small>
                  )}
                </span>
                {on ? <em className={styles.using}>これ！</em> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p className={styles.note}>太いバットほど、球に当たりやすくなります。「しん」が広いと、まんなかを外してもよく飛びます（どちらも「ねらって打つ」のとき）。「タイミング」が広いと、早くてもおそくても前に飛びます。</p>
    </Sheet>
  );
}

/* ---------- スタンプ帳 ---------- */

const GROUPS = [
  { id: "target", title: "まとあて" },
  { id: "feat", title: "じまん" },
  { id: "medal", title: "メダル" },
] as const;

export function StampSheet({ save, onClose }: { save: SaveData; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const all = stampsFor(save);
  const picked = all.find((s) => s.id === open);
  return (
    <Sheet title="スタンプ帳" onClose={onClose} wide>
      <p className={styles.note}>
        <b>{save.stamps.length}</b> / {all.length} こ。タップすると、もらいかたがわかります。
      </p>
      {GROUPS.map((g) => (
        <section key={g.id} className={styles.stampGroup} data-rows={g.id === "medal" || undefined}>
          <h3>{g.title}</h3>
          <ul>
            {all.filter((s) => s.group === g.id).map((s) => {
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

/* ---------- 設定 ---------- */

export function Volumes({ onSound }: { onSound: () => void }) {
  const [v, setV] = useState(() => ({ bgm: getBgmVolume(), tap: getTapVolume() }));
  return (
    <div className={styles.volumes}>
      <label>
        <span>曲</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={v.bgm}
          onChange={(e) => {
            const n = Number(e.target.value);
            setV((o) => ({ ...o, bgm: n }));
            setBgmVolume(n);
          }}
        />
      </label>
      <label>
        <span>効果音</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={v.tap}
          onChange={(e) => {
            const n = Number(e.target.value);
            setV((o) => ({ ...o, tap: n }));
            setTapVolume(n);
            onSound();
          }}
        />
      </label>
    </div>
  );
}

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: readonly { id: T; name: string; lead: string }[]; onPick: (v: T) => void }) {
  return (
    <fieldset className={styles.choice} data-many={options.length > 2 || undefined}>
      <legend>{label}</legend>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onPick(o.id)}>
          <b>{o.name}</b>
          <small>{o.lead}</small>
        </button>
      ))}
    </fieldset>
  );
}

type PitcherPart = Partial<Pick<PitcherSave, "hand" | "form" | "ease">>;
type BatterPart = Partial<Pick<SaveData, "aim" | "hand">>;

function PitcherChoices({ save, onChange }: { save: PitcherSave; onChange: (part: PitcherPart) => void }) {
  return (
    <>
      <Choice<"self" | "auto">
        label="リリース"
        value={save.ease ? "auto" : "self"}
        onPick={(v) => onChange({ ease: v === "auto" })}
        options={[
          { id: "self", name: "自分でタップ", lead: "わっかが重なったら、タップ。ぴったりだと速くなる" },
          { id: "auto", name: "おまかせ", lead: "ねらうだけでいい。ナイスリリースは出ない" },
        ]}
      />
      <Choice<FormId> label="投げかた" value={save.form} onPick={(form) => onChange({ form })} options={FORMS} />
      <Choice<Hand>
        label="投げるうで"
        value={save.hand}
        onPick={(hand) => onChange({ hand })}
        options={[
          { id: "right", name: "右投げ", lead: "カーブは、左へ曲がる" },
          { id: "left", name: "左投げ", lead: "カーブは、右へ曲がる" },
        ]}
      />
    </>
  );
}

function BatterChoices({ save, onChange, points }: { save: SaveData; onChange: (part: BatterPart) => void; /** 点が3分の1になる遊びか */ points: boolean }) {
  return (
    <>
      <Choice<AimMode>
        label="打ちかた"
        value={save.aim}
        onPick={(aim) => onChange({ aim })}
        options={[
          { id: "self", name: "ねらって打つ", lead: "指をすべらせてバットを合わせ、はなすと振る" },
          { id: "auto", name: "かんたん", lead: points ? "タップのタイミングだけ。点は3分の1" : "タップのタイミングだけで打てる" },
        ]}
      />
      <Choice<Hand>
        label="打席"
        value={save.hand}
        onPick={(hand) => onChange({ hand })}
        options={[
          { id: "right", name: "右打ち", lead: "早く振ると左へ飛ぶ" },
          { id: "left", name: "左打ち", lead: "早く振ると右へ飛ぶ" },
        ]}
      />
    </>
  );
}

/** 設定。打つほう・投げるほう・両方（試合）のうち、いるものだけ */
export function SettingsSheet({ save, bat, mound, onBat, onMound, onSound, onClose }: { save: SaveData; bat: boolean; mound: boolean; onBat: (part: BatterPart) => void; onMound: (part: PitcherPart) => void; onSound: () => void; onClose: () => void }) {
  const both = bat && mound;
  return (
    <Sheet title={both ? "投げかた・打ちかた・音" : bat ? "打ちかた・音" : "投げかた・音"} onClose={onClose}>
      {mound ? <PitcherChoices save={save.pitcher} onChange={onMound} /> : null}
      {bat ? <BatterChoices save={save} onChange={onBat} points={!both} /> : null}
      <Volumes onSound={onSound} />
    </Sheet>
  );
}

/* ---------- あそびかた ---------- */

/** タイミングの絵：コースに合ったタイミングと、飛ぶ向き */
function TimingPicture({ hand }: { hand: Hand }) {
  const k = hand === "right" ? 1 : -1;
  return (
    <svg viewBox="0 0 300 150" className={styles.howPicture} role="img" aria-label={hand === "right" ? "早く振ると左へ、おそいと右へ飛ぶ。内角は早め、外角はおそめがよく飛ぶ" : "早く振ると右へ、おそいと左へ飛ぶ。内角は早め、外角はおそめがよく飛ぶ"}>
      <path d="M150 140 20 38Q150-26 280 38Z" fill="#8fce63" />
      <path d="M150 140 88 91a80 80 0 0 1 124 0Z" fill="#d6a46c" />
      <path d="M150 140 20 38M150 140 280 38" stroke="#fff" strokeWidth="3" />
      <path d="M20 38Q150-26 280 38" fill="none" stroke="#1f5c49" strokeWidth="7" />
      {([[-78 * k, 58, "内角を早めに", "#ff9a4a"], [0, 26, "まんなか", "#e0402f"], [78 * k, 58, "外角をおそめに", "#4f8fe0"]] as const).map(([x, y, text, color]) => (
        <g key={text}>
          <path d={`M150 134Q${150 + x * 0.42} ${y + 40} ${150 + x} ${y + 12}`} fill="none" stroke={color} strokeWidth="4" strokeDasharray="1 8" strokeLinecap="round" />
          <circle cx={150 + x} cy={y + 10} r="6" fill="#fff" stroke={color} strokeWidth="2.500" />
          <text x={150 + x} y={y - 4} textAnchor="middle" fontSize="15" fontWeight="900" fill="#17302c" stroke="#fff" strokeWidth="4" paintOrder="stroke">
            {text}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** ねらいの絵：上にストライクゾーンとバットの形、下に指をおくところ */
function AimPicture({ hand }: { hand: Hand }) {
  return (
    <svg viewBox="0 0 300 206" className={styles.howPicture} role="img" aria-label="ストライクゾーンの下に指をおいて、すべらせると、バットの形が動く">
      <rect width="300" height="206" rx="14" fill="#8fce63" />
      <path d="M0 74h300v118a14 14 0 0 1-14 14H14a14 14 0 0 1-14-14Z" fill="#4f9a78" />
      <rect x="106" y="12" width="88" height="94" fill="rgba(255,255,255,.2)" stroke="#fff" strokeWidth="3" />
      <g transform={hand === "right" ? undefined : "translate(300 0) scale(-1 1)"}>
        <g transform="translate(0 -7) rotate(5 160 66)">
          <path d="M22 61.500q-6 0-6 5t6 5l70 1.500q26 7 60 7h42q12-1.500 12-13.500t-12-13.500h-42q-34 0-60 7Z" fill="#e2ab66" fillOpacity=".86" stroke="#fff6c4" strokeWidth="3" />
        </g>
      </g>
      <circle cx="160" cy="52" r="11" fill="#fff" stroke="#17302c" strokeWidth="2" />
      <path d="M153 44q5 8 0 16M167 44q-5 8 0 16" fill="none" stroke="#e0402f" strokeWidth="2" />
      <rect x="62" y="122" width="176" height="74" rx="16" fill="rgba(14,44,40,.4)" stroke="#fff" strokeWidth="2.500" strokeDasharray="7 6" />
      <path d="M112 146l-10 9 10 9M188 146l10 9-10 9M141 136l9-8 9 8" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M141 206v-51q0-9 9-9t9 9v29q12-1 20 5 5 4 5 17Z" fill="#ffe3cf" stroke="#17302c" strokeWidth="2.500" strokeLinejoin="round" />
    </svg>
  );
}

export function HowSheet({ save, onClose }: { save: SaveData; onClose: () => void }) {
  return (
    <Sheet title="あそびかた" onClose={onClose} wide>
      <ol className={styles.how}>
        <li>
          <b>指でバットを合わせて、はなすと振る</b>
          <AimPicture hand={save.hand} />
          <p>ストライクゾーンの<b>下</b>に指をおくと、バットが横切る形が出ます。指をすべらせたぶんだけバットが動くので、球が指でかくれません。ゆっくり動かすと、こまかく合わせられます。</p>
          <p>球がマシンをはなれると、来る場所に白い球のしるしが出ます。バットを合わせて、来た瞬間に指をはなします。<b>変化球では、しるしが曲がるほうへ動く</b>ので、追いかけよう。</p>
          <p>
            見えている形に球が重なれば当たり。まんなかに合わせると、するどいライナー。<b>球のすこし下</b>をたたくと、高く遠くへ飛びます。上をたたくとゴロ、下すぎると高いフライです。
          </p>
          <p>
            <b>速い球ほど、いい当たりは遠くへ飛びます</b>。ほんものの野球と同じで、球のいきおいも、はねかえる力になるからです。
          </p>
        </li>
        <li>
          <b>タイミングで、飛ぶ向きが変わる</b>
          <TimingPicture hand={save.hand} />
          <p>
            早く振ると「引っぱり」、おそいと「流し打ち」。<b>自分に近い球（内角）は早めに、遠い球（外角）はおそめに</b>振ると、はしのほうへもホームランが飛びます。
          </p>
          <p>コースにぴったりなら「ジャスト！」。ずれすぎると、ファウルや空振りです。</p>
        </li>
        <li>
          <b>振りかたは、いつでも変えられる</b>
          <dl className={styles.swingList}>
            {SWINGS.map((w) => (
              <div key={w.id} data-swing={w.id}>
                <dt>{w.name}</dt>
                <dd>{w.lead}</dd>
              </div>
            ))}
          </dl>
          <p>ストライクゾーンの横のボタンで切りかえます。速い球はミートで合わせて、金のボールはフルスイング、のように使い分けよう。</p>
        </li>
        <li>
          <b>左・まんなか・右へ、打ち分ける</b>
          <p>ホームランを打った向きに、しるしがつきます。3つそろうと「広角打法」で、＋{formatPoints(POINTS.wide)}点。ダービーでは、はずれが1つもどります。</p>
        </li>
        <li>
          <b>飛んだ距離が、点になる</b>
          <dl className={styles.points}>
            <div><dt>飛距離 1m</dt><dd>{POINTS.meter}点</dd></div>
            <div><dt>柵をこえたぶん 1m<small>柵までは、1m {POINTS.meter}点のまま</small></dt><dd>{POINTS.over}点</dd></div>
            <div><dt>ホームラン</dt><dd>＋{formatPoints(POINTS.homer)}点</dd></div>
            <div><dt>ジャスト！</dt><dd>＋{POINTS.just}点</dd></div>
            <div><dt>広角打法（3つの向きへホームラン）</dt><dd>＋{formatPoints(POINTS.wide)}点</dd></div>
            <div><dt>フレブルがキャッチ</dt><dd>＋{POINTS.catch}点</dd></div>
            <div><dt>つづけて前に打つ<small>空振りとファウルで、もとにもどる</small></dt><dd>だんだん2倍まで</dd></div>
            <div><dt>金のボール（10球め・20球め）</dt><dd>2倍</dd></div>
          </dl>
          <p>打席とダービーには、銅・銀・金・<b>プラチナ</b>のメダルがあります。つぎのメダルに近づくと、点の下のゲージがのびます。</p>
        </li>
        <li>
          <b>グラウンドの的をねらう</b>
          <dl className={styles.points}>
            {TARGETS.map((t) => (
              <div key={t.id}>
                <dt>
                  {t.name}
                  <small>{t.lead}</small>
                </dt>
                <dd>＋{formatPoints(t.points)}点</dd>
              </div>
            ))}
          </dl>
        </li>
        <li>
          <b>「ランダム」は、なにが来るかわからない</b>
          <p>もみじ打席では、球種も速さも（60〜155km/h）、1球ごとに変わります。速さは「？？」で、球がマシンをはなれた瞬間にわかります。</p>
        </li>
        <li>
          <b>フレンドとくらべる・見せる</b>
          <p>「フレンド」のボタンで、打席ごとのベスト・ダービー・きょうの20球の順位が見られます。見えるのは、自分とフレンドだけ。ゲームのあとの「見せる」で、結果のカードをアプリのSNSにのせられます。</p>
        </li>
        <li>
          <b>むずかしいときは「かんたん」</b>
          <p>右上の設定から切りかえられます。バットの場所はおまかせで、球が来たらタップするだけ。点は3分の1になります。</p>
        </li>
      </ol>
      <p className={styles.note}>パソコンでは、マウスでねらって、ボタンをはなすと振ります。矢印キーとスペースキーでも打てます。振りかたは、1・2・3のキーです。</p>
    </Sheet>
  );
}
