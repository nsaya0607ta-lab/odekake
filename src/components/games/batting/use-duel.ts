"use client";

/** ピッチャーの試合を、画面につなぐ（エンジンの用意・はじめる・記録する） */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { newMatch, type Match, type Turn } from "@/lib/games/batting/pitching/match";
import { knownKinds, newDiary, note as jot, recordMatch, type Diary, type PitcherReport, type PitcherSave } from "@/lib/games/batting/pitching/record";
import { teamOf, type TeamId } from "@/lib/games/batting/pitching/teams";
import type { SaveData } from "@/lib/games/batting/progress";
import type { PitchKind } from "@/lib/games/batting/types";
import type { BattingAudio } from "./audio";
import type { DuelEngine, DuelEvents } from "./duel-engine";
import { callOf, noteOf, type DuelState } from "./duel-hud";
import type { BattingEngine } from "./engine";

export type DuelFinished = { key: number; match: Match; turns: readonly Turn[]; diary: Diary; report: PitcherReport };

type Props = { engine: RefObject<BattingEngine | null>; audio: RefObject<BattingAudio | null>; saveRef: RefObject<SaveData>; update: (change: (s: SaveData) => SaveData) => void; onEnd: () => void };

export function useDuel({ engine, audio, saveRef, update, onEnd }: Props) {
  const duel = useRef<DuelEngine | null>(null);
  const [ready, setReady] = useState(false);
  const [faces, setFaces] = useState<Map<TeamId, string>>(new Map());
  const [hud, setHud] = useState<DuelState | null>(null);
  const [finished, setFinished] = useState<DuelFinished | null>(null);
  const diary = useRef<Diary>(newDiary());
  const id = useRef(0);
  const events = useRef<Partial<DuelEvents>>({});
  /** さいごにえらんだ球（つぎの試合も、その球から） */
  const kind = useRef<PitchKind>("straight");

  const change = useCallback((part: Partial<DuelState>) => setHud((h) => (h ? { ...h, ...part } : h)), []);

  useEffect(() => {
    const next = () => (id.current += 1);
    events.current = {
      onAim: (match, guess, bubble) => change({ match, guess, bubble, step: "aim", shout: null, note: null, change: null, holding: false }),
      onHold: (holding) => change({ holding }),
      onWindup: () => change({ step: "windup", holding: false }),
      onKind: (k) => {
        kind.current = k;
        change({ kind: k });
      },
      onRelease: (turn) => {
        diary.current = jot(diary.current, turn);
        change({ step: "pitch", thrown: { id: next(), turn }, guess: null });
      },
      onHit: () => change({ step: "field" }),
      onCall: (turn, match) => {
        // 回がかわるときは、つぎの回の表示を、チェンジのときまで待つ
        const shown = turn.finish ? { ...match, order: (match.order + 8) % 9, ...(turn.change ? { inning: turn.before.inning, outs: 3 } : null) } : match;
        const n = noteOf(turn);
        change({ match: shown, shout: { id: next(), ...callOf(turn) }, note: { id: next(), ...n } });
      },
      onClear: () => change({ shout: null, note: null, step: "wait" }),
      onBatter: (match) => change({ match, enter: next(), change: null, step: "wait" }),
      onChange: (match) => change({ change: { id: next(), inning: match.inning - 1, lost: match.line[match.inning - 2] ?? 0 }, match }),
      onOver: (match, turns) => {
        // 画面を見おわるまえにやめても、きえないように、すぐ記録する
        const report = recordMatch(saveRef.current.pitcher, match, diary.current);
        const saved: PitcherSave = { ...report.save, seen: true };
        update((s) => ({ ...s, pitcher: saved }));
        setFinished((f) => ({ key: (f?.key ?? 0) + 1, match, turns: [...turns], diary: diary.current, report }));
        change({ shout: { id: next(), text: match.runs === 0 ? "完封！" : "ゲームセット！", tone: match.runs <= teamOf(match.team).medals[0] ? "good" : "plain", big: true }, step: "field", note: null });
      },
      onEnd: () => {
        setHud(null);
        onEnd();
      },
    };
  }, [change, onEnd, saveRef, update]);

  /** ロビーで「投げる」をえらんだとき。はじめての1回だけ、読みこむ */
  const open = useCallback(async () => {
    const host = engine.current;
    if (!host) return;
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
  }, [engine, saveRef]);

  const close = useCallback(() => {
    duel.current?.leave();
    engine.current?.host(null);
    setHud(null);
    setReady(false);
  }, [engine]);

  /** ロビーで、相手や利き手をかえたとき */
  const show = useCallback(() => {
    const { team, hand } = saveRef.current.pitcher;
    duel.current?.lobby(team, hand);
  }, [saveRef]);

  const start = useCallback(() => {
    const d = duel.current;
    if (!d) return;
    const p = saveRef.current.pitcher;
    const kinds = knownKinds(p);
    if (!kinds.includes(kind.current)) kind.current = "straight";
    const seed = Math.floor(Math.random() * 2 ** 32);
    diary.current = newDiary();
    setFinished(null);
    setHud({ match: newMatch(p.team, seed, p.hand, kinds), kind: kind.current, ease: p.ease, step: "wait", holding: false, guess: null, bubble: null, thrown: null, shout: { id: (id.current += 1), text: "プレイボール！", tone: "good", big: false }, note: null, enter: 0, change: null });
    d.start({ team: p.team, hand: p.hand, kinds, kind: kind.current, ease: p.ease, seed });
  }, [saveRef]);

  const pick = useCallback(
    (k: PitchKind) => {
      if (kind.current === k || !duel.current?.setKind(k)) return;
      kind.current = k;
      audio.current?.tap();
      change({ kind: k });
    },
    [audio, change],
  );

  /** ひとやすみ */
  const rest = useCallback(() => duel.current?.rest(), []);
  /** 画面をとじるとき（球場は、エンジンのほうで片づける） */
  const drop = useCallback(() => {
    duel.current = null;
  }, []);

  return { duel, ready, faces, hud, finished, open, close, show, start, pick, rest, drop };
}
