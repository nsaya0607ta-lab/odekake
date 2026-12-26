"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cageOf } from "@/lib/games/batting/cages";
import { boardMedal, boardOf } from "@/lib/games/batting/friends";
import { countHomers, farthest, sumPoints } from "@/lib/games/batting/progress";
import { formatPoints } from "@/lib/games/batting/score";
import styles from "./batting.module.css";
import type { DogPictures } from "./poses";
import type { Finished } from "./result";
import { drawShareCard } from "./share-card";
import { MEDAL_NAME, Sheet } from "./ui";

const MAX_BODY = 280;

function shareText(f: Finished): string {
  const homers = countHomers(f.balls);
  const total = sumPoints(f.balls);
  const far = farthest(f.balls);
  const cage = cageOf(f.cage);
  const medal = boardMedal(boardOf(f.mode, f.cage), f.mode === "derby" ? homers : total);
  const where = f.mode === "derby" ? "ホームランダービー" : f.mode === "daily" ? "きょうの20球" : `${cage.name}（${cage.label}${cage.unit === "km/h" ? "km/h" : ""}）`;
  const what = f.mode === "derby" ? `ホームラン${homers}本！` : `${formatPoints(total)}点！${homers ? ` ホームラン${homers}本` : ""}`;
  return `わんこバッティングセンターの「${where}」で ${what}${far ? `${f.mode === "derby" ? " " : "、"}いちばん遠くて${far.toFixed(1)}m` : ""}${medal ? `\n${MEDAL_NAME[medal]}を取った！` : ""}`;
}

type Step = "draw" | "ready" | "send" | "done";

/** 結果のカードを、フレンドのSNSにのせる。文を確かめて「のせる」をおすまで、送らない */
export function ShareSheet({ f, dogs, onDone, onClose }: { f: Finished; dogs: DogPictures; onDone: () => void; onClose: () => void }) {
  const [step, setStep] = useState<Step>("draw");
  const [body, setBody] = useState(() => shareText(f));
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let gone = false;
    let url = "";
    void drawShareCard(f, dogs)
      .then((blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setCard({ blob, url });
        setStep("ready");
      })
      .catch(() => !gone && setError("絵をつくれませんでした。もう一度ひらいてみてください。"));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [f, dogs]);

  const send = async () => {
    if (!card || step !== "ready") return;
    setStep("send");
    setError("");
    try {
      const form = new FormData();
      form.append("image", card.blob, "batting.jpg");
      form.append("body", body.trim().slice(0, MAX_BODY));
      const response = await fetch("/api/games/batting/share", { method: "POST", body: form });
      const raw = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !raw?.ok) throw new Error(raw?.error ?? "のせられませんでした。");
      setStep("done");
      onDone();
    } catch (e) {
      setError(e instanceof TypeError ? "つながらなくて、のせられませんでした。" : (e as Error).message);
      setStep("ready");
    }
  };

  return (
    <Sheet title="フレンドに見せる" onClose={onClose} wide>
      <div className={styles.share}>
        <span className={styles.shareCard}>
          {card ? (
            // その場で描いた絵なので、next/image は使わない
            // eslint-disable-next-line @next/next/no-img-element
            <img src={card.url} alt="見せる結果のカード" draggable={false} />
          ) : (
            <small>{error ? "" : "絵をつくっています…"}</small>
          )}
        </span>
        {step === "done" ? (
          <>
            <p className={styles.shareDone} role="status">SNSにのせました！</p>
            <div className={styles.shareButtons}>
              <Link href="/sns/home" className={styles.subButton}>
                SNSで見る
              </Link>
              <button type="button" className={styles.mainButton} onClick={onClose}>
                とじる
              </button>
            </div>
          </>
        ) : (
          <>
            <textarea value={body} maxLength={MAX_BODY} rows={3} aria-label="いっしょにのせる文" onChange={(e) => setBody(e.target.value)} disabled={step === "send"} />
            {error ? (
              <p className={styles.shareError} role="alert">
                {error}
              </p>
            ) : (
              <p className={styles.friendNote}>アプリのSNSに投稿します。フレンドのタイムラインに出ます。</p>
            )}
            <div className={styles.shareButtons}>
              <button type="button" className={styles.subButton} onClick={onClose}>
                やめる
              </button>
              <button type="button" className={styles.mainButton} onClick={() => void send()} disabled={step !== "ready"}>
                {step === "send" ? "のせています…" : "SNSにのせる"}
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
