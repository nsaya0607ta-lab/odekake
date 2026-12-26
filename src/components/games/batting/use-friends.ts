import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import { parseBook, scoresToSend, withMine, type FriendBook } from "@/lib/games/batting/friends";
import type { SaveData } from "@/lib/games/batting/progress";

/** off は、データベースの準備がまだのとき */
type State = { status: "loading" | "ready" | "off" | "error"; book: FriendBook | null; error: string };

const FAILED = "フレンドの記録を読めませんでした。";

/** 自分のベストを送って、フレンドのベストを受けとる。つながらなくても、遊ぶのはそのままで、つぎに開いたときに送りなおす */
export function useFriends(today: string, save: SaveData, saveRef: RefObject<SaveData>) {
  const [state, setState] = useState<State>({ status: "loading", book: null, error: "" });
  const turn = useRef(0);

  const sync = useCallback(async () => {
    const mine = (turn.current += 1);
    const done = (next: (s: State) => State) => mine === turn.current && setState(next);
    done((s) => (s.book ? s : { ...s, status: "loading" }));
    try {
      const response = await fetch("/api/games/batting/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day: today, scores: scoresToSend(saveRef.current, today) }),
        cache: "no-store",
        // 画面をとじても、送りかけの記録はとどくように
        keepalive: true,
      });
      const raw = (await response.json().catch(() => null)) as { ready?: boolean; error?: string } | null;
      if (response.ok && raw?.ready === false) return done(() => ({ status: "off", book: null, error: "" }));
      const book = response.ok ? parseBook(raw) : null;
      if (!book) return done((s) => ({ ...s, status: "error", error: raw?.error ?? FAILED }));
      done(() => ({ status: "ready", book, error: "" }));
    } catch {
      done((s) => ({ ...s, status: "error", error: "つながりませんでした。電波のよいところで、もう一度ためしてください。" }));
    }
  }, [today, saveRef]);

  const book = useMemo(() => state.book && withMine(state.book, save), [state.book, save]);
  return { status: state.status, error: state.error, book, sync };
}

export type Friends = ReturnType<typeof useFriends>;
