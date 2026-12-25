"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { ChapterId } from "@/lib/games/galaxy-golf/chapters";
import { encodeChallenge, MAX_CODE_SHOTS, type CourseRef } from "@/lib/games/galaxy-golf/code";
import { BODIES, GUIDE_SECONDS_EASY, GUIDE_SECONDS_HARD, STAR_COUNT, type BodyKind } from "@/lib/games/galaxy-golf/config";
import { createWorld } from "@/lib/games/galaxy-golf/physics";
import { ACE_BONUS, AIR_POINTS, airPoints, formatAir, formatPoints, formatRate, GOAL_POINTS, KONPEITO_POINTS, LEAST_POINTS, pointsOf, STROKE_COST, targetOf } from "@/lib/games/galaxy-golf/points";
import { flagOf, hanamaruOf, type BallId, type BestRecord } from "@/lib/games/galaxy-golf/progress";
import { advise, countBits, missing, playShots, runSliced } from "@/lib/games/galaxy-golf/solver";
import type { Course, Level, Shot } from "@/lib/games/galaxy-golf/types";
import { getBgmVolume, getTapVolume, setBgmVolume, setTapVolume } from "@/lib/sound-settings";
import { GalaxyAudio } from "./audio";
import { drawBadges, STAR_COLORS, type BadgeKind } from "./gl";
import styles from "./galaxy-golf.module.css";
import { GalaxyScene, type DogPose, type RunState } from "./scene";
import { ShotMap } from "./shot-map";
import { GoalFlag, Hanamaru, Icon, Sheet } from "./ui";

export type PlayCourse = {
  ref: CourseRef;
  title: string;
  sub: string;
  course: Course;
  ace: Shot;
  song: ChapterId;
  sky: readonly [string, string, string];
  accent: string;
  seed: number;
  /** 予測線を長めにする（はじめの銀河） */
  easy: boolean;
  /** 「むずかしい」は、予測線が短い */
  level: Level;
  /** 点数にかける、コースの難しさ */
  rate: number;
};

export type FinishReport = { isBest: boolean; news: string[]; next: { label: string; go: () => void } | null };

const NAMES = Object.fromEntries(Object.entries(BODIES).map(([k, b]) => [k, b.name])) as Record<BodyKind, string>;
const EXTRA: Record<"cloud" | "warp", { name: string; trait: string; lead: string }> = {
  cloud: { name: "わたあめ雲", trait: "ブレーキ", lead: "中を通ると、ふわっとおそくなる。速すぎる球を、着地させたいときに。" },
  warp: { name: "ちくわ", trait: "ワープ", lead: "入ると、もう片方のちくわから、同じ向き・同じ速さで飛びだす。2組あるときは、同じ色どうしがつながっている。" },
};
const infoOf = (k: BodyKind | "cloud" | "warp") => (k === "cloud" || k === "warp" ? EXTRA[k] : BODIES[k]);

/** おてほんを、クリア前でも見られるようになる打数（ヒントも1打） */
const EXAMPLE_AT = 5;

export function starKindsOf(course: Course): (BodyKind | "cloud" | "warp")[] {
  const kinds = new Set<BodyKind | "cloud" | "warp">(course.bodies.map((b) => b.k).filter((k) => k !== "home"));
  if (course.clouds.length) kinds.add("cloud");
  if (course.warps.length) kinds.add("warp");
  return [...kinds];
}

/** 図鑑の1枚 */
export function StarCards({ kinds }: { kinds: readonly (BodyKind | "cloud" | "warp")[] }) {
  const [pictures, setPictures] = useState<Map<BadgeKind, string>>(new Map());
  const key = kinds.join(",");
  useEffect(() => {
    setPictures(drawBadges(key.split(",") as BadgeKind[]));
  }, [key]);
  return (
    <ul className={styles.starCards}>
      {kinds.map((k) => {
        const info = infoOf(k);
        return (
          <li key={k}>
            <span className={styles.starPicture}>
              {/* eslint-disable-next-line @next/next/no-img-element -- その場で描いた絵（data URL） */}
              {pictures.get(k) ? <img src={pictures.get(k)} alt="" /> : null}
            </span>
            <span>
              <b>{info.name}</b>
              <em>{info.trait}</em>
              <small>{info.lead}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function HowToPlay() {
  return (
    <ol className={styles.howto}>
      <li>
        <b>引っぱって、はなす</b>
        <span>画面のどこでも、とばしたい向きと反対へ引く。長く引くほど強い。星は球を引きよせるので、まっすぐは飛ばない。</span>
      </li>
      <li>
        <b>点は、高いほどいい</b>
        <span>
          いぬの星に着くと{GOAL_POINTS}点。金平糖は1つ＋{KONPEITO_POINTS}点。何回打ってもいいけれど、2打めからは1打ごとに−{STROKE_COST}点。それでも、着けばかならず{LEAST_POINTS}点はもらえる。点が高いと、花丸が2つ・3つにふえる。
        </span>
      </li>
      <li>
        <b>1打で入れると、旗がつく</b>
        <span>花丸とは別の「1打ゴール」の旗。その1打で金平糖もぜんぶ取れば「一筆書き」で、金の旗と＋{ACE_BONUS}点。どの銀河にも、かならず一筆書きの打ち方がある。</span>
      </li>
      <li>
        <b>長く飛んで着くほど、点がふえる</b>
        <span>
          いぬの星に着いた1打が、飛んでいた時間。1秒ごとに＋{AIR_POINTS}点で、何秒でもふえる。まっすぐ入れるより、星をぐるっと回してから入れるとお得。
        </span>
      </li>
      <li>
        <b>難しい銀河ほど、点が大きい</b>
        <span>最後に、銀河ごとの難しさ（×1.3〜×4.5くらい）をかける。画面の上の「点×2.0」が、その数字。</span>
      </li>
    </ol>
  );
}

function Konpeito({ index, on }: { index: number; on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`${styles.konpeito} ${on ? styles.konpeitoOn : ""}`} style={{ "--c": STAR_COLORS[index % 3] } as CSSProperties} aria-hidden="true">
      <path d="M12 2.500l2 2.700 3.200-1 .2 3.400 3.300 1-1.700 2.900 1.700 2.900-3.300 1-.2 3.400-3.200-1-2 2.700-2-2.700-3.200 1-.2-3.400-3.300-1 1.700-2.900-1.700-2.900 3.300-1 .2-3.400 3.200 1Z" />
    </svg>
  );
}

/** 点の内わけ */
function PointsBreakdown({ strokes, hints, konpeito, air, rate }: { strokes: number; hints: number; konpeito: number; air: number; rate: number }) {
  const over = (strokes + hints - 1) * STROKE_COST;
  const base = GOAL_POINTS + konpeito * KONPEITO_POINTS - over;
  const ace = over === 0 && konpeito === STAR_COUNT;
  return (
    <ul className={styles.breakdown} aria-label="点の内わけ">
      {base < LEAST_POINTS ? (
        <li>
          たくさん打っても<b>{LEAST_POINTS}</b>
        </li>
      ) : (
        <>
          <li>
            ゴール<b>{GOAL_POINTS}</b>
          </li>
          {konpeito ? (
            <li>
              金平糖{konpeito}つ<b>＋{konpeito * KONPEITO_POINTS}</b>
            </li>
          ) : null}
          {ace ? (
            <li>
              一筆書き<b>＋{ACE_BONUS}</b>
            </li>
          ) : null}
          {strokes > 1 ? (
            <li>
              {strokes}打<b>−{(strokes - 1) * STROKE_COST}</b>
            </li>
          ) : null}
          {hints ? (
            <li>
              ヒント{hints}<b>−{hints * STROKE_COST}</b>
            </li>
          ) : null}
        </>
      )}
      {airPoints(air) ? (
        <li data-air="yes">
          飛行{formatAir(air)}<b>＋{airPoints(air)}</b>
        </li>
      ) : null}
      <li data-rate="yes">
        難しさ<b>{formatRate(rate)}</b>
      </li>
    </ul>
  );
}

type SheetName = "intro" | "menu" | "hint" | "share" | null;

export function GalaxyPlay({
  data,
  ball,
  best,
  seen,
  rival,
  dogs,
  showHowTo,
  onSeen,
  onStroke,
  onFinish,
  onExit,
}: {
  data: PlayCourse;
  ball: BallId;
  best: BestRecord | undefined;
  seen: readonly string[];
  rival: Shot[] | null;
  dogs: Record<DogPose, string>;
  /** はじめて遊ぶときは、遊びかたから */
  showHowTo: boolean;
  onSeen: (kinds: string[]) => void;
  onStroke: () => void;
  onFinish: (rec: BestRecord) => FinishReport;
  onExit: () => void;
}) {
  const glRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const aimRef = useRef<HTMLParagraphElement>(null);
  const sceneRef = useRef<GalaxyScene | null>(null);
  const audioRef = useRef<GalaxyAudio | null>(null);

  const [run, setRun] = useState<Omit<RunState, "lie">>({ shots: [], got: 0, hints: 0, done: false, air: 0 });
  const [flying, setFlying] = useState(false);
  const [watching, setWatching] = useState(false);
  const [result, setResult] = useState<(FinishReport & BestRecord & { strokes: number; got: number; hints: number }) | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [fresh] = useState(() => starKindsOf(data.course).filter((k) => !seen.includes(k)));
  const [sheet, setSheet] = useState<SheetName>(() => (showHowTo || fresh.length ? "intro" : null));
  const [cleared, setCleared] = useState(best !== undefined);
  const [thinking, setThinking] = useState<number | null>(null);
  const [toast, setToast] = useState("");
  const [announce, setAnnounce] = useState("");
  const [hintShot, setHintShot] = useState<Shot | null>(null);
  const [volumes, setVolumes] = useState({ bgm: 0, tap: 0 });

  /** 早送りのしかたは、長く飛んだときに1回だけ伝える */
  const toldHurry = useRef(false);

  const props = useRef({ ball, dogs, onFinish, onStroke, best });
  props.current = { ball, dogs, onFinish, onStroke, best };

  const par = data.course.par;
  const { rate } = data;
  const strokes = run.shots.length + run.hints;
  // 「この1打で着いたら」の点。飛んでいる球・着いた球はもう打った数に入っているので、つぎを打つ前だけ1打たす
  const airing = flying || run.done;
  const nowScore = strokes + (airing ? 0 : 1) + missing(run.got);
  const now = pointsOf({ score: nowScore, air: airing ? run.air : 0 }, rate);
  // つぎにねらう花丸の点。2つ取ってあるか、飛んでいるあいだに2つの点をこえたら、3つの点
  const aimFlowers = hanamaruOf(best, par) >= 2 || (airing && now >= targetOf(par, rate, 2)) ? 3 : 2;
  const goalLine = targetOf(par, rate, aimFlowers);

  // 遊ぶ画面そのもの
  useEffect(() => {
    const glCanvas = glRef.current;
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!glCanvas || !canvas || !root) return;
    const audio = new GalaxyAudio(data.song);
    audioRef.current = audio;
    const scene = new GalaxyScene(glCanvas, canvas, {
      course: data.course,
      sky: data.sky,
      accent: data.accent,
      seed: data.seed,
      ball: props.current.ball,
      konpeitoPoints: Math.round(KONPEITO_POINTS * data.rate),
      guideSeconds: data.level === "hard" ? GUIDE_SECONDS_HARD : data.easy ? GUIDE_SECONDS_EASY : undefined,
      dogSrc: (pose) => props.current.dogs[pose],
      audio,
      onAim: (info) => {
        root.dataset.aiming = info ? "yes" : "";
        const el = aimRef.current;
        if (!el) return;
        el.dataset.on = info ? (info.ok ? "yes" : "no") : "";
        el.textContent = info ? (info.ok ? `向き ${(info.shot.a / 10).toFixed(1)}°　強さ ${info.shot.p}` : "そちらは地面です") : "";
      },
      onState: (state, isFlying) => {
        setRun({ shots: state.shots, got: state.got, hints: state.hints, done: state.done, air: state.air });
        setFlying(isFlying);
        if (isFlying) props.current.onStroke();
      },
      onStar: (got) => setRun((r) => ({ ...r, got })),
      onAir: (air) => {
        setRun((r) => ({ ...r, air }));
        if (air >= 100 && !toldHurry.current) {
          toldHurry.current = true;
          setToast("画面を押しているあいだ、早送り");
        }
      },
      onLanded: (end) => {
        if (end === "rest") setHintShot(null);
        setAnnounce(end === "rest" ? "着地しました" : end === "hole" ? "くろまめホールにすいこまれました。もとの場所から打ちなおし" : "まいごになりました。もとの場所から打ちなおし");
      },
      onGoal: (state) => {
        const total = state.shots.length + state.hints + missing(state.got);
        const report = props.current.onFinish({ score: total, air: state.air, shots: state.shots });
        setCleared(true);
        setHintShot(null);
        setResult({ ...report, score: total, air: state.air, strokes: state.shots.length, got: state.got, hints: state.hints, shots: state.shots });
        setAnnounce(`ゴール。${pointsOf({ score: total, air: state.air }, data.rate)}点`);
      },
      onWatchEnd: () => setWatching(false),
    });
    sceneRef.current = scene;
    const fit = () => scene.resize(root.clientWidth, root.clientHeight);
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(root);
    return () => {
      watcher.disconnect();
      scene.destroy();
      audio.destroy();
      sceneRef.current = null;
      audioRef.current = null;
    };
  }, [data]);

  useEffect(() => sceneRef.current?.setBall(ball), [ball]);

  // 上下のパネルにかくれないところへ、銀河をおさめる
  useLayoutEffect(() => {
    const apply = () => sceneRef.current?.setInsets({ top: (topRef.current?.offsetHeight ?? 90) + 4, bottom: (bottomRef.current?.offsetHeight ?? 80) + 6 });
    apply();
    const watcher = new ResizeObserver(apply);
    if (topRef.current) watcher.observe(topRef.current);
    if (bottomRef.current) watcher.observe(bottomRef.current);
    return () => watcher.disconnect();
  }, [mapOpen, result, watching, data]);

  useEffect(() => {
    sceneRef.current?.setLocked(sheet !== null || mapOpen || thinking !== null);
  }, [sheet, mapOpen, thinking]);

  // 結果が出たら、花丸を順に押す・相手の軌道を出す
  const stamps = result ? hanamaruOf(result, par) : 0;
  const flag = result ? flagOf({ score: result.score, air: result.air, shots: result.shots }) : 0;
  useEffect(() => {
    if (!result) return;
    const timers = Array.from({ length: stamps }, (_, i) => window.setTimeout(() => audioRef.current?.stamp(i), 260 + i * 260));
    if (rival) sceneRef.current?.showRival(rival);
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [result, rival, stamps]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const restart = useCallback(() => {
    setResult(null);
    setMapOpen(false);
    setHintShot(null);
    setWatching(false);
    setFlying(false);
    sceneRef.current?.restart();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
      // ボタンに合わせているときの Enter・スペースは、そのボタンのもの
      if ((e.code === "Enter" || e.code === "Space") && e.target instanceof HTMLButtonElement) return;
      if (e.code === "KeyR" && !sheet) return restart();
      if (sceneRef.current?.key(e.code, e.shiftKey)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [restart, sheet]);

  const example = () => {
    const scene = sceneRef.current;
    if (!scene || scene.flying) return;
    if (!cleared && strokes < EXAMPLE_AT) {
      setToast(`おてほんは、クリアするか、${EXAMPLE_AT}回打つと見られます`);
      return;
    }
    audioRef.current?.ensure();
    setMapOpen(false);
    setWatching(true);
    scene.watch(data.ace);
  };

  const openMap = () => {
    if (sceneRef.current?.flying) return;
    if (!cleared) {
      setToast("軌道の地図は、クリアするとひらきます");
      return;
    }
    setMapOpen(true);
  };

  const askHint = async () => {
    const scene = sceneRef.current;
    if (!scene || scene.flying) return;
    setSheet(null);
    setThinking(0);
    const { lie, got } = scene.state;
    const known = lie.t === 0 && got === 0 ? [data.ace] : [];
    const advice = await runSliced(advise(createWorld(data.course), lie, got, known), { onProgress: setThinking });
    // 考えているあいだに画面を閉じた・やりなおした
    if (sceneRef.current !== scene) return;
    setThinking(null);
    if (!advice?.shots[0]) {
      setToast("いい打ち方が見つかりませんでした。やりなおすのもひとつの手です");
      return;
    }
    scene.addHint(advice.shots[0]);
    setHintShot(advice.shots[0]);
  };

  const closeIntro = useCallback(() => {
    setSheet(null);
    // 遊びかたを見せた回は、星のカードを見せていない。みかん星のほかは、つぎに出てきたときに見せる
    onSeen(showHowTo ? ["howto", ...fresh.filter((k) => k === "mikan")] : fresh);
  }, [fresh, onSeen, showHowTo]);
  const closeSheet = useCallback(() => setSheet(null), []);
  const probe = useCallback((shot: Shot | null) => sceneRef.current?.probe(shot), []);
  const closeMap = useCallback(() => setMapOpen(false), []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [e.pointerId, e.clientX - box.left, e.clientY - box.top];
  };

  const rivalRun = rival ? playShots(data.course, rival) : null;
  const rivalPoints = rivalRun ? (rivalRun.ok ? pointsOf(rivalRun, rate) : 0) : null;
  const points = result ? pointsOf(result, rate) : 0;
  const firstTouch = data.easy && data.ref.kind === "stage" && data.ref.id === "mikan-1" && run.shots.length === 0 && !sheet && !mapOpen && !watching && best === undefined;
  const idle = !flying && !watching && thinking === null;

  return (
    <div ref={rootRef} className={styles.play} style={{ "--accent": data.accent, "--sky-0": data.sky[0], "--sky-1": data.sky[1], "--sky-2": data.sky[2] } as CSSProperties}>
      <canvas ref={glRef} className={styles.layer} aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className={styles.layer}
        tabIndex={0}
        role="application"
        aria-label="銀河。引っぱってはなすと打つ。キーボードでは、左右の矢印で向き、上下の矢印で強さ、Enter で打つ。Shift を押しながらでこまかく"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          sceneRef.current?.pointerDown(...at(e));
        }}
        onPointerMove={(e) => sceneRef.current?.pointerMove(...at(e))}
        onPointerUp={(e) => sceneRef.current?.pointerUp(e.pointerId)}
        onPointerCancel={() => sceneRef.current?.pointerCancel()}
        onContextMenu={(e) => e.preventDefault()}
      />

      <div ref={topRef} className={styles.top}>
        <div className={styles.topRow}>
          <button type="button" className={styles.roundButton} onClick={onExit} aria-label="銀河えらびにもどる">
            <Icon name="back" />
          </button>
          <div className={styles.title}>
            <small>
              {data.level === "hard" ? <em className={styles.hardTag}>むずかしい</em> : null}
              {data.sub}
              <em className={styles.rateTag}>点{formatRate(rate)}</em>
            </small>
            <h1>{data.title}</h1>
          </div>
          <button
            type="button"
            className={styles.roundButton}
            onClick={() => {
              setVolumes({ bgm: getBgmVolume(), tap: getTapVolume() });
              setSheet("menu");
            }}
            aria-label="音・遊びかた"
          >
            <Icon name="sound" />
          </button>
        </div>
        {mapOpen || result ? null : (
          <div className={styles.score} role="status" aria-live={flying ? "off" : "polite"} aria-label={`打った数${strokes}、取った金平糖${countBits(run.got)}、${airing ? `飛行${formatAir(run.air)}、いま着くと` : "この1打で着くと"}${now}点、花丸${aimFlowers}つは${goalLine}点`}>
            <span className={styles.scorePart}>
              <small>打った数</small>
              <b>{strokes}</b>
            </span>
            <span className={styles.scorePart}>
              <small>金平糖</small>
              <span className={styles.konpeitoRow}>
                {Array.from({ length: STAR_COUNT }, (_, i) => (
                  <Konpeito key={i} index={i} on={Boolean(run.got & (1 << i))} />
                ))}
              </span>
            </span>
            <span className={`${styles.scorePart} ${styles.scoreTotal}`}>
              <small>{airing ? `飛行${formatAir(run.air)}・いま着くと` : "この1打で着くと"}</small>
              <b key={nowScore}>
                {formatPoints(now)}
                <small>{airing ? "点" : "点〜"}</small>
              </b>
            </span>
            <span className={styles.par}>
              <span data-done={airing && now >= goalLine ? "yes" : ""}>
                花丸{aimFlowers}つ {formatPoints(goalLine)}
              </span>
              {best !== undefined ? <em>ベスト {formatPoints(pointsOf(best, rate))}</em> : null}
            </span>
          </div>
        )}
        <p ref={aimRef} className={styles.aim} aria-live="off" />
        {hintShot && idle && !result ? (
          <p className={styles.hintLine}>
            黄色い線の打ち方：向き <b>{(hintShot.a / 10).toFixed(1)}°</b> 強さ <b>{hintShot.p}</b>
          </p>
        ) : null}
        {watching ? <p className={styles.hintLine}>おてほん：1打で、金平糖をぜんぶ</p> : null}
      </div>

      {firstTouch ? (
        <div className={styles.coach} aria-hidden="true">
          <span className={styles.coachLine} />
          <span className={styles.coachHand} />
          <p>下へ引っぱって、はなす</p>
        </div>
      ) : null}

      {toast ? <p className={styles.toast} role="status">{toast}</p> : null}
      <p className="sr-only" aria-live="assertive">{announce}</p>

      <div ref={bottomRef} className={styles.bottom}>
        {mapOpen ? (
          <ShotMap course={data.course} mine={result?.shots[0] ?? run.shots[0] ?? data.ace} names={NAMES} onProbe={probe} onClose={closeMap} />
        ) : watching ? (
          <button
            type="button"
            className={styles.ghostButton}
            onClick={() => {
              sceneRef.current?.stopWatch();
              setWatching(false);
            }}
          >
            おてほんをとじる
          </button>
        ) : result ? (
          <section className={styles.result} aria-label="結果">
            <div className={styles.resultTop}>
              <div className={styles.resultStamps} aria-label={`花丸 ${stamps}つ`} role="img">
                {[0, 1, 2].map((i) => (
                  <span key={i} style={{ "--i": i } as CSSProperties} data-on={i < stamps ? "yes" : ""}>
                    <Hanamaru on={i < stamps} />
                  </span>
                ))}
              </div>
              <div className={styles.resultScore}>
                <strong>{flag === 2 ? "一筆書き！" : stamps >= 2 ? `花丸${stamps}つ！` : "クリア！"}</strong>
                <span>{stamps === 3 ? `${result.strokes}打で到着` : `花丸${stamps + 1}つまで、あと${formatPoints(targetOf(par, rate, stamps === 2 ? 3 : 2) - points)}点`}</span>
              </div>
              <div className={styles.resultNumber}>
                <b>
                  {formatPoints(points)}
                  <small>点</small>
                </b>
                {result.isBest && best !== undefined ? <em>ベスト！</em> : null}
              </div>
            </div>
            {flag ? (
              <p className={styles.flagLine} data-level={flag}>
                <GoalFlag level={flag} />
                {flag === 2 ? "金の旗" : "1打ゴール！"}
                <span>{flag === 2 ? "1打で、金平糖もぜんぶ" : "金平糖もぜんぶ取れば、金の旗"}</span>
              </p>
            ) : null}
            <PointsBreakdown strokes={result.strokes} hints={result.hints} konpeito={countBits(result.got)} air={result.air} rate={rate} />
            {rivalPoints !== null ? (
              <p className={styles.versus} data-win={points > rivalPoints ? "win" : points === rivalPoints ? "even" : "lose"}>
                {points > rivalPoints ? "あなたの勝ち！" : points === rivalPoints ? "ひきわけ！" : "あいての勝ち"}
                <span>{rivalPoints ? `あいては${formatPoints(rivalPoints)}点（青い点線）` : "あいては着きませんでした"}</span>
              </p>
            ) : null}
            {result.news.map((n) => (
              <p key={n} className={styles.news}>{n}</p>
            ))}
            <div className={styles.resultButtons}>
              {result.next ? (
                <button type="button" className={styles.mainButton} onClick={result.next.go}>
                  {result.next.label}
                </button>
              ) : null}
              <button type="button" className={result.next ? styles.subButton : styles.mainButton} onClick={restart}>
                {result.score > 1 ? "もっと高い点へ" : "もっと長く飛ばす"}
              </button>
            </div>
            <div className={styles.tools}>
              <button type="button" onClick={openMap}>
                <Icon name="map" />
                軌道の地図
              </button>
              <button type="button" onClick={example}>
                <Icon name="play" />
                おてほん
              </button>
              <button type="button" onClick={() => setSheet("share")}>
                <Icon name="send" />
                挑戦状
              </button>
            </div>
          </section>
        ) : (
          <div className={styles.tools} data-dim={flying ? "yes" : ""}>
            <button type="button" onClick={restart} disabled={!run.shots.length && !run.hints}>
              <Icon name="retry" />
              やりなおし
            </button>
            <button type="button" onClick={() => idle && setSheet("hint")} disabled={!idle}>
              <Icon name="hint" />
              {thinking === null ? "ヒント" : `${thinking.toLocaleString("ja-JP")}通り`}
            </button>
            <button type="button" onClick={example} disabled={!idle} data-locked={!cleared && strokes < EXAMPLE_AT ? "yes" : ""}>
              <Icon name={!cleared && strokes < EXAMPLE_AT ? "lock" : "play"} />
              おてほん
            </button>
            <button type="button" onClick={openMap} disabled={!idle} data-locked={cleared ? "" : "yes"}>
              <Icon name={cleared ? "map" : "lock"} />
              軌道の地図
            </button>
          </div>
        )}
      </div>

      {sheet === "intro" ? (
        <Sheet title={showHowTo ? "まんまる銀河ゴルフのあそびかた" : "はじめての星"} onClose={closeIntro}>
          {showHowTo ? <HowToPlay /> : <StarCards kinds={fresh} />}
          <button type="button" className={styles.mainButton} onClick={closeIntro}>
            {showHowTo ? "打ってみる" : "わかった"}
          </button>
        </Sheet>
      ) : null}
      {sheet === "hint" ? (
        <Sheet title="ヒントを見る" onClose={closeSheet}>
          <p className={styles.sheetText}>いまの場所から打てる打ち方をぜんぶためして、つぎの1打のおすすめを、黄色い線で出します。1打ぶん、点が<b>{Math.round(STROKE_COST * rate)}</b>へります。</p>
          <div className={styles.resultButtons}>
            <button type="button" className={styles.mainButton} onClick={askHint}>
              見る（−{Math.round(STROKE_COST * rate)}点）
            </button>
            <button type="button" className={styles.subButton} onClick={closeSheet}>
              自分で考える
            </button>
          </div>
        </Sheet>
      ) : null}
      {sheet === "menu" ? (
        <Sheet title="音・遊びかた" onClose={closeSheet}>
          <label className={styles.slider}>
            曲
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volumes.bgm}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolumes((o) => ({ ...o, bgm: v }));
                setBgmVolume(v);
              }}
            />
          </label>
          <label className={styles.slider}>
            効果音
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volumes.tap}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolumes((o) => ({ ...o, tap: v }));
                setTapVolume(v);
              }}
            />
          </label>
          <HowToPlay />
          <h3 className={styles.sheetSub}>この銀河の星</h3>
          <StarCards kinds={[...starKindsOf(data.course), "home"]} />
        </Sheet>
      ) : null}
      {sheet === "share" && result ? <ShareSheet data={data} result={result} onClose={closeSheet} /> : null}
    </div>
  );
}

function ShareSheet({ data, result, onClose }: { data: PlayCourse; result: BestRecord & { hints: number }; onClose: () => void }) {
  const [done, setDone] = useState("");
  const blocked = result.hints > 0 ? "ヒントを使わずにクリアした回は、挑戦状にできます。" : result.shots.length > MAX_CODE_SHOTS ? `${MAX_CODE_SHOTS}打までの回を、挑戦状にできます。` : "";
  const code = blocked ? "" : encodeChallenge(data.ref, result.shots);
  const url = code ? `${window.location.origin}/games/galaxy-golf?c=${code}` : "";
  const text = `まんまる銀河ゴルフ「${data.title}」${data.level === "hard" ? "（むずかしい）" : ""}で${formatPoints(pointsOf(result, data.rate))}点！ この銀河、何点とれる？`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setDone("コピーしました。LINE などにはりつけて送れます");
    } catch {
      setDone("コピーできませんでした。下の文字を長押ししてコピーしてください");
    }
  };
  const share = async () => {
    try {
      await navigator.share({ text, url });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      await copy();
    }
  };
  return (
    <Sheet title="挑戦状を送る" onClose={onClose}>
      {blocked ? (
        <p className={styles.sheetText}>{blocked}</p>
      ) : (
        <>
          <p className={styles.sheetText}>
            「{data.title}」で<b>{formatPoints(pointsOf(result, data.rate))}点</b>の打ち方を送ります。相手がクリアすると、あなたの軌道が相手の画面にそっくり再現されて、勝ち負けが出ます。
          </p>
          <div className={styles.resultButtons}>
            {typeof navigator.share === "function" ? (
              <button type="button" className={styles.mainButton} onClick={share}>
                送る
              </button>
            ) : null}
            <button type="button" className={typeof navigator.share === "function" ? styles.subButton : styles.mainButton} onClick={copy}>
              リンクをコピー
            </button>
          </div>
          <p className={styles.codeBox}>{url}</p>
          <p className={styles.sheetNote} role="status">
            {done || "アプリにログインしている人が、リンクから遊べます。"}
          </p>
        </>
      )}
    </Sheet>
  );
}
