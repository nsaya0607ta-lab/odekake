"use client";

/** 試合（投げるだけの3イニングと、表と裏のある試合）を、画面につなぐ（エンジンの用意・はじめる・つづける・記録する） */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { batOf } from "@/lib/games/batting/bats";
import { type Game, newGame, nowOf, score } from "@/lib/games/batting/pitching/game";
import { type GameLog, LOG_VERSION, parseLog, type Played, replay } from "@/lib/games/batting/pitching/game-log";
import { type GameDiary, type GameReport, newGameDiary, noteGame, recordGameEnd } from "@/lib/games/batting/pitching/game-record";
import { foeOf, newMatch, type Match, type Turn } from "@/lib/games/batting/pitching/match";
import { knownKinds, knows, newDiary, note as jot, recordMatch, type Diary, type PitcherReport, type PitcherSave } from "@/lib/games/batting/pitching/record";
import type { TeamId } from "@/lib/games/batting/pitching/teams";
import { THROWS, type ThrowSpec } from "@/lib/games/batting/pitching/throwing";
import { hasBat, type SaveData } from "@/lib/games/batting/progress";
import { BATS, type BatSpec } from "@/lib/games/batting/bats";
import type { PitchKind } from "@/lib/games/batting/types";
import type { SwingId } from "@/lib/games/batting/swings";
import type { BattingAudio } from "./audio";
import type { DuelEngine, DuelEvents, DuelPlan } from "./duel-engine";
import { callOf, noteOf, type DuelState } from "./duel-hud";
import type { BattingEngine } from "./engine";
import { hitWord } from "./hud";

/** 投げるだけの試合か、表と裏のある試合か */
export type DuelKind = "mound" | "game";
export type MoundFinished = { type: "mound"; key: number; match: Match; turns: readonly Turn[]; diary: Diary; report: PitcherReport };
export type GameFinished = { type: "game"; key: number; game: Game; diary: GameDiary; top: readonly Turn[]; bottom: readonly Turn[]; report: GameReport; newThrows: ThrowSpec[]; newBats: BatSpec[] };
/** とちゅうの試合 */
export type Resume = { foe: TeamId; inning: number; half: Game["half"]; us: number; them: number; innings: number };

type Props = { userId: string; engine: RefObject<BattingEngine | null>; audio: RefObject<BattingAudio | null>; saveRef: RefObject<SaveData>; update: (change: (s: SaveData) => SaveData) => void; onEnd: () => void; onStyle: (id: SwingId) => void };

const logKey = (userId: string) => `odekake_batting_game:${userId}`;

export function useDuel({ userId, engine, audio, saveRef, update, onEnd, onStyle }: Props) {
  const duel = useRef<DuelEngine | null>(null);
  const [ready, setReady] = useState(false);
  const [faces, setFaces] = useState<Map<TeamId, string>>(new Map());
  const [hud, setHud] = useState<DuelState | null>(null);
  const [finished, setFinished] = useState<MoundFinished | GameFinished | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const diary = useRef<Diary>(newDiary());
  /** 表と裏のある試合の、ここまで */
  const live = useRef<{ log: GameLog; played: Played } | null>(null);
  const id = useRef(0);
  const events = useRef<Partial<DuelEvents>>({});
  /** さいごにえらんだ球（つぎの試合も、その球から） */
  const kind = useRef<PitchKind>("straight");

  const change = useCallback((part: Partial<DuelState>) => setHud((h) => (h ? { ...h, ...part } : h)), []);

  const keep = useCallback(
    (log: GameLog | null) => {
      try {
        if (log) window.localStorage.setItem(logKey(userId), JSON.stringify(log));
        else window.localStorage.removeItem(logKey(userId));
      } catch {
        // 保存できない設定でも、いまの試合はそのまま続けられる
      }
    },
    [userId],
  );
  const saved = useCallback((): { log: GameLog; played: Played } | null => {
    try {
      const log = parseLog(window.localStorage.getItem(logKey(userId)));
      const played = log && replay(log);
      return played && log.moves.length && !played.game.end ? { log, played } : null;
    } catch {
      return null;
    }
  }, [userId]);
  const lookBack = useCallback(() => {
    const g = saved()?.played.game;
    const now = g && score(g);
    setResume(g && now ? { foe: g.foe, inning: g.inning, half: g.half, us: now.us, them: now.foe, innings: g.innings } : null);
  }, [saved]);

  useEffect(() => {
    const next = () => (id.current += 1);
    events.current = {
      onAim: (match, game, guess, bubble) => change({ match, game, guess, bubble, tell: null, step: "aim", shout: null, note: null, change: null, star: null, slow: null, word: null, holding: false }),
      onSign: (match, game, tell, bubble) => change({ match, game, guess: null, bubble, tell, step: "aim", shout: null, note: null, change: null, star: null, slow: null, word: null, swung: false, thrown: null }),
      onHold: (holding) => change({ holding }),
      onWindup: () => setHud((h) => (h ? { ...h, step: "windup", holding: h.game?.half === "bottom" && h.holding } : h)),
      onKind: (k) => {
        kind.current = k;
        change({ kind: k });
      },
      onStyle,
      onRelease: (pitch, grade, timing) => change({ step: "pitch", thrown: { id: next(), pitch, grade, timing }, guess: null, tell: null }),
      onSwing: () => change({ swung: true }),
      onDone: ({ turn, move, game, next: after }) => {
        const now = live.current;
        if (!game || !after || !now) {
          diary.current = jot(diary.current, turn);
          return;
        }
        now.log = { ...now.log, moves: [...now.log.moves, move] };
        now.played[game.half].push(turn);
        now.played = { ...now.played, game: after, diary: noteGame(now.played.diary, game, turn, after) };
        if (!after.end) {
          keep(now.log);
          return;
        }
        // 画面を見おわるまえにやめても、きえないように、すぐ記録する
        keep(null);
        const was = saveRef.current;
        const report = recordGameEnd(was.game, after, now.played.diary);
        update((s) => ({ ...s, game: { ...report.save, seen: true } }));
        const is = saveRef.current;
        const { top, bottom, diary: book } = now.played;
        setFinished((f) => ({
          type: "game", key: (f?.key ?? 0) + 1, game: after, diary: book, top: [...top], bottom: [...bottom], report,
          newThrows: THROWS.filter((t) => !knows(was.pitcher, t, was.game.stamps.length) && knows(is.pitcher, t, is.game.stamps.length)),
          newBats: BATS.filter((b) => !hasBat(was, b) && hasBat(is, b)),
        }));
      },
      onHit: (turn, slip) => {
        const bat = saveRef.current.bat;
        const c = turn.contact;
        change({ step: "field", ...(slip && c ? { slip: { id: next(), slip }, word: { id: next(), text: hitWord(batOf(live.current?.log.bats.bat ?? bat), c.quality, c.just), power: c.just ? 1 : c.quality * 0.85 } } : null) });
      },
      onCall: (turn, match, slip) => {
        // 回がかわるときは、つぎの回の表示を、チェンジのときまで待つ
        const shown = turn.finish ? { ...match, order: (match.order + 8) % 9, ...(turn.change ? { inning: turn.before.inning, outs: Math.min(3, turn.before.outs + turn.outs) } : null) } : match;
        setHud((h) => {
          if (!h) return h;
          const batting = h.game?.half === "bottom";
          return { ...h, match: shown, word: null, slip: slip && turn.reaction.swing ? { id: next(), slip } : h.slip, shout: { id: next(), ...callOf(turn, batting) }, note: { id: next(), ...noteOf(turn, slip, batting) } };
        });
      },
      onShow: (turn) => change(turn ? { step: "field", slow: { id: next(), pitch: turn.pitch, hand: turn.batter.hand }, shout: null, note: null } : { step: "field" }),
      onClear: () => change({ shout: null, note: null, word: null, slow: null, step: "wait" }),
      onBatter: (match, game, star) => change({ match, game, enter: next(), change: null, step: "wait", star: star ? next() : null, thrown: null, slip: null }),
      onChange: (match, game) => change({ change: { id: next(), inning: match.inning - 1, lost: match.line[match.inning - 2] ?? 0 }, match, game }),
      onOver: (match, turns, game) => {
        if (game) {
          const won = game.end?.winner;
          change({ game, match, shout: { id: next(), text: won === "us" ? (game.end?.how === "walkoff" ? "サヨナラ勝ち！！" : "勝利！！") : won === "draw" ? "引き分け" : "ゲームセット", tone: won === "us" ? "good" : "plain", big: true }, step: "field", note: null });
          return;
        }
        const s = saveRef.current;
        const report = recordMatch(s.pitcher, match, diary.current, s.game.stamps.length);
        const pitcher: PitcherSave = { ...report.save, seen: true };
        update((now) => ({ ...now, pitcher }));
        setFinished((f) => ({ type: "mound", key: (f?.key ?? 0) + 1, match, turns: [...turns], diary: diary.current, report }));
        change({ shout: { id: next(), text: match.runs === 0 ? "完封！" : "ゲームセット！", tone: match.runs <= foeOf(match).medals[0] ? "good" : "plain", big: true }, step: "field", note: null });
      },
      onEnd: () => {
        live.current = null;
        setHud(null);
        onEnd();
      },
    };
  }, [change, keep, onEnd, onStyle, saveRef, update]);

  /** ロビーで「投げる」「試合」をえらんだとき。はじめての1回だけ、読みこむ */
  const open = useCallback(async () => {
    const host = engine.current;
    if (!host) return;
    lookBack();
    if (!duel.current) {
      const { DuelEngine: Engine } = await import("./duel-engine");
      if (engine.current !== host || duel.current) return;
      const on = new Proxy({} as DuelEvents, { get: (_, name: keyof DuelEvents) => (...a: unknown[]) => (events.current[name] as ((...x: unknown[]) => void) | undefined)?.(...a) });
      duel.current = new Engine(host.lend(), on);
    }
    const { team, hand } = saveRef.current.pitcher;
    duel.current.lobby(team, hand);
    host.host(duel.current);
    setReady(true);
    window.setTimeout(() => duel.current && setFaces((f) => (f.size ? f : duel.current!.portraits())), 60);
  }, [engine, lookBack, saveRef]);

  const close = useCallback(() => {
    duel.current?.leave();
    engine.current?.host(null);
    setHud(null);
    setReady(false);
  }, [engine]);

  /** ロビーで、相手や利き手をかえたとき・試合からもどったとき */
  const show = useCallback(() => {
    const { team, hand } = saveRef.current.pitcher;
    live.current = null;
    duel.current?.lobby(team, hand);
    lookBack();
  }, [lookBack, saveRef]);

  /** more は、とちゅうの試合のつづきから。はじめる試合の相手を返す（球場の景色のため） */
  const start = useCallback(
    (type: DuelKind, more = false): TeamId | null => {
      const d = duel.current;
      if (!d) return null;
      const s = saveRef.current;
      const p = s.pitcher;
      const kinds = knownKinds(p, s.game.stamps.length);
      if (!kinds.includes(kind.current)) kind.current = "straight";
      const seed = Math.floor(Math.random() * 2 ** 32);
      let plan: DuelPlan = { team: p.team, hand: p.hand, form: p.form, kinds, kind: kind.current, ease: p.ease, seed, game: null };
      live.current = null;
      diary.current = newDiary();
      if (type === "game") {
        const old = more ? saved() : null;
        const setup = { foe: p.team, seed, innings: s.game.innings, hand: p.hand, form: p.form, kinds };
        const now = old ?? { log: { v: LOG_VERSION, setup, bats: { mode: s.aim, hand: s.hand, bat: s.bat }, moves: [] }, played: { game: newGame(setup), diary: newGameDiary(), top: [], bottom: [] } };
        const { setup: st, bats } = now.log;
        live.current = now;
        if (!st.kinds.includes(kind.current)) kind.current = "straight";
        plan = { team: st.foe, hand: st.hand, form: st.form, kinds: st.kinds, kind: kind.current, ease: p.ease, seed: st.seed, game: { bat: { aim: bats.mode, hand: bats.hand, bat: batOf(bats.bat), swing: s.swing }, from: now.played.game, seen: now.played.bottom } };
      }
      const g = plan.game?.from ?? null;
      const { bat } = plan.game ?? {};
      setFinished(null);
      setHud({
        match: g ? nowOf(g) : newMatch(plan.team, seed, plan.hand, plan.kinds, { form: plan.form }), game: g, bat: bat ? { aim: bat.aim, hand: bat.hand, swing: bat.swing } : null,
        kind: kind.current, ease: p.ease, step: "wait", holding: false, swung: false, guess: null, tell: null, bubble: null, thrown: null, slip: null, word: null, star: null, slow: null,
        shout: { id: (id.current += 1), text: more ? "つづきから！" : "プレイボール！", tone: "good", big: false }, note: null, enter: 0, change: null,
      });
      d.start(plan);
      return plan.team;
    },
    [saveRef, saved],
  );

  const pick = useCallback(
    (k: PitchKind) => {
      if (kind.current === k || !duel.current?.setKind(k)) return;
      kind.current = k;
      audio.current?.tap();
      change({ kind: k });
    },
    [audio, change],
  );
  const pickStyle = useCallback(
    (swing: SwingId) => {
      duel.current?.setStyle(swing);
      setHud((h) => (h?.bat ? { ...h, bat: { ...h.bat, swing } } : h));
    },
    [],
  );

  /** ひとやすみ */
  const rest = useCallback(() => duel.current?.rest(), []);
  /** 画面をとじるとき（球場は、エンジンのほうで片づける） */
  const drop = useCallback(() => {
    duel.current = null;
  }, []);

  return { duel, ready, faces, hud, finished, resume, open, close, show, start, pick, pickStyle, rest, drop };
}
