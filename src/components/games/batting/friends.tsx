"use client";

import Link from "next/link";
import { useState } from "react";
import { BOARDS, boardLabel, boardMedal, boardName, boardUnit, passedBy, rankOf, standing, type BoardId, type FriendBook, type Ranked } from "@/lib/games/batting/friends";
import { formatPoints } from "@/lib/games/batting/score";
import styles from "./batting.module.css";
import { Icon, MedalMark, Sheet } from "./ui";
import type { Friends } from "./use-friends";

/** 写真のない人は、名前のはじめの字 */
function Face({ who }: { who: Pick<Ranked, "id" | "name" | "avatar"> }) {
  const [broken, setBroken] = useState(false);
  const hue = [...who.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className={styles.face} style={{ background: `hsl(${hue} 46% 52%)` }} aria-hidden="true">
      {who.avatar && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={who.avatar} alt="" draggable={false} onError={() => setBroken(true)} />
      ) : (
        [...who.name][0]
      )}
    </span>
  );
}

/** 文の中に入れる名前は、長すぎたらみじかく */
const calling = (name: string): string => `${[...name].length > 11 ? `${[...name].slice(0, 10).join("")}…` : name}さん`;

function Row({ r, board }: { r: Ranked; board: BoardId }) {
  const medal = boardMedal(board, r.score);
  const sub = [board !== "derby" && r.homers ? `最多${r.homers}本` : "", r.far ? `最長${r.far.toFixed(1)}m` : ""].filter(Boolean).join("・");
  return (
    <li className={styles.friendRow} data-me={r.me || undefined}>
      <b data-rank={r.rank <= 3 ? r.rank : undefined}>
        {r.rank}
        <small>位</small>
      </b>
      <Face who={r} />
      <span className={styles.friendName}>
        <strong>
          <span>{r.name}</span>
          {r.me ? <em>あなた</em> : null}
        </strong>
        {sub ? <small>{sub}</small> : null}
      </span>
      {medal ? <MedalMark level={medal} size={24} /> : null}
      <span className={styles.friendScore}>
        {formatPoints(r.score)}
        <small>{boardUnit(board)}</small>
      </span>
    </li>
  );
}

/** 「2位。あかりさんまで、あと1,200点」 */
function tell(list: readonly Ranked[], board: BoardId): string {
  const { me, above, friends } = standing(list);
  const unit = boardUnit(board);
  if (!friends) return me ? "いまは、あなただけ。フレンドが遊ぶと、ここにならびます。" : "まだ、だれも遊んでいません。1番のりしよう！";
  if (!me) return `あなたは、まだ。${calling(above!.name)}の${formatPoints(above!.score)}${unit}に、ちょうせん！`;
  if (!above) return list.some((r) => !r.me && r.score === me.score) ? "ならんで1位！ あと1歩で、ひとりじめ。" : "フレンドの中で、1位！";
  return `フレンドの中で${me.rank}位。${calling(above.name)}まで、あと${formatPoints(above.score - me.score)}${unit}`;
}

/** 自分の順位（フレンドも遊んでいる板だけ） */
export function myRank(book: FriendBook | null, board: BoardId): number | null {
  if (!book) return null;
  const { me, friends } = standing(rankOf(book, board));
  return me && friends ? me.rank : null;
}

export function FriendSheet({ friends, first, onClose }: { friends: Friends; first: BoardId; onClose: () => void }) {
  const [board, setBoard] = useState<BoardId>(first);
  const { status, book } = friends;
  const list = book ? rankOf(book, board) : [];
  return (
    <Sheet title="フレンドとくらべる" onClose={onClose} wide tall={!!book || status === "loading"}>
      {book ? (
        <>
          <div className={styles.boards} role="group" aria-label="くらべるもの">
            {BOARDS.map((id) => {
              const rank = myRank(book, id);
              return (
                <button key={id} type="button" aria-pressed={board === id} onClick={() => setBoard(id)} aria-label={`${boardName(id)}${rank ? ` ${rank}位` : ""}`}>
                  <b>{boardLabel(id)}</b>
                  <small data-first={rank === 1 || undefined}>{rank ? `${rank}位` : "－"}</small>
                </button>
              );
            })}
          </div>
          <h3 className={styles.boardName}>{boardName(board)}</h3>
          <p className={styles.standing} aria-live="polite">{tell(list, board)}</p>
          <ol className={styles.friendList}>
            {list.map((r) => (
              <Row key={r.id} r={r} board={board} />
            ))}
          </ol>
        </>
      ) : (
        <p className={styles.friendWait} role="status">
          {status === "loading" ? "フレンドの記録を集めています…" : status === "off" ? "フレンドとくらべる機能は、じゅんび中です。あなたの記録は、この端末にのこっています。" : friends.error}
        </p>
      )}
      {status === "error" ? (
        <p className={styles.friendWait}>
          {book ? "あたらしい記録を読めませんでした。" : null}
          <button type="button" className={styles.subButton} onClick={() => void friends.sync()}>
            <Icon name="retry" />
            もう一度
          </button>
        </p>
      ) : null}
      {status === "off" ? null : (
        <p className={styles.friendNote}>
          それぞれのいちばん良い記録が、自分とフレンドだけに見えます。
          <Link href="/mypage/friends">フレンドをふやす</Link>
        </p>
      )}
    </Sheet>
  );
}

/** 結果のカードの中の、フレンドとの順位。自分のまわりの3人まで */
export function FriendBox({ book, board, before, now, onOpen }: { book: FriendBook; board: BoardId; /** この1ゲームのまえのベスト */ before: number | null; now: number; onOpen: () => void }) {
  const list = rankOf(book, board);
  const { me, friends } = standing(list);
  if (!me || !friends) return null;
  const passed = passedBy(list, before, now);
  const at = list.indexOf(me);
  const from = Math.max(0, Math.min(at - 1, list.length - 3));
  return (
    <section className={styles.friendBox} aria-label="フレンドの中の順位">
      <header>
        <h3>
          フレンドの中で <b>{me.rank}位</b>
        </h3>
        <button type="button" onClick={onOpen}>
          ぜんぶ見る
        </button>
      </header>
      {passed.length ? <p className={styles.passed}>{`${calling(passed[0]!.name)}${passed.length > 1 ? `たち${passed.length}人` : ""}をぬいた！`}</p> : null}
      <ol className={styles.friendList}>
        {list.slice(from, from + 3).map((r) => (
          <Row key={r.id} r={r} board={board} />
        ))}
      </ol>
    </section>
  );
}
