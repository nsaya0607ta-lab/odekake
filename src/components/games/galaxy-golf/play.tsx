"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { ChapterId } from "@/lib/games/galaxy-golf/chapters";
import { encodeChallenge, MAX_CODE_SHOTS, type CourseRef } from "@/lib/games/galaxy-golf/code";
import { BODIES, GUIDE_SECONDS_EASY, GUIDE_SECONDS_HARD, STAR_COUNT, type BodyKind } from "@/lib/games/galaxy-golf/config";
import { createWorld } from "@/lib/games/galaxy-golf/physics";
import { hanamaruOf, type BallId } from "@/lib/games/galaxy-golf/progress";
import { advise, countBits, missing, playShots, runSliced } from "@/lib/games/galaxy-golf/solver";
import type { Course, Level, Shot } from "@/lib/games/galaxy-golf/types";
import { getBgmVolume, getTapVolume, setBgmVolume, setTapVolume } from "@/lib/sound-settings";
import { GalaxyAudio } from "./audio";
import { drawBadges, STAR_COLORS, type BadgeKind } from "./gl";
import styles from "./galaxy-golf.module.css";
import { GalaxyScene, type DogPose, type RunState } from "./scene";
import { ShotMap } from "./shot-map";
import { Hanamaru, Icon, Sheet } from "./ui";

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
};

export type FinishReport = { isBest: boolean; news: string[]; next: { label: string; go: () => void } | null };

const NAMES = Object.fromEntries(Object.entries(BODIES).map(([k, b]) => [k, b.name])) as Record<BodyKind, string>;
const EXTRA: Record<"cloud" | "warp", { name: string; trait: string; lead: string }> = {
  cloud: { name: "わたあめ雲", trait: "ブレーキ", lead: "中を通ると、ふわっとおそくなる。速すぎる球を、着地させたいときに。" },
  warp: { name: "ちくわ", trait: "ワープ", lead: "入ると、もう片方のちくわから、同じ向き・同じ速さで飛びだす。2組あるときは、同じ色どうしがつながっている。" },
};
const infoOf = (k: BodyKind | "cloud" | "warp") => (k === "cloud" || k === "warp" ? EXTRA[k] : BODIES[k]);

/** おてほんを、クリア前でも見られるようになるスコア */
const EXAMPLE_AT = 8;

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
        <b>スコア＝打った数＋取りのこした金平糖</b>
        <span>金平糖は3つ。いぬの星に着くまでに取れなかったぶんが、スコアにたされる。少ないほどえらい。</span>
      </li>
      <li>
        <b>めざすは「一筆書き」</b>
        <span>1打で金平糖をぜんぶ取って着けば、スコア1。どの銀河にも、かならず一筆書きの打ち方がある。</span>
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
  best: number | undefined;
  seen: readonly string[];
  rival: Shot[] | null;
  dogs: Record<DogPose, string>;
  /** はじめて遊ぶときは、遊びかたから */
  showHowTo: boolean;
  onSeen: (kinds: string[]) => void;
  onStroke: () => void;
  onFinish: (rec: { score: number; shots: Shot[] }) => FinishReport;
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

  const [run, setRun] = useState<Pick<RunState, "shots" | "got" | "hints">>({ shots: [], got: 0, hints: 0 });
  const [flying, setFlying] = useState(false);
  const [watching, setWatching] = useState(false);
  const [result, setResult] = useState<(FinishReport & { score: number; strokes: number; got: number; hints: number; shots: Shot[] }) | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [fresh] = useState(() => starKindsOf(data.course).filter((k) => !seen.includes(k)));
  const [sheet, setSheet] = useState<SheetName>(() => (showHowTo || fresh.length ? "intro" : null));
  const [cleared, setCleared] = useState(best !== undefined);
  const [thinking, setThinking] = useState<number | null>(null);
  const [toast, setToast] = useState("");
  const [announce, setAnnounce] = useState("");
  const [hintShot, setHintShot] = useState<Shot | null>(null);
  const [volumes, setVolumes] = useState({ bgm: 0, tap: 0 });

  const props = useRef({ ball, dogs, onFinish, onStroke, best });
  props.current = { ball, dogs, onFinish, onStroke, best };

  const par = data.course.par;
  const score = run.shots.length + run.hints + missing(run.got);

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
        setRun({ shots: state.shots, got: state.got, hints: state.hints });
        setFlying(isFlying);
        if (isFlying) props.current.onStroke();
      },
      onStar: (got) => setRun((r) => ({ ...r, got })),
      onLanded: (end) => {
        if (end === "rest") setHintShot(null);
        setAnnounce(end === "rest" ? "着地しました" : end === "hole" ? "くろまめホールにすいこまれました。もとの場所から打ちなおし" : "まいごになりました。もとの場所から打ちなおし");
      },
      onGoal: (state) => {
        const total = state.shots.length + state.hints + missing(state.got);
        const report = props.current.onFinish({ score: total, shots: state.shots });
        setCleared(true);
        setHintShot(null);
        setResult({ ...report, score: total, strokes: state.shots.length, got: state.got, hints: state.hints, shots: state.shots });
        setAnnounce(`ゴール。スコア${total}`);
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
  const stamps = result ? hanamaruOf(result.score, par) : 0;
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
    if (!cleared && score < EXAMPLE_AT) {
      setToast(`おてほんは、クリアするか、スコアが${EXAMPLE_AT}になると見られます`);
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

  const rivalScore = rival ? playShots(data.course, rival).score : null;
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
          <div className={styles.score} role="status" aria-label={`打った数${run.shots.length + run.hints}、取りのこした金平糖${missing(run.got)}、スコア${score}、パー${par}`}>
            <span className={styles.scorePart}>
              <small>打った数</small>
              <b>{run.shots.length + run.hints}</b>
            </span>
            <i>＋</i>
            <span className={styles.scorePart}>
              <small>のこり</small>
              <span className={styles.konpeitoRow}>
                {Array.from({ length: STAR_COUNT }, (_, i) => (
                  <Konpeito key={i} index={i} on={!(run.got & (1 << i))} />
                ))}
              </span>
            </span>
            <i>＝</i>
            <span className={`${styles.scorePart} ${styles.scoreTotal}`} data-over={score > par ? "yes" : ""}>
              <small>スコア</small>
              <b>{score}</b>
            </span>
            <span className={styles.par}>
              パー{par}
              {best !== undefined ? <em>ベスト{best}</em> : null}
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
                <strong>{result.score === 1 ? "一筆書き！" : result.score <= par ? "パー以内！" : "クリア！"}</strong>
                <span>
                  打った{result.strokes}
                  {result.hints ? `＋ヒント${result.hints}` : ""}＋のこり{STAR_COUNT - countBits(result.got)}
                </span>
              </div>
              <div className={styles.resultNumber}>
                <small>スコア</small>
                <b>{result.score}</b>
                {result.isBest && best !== undefined ? <em>ベスト！</em> : null}
              </div>
            </div>
            {rivalScore !== null ? (
              <p className={styles.versus} data-win={result.score < rivalScore ? "win" : result.score === rivalScore ? "even" : "lose"}>
                {result.score < rivalScore ? "あなたの勝ち！" : result.score === rivalScore ? "ひきわけ！" : "あいての勝ち"}
                <span>
                  あいてはスコア{rivalScore}（青い点線）
                </span>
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
                {result.score > 1 ? "もう一度、ちぢめる" : "もう一度"}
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
            <button type="button" onClick={example} disabled={!idle} data-locked={!cleared && score < EXAMPLE_AT ? "yes" : ""}>
              <Icon name={!cleared && score < EXAMPLE_AT ? "lock" : "play"} />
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
          <p className={styles.sheetText}>いまの場所から打てる打ち方をぜんぶためして、つぎの1打のおすすめを、黄色い線で出します。スコアに<b>1</b>たされます。</p>
          <div className={styles.resultButtons}>
            <button type="button" className={styles.mainButton} onClick={askHint}>
              見る（＋1）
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

function ShareSheet({ data, result, onClose }: { data: PlayCourse; result: { score: number; hints: number; shots: Shot[] }; onClose: () => void }) {
  const [done, setDone] = useState("");
  const blocked = result.hints > 0 ? "ヒントを使わずにクリアした回は、挑戦状にできます。" : result.shots.length > MAX_CODE_SHOTS ? `${MAX_CODE_SHOTS}打までの回を、挑戦状にできます。` : "";
  const code = blocked ? "" : encodeChallenge(data.ref, result.shots);
  const url = code ? `${window.location.origin}/games/galaxy-golf?c=${code}` : "";
  const text = `まんまる銀河ゴルフ「${data.title}」${data.level === "hard" ? "（むずかしい）" : ""}を、スコア${result.score}でクリア！ この銀河、いくつで行ける？`;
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
            「{data.title}」とスコア<b>{result.score}</b>の打ち方を送ります。相手がクリアすると、あなたの軌道が相手の画面にそっくり再現されて、勝ち負けが出ます。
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
