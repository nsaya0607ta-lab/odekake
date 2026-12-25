"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CHAPTERS, type Chapter, type ChapterId } from "@/lib/games/galaxy-golf/chapters";
import { decodeChallenge, isOldChallenge, MAX_GALAXY_NO, type CourseRef } from "@/lib/games/galaxy-golf/code";
import { createRng } from "@/lib/games/galaxy-golf/dmath";
import { dailyRecipe, dailySeed, makeCourse, numberRecipe, weekdayOf } from "@/lib/games/galaxy-golf/generator";
import { formatPoints, formatRate, pointsOf, rateOf } from "@/lib/games/galaxy-golf/points";
import {
  BALLS,
  clearedIn,
  dailyStreak,
  emptySave,
  flowersOf,
  flagOf,
  flagTotal,
  hanamaruOf,
  hanamaruTotal,
  hasBall,
  isChapterOpen,
  MAX_HANAMARU,
  nextStageId,
  oldSaveKey,
  OPEN_NEXT_AT,
  parseSave,
  pointsTotal,
  recordDaily,
  recordNumber,
  recordStage,
  saveKey,
  stringifySave,
  type BestRecord,
  type SaveData,
} from "@/lib/games/galaxy-golf/progress";
import { playShots, runSliced } from "@/lib/games/galaxy-golf/solver";
import { findStage, levelOf, stagesOf, type Stage } from "@/lib/games/galaxy-golf/stages";
import type { Course, Level, Shot } from "@/lib/games/galaxy-golf/types";
import { lockPageScroll } from "@/lib/scroll-lock";
import { drawBadges, type BadgeKind } from "./gl";
import styles from "./galaxy-golf.module.css";
import { GalaxyPlay, HowToPlay, type FinishReport, type PlayCourse } from "./play";
import { GalaxyPreview } from "./preview";
import type { DogPose } from "./scene";
import { BallPicture, GoalFlag, Hanamaru, HanamaruRow, Icon, Sheet } from "./ui";

const FACE: Record<ChapterId, BadgeKind> = { mikan: "mikan", daifuku: "daifuku", temari: "temari", ume: "ume", tsukimi: "dango", chikuwa: "warp" };
const DAYS = ["日", "月", "火", "水", "木", "金", "土"];
/** 曜日の顔ぶれ（FREE_RECIPES の順）に似合う空 */
const DAY_SKY: ChapterId[] = ["chikuwa", "mikan", "temari", "daifuku", "ume", "chikuwa", "tsukimi"];

const OLD_LETTER = "この挑戦状は、銀河がひろくなる前のものです。星のならびが変わったので、もう遊べません。新しい挑戦状を送ってもらってください。";

type FreeRef = Exclude<CourseRef, { kind: "stage" }>;
type Space = { course: Course; ace: Shot; rate: number };
type Playing = { key: number; data: PlayCourse; rival: Shot[] | null };
type Challenge = { ref: CourseRef; shots: Shot[] };

const LEVELS: { id: Level; name: string; lead: string }[] = [
  { id: "normal", name: "ふつう", lead: "星の重力で曲がる球を、フレブルのまつ「いぬの星」まで。" },
  { id: "hard", name: "むずかしい", lead: "星がふえて、ねらいの線は半分。そのかわり、点が大きい！" },
];

const chapterOf = (id: ChapterId): Chapter => CHAPTERS.find((c) => c.id === id)!;
const skyOf = (chapter: Chapter, level: Level) => (level === "hard" ? chapter.hard.sky : chapter.sky);
const refLevel = (ref: CourseRef): Level => (ref.kind === "stage" ? levelOf(ref.id) : ref.hard ? "hard" : "normal");
const dailyRef = (date: string, level: Level): FreeRef => ({ kind: "daily", date, ...(level === "hard" ? { hard: true } : {}) });
const numberRef = (no: number, level: Level): FreeRef => ({ kind: "number", no, ...(level === "hard" ? { hard: true } : {}) });

function stageData(stage: Stage): PlayCourse {
  const chapter = chapterOf(stage.chapter);
  const level = levelOf(stage.id);
  const no = stagesOf(level).filter((s) => s.chapter === stage.chapter).indexOf(stage) + 1;
  return {
    ref: { kind: "stage", id: stage.id },
    title: stage.name,
    sub: `${chapter.name} ${no}`,
    course: stage.course,
    ace: stage.ace,
    song: chapter.id,
    sky: skyOf(chapter, level),
    accent: chapter.accent,
    seed: CHAPTERS.indexOf(chapter) * 7 + no + (level === "hard" ? 43 : 0),
    easy: level === "normal" && chapter.id === "mikan",
    level,
    rate: stage.rate,
  };
}

function freeData(ref: FreeRef, space: Space): PlayCourse {
  const level = refLevel(ref);
  const chapter = chapterOf(DAY_SKY[ref.kind === "daily" ? weekdayOf(ref.date) : numberRecipe(ref.no, level).seed % 7]!);
  const [, m, d] = ref.kind === "daily" ? ref.date.split("-").map(Number) : [];
  return {
    ref,
    title: ref.kind === "daily" ? `${m}月${d}日の銀河` : `銀河 ${ref.no}番`,
    sub: ref.kind === "daily" ? `きょうの銀河・${dailyRecipe(ref.date, level).name}` : numberRecipe(ref.no, level).name,
    course: space.course,
    ace: space.ace,
    song: chapter.id,
    sky: skyOf(chapter, level),
    accent: chapter.accent,
    seed: ref.kind === "daily" ? dailySeed(ref.date, level) % 97 : ref.no % 97,
    easy: false,
    level,
    rate: space.rate,
  };
}

const spaceKey = (ref: FreeRef) => `${refLevel(ref)}:${ref.kind === "daily" ? ref.date : ref.no}`;

/** 作った銀河を覚えておく（同じ番号・同じ日なら、もう一度作らない） */
const spaces = new Map<string, Space>();

async function makeSpace(ref: FreeRef, opts: { budgetMs: number; signal: AbortSignal; onProgress?: (n: number) => void }): Promise<Space | null> {
  const key = spaceKey(ref);
  const known = spaces.get(key);
  if (known) return known;
  const level = refLevel(ref);
  const { seed, recipe } = ref.kind === "daily" ? { seed: dailySeed(ref.date, level), recipe: dailyRecipe(ref.date, level).recipe } : numberRecipe(ref.no, level);
  const made = await runSliced(makeCourse(seed, recipe), opts);
  if (!made) return null;
  const space = { course: made.course, ace: made.ace, rate: rateOf(level, made) };
  spaces.set(key, space);
  return space;
}

export function GalaxyGolfGame({ userId, today, dogs, challengeCode }: { userId: string; today: string; dogs: Record<DogPose, string>; challengeCode: string | null }) {
  const [save, setSave] = useState<SaveData>(emptySave);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [making, setMaking] = useState<{ title: string; shots: number } | null>(null);
  const [todaySpaces, setTodaySpaces] = useState<Partial<Record<Level, Space>>>(() => ({ normal: spaces.get(`normal:${today}`), hard: spaces.get(`hard:${today}`) }));
  const [sheet, setSheet] = useState<"howto" | "letter" | null>(null);
  const [message, setMessage] = useState("");
  const [faces, setFaces] = useState<Map<BadgeKind, string>>(new Map());
  const [challenge, setChallenge] = useState<Challenge | null>(() => (challengeCode ? decodeChallenge(challengeCode) : null));
  const makingAbort = useRef<AbortController | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    try {
      setSave(parseSave(window.localStorage.getItem(saveKey(userId)), window.localStorage.getItem(oldSaveKey(userId))));
    } catch {
      // 保存が使えない設定でも、遊べるようにしておく
    }
    setReady(true);
    setFaces(drawBadges(Object.values(FACE)));
    if (challengeCode) {
      if (!decodeChallenge(challengeCode)) setMessage(isOldChallenge(challengeCode) ? OLD_LETTER : "この挑戦状は読めませんでした。リンクがとちゅうで切れていないか、たしかめてください。");
      window.history.replaceState(null, "", window.location.pathname);
    }
    return () => makingAbort.current?.abort();
  }, [userId, challengeCode]);

  const update = useCallback(
    (change: (s: SaveData) => SaveData) => {
      const next = change(saveRef.current);
      saveRef.current = next;
      setSave(next);
      try {
        window.localStorage.setItem(saveKey(userId), stringifySave(next));
      } catch {
        // 容量がいっぱいなど。今回の遊びはそのまま続けられる
      }
    },
    [userId],
  );

  // きょうの銀河は、ロビーにいるあいだに少しずつ作っておく（押したらすぐ始まる）
  const inPlay = playing !== null;
  const { level } = save;
  const todaySpace = todaySpaces[level] ?? null;
  useEffect(() => {
    if (!ready || todaySpace || inPlay) return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      const space = await makeSpace(dailyRef(today, level), { budgetMs: 5, signal: abort.signal });
      if (space && !abort.signal.aborted) setTodaySpaces((s) => ({ ...s, [level]: space }));
    }, 700);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [today, todaySpace, inPlay, level, ready]);

  useEffect(() => (inPlay ? lockPageScroll() : undefined), [inPlay]);

  const launch = useCallback((data: PlayCourse, rival: Shot[] | null) => {
    setMessage("");
    setPlaying((old) => ({ key: (old?.key ?? 0) + 1, data, rival }));
  }, []);

  const openRef = useCallback(
    async (ref: CourseRef, rival: Shot[] | null) => {
      // 挑戦状で別の難易度へ行ったら、もどってきたロビーもその難易度にしておく
      if (refLevel(ref) !== saveRef.current.level) update((s) => ({ ...s, level: refLevel(ref) }));
      if (ref.kind === "stage") {
        const stage = findStage(ref.id);
        if (stage) launch(stageData(stage), rival);
        else setMessage("その銀河は見つかりませんでした。");
        return;
      }
      if (ref.kind === "daily" && ref.date > today) {
        setMessage("まだ来ていない日の銀河です。その日になったら、また読んでください。");
        return;
      }
      makingAbort.current?.abort();
      const abort = new AbortController();
      makingAbort.current = abort;
      const title = ref.kind === "daily" ? "きょうの銀河" : `銀河 ${ref.no}番`;
      const timer = window.setTimeout(() => setMaking({ title, shots: 0 }), 120);
      const space = await makeSpace(ref, { budgetMs: 14, signal: abort.signal, onProgress: (shots) => setMaking((m) => (m ? { ...m, shots } : m)) });
      window.clearTimeout(timer);
      if (abort.signal.aborted) return;
      setMaking(null);
      if (!space) {
        setMessage("この銀河はうまく作れませんでした。ほかの番号をためしてください。");
        return;
      }
      launch(freeData(ref, space), rival);
    },
    [launch, today, update],
  );

  const finish = useCallback(
    (data: PlayCourse, rec: BestRecord): FinishReport => {
      const before = saveRef.current;
      const { ref } = data;
      const { level, rate } = data;
      const par = data.course.par;
      const news: string[] = [];
      let old: BestRecord | undefined;
      let next: FinishReport["next"] = null;
      if (ref.kind === "stage") {
        old = before.best[ref.id];
        update((s) => recordStage(s, ref.id, rec));
        const after = saveRef.current;
        CHAPTERS.forEach((c, i) => {
          if (!isChapterOpen(before, i, level) && isChapterOpen(after, i, level)) news.push(`「${c.name}」への道がひらけた！`);
        });
        for (const b of BALLS) if (!hasBall(before, b) && hasBall(after, b)) news.push(`花丸${b.need}こ！ ボール「${b.name}」がとどいた`);
        const stages = stagesOf(level);
        const index = stages.findIndex((s) => s.id === ref.id);
        const follow = stages[index + 1];
        if (follow && isChapterOpen(after, CHAPTERS.findIndex((c) => c.id === follow.chapter), level)) {
          next = { label: follow.chapter === stages[index]!.chapter ? "つぎの銀河へ" : `${chapterOf(follow.chapter).name}へ`, go: () => launch(stageData(follow), null) };
        } else if (!follow && stages.every((s) => after.best[s.id])) {
          news.push(level === "hard" ? "「むずかしい」の30の銀河をぜんぶクリア！ おみごと！" : "30の銀河をぜんぶクリア！ つぎは「むずかしい」へ");
        }
      } else if (ref.kind === "daily") {
        old = before[level === "hard" ? "hardDaily" : "daily"][ref.date];
        // 前の日の銀河は遊べるけれど、連続の記録には入れない
        if (ref.date === today) {
          const was = dailyStreak(before, today);
          update((s) => recordDaily(s, ref.date, { ...rec, par, rate }, level));
          const streak = dailyStreak(saveRef.current, today);
          if (streak > was && streak > 1) news.push(`きょうの銀河、${streak}日れんぞく！`);
        }
      } else {
        old = before[level === "hard" ? "hardNumbers" : "numbers"][String(ref.no)];
        update((s) => recordNumber(s, ref.no, { ...rec, par, rate }, level));
        next = { label: "べつの銀河へ", go: () => void openRef(numberRef(randomNo(), level), null) };
      }
      return { isBest: old === undefined || pointsOf(rec, rate) > pointsOf(old, rate), news, next };
    },
    [launch, openRef, today, update],
  );

  const bestOf = (ref: CourseRef): BestRecord | undefined => {
    if (ref.kind === "stage") return save.best[ref.id];
    if (ref.kind === "daily") return save[ref.hard ? "hardDaily" : "daily"][ref.date];
    return save[ref.hard ? "hardNumbers" : "numbers"][String(ref.no)];
  };

  const exit = useCallback(() => setPlaying(null), []);
  const onSeen = useCallback((kinds: string[]) => update((s) => ({ ...s, seen: [...new Set([...s.seen, ...kinds])] })), [update]);
  const onStroke = useCallback(() => update((s) => ({ ...s, strokes: s.strokes + 1 })), [update]);
  const onFinish = useCallback((rec: BestRecord) => finish(playing!.data, rec), [finish, playing]);

  return (
    <>
      <main className={styles.lobby} data-level={level} inert={inPlay}>
        <Lobby
          save={save}
          ready={ready}
          today={today}
          todaySpace={todaySpace}
          faces={faces}
          message={message}
          challenge={challenge}
          onDismissChallenge={() => setChallenge(null)}
          onOpen={openRef}
          onBall={(ball) => update((s) => ({ ...s, ball }))}
          onLevel={(l) => update((s) => ({ ...s, level: l }))}
          onSheet={setSheet}
          covered={inPlay}
        />
      </main>
      {playing ? (
        <GalaxyPlay
          key={playing.key}
          data={playing.data}
          ball={save.ball}
          best={bestOf(playing.data.ref)}
          seen={save.seen}
          rival={playing.rival}
          dogs={dogs}
          showHowTo={!save.seen.includes("howto")}
          onSeen={onSeen}
          onStroke={onStroke}
          onFinish={onFinish}
          onExit={exit}
        />
      ) : null}
      {making ? (
        <div className={styles.making} role="status">
          <div>
            <span className={styles.makingSpin} aria-hidden="true" />
            <b>{making.title}をつくっています</b>
            <p>
              一筆書きができる星のならびをさがして、
              <br />
              <strong>{making.shots.toLocaleString("ja-JP")}通り</strong>の打ち方をためしました
            </p>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => {
                makingAbort.current?.abort();
                setMaking(null);
              }}
            >
              やめる
            </button>
          </div>
        </div>
      ) : null}
      {sheet === "howto" ? (
        <Sheet title="あそびかた" onClose={() => setSheet(null)}>
          <HowToPlay />
          <ul className={styles.notes}>
            <li>銀河の時計は、球が飛んでいるあいだだけ進みます。回っている月は、打つまでじっと待っていてくれます。</li>
            <li>すいこまれた・まいごになったときは、もとの場所から打ちなおし。打った数はふえて、取った金平糖はもどります。</li>
            <li>花丸は、クリアで1つ。画面の上に出ている点に届くと、2つ・3つにふえます。何打かかってもかまいません。花丸をためると、新しいボールがとどきます。</li>
            <li>1打ゴールの旗は、花丸とは別の、うでだめし。いちど取れば、消えません。</li>
            <li>「むずかしい」は、銀河が全部ちがいます。ルールは同じで、ねらいの線が半分になります。花丸も、とどくボールも別です。</li>
            <li>飛んでいるあいだ、画面を押しつづけると早送りになります。</li>
            <li>記録はこの端末に保存されます。</li>
          </ul>
        </Sheet>
      ) : null}
      {sheet === "letter" ? (
        <LetterSheet
          onClose={() => setSheet(null)}
          onRead={(c) => {
            setSheet(null);
            setChallenge(c);
            window.scrollTo({ top: 0 });
          }}
        />
      ) : null}
    </>
  );
}

function randomNo(): number {
  return 1 + Math.floor(createRng(Math.floor(Math.random() * 2 ** 32))() * MAX_GALAXY_NO);
}

function Lobby({
  save,
  ready,
  today,
  todaySpace,
  faces,
  message,
  challenge,
  onDismissChallenge,
  onOpen,
  onBall,
  onLevel,
  onSheet,
  covered,
}: {
  save: SaveData;
  ready: boolean;
  today: string;
  todaySpace: Space | null;
  faces: Map<BadgeKind, string>;
  message: string;
  challenge: Challenge | null;
  onDismissChallenge: () => void;
  onOpen: (ref: CourseRef, rival: Shot[] | null) => void;
  onBall: (id: SaveData["ball"]) => void;
  onLevel: (level: Level) => void;
  onSheet: (s: "howto" | "letter") => void;
  /** 遊んでいる間は、うしろの見本の絵を止める（画面の資源をゆずる） */
  covered: boolean;
}) {
  const [no, setNo] = useState("");
  const { level } = save;
  const hard = level === "hard";
  const total = hanamaruTotal(save, level);
  const points = pointsTotal(save, level);
  const flags = flagTotal(save, level);
  const next = findStage(nextStageId(save, level))!;
  const nextData = useMemo(() => stageData(next), [next]);
  const started = stagesOf(level).some((s) => save.best[s.id]);
  const todayBest = save[hard ? "hardDaily" : "daily"][today];
  const moved = Object.keys(save.kept).length > 0 && Object.keys(save.best).length === 0;
  const visited = Object.entries(save[hard ? "hardNumbers" : "numbers"]).slice(0, 12);
  const streak = dailyStreak(save, today);
  const dayChapter = chapterOf(DAY_SKY[weekdayOf(today)]!);
  const daySky = skyOf(dayChapter, level);
  const [, month, day] = today.split("-").map(Number);
  const number = /^\d{1,6}$/.test(no) && Number(no) >= 1 ? Number(no) : null;

  return (
    <div className={styles.lobbyInner}>
      <header className={styles.lobbyHead}>
        <Link href="/games" className={styles.roundButton} aria-label="ミニゲームにもどる">
          <Icon name="back" />
        </Link>
        <span className={styles.total} aria-label={`${hard ? "むずかしいの" : ""}花丸 ${total}こ。ぜんぶで${MAX_HANAMARU}こ。1打ゴールの旗 ${flags}本`}>
          <Hanamaru on />
          <b>{ready ? total : "–"}</b>
          <small>／{MAX_HANAMARU}</small>
          <GoalFlag level={1} />
          <b>{ready ? flags : "–"}</b>
          <small>／{stagesOf(level).length}</small>
        </span>
        <button type="button" className={styles.textButton} onClick={() => onSheet("howto")}>
          あそびかた
        </button>
      </header>

      <div className={styles.logo}>
        <h1>
          <span>まんまる</span>
          <span>銀河ゴルフ</span>
        </h1>
        <div className={styles.levels} role="group" aria-label="難易度">
          {LEVELS.map((l) => (
            <button key={l.id} type="button" aria-pressed={level === l.id} disabled={!ready} onClick={() => onLevel(l.id)}>
              {l.name}
            </button>
          ))}
        </div>
        <p>{LEVELS.find((l) => l.id === level)!.lead}</p>
      </div>

      {message ? <p className={styles.message} role="alert">{message}</p> : null}
      {ready && moved ? (
        <p className={styles.notice}>
          <b>銀河が、ひろくなりました</b>
          星がふえて、60の銀河がぜんぶ新しくなっています。いままでの花丸とボールは、そのまま。点は、新しい銀河で取りなおしです。
        </p>
      ) : null}
      {challenge ? <ChallengeCard challenge={challenge} today={today} onOpen={onOpen} onDismiss={onDismissChallenge} /> : null}

      <button type="button" className={styles.hero} disabled={!ready} onClick={() => onOpen({ kind: "stage", id: next.id }, null)}>
        {covered ? <span className={styles.heroPicture} /> : <GalaxyPreview course={next.course} sky={nextData.sky} accent={nextData.accent} seed={nextData.seed} w={360} h={290} ball={save.ball} fit="right" className={styles.heroPicture} />}
        <span className={styles.heroText}>
          <small>
            {nextData.sub}・点{formatRate(next.rate)}
          </small>
          <b>{next.name}</b>
        </span>
        <span className={styles.heroGo}>{started ? "つづきから" : "はじめる"}</span>
      </button>

      <button type="button" className={styles.daily} style={{ "--sky-0": daySky[0], "--sky-1": daySky[1], "--sky-2": daySky[2] } as CSSProperties} disabled={!ready} onClick={() => onOpen(dailyRef(today, level), null)}>
        <span className={styles.dailyDate}>
          <small>{month}月</small>
          <b>{day}</b>
          <small>{DAYS[weekdayOf(today)]}曜日</small>
        </span>
        <span className={styles.dailyText}>
          <b>きょうの銀河</b>
          <span>{hard ? "むずかしい・" : ""}{dailyRecipe(today, level).name}{hard ? "" : "（みんな共通）"}</span>
          <span className={styles.dailyState}>
            {todayBest ? (
              <>
                <HanamaruRow count={hanamaruOf(todayBest, todayBest.par)} />
                {flagOf(todayBest) ? <GoalFlag level={flagOf(todayBest)} /> : null}
                {`${formatPoints(pointsOf(todayBest, todayBest.rate))}点`}
              </>
            ) : (
              "まだ遊んでいません"
            )}
            {streak > 1 ? <em>{streak}日れんぞく</em> : null}
          </span>
        </span>
        <span className={styles.dailyPicture}>
          {todaySpace && !covered ? <GalaxyPreview key={level} course={todaySpace.course} sky={daySky} accent={dayChapter.accent} seed={dailySeed(today, level) % 97} w={84} h={124} /> : <i>？</i>}
        </span>
      </button>

      <section className={styles.chapters} aria-label="30の銀河">
        <h2>
          {hard ? "むずかしい・30の銀河" : "30の銀河"}
          <span aria-label={`合計${points}点`}>
            合計 <b>{ready ? formatPoints(points) : "–"}</b>点
          </span>
        </h2>
        {CHAPTERS.map((chapter, index) => {
          const open = isChapterOpen(save, index, level);
          const sky = skyOf(chapter, level);
          const stages = stagesOf(level).filter((s) => s.chapter === chapter.id);
          const prev = CHAPTERS[index - 1];
          const need = prev ? OPEN_NEXT_AT - clearedIn(save, prev.id, level) : 0;
          return (
            <article key={chapter.id} className={styles.chapter} data-open={open ? "yes" : ""} style={{ "--accent": chapter.accent, "--sky-0": sky[0], "--sky-1": sky[1], "--sky-2": sky[2] } as CSSProperties}>
              <div className={styles.chapterHead}>
                <span className={styles.chapterFace}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- その場で描いた絵（data URL） */}
                  {faces.get(FACE[chapter.id]) ? <img src={faces.get(FACE[chapter.id])} alt="" /> : null}
                </span>
                <span>
                  <h3>{chapter.name}</h3>
                  <p>{open ? (hard ? chapter.hard.lead : chapter.lead) : `${prev!.name}を、あと${need}つクリアするとひらく`}</p>
                </span>
              </div>
              {open ? (
                <ol className={styles.stages}>
                  {stages.map((s, i) => {
                    const best = save.best[s.id];
                    const flag = flagOf(best);
                    return (
                      <li key={s.id}>
                        <button type="button" disabled={!ready} onClick={() => onOpen({ kind: "stage", id: s.id }, null)} data-next={s.id === next.id ? "yes" : ""} aria-label={`${chapter.name} ${i + 1}、${s.name}、難しさ${s.rate}倍${best ? `。ベスト${pointsOf(best, s.rate)}点、花丸${flowersOf(save, s)}つ${flag === 2 ? "、一筆書きの金の旗" : flag ? "、1打ゴールの旗" : ""}` : "。まだクリアしていません"}`}>
                          <GoalFlag level={flag} />
                          <b>{i + 1}</b>
                          <HanamaruRow count={flowersOf(save, s)} label={false} />
                          <small data-best={best ? "yes" : ""}>{best ? formatPoints(pointsOf(best, s.rate)) : `点${formatRate(s.rate)}`}</small>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : null}
            </article>
          );
        })}
      </section>

      <section className={styles.panel} aria-labelledby="gg-number">
        <h2 id="gg-number">銀河番号</h2>
        <p>1〜999999 の番号ひとつに、銀河がひとつ。友だちと同じ番号を入れれば、同じ銀河で遊べます。{hard ? "「ふつう」と「むずかしい」では、同じ番号でも別の銀河です。" : ""}</p>
        <form
          className={styles.numberForm}
          onSubmit={(e) => {
            e.preventDefault();
            if (number) onOpen(numberRef(number, level), null);
          }}
        >
          <input value={no} onChange={(e) => setNo(e.target.value.replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)).replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="すきな数字" aria-label="銀河番号（1から999999）" />
          <button type="submit" className={styles.mainButton} disabled={!number || !ready}>
            行く
          </button>
          <button type="button" className={styles.subButton} disabled={!ready} onClick={() => onOpen(numberRef(randomNo(), level), null)}>
            おまかせ
          </button>
        </form>
        {visited.length ? (
          <ul className={styles.visited} aria-label="行ったことのある銀河">
            {visited.map(([n, r]) => (
              <li key={n}>
                <button type="button" onClick={() => onOpen(numberRef(Number(n), level), null)}>
                  {n}番<small>{`${formatPoints(pointsOf(r, r.rate))}点`}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className={styles.panel} aria-labelledby="gg-balls">
        <h2 id="gg-balls">ボール</h2>
        <p>花丸をためると、とどきます。飛びかたは、どれも同じ。</p>
        <ul className={styles.balls}>
          {BALLS.map((b) => {
            const have = hasBall(save, b);
            return (
              <li key={b.id}>
                <button type="button" disabled={!have} aria-pressed={save.ball === b.id} onClick={() => onBall(b.id)}>
                  <span className={styles.ballPicture}>
                    <BallPicture id={b.id} size={52} />
                  </span>
                  <b>{have ? b.name : "？？？"}</b>
                  <small>{have ? b.lead : `${b.level === "hard" ? "むずかしいで" : ""}花丸${b.need}こ`}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.panel} aria-labelledby="gg-letter">
        <h2 id="gg-letter">挑戦状</h2>
        <p>クリアしたあとに「挑戦状」を押すと、その銀河と、あなたの打ち方を送れます。とどいたリンクは、ここでも読めます。</p>
        <button type="button" className={styles.subButton} onClick={() => onSheet("letter")}>
          とどいた挑戦状を読む
        </button>
      </section>
    </div>
  );
}

function ChallengeCard({ challenge, today, onOpen, onDismiss }: { challenge: Challenge; today: string; onOpen: (ref: CourseRef, rival: Shot[] | null) => void; onDismiss: () => void }) {
  const { ref, shots } = challenge;
  const stage = ref.kind === "stage" ? findStage(ref.id) : null;
  const title = ref.kind === "stage" ? stage?.name : ref.kind === "daily" ? (ref.date === today ? "きょうの銀河" : `${Number(ref.date.slice(5, 7))}月${Number(ref.date.slice(8, 10))}日の銀河`) : `銀河 ${ref.no}番`;
  const hard = refLevel(ref) === "hard";
  if (!title) return <p className={styles.message}>この挑戦状の銀河は、見つかりませんでした。</p>;
  const played = stage ? playShots(stage.course, shots) : null;
  return (
    <section className={styles.letter} aria-label="とどいた挑戦状">
      <button type="button" className={styles.closeButton} onClick={onDismiss} aria-label="挑戦状をしまう">
        <Icon name="close" />
      </button>
      <small>挑戦状がとどいています</small>
      <b>
        {title}
        {hard ? <em className={styles.hardTag}>むずかしい</em> : null}
      </b>
      <p>{stage && played ? (played.ok ? `あいては ${formatPoints(pointsOf(played, stage.rate))}点。これより高い点なら勝ち！` : "あいての打ち方では、いぬの星に着きませんでした。クリアすれば勝ち！") : `あいては ${shots.length}打で到着。クリアすると、勝ち負けが出ます。`}</p>
      <button type="button" className={styles.mainButton} onClick={() => onOpen(ref, shots)}>
        うけて立つ
      </button>
    </section>
  );
}

function LetterSheet({ onClose, onRead }: { onClose: () => void; onRead: (c: Challenge) => void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState("");
  const read = () => {
    const code = /[?&]c=([\w.-]+)/.exec(text)?.[1] ?? /((?:s|[dn]h?)\d?\.[\w-]+\.[0-9a-z]+)/.exec(text)?.[1] ?? "";
    const c = decodeChallenge(code);
    if (c) onRead(c);
    else setBad(isOldChallenge(code) ? OLD_LETTER : "読めませんでした。リンクが、とちゅうで切れていないか見てみてください。");
  };
  return (
    <Sheet title="挑戦状を読む" onClose={onClose}>
      <p className={styles.sheetText}>とどいた文章かリンクを、そのままはりつけてください。</p>
      <textarea
        className={styles.letterInput}
        rows={4}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setBad("");
        }}
        aria-label="とどいた挑戦状"
        aria-invalid={bad !== ""}
      />
      {bad ? <p className={styles.sheetNote} role="alert">{bad}</p> : null}
      <button type="button" className={styles.mainButton} disabled={!text.trim()} onClick={read}>
        ひらく
      </button>
    </Sheet>
  );
}
