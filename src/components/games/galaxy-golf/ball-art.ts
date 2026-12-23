/** ボールの絵（2D canvas）。遊ぶ画面と、ボールえらびの両方で使う */
import type { BallId } from "@/lib/games/galaxy-golf/progress";

type C = CanvasRenderingContext2D;

function shaded(c: C, r: number, light: string, base: string, dark: string): void {
  const g = c.createRadialGradient(-r * 0.36, -r * 0.42, r * 0.08, 0, 0, r * 1.04);
  g.addColorStop(0, light);
  g.addColorStop(0.45, base);
  g.addColorStop(1, dark);
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.fill();
}

function gloss(c: C, r: number, alpha: number): void {
  c.fillStyle = `rgba(255,255,255,${alpha})`;
  c.beginPath();
  c.ellipse(-r * 0.36, -r * 0.44, r * 0.26, r * 0.17, -0.7, 0, Math.PI * 2);
  c.fill();
}

function glow(c: C, r: number, color: string, size: number): void {
  const g = c.createRadialGradient(0, 0, r * 0.4, 0, 0, r * size);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, r * size, 0, Math.PI * 2);
  c.fill();
}

export function drawBall(c: C, id: BallId, x: number, y: number, r: number, spin: number, time: number): void {
  c.save();
  c.translate(x, y);
  if (id === "hotaru") glow(c, r, `rgba(226,255,128,${0.55 + 0.3 * Math.sin(time * 3)})`, 2.7);
  else if (id === "hanabi") glow(c, r, "rgba(255,170,70,0.65)", 2.5);
  else if (id === "tsuki") glow(c, r, "rgba(255,240,180,0.6)", 2.3);
  else if (id === "suisho") glow(c, r, "rgba(190,165,255,0.6)", 2.3);
  else if (id === "mirror") glow(c, r, `hsla(${(time * 70) % 360},90%,75%,0.5)`, 2.5);
  else if (id === "ginga") glow(c, r, "rgba(170,120,255,0.75)", 2.6);
  else glow(c, r, "rgba(255,255,255,0.3)", 1.7);

  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.save();
  c.clip();
  if (id === "tennis") {
    shaded(c, r, "#f6ffb0", "#d5ee45", "#8fae1f");
    c.rotate(spin);
    c.strokeStyle = "rgba(255,255,255,0.95)";
    c.lineWidth = r * 0.17;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(s * r * 1.12, 0, r * 0.82, 0, Math.PI * 2);
      c.stroke();
    }
  } else if (id === "bidama") {
    shaded(c, r, "#f2feff", "#a4dff2", "#3f93bd");
    c.rotate(spin * 0.8);
    for (const [color, off] of [
      ["#ff7a5c", 0],
      ["#2f77d0", 0.5],
      ["#ffd34d", 1],
    ] as const) {
      c.strokeStyle = color;
      c.lineWidth = r * 0.22;
      c.beginPath();
      c.moveTo(-r * 0.8, r * (off - 0.5) * 0.6);
      c.bezierCurveTo(-r * 0.2, -r * (0.9 - off), r * 0.2, r * (0.3 + off), r * 0.8, r * (0.5 - off) * 0.6);
      c.stroke();
    }
  } else if (id === "kendama") {
    shaded(c, r, "#ff9d86", "#dc3a28", "#841a12");
    c.rotate(spin);
    c.fillStyle = "#3b0d09";
    c.beginPath();
    c.arc(r * 0.3, r * 0.4, r * 0.2, 0, Math.PI * 2);
    c.fill();
  } else if (id === "fusen") {
    shaded(c, r, "#ffffff", "#fff3ea", "#d9b9c0");
    c.rotate(spin * 0.7);
    for (const [i, color] of (["#ef5b6e", "#4a9fd8", "#f7c948"] as const).entries()) {
      c.fillStyle = color;
      c.globalAlpha = 0.82;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, r, (i * 2 * Math.PI) / 3, (i * 2 * Math.PI) / 3 + Math.PI / 3);
      c.closePath();
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = "#f4f0e6";
    c.beginPath();
    c.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    c.fill();
  } else if (id === "yoyo") {
    shaded(c, r, "#e4fffb", "#4dc3cf", "#176e86");
    c.rotate(spin * 0.8);
    c.strokeStyle = "rgba(255,255,255,0.9)";
    c.lineWidth = r * 0.12;
    c.beginPath();
    for (let i = 0; i <= 12; i += 1) c.lineTo(-r + (i / 6) * r, Math.sin(i * 1.05) * r * 0.2 - r * 0.15);
    c.stroke();
    for (const [px, py, color] of [
      [-0.4, 0.45, "#ff7aa0"],
      [0.35, 0.4, "#ffe07a"],
      [0.1, -0.6, "#ffffff"],
    ] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(px * r, py * r, r * 0.17, 0, Math.PI * 2);
      c.fill();
    }
  } else if (id === "hotaru") shaded(c, r, "#ffffff", "#e6ff8a", "#7fae2c");
  else if (id === "hanabi") {
    shaded(c, r, "#fffbe0", "#ffb23e", "#c93a12");
  } else if (id === "ame") {
    shaded(c, r, "#ffffff", "#fff1f5", "#e7a9bd");
    c.rotate(spin);
    c.strokeStyle = "#f0457d";
    c.lineWidth = r * 0.2;
    c.lineCap = "round";
    c.beginPath();
    for (let i = 0; i <= 40; i += 1) {
      const a = i * 0.32;
      c.lineTo(Math.cos(a) * r * i * 0.024, Math.sin(a) * r * i * 0.024);
    }
    c.stroke();
  } else if (id === "suisho") {
    shaded(c, r, "#ffffff", "#c9b8ff", "#5b3fb0");
    c.rotate(spin * 0.3);
    c.fillStyle = "#fff6c9";
    c.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4;
      const len = r * (i % 2 ? 0.16 : 0.5);
      c.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    }
    c.closePath();
    c.fill();
  } else if (id === "mirror") {
    shaded(c, r, "#ffffff", "#aebcd6", "#3d4766");
    c.rotate(0.35);
    for (let row = -2; row <= 2; row += 1) {
      const half = Math.sqrt(1 - (row * 0.38) ** 2);
      for (let col = -2; col <= 2; col += 1) {
        const t = Math.floor(time * 5 + spin * 2) + row * 7 + col * 3;
        c.fillStyle = `hsla(${(t * 67) % 360},85%,${t % 3 === 0 ? 92 : 68}%,0.8)`;
        c.fillRect((col * 0.38 - 0.16) * half * r, (row * 0.38 - 0.16) * r, 0.31 * half * r, 0.31 * r);
      }
    }
  } else if (id === "ginga") {
    shaded(c, r, "#6a4fc0", "#251a63", "#0a0726");
    c.rotate(spin * 0.5 + time * 0.8);
    for (let i = 0; i < 26; i += 1) {
      const k = i / 26;
      const a = k * 5.2 + (i % 2) * Math.PI;
      c.fillStyle = i % 3 ? "#ffd9f6" : "#9fe6ff";
      c.globalAlpha = 1 - k * 0.5;
      c.beginPath();
      c.arc(Math.cos(a) * r * k * 0.88, Math.sin(a) * r * k * 0.55, r * (0.17 - k * 0.09), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = "#fffbe6";
    c.beginPath();
    c.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    c.fill();
  } else {
    shaded(c, r, "#fffdf0", "#f7e2a0", "#b8954a");
    c.rotate(spin * 0.4);
    c.fillStyle = "rgba(150,115,50,0.32)";
    for (const [px, py, s] of [
      [0.35, 0.1, 0.27],
      [-0.25, 0.45, 0.2],
      [-0.1, -0.4, 0.16],
      [0.5, -0.45, 0.12],
    ] as const) {
      c.beginPath();
      c.arc(px * r, py * r, s * r, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
  if (id === "hanabi") {
    c.strokeStyle = "#ffe9a8";
    c.lineWidth = Math.max(0.7, r * 0.1);
    for (let i = 0; i < 7; i += 1) {
      const a = i * 0.9 + Math.floor(time * 14 + i) * 1.7;
      const len = r * (1.5 + ((Math.floor(time * 14) * 7 + i * 13) % 9) * 0.14);
      c.beginPath();
      c.moveTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
      c.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      c.stroke();
    }
  } else gloss(c, r, id === "fusen" ? 0.3 : 0.75);
  c.restore();
}
