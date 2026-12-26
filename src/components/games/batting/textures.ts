/** その場で描く絵（看板・スコアボード・ちょうちん・網・光のにじみ）。画像ファイルは使わない */
import * as THREE from "three";

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, opts: { repeat?: boolean; mip?: boolean } = {}): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opts.mip === false) {
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
  }
  return t;
}

/** まんなかが明るい、やわらかい光 */
export function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.18, "rgba(255,255,255,.62)");
    g.addColorStop(0.45, "rgba(255,255,255,.17)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, w);
  });
}

/** 当たった瞬間の、とがった星 */
export function burstTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (c, w) => {
    c.translate(w / 2, w / 2);
    const spikes = 14;
    c.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 ? w * 0.15 : w * (0.3 + 0.19 * Math.abs(Math.sin(i * 2.7)));
      const a = (i / (spikes * 2)) * Math.PI * 2;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    const g = c.createRadialGradient(0, 0, 0, 0, 0, w * 0.5);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.35, "#fff6c9");
    g.addColorStop(0.7, "#ffc247");
    g.addColorStop(1, "#ff7a2e");
    c.fillStyle = g;
    c.fill();
  });
}

export function ringTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, w * 0.34, w / 2, w / 2, w * 0.5);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.55, "rgba(255,255,255,.95)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, w);
  });
}

export function shadowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, "rgba(0,0,0,.62)");
    g.addColorStop(0.55, "rgba(0,0,0,.34)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, w);
  });
}

/** もくもくした雲。赤の濃さは「日の当たりかた」、すける度合いは「雲の形」 */
export function cloudTexture(seed: number): THREE.CanvasTexture {
  let k = seed * 7919 + 13;
  const rnd = () => ((k = (k * 16807) % 2147483647) - 1) / 2147483646;
  const t = canvasTexture(512, 256, (c, w, h) => {
    const base = h * 0.8;
    const puffs: [number, number, number][] = [];
    const peak = 0.36 + rnd() * 0.28;
    // 横にならべた柱を、下から上へ、小さくなっていく丸で積みあげる
    for (let x = 0.1; x < 0.9; x += 0.026) {
      const hill = Math.max(0, 1 - Math.abs(x - peak) / 0.46) ** 0.8;
      const bump = 0.72 + 0.28 * Math.sin(x * 19 + seed * 2.1) * Math.sin(x * 47 + seed);
      const tall = hill * bump * h * 0.56;
      for (let y = 0; y <= tall; y += 11) {
        const k = tall ? y / tall : 0;
        const size = (11 + 21 * hill) * (1 - k * 0.42) * (0.8 + rnd() * 0.4);
        puffs.push([x * w + (rnd() - 0.5) * 16, base - size * 0.7 - y, size]);
      }
    }
    // おくの上から、手前の下へ、かさねていく
    puffs.sort((a, b) => a[1] - b[1] + (rnd() - 0.5) * 26);
    for (const [x, y, size] of puffs) {
      const g = c.createRadialGradient(x - size * 0.34, y - size * 0.46, size * 0.05, x, y, size);
      // 上ほど明るく、下ほど影。となりの丸との境目は、うっすらだけ
      const v = (n: number) => `rgb(${Math.round(255 * Math.max(0, Math.min(1, n + 0.24 - (y / base) * 0.5)))},0,0)`;
      g.addColorStop(0, v(1.1));
      g.addColorStop(0.6, v(1));
      g.addColorStop(1, v(0.8));
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, size, 0, Math.PI * 2);
      c.fill();
    }
    // 底は、うすく消える
    c.globalCompositeOperation = "destination-in";
    const g = c.createLinearGradient(0, h * 0.5, 0, base + 6);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.55, "rgba(0,0,0,.92)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** フレブルの絵。足もとに描いてある白い影だけを消す（グラウンドでは、ちゃんとした影をつけるため） */
export function dogTexture(image: HTMLImageElement): THREE.CanvasTexture {
  return canvasTexture(image.naturalWidth, image.naturalHeight, (c, w, h) => {
    c.drawImage(image, 0, 0);
    const top = Math.round(h * 0.75);
    const data = c.getImageData(0, top, w, h - top);
    const d = data.data;
    const rows = h - top;
    // 下の外がわから、明るい色だけをたどる。からだは、こい色の線でかこんであるので、そこで止まる
    const light = (i: number) => d[i + 3]! < 150 || (Math.min(d[i]!, d[i + 1]!, d[i + 2]!) > 148 && Math.max(d[i]!, d[i + 1]!, d[i + 2]!) - Math.min(d[i]!, d[i + 1]!, d[i + 2]!) < 70);
    const seen = new Uint8Array(w * rows);
    const stack = Array.from({ length: w }, (_, x) => (rows - 1) * w + x);
    while (stack.length) {
      const k = stack.pop()!;
      if (k < 0 || k >= seen.length || seen[k] || !light(k * 4)) continue;
      seen[k] = 1;
      const x = k % w;
      if (x > 0) stack.push(k - 1);
      if (x < w - 1) stack.push(k + 1);
      stack.push(k - w, k + w);
    }
    for (let k = 0; k < seen.length; k += 1) if (seen[k]) d[k * 4 + 3] = 0;
    c.putImageData(data, 0, top);
  });
}

export function netTexture(): THREE.CanvasTexture {
  return canvasTexture(
    64,
    64,
    (c, w) => {
      c.strokeStyle = "rgba(255,255,255,.95)";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, w / 2);
      c.lineTo(w / 2, 0);
      c.lineTo(w, w / 2);
      c.lineTo(w / 2, w);
      c.closePath();
      c.stroke();
    },
    { repeat: true },
  );
}

/** 雲と、草のむらに使う、つなぎ目のない模様 */
export function noiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const layers: { n: number; v: Float32Array }[] = [];
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const n of [4, 8, 16, 32, 64]) layers.push({ n, v: Float32Array.from({ length: n * n }, rnd) });
  const at = (l: { n: number; v: Float32Array }, x: number, y: number) => {
    const fx = (x / size) * l.n;
    const fy = (y / size) * l.n;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const s = (t: number) => t * t * (3 - 2 * t);
    const ux = s(fx - ix);
    const uy = s(fy - iy);
    const g = (a: number, b: number) => l.v[(a % l.n) + (b % l.n) * l.n]!;
    return (g(ix, iy) * (1 - ux) + g(ix + 1, iy) * ux) * (1 - uy) + (g(ix, iy + 1) * (1 - ux) + g(ix + 1, iy + 1) * ux) * uy;
  };
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    let v = 0;
    let amp = 0.5;
    for (const l of layers) {
      v += at(l, x, y) * amp;
      amp *= 0.5;
    }
    const o = (y * size + x) * 4;
    const billow = 1 - Math.abs(at(layers[2]!, x, y) * 2 - 1);
    data[o] = Math.round(Math.min(1, v) * 255);
    data[o + 1] = Math.round(at(layers[4]!, x, y) * 255);
    data[o + 2] = Math.round(billow * 255);
    data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/* ---------- 看板 ---------- */

/** 柵の広告（どれも、このアプリの中だけのお店） */
const ADS: { text: string; bg: string; ink: string; mark?: string }[] = [
  { text: "だいふく堂", bg: "#fff6ea", ink: "#c2475a", mark: "●" },
  { text: "ゆ さくら湯", bg: "#1f5fa8", ink: "#ffffff" },
  { text: "みかん信用金庫", bg: "#f59a2e", ink: "#4a2300" },
  { text: "フレブル牛乳", bg: "#fdfdfd", ink: "#2f6db5" },
  { text: "たこ焼き 丸", bg: "#c9342b", ink: "#fff3c4" },
  { text: "はなまる学習帳", bg: "#2f8a57", ink: "#fffbe6" },
  { text: "まんまる鉄道", bg: "#17335e", ink: "#ffd257" },
  { text: "おさんぽ靴店", bg: "#ffe08a", ink: "#5a3a10" },
  { text: "ほかほか弁当", bg: "#e8573f", ink: "#ffffff" },
  { text: "ねこのひげ理容", bg: "#f7f2e4", ink: "#37425f" },
  { text: "すいか農園", bg: "#2d7a43", ink: "#ffe3e0" },
  { text: "星空プラネタ館", bg: "#2b2a6b", ink: "#ffe9a8" },
];

export function fenceTexture(font: string): THREE.CanvasTexture {
  return canvasTexture(
    4096,
    192,
    (c, w, h) => {
      c.fillStyle = "#1f4f3c";
      c.fillRect(0, 0, w, h);
      const n = ADS.length;
      const pw = w / n;
      c.textAlign = "center";
      c.textBaseline = "middle";
      ADS.forEach((ad, i) => {
        const x = i * pw;
        c.fillStyle = ad.bg;
        c.fillRect(x + 10, 20, pw - 20, h - 50);
        c.strokeStyle = "rgba(0,0,0,.22)";
        c.lineWidth = 6;
        c.strokeRect(x + 13, 23, pw - 26, h - 56);
        c.fillStyle = ad.ink;
        let size = 74;
        c.font = `900 ${size}px ${font}`;
        const tw = c.measureText(ad.text).width;
        if (tw > pw - 60) {
          size = Math.floor((size * (pw - 60)) / tw);
          c.font = `900 ${size}px ${font}`;
        }
        c.fillText(ad.text, x + pw / 2, h / 2 - 3);
      });
      c.fillStyle = "#f4d24a";
      c.fillRect(0, 0, w, 11);
      const g = c.createLinearGradient(0, h - 40, 0, h);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,.35)");
      c.fillStyle = g;
      c.fillRect(0, h - 40, w, 40);
    },
    { repeat: true },
  );
}

/** ホームランの的（丸い看板） */
export function homerBoardTexture(font: string): THREE.CanvasTexture {
  return canvasTexture(512, 512, (c, w) => {
    const m = w / 2;
    const disc = (r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(m, m, r, 0, Math.PI * 2);
      c.fill();
    };
    disc(m, "#fff4d6");
    disc(m * 0.92, "#d8342c");
    disc(m * 0.74, "#fffaf0");
    c.fillStyle = "#d8342c";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `900 96px ${font}`;
    c.fillText("ホーム", m, m - 58);
    c.fillText("ラン", m, m + 52);
  });
}

/** 大太鼓の皮（三つ巴） */
export function drumTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (c, w) => {
    const m = w / 2;
    c.fillStyle = "#3a2417";
    c.fillRect(0, 0, w, w);
    c.fillStyle = "#f6e8cb";
    c.beginPath();
    c.arc(m, m, m * 0.93, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#2a1c16";
    for (let i = 0; i < 3; i += 1) {
      c.save();
      c.translate(m, m);
      c.rotate((i * Math.PI * 2) / 3);
      // まるい頭から、しっぽが外がわへ細くのびる
      const outer: [number, number][] = [];
      const inner: [number, number][] = [];
      for (let k = 0; k <= 24; k += 1) {
        const t = k / 24;
        const a = -Math.PI / 2 + t * 2.35;
        const r = m * (0.3 + 0.27 * Math.sqrt(t));
        const half = m * 0.2 * (1 - t) ** 0.8;
        outer.push([Math.cos(a) * (r + half), Math.sin(a) * (r + half)]);
        inner.unshift([Math.cos(a) * (r - half * 0.9), Math.sin(a) * (r - half * 0.9)]);
      }
      c.beginPath();
      for (const [x, y] of [...outer, ...inner]) c.lineTo(x, y);
      c.closePath();
      c.fill();
      c.beginPath();
      c.arc(0, -m * 0.3, m * 0.2, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.fillStyle = "#c79a3a";
    for (let i = 0; i < 28; i += 1) {
      const a = (i / 28) * Math.PI * 2;
      c.beginPath();
      c.arc(m + Math.cos(a) * m * 0.965, m + Math.sin(a) * m * 0.965, 4.5, 0, Math.PI * 2);
      c.fill();
    }
  });
}

/** たてに長い垂れ幕 */
export function bannerTexture(text: string, bg: string, ink: string, font: string): THREE.CanvasTexture {
  return canvasTexture(128, 512, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = ink;
    c.lineWidth = 8;
    c.strokeRect(9, 9, w - 18, h - 18);
    c.fillStyle = ink;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const chars = [...text];
    const step = (h - 50) / chars.length;
    c.font = `900 ${Math.min(84, step * 0.98)}px ${font}`;
    chars.forEach((ch, i) => {
      const y = 25 + step * (i + 0.5);
      if (ch === "ー") {
        c.save();
        c.translate(w / 2, y);
        c.rotate(Math.PI / 2);
        c.fillText(ch, 0, 0);
        c.restore();
      } else c.fillText(ch, w / 2, y);
    });
  });
}

/** ちょうちん */
export function lanternTexture(text: string, font: string): THREE.CanvasTexture {
  return canvasTexture(256, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#e2412c");
    g.addColorStop(0.5, "#ff7a45");
    g.addColorStop(1, "#d93622");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgba(110,16,8,.35)";
    c.lineWidth = 2;
    for (let y = 12; y < h; y += 13) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
    c.fillStyle = "#2a1410";
    c.fillRect(0, 0, w, 9);
    c.fillRect(0, h - 9, w, 9);
    c.fillStyle = "#fff6df";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `900 58px ${font}`;
    // 表とうらの2か所に
    c.fillText(text, w * 0.25, h / 2 + 2);
    c.fillText(text, w * 0.75, h / 2 + 2);
  });
}

/** マシンの顔 */
export function machineFaceTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 192, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (const x of [0.29, 0.71]) {
      c.fillStyle = "#2b2422";
      c.beginPath();
      c.ellipse(w * x, h * 0.36, 21, 27, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(w * x + 7, h * 0.36 - 10, 8, 0, Math.PI * 2);
      c.arc(w * x - 7, h * 0.36 + 10, 4, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "rgba(255,120,120,.62)";
    for (const x of [0.13, 0.87]) {
      c.beginPath();
      c.ellipse(w * x, h * 0.63, 20, 13, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = "#2b2422";
    c.lineWidth = 8;
    c.lineCap = "round";
    c.beginPath();
    c.arc(w / 2, h * 0.5, 30, 0.25 * Math.PI, 0.75 * Math.PI);
    c.stroke();
  });
}

/** 数字の札（球速） */
export function plateTexture(text: string, font: string): THREE.CanvasTexture {
  return canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = "#1e2430";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#ffd257";
    c.lineWidth = 7;
    c.strokeRect(6, 6, w - 12, h - 12);
    c.fillStyle = "#ffd257";
    c.textAlign = "center";
    c.textBaseline = "middle";
    let size = 88;
    c.font = `900 ${size}px ${font}`;
    const tw = c.measureText(text).width;
    if (tw > w - 40) size = (size * (w - 40)) / tw;
    c.font = `900 ${size}px ${font}`;
    c.fillText(text, w / 2, h / 2 + 4);
  });
}

/* ---------- スコアボード ---------- */

export type BoardState = { title: string; score: string; ball: string; far: string; speed: string; message: string; dog: HTMLImageElement | null };

export class ScoreBoard {
  readonly texture: THREE.CanvasTexture;
  private c: CanvasRenderingContext2D;
  private key = "";
  constructor(private font: string) {
    this.texture = canvasTexture(1024, 440, () => undefined, {});
    this.c = (this.texture.image as HTMLCanvasElement).getContext("2d")!;
  }

  draw(s: BoardState): void {
    const key = [s.title, s.score, s.ball, s.far, s.speed, s.message, s.dog?.src, s.dog?.complete].join("|");
    if (key === this.key) return;
    this.key = key;
    const { c, font } = this;
    const w = 1024;
    const h = 440;
    c.fillStyle = "#0d1a1c";
    c.fillRect(0, 0, w, h);
    // 電球のつぶつぶ
    c.fillStyle = "rgba(255,255,255,.035)";
    for (let y = 6; y < h; y += 12) for (let x = 6; x < w; x += 12) c.fillRect(x, y, 5, 5);
    c.textBaseline = "middle";
    c.textAlign = "left";
    const label = (text: string, x: number, y: number) => {
      c.fillStyle = "#8fd6b4";
      c.font = `700 34px ${font}`;
      c.fillText(text, x, y);
    };
    const value = (text: string, x: number, y: number, size: number, color: string) => {
      c.fillStyle = color;
      c.shadowColor = color;
      c.shadowBlur = 16;
      c.font = `900 ${size}px ${font}`;
      c.fillText(text, x, y);
      c.shadowBlur = 0;
    };
    // 左：フレブルのうつる画面
    c.fillStyle = "#16343a";
    c.fillRect(28, 28, 300, 384);
    const sky = c.createLinearGradient(0, 28, 0, 412);
    sky.addColorStop(0, "#ffcf7a");
    sky.addColorStop(1, "#ff8f6b");
    c.fillStyle = sky;
    c.fillRect(38, 38, 280, 364);
    c.fillStyle = "rgba(255,255,255,.35)";
    c.beginPath();
    c.arc(178, 230, 118, 0, Math.PI * 2);
    c.fill();
    if (s.dog?.complete && s.dog.naturalWidth) c.drawImage(s.dog, 30, 116, 298, 252);
    c.fillStyle = "#7a2f1c";
    c.textAlign = "center";
    c.font = `900 40px ${font}`;
    c.fillText(s.title, 178, 72, 268);
    c.textAlign = "left";
    if (s.message) {
      c.textAlign = "center";
      let size = 150;
      c.font = `900 ${size}px ${font}`;
      const tw = c.measureText(s.message).width;
      if (tw > 640) size = (size * 640) / tw;
      value(s.message, 678, 226, size, "#ffd257");
      c.textAlign = "left";
      this.texture.needsUpdate = true;
      return;
    }
    label("スコア", 362, 66);
    value(s.score, 362, 150, 118, "#ffd257");
    label("残り", 362, 262);
    value(s.ball, 362, 344, 96, "#ffffff");
    label("飛距離", 580, 262);
    value(s.far, 580, 344, 96, "#ff9f6b");
    label("球速", 836, 262);
    value(s.speed, 836, 344, 96, "#9fe0ff");
    this.texture.needsUpdate = true;
  }
}

/** バットのしん（ねらうところ）。黄色い輪と十字 */
export function sweetTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 256, (c, w, h) => {
    const x = w / 2;
    const y = h / 2;
    const oval = (k: number) => {
      c.beginPath();
      c.ellipse(x, y, x * k, y * k, 0, 0, Math.PI * 2);
    };
    oval(0.9);
    c.fillStyle = "rgba(255,225,77,.12)";
    c.fill();
    for (const [color, width] of [["rgba(28,26,20,.8)", 26], ["#ffe14d", 14]] as const) {
      oval(0.9);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
    // 十字。まんなかは、球が見えるようにあけておく
    c.lineCap = "round";
    for (const [color, width] of [["rgba(255,255,255,.75)", 17], ["#1c1a14", 8]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      for (const s of [-1, 1]) {
        c.moveTo(x + s * x * 0.98, y);
        c.lineTo(x + s * x * 0.16, y);
        c.moveTo(x, y + s * y * 0.94);
        c.lineTo(x, y + s * y * 0.32);
      }
      c.stroke();
    }
    c.save();
    c.translate(x, y);
    c.rotate(Math.PI / 4);
    c.fillStyle = "#1c1a14";
    c.fillRect(-15, -15, 30, 30);
    c.fillStyle = "#ffffff";
    c.fillRect(-8, -8, 16, 16);
    c.restore();
  });
}

/** 球が通ったところ（空振り・見のがしのあとだけ出す） */
export function spotTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (c, w) => {
    const m = w / 2;
    c.beginPath();
    c.arc(m, m, m * 0.84, 0, Math.PI * 2);
    c.fillStyle = "rgba(255,255,255,.88)";
    c.fill();
    c.strokeStyle = "#e0402f";
    c.lineWidth = 9;
    c.stroke();
    c.lineWidth = 5;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(m + s * m * 1.06, m, m * 0.72, s > 0 ? Math.PI * 0.72 : -Math.PI * 0.28, s > 0 ? Math.PI * 1.28 : Math.PI * 0.28);
      c.stroke();
    }
  });
}
