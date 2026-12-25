/**
 * 挑戦状：どの銀河を、どう打ったかを、短い文字にする
 * =============================================================
 * 物理がどの端末でも同じなので、打ち方（角度と強さ）だけ送れば、相手の画面で同じ軌道がそっくり再現できる。
 * スコアは文字には入れない（受けとった側で計算しなおすので、うその記録は作れない）。
 *   s2.mikan-3.<打ち方> … ステージ　/　d2.20261224.<打ち方> … きょうの銀河　/　n2.1234.<打ち方> … 銀河番号
 *   「むずかしい」は s2.hmikan-3 / dh2.20261224 / nh2.1234
 *   2 は銀河の版。2 のないものは、銀河がひろくなる前の挑戦状（形が変わったので、もう同じようには飛ばない）
 * 銀河の形・物理・作りかたを変えたら、版（GALAXY_VERSION）を1つ上げること。
 * 打ち方は、1打 = 角度×201＋強さ を 36進数4けた。
 */
import { ANGLE_STEPS, POWER_STEPS } from "./config";
import type { Shot } from "./types";

/** hard は「むずかしい」のとき（ステージは id でわかる） */
export type CourseRef = { kind: "stage"; id: string } | { kind: "daily"; date: string; hard?: true } | { kind: "number"; no: number; hard?: true };

/** 銀河の版。ちがう版の挑戦状は読まない */
export const GALAXY_VERSION = 2;
export const MAX_CODE_SHOTS = 12;
export const MAX_GALAXY_NO = 999999;

export function encodeShots(shots: readonly Shot[]): string {
  return shots.map((s) => (s.a * (POWER_STEPS + 1) + s.p).toString(36).padStart(4, "0")).join("");
}

export function decodeShots(text: string): Shot[] | null {
  if (!/^(?:[0-9a-z]{4}){1,12}$/.test(text)) return null;
  const shots: Shot[] = [];
  for (let i = 0; i < text.length; i += 4) {
    const n = parseInt(text.slice(i, i + 4), 36);
    const a = Math.floor(n / (POWER_STEPS + 1));
    if (a >= ANGLE_STEPS) return null;
    shots.push({ a, p: n % (POWER_STEPS + 1) });
  }
  return shots;
}

export function encodeChallenge(ref: CourseRef, shots: readonly Shot[]): string {
  const h = ref.kind !== "stage" && ref.hard ? "h" : "";
  const head = ref.kind === "stage" ? `s${GALAXY_VERSION}.${ref.id}` : ref.kind === "daily" ? `d${h}${GALAXY_VERSION}.${ref.date.replaceAll("-", "")}` : `n${h}${GALAXY_VERSION}.${ref.no}`;
  return `${head}.${encodeShots(shots)}`;
}

/** 前の版の銀河でつくられた挑戦状か（読めないけれど、こわれているわけではない） */
export const isOldChallenge = (text: string): boolean => /^(?:s|[dn]h?)\.[\w-]+\.(?:[0-9a-z]{4}){1,12}$/.test(text);

export function decodeChallenge(text: string): { ref: CourseRef; shots: Shot[] } | null {
  const parts = text.split(".");
  if (parts.length !== 3) return null;
  const [head = "", id = "", body = ""] = parts;
  if (!head.endsWith(String(GALAXY_VERSION))) return null;
  const kind = head.slice(0, -String(GALAXY_VERSION).length);
  const shots = decodeShots(body);
  if (!shots) return null;
  if (kind === "s" && /^[a-z]{2,12}-[1-9]$/.test(id)) return { ref: { kind: "stage", id }, shots };
  const hard = kind === "dh" || kind === "nh" ? { hard: true as const } : {};
  if ((kind === "d" || kind === "dh") && /^20\d{6}$/.test(id)) {
    const date = `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`;
    const t = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== date) return null;
    return { ref: { kind: "daily", date, ...hard }, shots };
  }
  if ((kind === "n" || kind === "nh") && /^[1-9]\d{0,5}$/.test(id)) return { ref: { kind: "number", no: Number(id), ...hard }, shots };
  return null;
}
