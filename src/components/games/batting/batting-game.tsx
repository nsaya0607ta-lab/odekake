"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { batOf } from "@/lib/games/batting/bats";
import { CAGES, cageOf, cagePitches, dailyOf, DERBY_MEDALS, derbyPitch, derbyWindow, windowOf, type Cage, type CageId, type ThemeId } from "@/lib/games/batting/cages";
import { boardOf } from "@/lib/games/batting/friends";
import { teamOf } from "@/lib/games/batting/pitching/teams";
import { DERBY_OUTS, DERBY_OUTS_EASY, GAME_BALLS, targetOf } from "@/lib/games/batting/config";
import { countHomers, dailyStreak, emptySave, freshBats, oldSaveKey, parseSave, recordGame, saveKey, seeBats, shownMedal, stampsFor, stringifySave, sumPoints, type GameMode, type Medal, type SaveData } from "@/lib/games/batting/progress";
import { formatPoints } from "@/lib/games/batting/score";
import type { SwingId } from "@/lib/games/batting/swings";
import type { BallResult, BatId } from "@/lib/games/batting/types";
import { lockPageScroll } from "@/lib/scroll-lock";
import { BattingAudio } from "./audio";
import styles from "./batting.module.css";
import { DuelHud } from "./duel-hud";
import { DuelLobby, type DuelSheetId } from "./duel-lobby";
import { GameResult, MoundResult } from "./duel-result";
import { GameHowSheet, GameStampSheet, PitcherHowSheet, PitcherStampSheet, ThrowSheet } from "./duel-sheets";
import type { BattingEngine, EngineEvents, Plan, ReplayInfo } from "./engine";
import { FriendSheet, myRank } from "./friends";
import { useBackGuard, useTouchGuard } from "./guard";
import { hitWord, Hud, ReplayView, type HudState } from "./hud";
import type { DogPictures } from "./poses";
import { ResultCard, type Finished } from "./result";
import { ShareSheet } from "./share";
import { BatSheet, HowSheet, SettingsSheet, StampSheet, Volumes } from "./sheets";
import { SKY } from "./sky";
import { BatPicture, Icon, MEDAL_NAME, MedalRow, Sheet } from "./ui";
import { useDuel } from "./use-duel";
import { useFriends, type Friends } from "./use-friends";

type Screen = "loading" | "lobby" | "play" | "result" | "broken";
type SheetId = "bats" | "stamps" | "settings" | "how" | "pause" | "friends" | "share" | DuelSheetId | null;
/** 打つ（打席）・投げる（マウンド）・試合（表と裏） */
type Role = "bat" | "pitch" | "game";
const ROLES: { id: Role; name: string }[] = [
  { id: "bat", name: "打つ" },
  { id: "pitch", name: "投げる" },
  { id: "game", name: "試合" },
];

const MODES: { id: GameMode; name: string }[] = [
  { id: "cage", name: "打席" },
  { id: "derby", name: "ダービー" },
  { id: "daily", name: "きょうの20球" },
];

const themeOf = (mode: GameMode, cage: Cage, today: string): ThemeId => (mode === "derby" ? "matsuri" : mode === "daily" ? dailyOf(today, GAME_BALLS).cage.theme : cage.theme);
const plateOf = (mode: GameMode, cage: Cage): string => (mode === "derby" ? "ダービー" : cage.unit === "km/h" ? `${cage.label}km/h` : cage.label);

/** メダルの点（ダービーは本数）。日替わりには、メダルがない */
const goalsOf = (mode: GameMode, cage: CageId): readonly number[] | null => (mode === "derby" ? DERBY_MEDALS : mode === "cage" ? cageOf(cage).medals : null);

function firstHud(plan: Plan, cage: CageId, windText: string): HudState {
  return { goals: goalsOf(plan.mode, cage), title: plan.title, mode: plan.mode, count: plan.count, outs: plan.outs, aim: plan.aim, hand: plan.hand, swing: plan.swing, index: 0, pitch: null, released: false, secret: plan.secret, balls: [], word: null, call: null, shout: null, slip: null, flying: false, holding: false, swung: false, windText };
}

export function BattingGame({ userId, today, dogs }: { userId: string; today: string; dogs: DogPictures }) {
  const [save, setSave] = useState<SaveData>(emptySave);
  const [screen, setScreen] = useState<Screen>("loading");
  const [mode, setMode] = useState<GameMode>("cage");
  const [role, setRole] = useState<Role>("bat");
  const [sheet, setSheet] = useState<SheetId>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [pictures, setPictures] = useState<Map<BatId, string>>(new Map());
  const [newcomer, setNewcomer] = useState(false);
  /** 「きょうの1本」を見せているとき */
  const [replay, setReplay] = useState<ReplayInfo | null>(null);
  /** リプレイを、もう一度見られるか */
  const [again, setAgain] = useState(false);
  /** 結果のカードから、もう一度見ている */
  const [watching, setWatching] = useState(false);
  /** SNSにのせた結果（Finished の key） */
  const [posted, setPosted] = useState(0);

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<BattingEngine | null>(null);
  const audio = useRef<BattingAudio | null>(null);
  const distance = useRef<HTMLElement | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const planRef = useRef<{ plan: Plan; cage: CageId; windText: string } | null>(null);
  const eventsRef = useRef<Partial<EngineEvents>>({});
  const stamp = useRef(0);

  const update = useCallback(
    (change: (s: SaveData) => SaveData) => {
      const next = change(saveRef.current);
      saveRef.current = next;
      setSave(next);
      try {
        window.localStorage.setItem(saveKey(userId), stringifySave(next));
      } catch {
        // 保存できない設定でも、今回の遊びはそのまま続けられる
      }
    },
    [userId],
  );

  const friends = useFriends(today, save, saveRef);
  const { sync } = friends;

  const cage = cageOf(save.cage);
  const dueling = role !== "bat";
  const theme = dueling ? teamOf(save.pitcher.team).theme : themeOf(mode, cage, today);
  const plate = plateOf(mode, mode === "daily" ? dailyOf(today, GAME_BALLS).cage : cage);
  const lookRef = useRef({ theme, plate });
  lookRef.current = { theme, plate };

  const duelEnd = useCallback(() => {
    setSheet(null);
    setScreen("result");
  }, []);
  /** 試合で振りかたを変えたとき（中身は、下の pickSwing） */
  const styleRef = useRef<(id: SwingId) => void>(() => {});
  const duelStyle = useCallback((id: SwingId) => styleRef.current(id), []);
  const duel = useDuel({ userId, engine, audio, saveRef, update, onEnd: duelEnd, onStyle: duelStyle });
  const { drop } = duel;

  /* ---------- 3Dと音の用意 ---------- */

  useEffect(() => {
    let first = emptySave();
    try {
      first = parseSave(window.localStorage.getItem(saveKey(userId)) ?? window.localStorage.getItem(oldSaveKey(userId)));
    } catch {
      // 読めないときは、はじめから
    }
    saveRef.current = first;
    setSave(first);
    void sync();
    const unlock = lockPageScroll();
    const sound = new BattingAudio();
    audio.current = sound;
    const wake = () => sound.ensure();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    let gone = false;
    let made: BattingEngine | null = null;
    const watch = new ResizeObserver(() => made?.resize());
    void (async () => {
      try {
        const [{ BattingEngine: Engine }, { drawBats }] = await Promise.all([import("./engine"), import("./pictures")]);
        if (gone || !canvas.current) return;
        const call = <K extends keyof EngineEvents>(name: K) => ((...a: unknown[]) => (eventsRef.current[name] as ((...x: unknown[]) => void) | undefined)?.(...a)) as EngineEvents[K];
        const font = getComputedStyle(document.documentElement).getPropertyValue("--font-handwritten").trim() || "sans-serif";
        made = new Engine(canvas.current, {
          dogs,
          font,
          audio: sound,
          calm: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          events: { onIntro: call("onIntro"), onReady: call("onReady"), onRelease: call("onRelease"), onSwing: call("onSwing"), onHold: call("onHold"), onStyle: call("onStyle"), onHit: call("onHit"), onDistance: call("onDistance"), onOver: call("onOver"), onTarget: call("onTarget"), onResult: call("onResult"), onClear: call("onClear"), onDone: call("onDone"), onReplay: call("onReplay"), onEnd: call("onEnd"), onLost: call("onLost") },
        });
        engine.current = made;
        const firstCage = cageOf(first.cage);
        await made.load(firstCage.theme);
        if (gone) return;
        sound.setSong(lookRef.current.theme);
        made.setTheme(lookRef.current.theme, true);
        made.setPlate(lookRef.current.plate);
        made.lobby();
        watch.observe(canvas.current);
        setScreen((s) => (s === "loading" ? "lobby" : s));
        window.setTimeout(() => !gone && setPictures(drawBats()), 60);
      } catch {
        if (!gone) setScreen("broken");
      }
    })();
    return () => {
      gone = true;
      unlock();
      watch.disconnect();
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      drop();
      made?.destroy();
      engine.current = null;
      sound.destroy();
      audio.current = null;
    };
  }, [userId, dogs, drop, sync]);

  // ロビーで打席をえらぶと、景色と曲が変わる
  useEffect(() => {
    if (screen !== "lobby") return;
    engine.current?.setTheme(theme);
    engine.current?.setPlate(plate);
    audio.current?.setSong(theme);
  }, [screen, theme, plate]);

  // ロビーの手前の打者は、えらんだバットを持つ
  useEffect(() => {
    if (screen === "lobby") engine.current?.setGear(save.bat, save.hand);
  }, [screen, save.bat, save.hand]);

  /* ---------- 遊ぶ ---------- */

  const begin = useCallback((next: { plan: Plan; cage: CageId; windText: string; theme: ThemeId }) => {
    planRef.current = next;
    audio.current?.ensure();
    audio.current?.setPaused(false);
    audio.current?.setSong(next.theme);
    engine.current?.setTheme(next.theme, true);
    setNewcomer(!saveRef.current.seen);
    setSheet(null);
    setFinished(null);
    setHud(firstHud(next.plan, next.cage, next.windText));
    setReplay(null);
    setWatching(false);
    setScreen("play");
    engine.current?.start(next.plan);
  }, []);

  const start = useCallback(() => {
    const s = saveRef.current;
    const seed = Math.floor(Math.random() * 2 ** 32);
    const common = { aim: s.aim, hand: s.hand, bat: batOf(s.bat), swing: s.swing };
    if (mode === "derby") {
      begin({ cage: s.cage, windText: "", theme: "matsuri", plan: { ...common, mode, title: "ホームランダービー", plate: "ダービー", count: null, outs: s.aim === "auto" ? DERBY_OUTS_EASY : DERBY_OUTS, pitchOf: (i, h) => derbyPitch(seed, i, h), windowOf: derbyWindow, wind: { x: 0, z: 0 }, ring: false, secret: false } });
      return;
    }
    const daily = mode === "daily" ? dailyOf(today, GAME_BALLS) : null;
    const c = daily?.cage ?? cageOf(s.cage);
    const pitches = daily?.pitches ?? cagePitches(c, seed, GAME_BALLS);
    begin({ cage: c.id, windText: daily?.windText ?? "", theme: c.theme, plan: { ...common, mode, title: daily ? "きょうの20球" : c.name, plate: plateOf(mode, c), count: GAME_BALLS, outs: 0, pitchOf: (i) => pitches[i]!, windowOf: (_, pitch) => windowOf(c, pitch), wind: daily?.wind ?? { x: 0, z: 0 }, ring: c.level === 1, secret: !!c.secret } });
  }, [begin, mode, today]);

  const { duel: duelRef, open: openDuel, close: closeDuel, show: showDuel, start: startDuel, rest: restDuel, pickStyle } = duel;
  /** 振りかたを変える（つぎに遊ぶときも、同じ振りかたから） */
  const pickSwing = useCallback(
    (id: SwingId) => {
      if (saveRef.current.swing === id) return;
      audio.current?.tap();
      engine.current?.setStyle(id);
      pickStyle(id);
      update((s) => ({ ...s, swing: id }));
      setHud((h) => (h ? { ...h, swing: id } : h));
    },
    [pickStyle, update],
  );
  styleRef.current = pickSwing;

  /* ---------- 投げる・試合 ---------- */

  const pickRole = useCallback(
    (next: Role) => {
      setRole(next);
      if (next === "bat") closeDuel();
      else void openDuel().catch(() => setScreen("broken"));
    },
    [openDuel, closeDuel],
  );
  /** more は、とちゅうの試合のつづきから */
  const playDuel = useCallback(
    (more: boolean) => {
      const s = saveRef.current;
      audio.current?.ensure();
      audio.current?.setPaused(false);
      engine.current?.setPaused(false);
      const team = startDuel(role === "game" ? "game" : "mound", more);
      if (!team) return;
      const next = teamOf(team).theme;
      audio.current?.setSong(next);
      engine.current?.setTheme(next, true);
      setNewcomer(role === "game" ? !s.game.seen : !s.pitcher.seen);
      setSheet(null);
      setScreen("play");
    },
    [role, startDuel],
  );
  const freshDuel = useCallback(() => playDuel(false), [playDuel]);

  const toLobby = useCallback(() => {
    planRef.current = null;
    setSheet(null);
    setHud(null);
    setReplay(null);
    setWatching(false);
    setFinished(null);
    audio.current?.setPaused(false);
    engine.current?.setPaused(false);
    if (dueling) showDuel();
    else engine.current?.lobby();
    setScreen("lobby");
  }, [dueling, showDuel]);

  const pause = useCallback(() => {
    if (dueling) restDuel();
    else if (!planRef.current) return;
    engine.current?.setPaused(true);
    audio.current?.setPaused(true);
    setSheet("pause");
  }, [dueling, restDuel]);

  const resume = useCallback(() => {
    setSheet(null);
    audio.current?.setPaused(false);
    engine.current?.setPaused(false);
  }, []);

  /** 記録をのこす（リプレイのとちゅうでやめても、きえないように、おわったらすぐ） */
  const record = useCallback(
    (balls: BallResult[]) => {
      const now = planRef.current;
      if (!now) return;
      const report = recordGame(saveRef.current, { mode: now.plan.mode, cage: now.cage, date: today, balls });
      update(() => ({ ...report.save, seen: true }));
      setFinished((f) => ({ key: (f?.key ?? 0) + 1, mode: now.plan.mode, cage: now.cage, title: now.plan.mode === "derby" ? "ホームランダービー" : now.plan.mode === "daily" ? `きょうの20球（${cageOf(now.cage).name}）` : now.plan.title, date: today, aim: now.plan.aim, balls, report }));
      void sync();
    },
    [today, update, sync],
  );

  const watch = useCallback(() => {
    audio.current?.tap();
    setWatching(true);
    engine.current?.startReplay();
  }, []);

  // エンジンからの知らせ
  useEffect(() => {
    const id = () => (stamp.current += 1);
    const change = (part: Partial<HudState>) => setHud((h) => (h ? { ...h, ...part } : h));
    eventsRef.current = {
      onIntro: () => change({ shout: { id: id(), text: "プレイボール！" } }),
      onReady: (index, pitch) => {
        const count = planRef.current?.plan.count;
        change({ index, pitch, released: false, swung: false, ...(count && index === count - 1 ? { shout: { id: id(), text: "ラスト1球！" } } : null) });
      },
      onRelease: () => change({ released: true, shout: null }),
      onHold: (on) => change({ holding: on }),
      onSwing: () => change({ swung: true }),
      onStyle: pickSwing,
      onHit: (contact, slip) => {
        if (distance.current) distance.current.textContent = "0";
        const bat = planRef.current?.plan.bat;
        change({ word: bat ? { id: id(), text: hitWord(bat, contact.quality, contact.just), power: contact.just ? 1 : contact.quality * 0.85 } : null, slip: { id: id(), slip }, flying: true });
      },
      onDistance: (m) => {
        if (distance.current) distance.current.textContent = m.toFixed(0);
      },
      onOver: () => change({ shout: { id: id(), text: "はいったー！" } }),
      onTarget: (t) => change({ shout: { id: id(), text: targetOf(t).shout } }),
      onResult: (result, slip, all) => {
        const now = planRef.current;
        const goals = now ? goalsOf(now.plan.mode, now.cage) : null;
        const value = (balls: readonly BallResult[]) => (now?.plan.mode === "derby" ? countHomers(balls) : sumPoints(balls));
        const reached = (balls: readonly BallResult[]) => goals?.filter((g) => value(balls) >= g).length ?? 0;
        const medal = reached(all);
        const fresh = medal > reached(all.slice(0, -1)) ? (medal as Medal) : 0;
        if (fresh === 4) engine.current?.salute();
        else if (fresh) audio.current?.medal(fresh - 1);
        change({ call: { id: id(), result, slip, medal: fresh }, slip: result.err === null ? null : { id: id(), slip }, balls: [...all], flying: false, ...(result.wide || fresh ? { shout: { id: id(), text: fresh ? `${MEDAL_NAME[fresh]}！` : "広角打法！" } } : null), word: result.kind === "miss" ? { id: id(), text: "ブンッ", power: 0.3 } : null });
      },
      onClear: () => change({ word: null, call: null, shout: null, flying: false }),
      onDone: (balls) => {
        change({ shout: { id: id(), text: "おつかれさま！" }, pitch: null });
        record(balls);
      },
      onReplay: setReplay,
      onEnd: (more) => {
        planRef.current = null;
        setAgain(more);
        setWatching(false);
        setHud(null);
        setSheet(null);
        setScreen("result");
      },
      onLost: () => setScreen("broken"),
    };
  }, [record, pickSwing]);

  // 打つ指の動きで、ページがもどったり画面が動いたりしないように
  useTouchGuard(box, (screen === "play" && !sheet) || watching);
  useBackGuard(screen === "play" && !sheet, pause);

  // 画面をはなれたら、自動でひとやすみ
  useEffect(() => {
    if (screen !== "play") return;
    const onHide = () => document.hidden && pause();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [screen, pause]);

  useEffect(() => {
    if (screen !== "play" || sheet) return;
    const hand = dueling ? duelRef.current : engine.current;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.code === "KeyP") {
        e.preventDefault();
        pause();
        return;
      }
      // ボタンにいるときの Enter・スペースは、そのボタンのもの
      if ((e.target as HTMLElement).closest?.("button")) return;
      if (hand?.key(e.code, true, e.timeStamp)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => hand?.key(e.code, false, e.timeStamp);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [screen, sheet, pause, dueling, duelRef]);

  /** いま、指やキーで動かすもの */
  const hands = () => (dueling ? duel.duel.current : engine.current);
  /** 試合の裏は、打席 */
  const mound = dueling && duel.hud?.game?.half !== "bottom";

  const point = (e: ReactPointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const closeSheet = useCallback(() => setSheet(null), []);
  const seeShelf = useCallback(() => update(seeBats), [update]);
  const ding = useCallback(() => audio.current?.tap(), []);
  const openSheet = (next: SheetId) => {
    ding();
    setSheet(next);
    // ひらくたびに、フレンドのあたらしい記録を見にいく
    if (next === "friends") void sync();
  };

  return (
    <div ref={box} className={styles.game} data-screen={screen}>
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />
      {screen === "play" || watching ? (
        <div
          className={styles.surface}
          role="application"
          aria-label={mound ? "マウンド。画面の下に指をおき、すべらせてねらい、はなすとふりかぶります。わっかが重なったらタップで投げます。矢印キーとスペースキーでも投げられます" : "打席。画面の下に指をおき、すべらせてバットを合わせ、はなすと振ります。矢印キーとスペースキーでも打てます"}
          tabIndex={-1}
          onPointerDown={(e) => {
            if (e.button > 0) return;
            const [x, y] = point(e);
            e.currentTarget.setPointerCapture?.(e.pointerId);
            hands()?.pointerDown(e.pointerId, x, y, e.timeStamp, e.pointerType === "mouse");
          }}
          onPointerMove={(e) => {
            const [x, y] = point(e);
            hands()?.pointerMove(e.pointerId, x, y, e.timeStamp, e.pointerType === "mouse");
          }}
          onPointerUp={(e) => hands()?.pointerUp(e.pointerId, e.timeStamp, false)}
          onPointerCancel={(e) => hands()?.pointerUp(e.pointerId, e.timeStamp, true)}
          onContextMenu={(e) => e.preventDefault()}
        />
      ) : null}

      {screen === "loading" ? (
        <div className={styles.loading} role="status">
          <span className={styles.loadingBall} aria-hidden="true" />
          <p>球をみがいています…</p>
        </div>
      ) : null}
      {screen === "broken" ? (
        <div className={styles.broken} role="alert">
          <b>画面を出せませんでした</b>
          <p>この端末では3Dの絵がうまく動かないようです。ほかのアプリをとじてから、ひらきなおしてみてください。</p>
          <button type="button" className={styles.mainButton} onClick={() => window.location.reload()}>
            ひらきなおす
          </button>
          <Link href="/games" className={styles.subButton}>
            ミニゲームへもどる
          </Link>
        </div>
      ) : null}

      {screen === "lobby" || screen === "loading" ? (
        <Lobby
          save={save}
          mode={mode}
          today={today}
          ready={screen === "lobby"}
          pictures={pictures}
          role={role}
          onRole={(r) => {
            ding();
            pickRole(r);
          }}
          duel={
            dueling ? (
              <DuelLobby
                key={role}
                kind={role === "game" ? "game" : "mound"}
                save={save}
                ready={duel.ready}
                faces={duel.faces}
                pictures={pictures}
                sky={SKY}
                resume={duel.resume}
                onInnings={(innings) => {
                  ding();
                  update((s) => ({ ...s, game: { ...s.game, innings } }));
                }}
                onTeam={(team) => {
                  ding();
                  update((s) => ({ ...s, pitcher: { ...s.pitcher, team } }));
                  showDuel();
                }}
                onSheet={(s) => {
                  ding();
                  setSheet(s);
                }}
                onStart={playDuel}
              />
            ) : null
          }
          onMode={(m) => {
            ding();
            setMode(m);
          }}
          onCage={(id) => {
            ding();
            update((s) => ({ ...s, cage: id }));
          }}
          friends={friends}
          onSheet={openSheet}
          onStart={start}
        />
      ) : null}

      {screen === "play" && hud && !replay ? <Hud s={hud} distance={distance} onPause={pause} onSwing={pickSwing} newcomer={newcomer} /> : null}
      {replay ? <ReplayView info={replay} distance={distance} onSkip={() => engine.current?.skipReplay()} /> : null}
      {screen === "play" && dueling && duel.hud ? <DuelHud s={duel.hud} faces={duel.faces} newcomer={newcomer} onPause={pause} onKind={duel.pick} onSwing={pickSwing} /> : null}
      {screen === "result" && dueling && duel.finished?.type === "mound" ? <MoundResult key={duel.finished.key} f={duel.finished} audio={audio.current} onAgain={freshDuel} onLobby={toLobby} /> : null}
      {screen === "result" && dueling && duel.finished?.type === "game" ? <GameResult key={duel.finished.key} f={duel.finished} audio={audio.current} pictures={pictures} onAgain={freshDuel} onLobby={toLobby} /> : null}
      {screen === "result" && role === "bat" && finished ? <ResultCard key={finished.key} f={finished} audio={audio.current} pictures={pictures} hidden={watching} book={friends.book} posted={posted === finished.key} onFriends={() => openSheet("friends")} onShare={() => openSheet("share")} onWatch={again ? watch : null} onAgain={start} onLobby={toLobby} /> : null}

      {sheet === "bats" ? (
        <BatSheet
          save={save}
          pictures={pictures}
          onSeen={seeShelf}
          onClose={closeSheet}
          onPick={(bat) => {
            audio.current?.hit(batOf(bat).sound, 0.95, false);
            update((s) => ({ ...s, bat }));
          }}
        />
      ) : null}
      {sheet === "friends" ? <FriendSheet friends={friends} first={screen === "result" && finished ? boardOf(finished.mode, finished.cage) : boardOf(mode, save.cage)} onClose={closeSheet} /> : null}
      {sheet === "share" && finished ? <ShareSheet f={finished} dogs={dogs} onDone={() => setPosted(finished.key)} onClose={closeSheet} /> : null}
      {sheet === "stamps" ? <StampSheet save={save} onClose={closeSheet} /> : null}
      {sheet === "how" ? <HowSheet save={save} onClose={closeSheet} /> : null}
      {sheet === "throws" ? <ThrowSheet save={save.pitcher} more={save.game.stamps.length} onClose={closeSheet} /> : null}
      {sheet === "p-stamps" ? <PitcherStampSheet save={save.pitcher} onClose={closeSheet} /> : null}
      {sheet === "p-how" ? <PitcherHowSheet onClose={closeSheet} /> : null}
      {sheet === "g-stamps" ? <GameStampSheet save={save.game} onClose={closeSheet} /> : null}
      {sheet === "g-how" ? <GameHowSheet onClose={closeSheet} /> : null}
      {sheet === "settings" ? (
        <SettingsSheet
          save={save}
          bat={role !== "pitch"}
          mound={dueling}
          onSound={ding}
          onBat={(part) => update((s) => ({ ...s, ...part }))}
          onMound={(part) => {
            update((s) => ({ ...s, pitcher: { ...s.pitcher, ...part } }));
            showDuel();
          }}
          onClose={closeSheet}
        />
      ) : null}
      {sheet === "pause" ? (
        <Sheet title="ひとやすみ" onClose={resume}>
          <div className={styles.pauseButtons}>
            <button type="button" className={styles.mainButton} onClick={resume}>
              つづける
            </button>
            <button type="button" className={styles.subButton} onClick={dueling ? freshDuel : start}>
              はじめから
            </button>
            <button type="button" className={styles.subButton} onClick={toLobby}>
              {role === "game" ? "やめる（あとで、つづきから）" : dueling ? "やめて、相手をえらぶ" : "やめて、打席をえらぶ"}
            </button>
          </div>
          <Volumes onSound={ding} />
        </Sheet>
      ) : null}
    </div>
  );
}

/* ---------- ロビー ---------- */

function Lobby({ save, mode, today, ready, pictures, friends, role, duel, onRole, onMode, onCage, onSheet, onStart }: { save: SaveData; mode: GameMode; today: string; ready: boolean; pictures: Map<BatId, string>; friends: Friends; role: Role; /** 「投げる」「試合」のときの中身 */ duel: ReactNode; onRole: (r: Role) => void; onMode: (m: GameMode) => void; onCage: (id: CageId) => void; onSheet: (s: SheetId) => void; onStart: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  const daily = useMemo(() => dailyOf(today, GAME_BALLS), [today]);
  const bat = batOf(save.bat);
  const fresh = freshBats(save).length > 0;
  const streak = dailyStreak(save, today);
  const rank = myRank(friends.book, boardOf(mode, save.cage));
  const nextDerby = (DERBY_MEDALS as readonly number[])[shownMedal(save, "derby")];
  const [, month, day] = today.split("-").map(Number);

  // えらんだカードを、まんなかへ
  useEffect(() => {
    const box = row.current;
    const card = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !card) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: card.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior: calm ? "auto" : "smooth" });
  }, [save.cage, mode]);

  return (
    <main className={styles.lobby}>
      <header className={styles.lobbyTop}>
        <Link href="/games" className={styles.roundButton} aria-label="ミニゲームへもどる">
          <Icon name="back" />
        </Link>
        <h1 className={styles.logo}>
          <small>わんこ</small>
          <span>バッティングセンター</span>
        </h1>
        <button type="button" className={styles.roundButton} onClick={() => onSheet("settings")} aria-label={role === "bat" ? "打ちかた・音" : role === "pitch" ? "投げかた・音" : "投げかた・打ちかた・音"}>
          <Icon name="gear" />
        </button>
      </header>

      <section className={styles.panel} aria-label="受付">
        <div className={styles.roles} role="group" aria-label="遊びをえらぶ">
          {ROLES.map((r) => (
            <button key={r.id} type="button" aria-pressed={role === r.id} onClick={() => role === r.id || onRole(r.id)} disabled={!ready}>
              {r.name}
              {(r.id === "pitch" && !save.pitcher.seen) || (r.id === "game" && !save.game.seen) ? <i>NEW</i> : null}
            </button>
          ))}
        </div>
        {duel ?? (
          <>
            <div className={styles.tabs} role="group" aria-label="遊びかたをえらぶ">
              {MODES.map((m) => (
                <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => onMode(m.id)}>
                  {m.name}
                  {m.id === "daily" && !save.daily[today] ? <i aria-label="まだ遊んでいません" /> : null}
                </button>
              ))}
            </div>

            {mode === "cage" ? (
              <div ref={row} className={styles.cages}>
                {CAGES.map((c) => {
                  const rec = save.cages[c.id];
                  return (
                    <button key={c.id} type="button" className={styles.cageCard} aria-pressed={save.cage === c.id} aria-label={`${c.name} ${c.label}${c.unit} むずかしさ${c.level}${rec?.score ? ` ベスト${formatPoints(rec.score)}点` : ""}`} onClick={() => onCage(c.id)} style={{ "--sky": SKY[c.theme] } as CSSProperties}>
                      <span className={styles.cageSpeed} data-text={c.unit !== "km/h" || undefined}>
                        <b>{c.label}</b>
                        <small>{c.unit}</small>
                      </span>
                      <span className={styles.cageName}>{c.name}</span>
                      <span className={styles.cageLevel} aria-hidden="true">
                        {Array.from({ length: Math.max(5, c.level) }, (_, i) => i + 1).map((n) => (
                          <i key={n} data-on={n <= c.level || undefined} />
                        ))}
                      </span>
                      <span className={styles.cageBest}>
                        <MedalRow level={shownMedal(save, c.id)} size={17} />
                        <b>{rec?.score ? formatPoints(rec.score) : "--"}</b>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : mode === "derby" ? (
              <div className={styles.modeCard} style={{ "--sky": SKY.matsuri } as CSSProperties}>
                <p>
                  ホームランじゃない球が<b>{save.aim === "auto" ? DERBY_OUTS_EASY : DERBY_OUTS}球</b>になるまで、打ちまくり。打つほど、球が速くなります。
                </p>
                <dl>
                  <div><dt>ベスト</dt><dd>{save.derby ? save.derby.homers : "--"}<small>本</small></dd></div>
                  <div><dt>メダル</dt><dd><MedalRow level={shownMedal(save, "derby")} size={24} /></dd></div>
                  <div><dt>つぎのメダル</dt><dd>{nextDerby ? <>{nextDerby}<small>本</small></> : <small>ぜんぶ取った！</small>}</dd></div>
                </dl>
              </div>
            ) : (
              <div className={styles.modeCard} style={{ "--sky": SKY[daily.cage.theme] } as CSSProperties}>
                <p>
                  <b>{month}月{day}日</b>は「{daily.cage.name}」。だれが遊んでも、同じ20球・同じ風です。
                </p>
                <dl>
                  <div><dt>きょうの点</dt><dd>{save.daily[today] ? formatPoints(save.daily[today]!) : "--"}</dd></div>
                  <div><dt>風</dt><dd className={styles.small}>{daily.windText}</dd></div>
                  <div><dt>つづけて</dt><dd>{streak}<small>日</small></dd></div>
                </dl>
              </div>
            )}
            <p className={styles.lead}>{mode === "cage" ? cageOf(save.cage).lead : mode === "derby" ? "花火がよく見える、夏まつりの夜に" : "何回でも遊べます。いちばんいい点がのこります"}</p>

            <div className={styles.shelf} data-four>
              <button type="button" onClick={() => onSheet("bats")} data-new={fresh || undefined}>
                {fresh ? <i>NEW</i> : null}
                <span className={styles.shelfBat}><BatPicture id={bat.id} pictures={pictures} /></span>
                <span>
                  <small>バット</small>
                  <b>{bat.name}</b>
                </span>
              </button>
              <button type="button" onClick={() => onSheet("friends")} data-first={rank === 1 || undefined}>
                <Icon name="friends" />
                <span>
                  <small>フレンド</small>
                  <b>{rank ? `いま${rank}位` : "くらべる"}</b>
                </span>
              </button>
              <button type="button" onClick={() => onSheet("stamps")}>
                <Icon name="stamp" />
                <span>
                  <small>スタンプ</small>
                  <b>
                    {save.stamps.length}
                    <em>/{stampsFor(save).length}</em>
                  </b>
                </span>
              </button>
              <button type="button" onClick={() => onSheet("how")} data-new={!save.seen || undefined}>
                <Icon name="help" />
                <span>
                  <small>はじめて？</small>
                  <b>あそびかた</b>
                </span>
              </button>
            </div>

            <button type="button" className={`${styles.mainButton} ${styles.startButton}`} onClick={onStart} disabled={!ready}>
              {ready ? "打席に入る" : "じゅんび中…"}
              {ready ? <small>{save.aim === "self" ? "ねらって打つ" : "かんたん（点は3分の1）"}・{save.hand === "right" ? "右打ち" : "左打ち"}</small> : null}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
