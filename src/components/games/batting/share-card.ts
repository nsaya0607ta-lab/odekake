/** フレンドに見せる、結果のカード（1080×1080 の JPEG）。空の色・打球マップ・点・メダル・フレブルを、その場で描く */
import { cageOf, dailyOf } from "@/lib/games/batting/cages";
import { fenceAt, GAME_BALLS } from "@/lib/games/batting/config";
import { boardMedal, boardOf } from "@/lib/games/batting/friends";
import { countHomers, farthest, sumPoints } from "@/lib/games/batting/progress";
import { formatPoints } from "@/lib/games/batting/score";
import type { DogPictures } from "./poses";
import type { Finished } from "./result";
import { SKY_STOPS } from "./sky";

const W = 1080;
const INK = "#17302c";
const RED = "#d23527";
/** メダルの色（ふち・面・絵）。batting.module.css の .medal と同じ */
const MEDALS = [null, ["#a85f2c", "#e0985c", "#7e4218"], ["#7f93a3", "#dbe7ef", "#5f7383"], ["#d1920f", "#ffdc62", "#9c6700"], ["#46bfe6", "#e4f8ff", "#4a5fae"]] as const;

type Ctx = CanvasRenderingContext2D;

async function picture(src: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

const soon = <T>(work: Promise<T>): Promise<T | null> => Promise.race([work.catch(() => null), new Promise<null>((ok) => window.setTimeout(ok, 4000, null))]);

function rounded(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

function medal(c: Ctx, x: number, y: number, size: number, level: 1 | 2 | 3 | 4): void {
  const [rim, face, line] = MEDALS[level];
  const circle = (r: number) => {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
  };
  c.save();
  c.translate(x, y);
  c.scale(size / 40, size / 40);
  c.lineWidth = 4.5;
  c.setLineDash([4.45, 4.45]);
  c.fillStyle = c.strokeStyle = rim;
  circle(17);
  c.fill();
  c.stroke();
  if (level === 4) {
    c.setLineDash([4.45, 13.35]);
    c.lineWidth = 6;
    c.strokeStyle = "#a78bf5";
    c.stroke();
  }
  c.setLineDash([]);
  c.fillStyle = face;
  circle(14.5);
  c.fill();
  c.strokeStyle = line;
  c.lineWidth = 1.2;
  circle(11);
  c.stroke();
  c.lineWidth = 3.2;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(-6.5, 6.5);
  c.lineTo(5, -5.5);
  c.moveTo(6.5, 6.5);
  c.lineTo(-5, -5.5);
  c.stroke();
  c.fillStyle = line;
  c.beginPath();
  c.arc(0, -6.6, 2.5, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** 打球マップ。ホームベースが (x, y)、1m が k px */
function field(c: Ctx, f: Finished, x: number, y: number, k: number): void {
  const at = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return [x + Math.sin(a) * r * k, y - Math.cos(a) * r * k] as const;
  };
  const fence = Array.from({ length: 31 }, (_, i) => at(-45 + i * 3, fenceAt(((-45 + i * 3) * Math.PI) / 180)));
  const fan = (points: readonly (readonly [number, number])[]) => {
    c.beginPath();
    c.moveTo(x, y);
    for (const [px, py] of points) c.lineTo(px, py);
    c.closePath();
  };
  c.lineJoin = c.lineCap = "round";
  fan(fence);
  c.fillStyle = "#7cc15a";
  c.fill();
  c.save();
  c.clip();
  // 刈りあとのしま
  for (let r = 40; r < 130; r += 20) {
    c.beginPath();
    c.arc(x, y, r * k, 0, Math.PI * 2);
    c.strokeStyle = "rgba(255, 255, 255, 0.13)";
    c.lineWidth = 10 * k;
    c.stroke();
  }
  c.restore();
  fan(Array.from({ length: 11 }, (_, i) => at(-45 + i * 9, 29)));
  c.fillStyle = "#d9a066";
  c.fill();
  c.beginPath();
  c.moveTo(...fence[0]!);
  c.lineTo(x, y);
  c.lineTo(...fence[30]!);
  c.strokeStyle = "rgba(255, 255, 255, 0.9)";
  c.lineWidth = 5;
  c.stroke();
  c.beginPath();
  for (const [px, py] of fence) c.lineTo(px, py);
  c.strokeStyle = "#1f5c49";
  c.lineWidth = 13;
  c.stroke();

  const shown = f.balls.filter((b) => b.land && b.kind !== "foul");
  const best = shown.reduce<(typeof shown)[number] | null>((a, b) => (!a || b.carry > a.carry ? b : a), null);
  for (const b of shown) {
    const top = b === best;
    const [px, py] = [x + b.land!.x * k, y + b.land!.z * k];
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + b.land!.x * 0.5 * k, y + b.land!.z * 0.75 * k, px, py);
    c.strokeStyle = top ? RED : "rgba(255, 255, 255, 0.4)";
    c.lineWidth = top ? 6 : 2.5;
    c.stroke();
  }
  for (const b of [...shown].sort((a, b) => Number(a.kind === "homer") - Number(b.kind === "homer"))) {
    c.beginPath();
    c.arc(x + b.land!.x * k, y + b.land!.z * k, b.kind === "homer" ? 13 : 9, 0, Math.PI * 2);
    c.fillStyle = b.kind === "homer" ? RED : "#ffcb3d";
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 3.5;
    c.stroke();
  }
}

export async function drawShareCard(f: Finished, dogs: DogPictures): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = W;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("no canvas");
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-handwritten").trim() || "sans-serif";
  const write = (text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left", max?: number) => {
    c.font = `${size}px ${font}`;
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(text, x, y, max);
    return Math.min(max ?? Infinity, c.measureText(text).width);
  };
  const derby = f.mode === "derby";
  const homers = countHomers(f.balls);
  const total = sumPoints(f.balls);
  const far = farthest(f.balls);
  const cage = cageOf(f.cage);
  const level = boardMedal(boardOf(f.mode, f.cage), derby ? homers : total);
  const theme = derby ? "matsuri" : f.date && f.mode === "daily" ? dailyOf(f.date, GAME_BALLS).cage.theme : cage.theme;
  // 字やフレブルの絵が読めなくても、待ちすぎずに、あるものだけで描く
  const [dog] = await Promise.all([
    soon(picture(dogs[level || homers >= 3 ? "cheer" : "smile"])),
    soon(document.fonts.load(`40px ${font}`, `わんこバッティングセンターきょうの球月日点本${cage.name}${cage.label}`)),
  ]);
  c.fontKerning = "none";
  c.textBaseline = "alphabetic";

  // 空と、紅白のひさし
  const sky = c.createLinearGradient(0, 0, 0, W);
  for (const [color, at] of SKY_STOPS[theme]) sky.addColorStop(at / 100, color);
  c.fillStyle = sky;
  c.fillRect(0, 0, W, W);
  for (let i = 0; i < 18; i += 1) {
    c.fillStyle = i % 2 ? "#fff" : RED;
    c.fillRect(i * 60, 0, 60, 34);
    c.beginPath();
    c.arc(i * 60 + 30, 34, 30, 0, Math.PI);
    c.fill();
  }

  // 白い紙
  c.save();
  c.shadowColor = "rgba(10, 20, 40, 0.35)";
  c.shadowBlur = 34;
  c.shadowOffsetY = 12;
  c.fillStyle = "#fffaf0";
  rounded(c, 54, 112, W - 108, W - 166, 44);
  c.fill();
  c.restore();

  // なまえ
  c.fillStyle = "#1f5c49";
  rounded(c, 94, 150, W - 188, 82, 24);
  c.fill();
  write("わんこバッティングセンター", W / 2, 207, 42, "#fff", "center", W - 240);
  const title = derby ? "ホームランダービー" : f.mode === "daily" ? `きょうの20球（${Number(f.date.slice(5, 7))}月${Number(f.date.slice(8))}日）` : `${cage.name}　${cage.label}${cage.unit === "km/h" ? "km/h" : ""}`;
  write(title, W / 2, 298, 46, INK, "center", W - 220);

  // 点とメダル
  const big = derby ? String(homers) : formatPoints(total);
  c.font = `168px ${font}`;
  const wide = c.measureText(big).width;
  const room = level ? 176 : 0;
  const left = (W - (room + wide + 76)) / 2;
  if (level) medal(c, left + 70, 408, 150, level);
  write(big, left + room, 464, 168, INK);
  write(derby ? "本" : "点", left + room + wide + 14, 464, 62, INK);

  field(c, f, 378, 984, 3.05);

  // 右の数
  const facts: [string, string][] = [
    ...(derby ? [["打った球", `${f.balls.length}球`] as [string, string]] : [["ホームラン", `${homers}本`] as [string, string]]),
    ["最長", far ? `${far.toFixed(1)}m` : "--"],
    ["ジャスト", `${f.balls.filter((b) => b.just).length}回`],
  ];
  facts.forEach(([name, value], i) => {
    const y = 556 + i * 68;
    write(name, 700, y, 30, "#5b6b62");
    write(value, 984, y, 44, INK, "right");
    c.strokeStyle = "#e8d8b4";
    c.lineWidth = 3;
    c.setLineDash([9, 8]);
    c.beginPath();
    c.moveTo(700, y + 17);
    c.lineTo(984, y + 17);
    c.stroke();
    c.setLineDash([]);
  });
  if (dog) {
    const h = 290;
    const w = (dog.naturalWidth / dog.naturalHeight) * h;
    c.drawImage(dog, 846 - w / 2, 1004 - h, w, h);
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/jpeg", 0.9));
}
