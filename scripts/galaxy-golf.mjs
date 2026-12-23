#!/usr/bin/env node
/**
 * まんまる銀河ゴルフの道具箱（ステージさがし・確かめ・バランス）
 * =============================================================
 * 本番と同じ物理・解析・銀河づくり（src/lib/games/galaxy-golf/*.ts）を、Node でそのまま動かす。
 *
 *   node scripts/galaxy-golf.mjs verify            … 全部のステージの答え・パー・決まりごとを確かめる（数字を変えたら必ず）
 *   node scripts/galaxy-golf.mjs human [人数(40)]   … 手がぶれるボットに遊ばせて、ステージごとの平均スコアを出す
 *   node scripts/galaxy-golf.mjs daily [日数(60)]   … きょうの銀河が、かならず作れるか・どれくらい計算するか
 *   node scripts/galaxy-golf.mjs search <章> <段> [個数(12)] [出力.html] [種のはじめ] … ステージの候補をさがして、絵の一覧を書き出す
 *        章は chapters.ts の id、段は recipes の番号（0〜2）
 *   node scripts/galaxy-golf.mjs sheet [出力.html]  … いまのステージ全部の絵の一覧（白い線が一筆書き）
 *
 * Node 22.18 以上（TypeScript の型をそのまま外して読み込める版）が必要。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loader = `
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const SRC = ${JSON.stringify(path.join(ROOT, "src"))};
export async function resolve(specifier, context, next) {
  let spec = specifier;
  if (spec.startsWith("@/")) spec = pathToFileURL(path.join(SRC, spec.slice(2))).href;
  const rel = spec.startsWith("./") || spec.startsWith("../");
  const file = spec.startsWith("file://");
  if ((rel || file) && !path.extname(spec) && context.parentURL) {
    const base = file ? fileURLToPath(spec) : path.resolve(path.dirname(fileURLToPath(context.parentURL)), spec);
    for (const ext of [".ts", ".tsx", "/index.ts"]) if (existsSync(base + ext)) return { ...(await next(pathToFileURL(base + ext).href, context)), format: "module-typescript" };
  }
  const found = await next(spec, context);
  return found.url.endsWith(".ts") ? { ...found, format: "module-typescript" } : found;
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`);

const load = (name) => import(pathToFileURL(path.join(ROOT, "src/lib/games/galaxy-golf", name)).href);
const C = await load("config.ts");
const M = await load("dmath.ts");
const P = await load("physics.ts");
const S = await load("solver.ts");
const G = await load("generator.ts");
const CH = await load("chapters.ts");

const [cmd = "verify", ...args] = isMainThread ? process.argv.slice(2) : workerData.argv;

/** ステージごとの仕事を、CPU の数だけ手分けする（結果はステージの順） */
async function eachStage(count, job) {
  if (!isMainThread) {
    parentPort.on("message", (i) => parentPort.postMessage({ i, out: job(i) }));
    return new Promise(() => {});
  }
  const results = [];
  let next = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(8, os.availableParallelism())) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { argv: [cmd, ...args] } });
    const give = () => {
      if (next < count) worker.postMessage(next++);
      else void worker.terminate().then(resolve);
    };
    worker.on("message", ({ i, out }) => {
      results[i] = out;
      give();
    });
    worker.on("error", reject);
    give();
  }));
  await Promise.all(lanes);
  return results;
}

/* ---------- 絵の一覧（SVG） ---------- */

const COLORS = { mikan: "#ff9d3c", suika: "#3f9b4b", daifuku: "#f6e9ea", temari: "#e2527a", dango: "#fff3c4", ume: "#c22b3e", mame: "#000", home: "#8fd16a" };

function drawCourse(course, ace, label) {
  const w = P.createWorld(course);
  const tr = P.fly(w, P.teeLie(course), ace, 0, true);
  P.setClock(w, 0);
  let s = `<svg width="240" height="400" viewBox="-20 -30 400 640" style="background:#171c3c;margin:3px"><rect width="360" height="560" fill="none" stroke="#fff3"/>`;
  for (const c of course.clouds) s += `<circle cx="${c.x}" cy="${c.y}" r="${c.r}" fill="#ffc6e0" opacity=".45"/>`;
  course.bodies.forEach((b, i) => {
    if (b.orbit) s += `<circle cx="${b.x}" cy="${b.y}" r="${b.orbit.r}" fill="none" stroke="#fff5" stroke-dasharray="4 5"/>`;
    s += `<circle cx="${w.x[i]}" cy="${w.y[i]}" r="${b.r}" fill="${COLORS[b.k]}" stroke="#fff" stroke-width="${b.k === "home" ? 4 : 1}"/>`;
  });
  for (const p of course.warps) for (const [x, y] of [[p.ax, p.ay], [p.bx, p.by]]) s += `<circle cx="${x}" cy="${y}" r="${C.WARP_R}" fill="none" stroke="#d9a066" stroke-width="7"/>`;
  let d = "";
  for (let i = 0; i < tr.n; i += 3) d += (i && Math.hypot(tr.xs[i] - tr.xs[i - 3], tr.ys[i] - tr.ys[i - 3]) < 40 ? "L" : "M") + tr.xs[i].toFixed(1) + " " + tr.ys[i].toFixed(1);
  s += `<path d="${d}" fill="none" stroke="#fff" stroke-width="3"/>`;
  for (const q of course.stars) s += `<text x="${q.x - 11}" y="${q.y + 9}" font-size="26" fill="#ffe66b">★</text>`;
  return `${s}<text x="4" y="596" font-size="21" fill="#fff">${label}</text></svg>`;
}

const page = (body) => `<!doctype html><meta charset="utf-8"><body style="margin:4px;background:#333">${body}`;

/* ---------- ステージさがし ---------- */

if (cmd === "search") {
  const chapter = CH.CHAPTERS.find((c) => c.id === args[0]);
  const recipe = chapter?.recipes[Number(args[1] ?? 0)];
  if (!recipe) throw new Error("章の id と段の番号をたしかめてください");
  const want = Number(args[2] ?? 12);
  const out = args[3] ?? "galaxy-golf-search.html";
  const from = Number(args[4] ?? 1);
  let html = "";
  for (let i = 0; i < want; i += 1) {
    const seed = M.hashSeed(`${args[0]}:${args[1]}:${from + i}`);
    const m = S.runNow(G.makeCourse(seed, recipe, { fine: true, maxTries: 3000 }));
    if (!m) continue;
    html += drawCourse(m.course, m.ace, `#${from + i} P${m.course.par} 開${(m.openness * 100).toFixed(1)} 直${m.directSure.toFixed(2)} 筆${m.aceSure.toFixed(2)}`);
    console.log(JSON.stringify({ id: `${args[0]}:${args[1]}:${from + i}`, ace: m.ace, sure: Number(m.aceSure.toFixed(3)), course: m.course }));
  }
  writeFileSync(out, page(html));
  process.exit(0);
}

const { STAGES } = await load("stages.ts");

if (cmd === "sheet") {
  writeFileSync(args[0] ?? "galaxy-golf-stages.html", page(STAGES.map((s, i) => drawCourse(s.course, s.ace, `${i + 1} ${s.name} P${s.course.par} 筆${s.aceSure}`)).join("")));
}

/* ---------- 確かめ ---------- */

function verifyStage(i) {
  const bad = [];
  const stage = STAGES[i];
  const { course } = stage;
  if (course.bodies.filter((b) => b.k === "home").length !== 1) bad.push("ゴールが1つでない");
  if (course.stars.length !== C.STAR_COUNT) bad.push(`金平糖が${C.STAR_COUNT}つでない`);
  const played = S.playShots(course, [stage.ace]);
  if (!played.ok || played.score !== 1) bad.push(`一筆書きがスコア1にならない（${JSON.stringify(played)}）`);
  const w = P.createWorld(course);
  const tee = P.teeLie(course);
  // 記録つきと記録なしで、同じ結末になるか
  for (let a = 0; a < 3600; a += 97) {
    for (let p = 0; p <= 200; p += 50) {
      const shot = { a, p };
      if (!P.canShoot(tee, shot)) continue;
      const f = P.fly(w, tee, shot);
      const t = P.fly(w, tee, shot, 0, true);
      if (f.end !== t.end || f.x !== t.x || f.y !== t.y || f.stars !== t.stars) bad.push(`記録つきの計算がちがう ${a}/${p}`);
      if (!Number.isFinite(f.x + f.y + f.time) || f.time > C.MAX_FLIGHT + 0.1) bad.push(`数がこわれた・終わらない ${a}/${p}`);
    }
  }
  // 着地できる全部の場所から、ゴールへ行けるか（行き止まりがないか）。月が動く銀河は、着いたときの時計で確かめる
  const first = S.runNow(S.scan(w, tee, 20, 8));
  for (const spot of S.landingSpots(first, 40)) {
    const adv = S.runNow(S.advise(w, spot.lie, 0));
    if (!adv || adv.cost >= 99) bad.push(`${C.BODIES[course.bodies[spot.lie.body].k].name}（${spot.lie.nx.toFixed(2)},${spot.lie.ny.toFixed(2)}）から先が見つからない`);
  }
  const grade = S.runNow(S.parOf(course, true));
  if (grade.par !== course.par) bad.push(`パーが ${course.par}、計算では ${grade.par}`);
  return bad;
}

/** 挑戦状の文字と、端末に保存する記録：書いて読むと元にもどる・こわれたものは捨てる */
async function verifyCodes() {
  const K = await load("code.ts");
  const R = await load("progress.ts");
  const bad = [];
  const rng = M.createRng(7);
  const shot = () => ({ a: Math.floor(rng() * C.ANGLE_STEPS), p: Math.floor(rng() * (C.POWER_STEPS + 1)) });
  const refs = [...STAGES.map((s) => ({ kind: "stage", id: s.id })), { kind: "daily", date: "2026-12-24" }, { kind: "number", no: 1 }, { kind: "number", no: K.MAX_GALAXY_NO }];
  for (const ref of refs) for (let n = 1; n <= K.MAX_CODE_SHOTS; n += 1) {
    const shots = Array.from({ length: n }, shot);
    const back = K.decodeChallenge(K.encodeChallenge(ref, shots));
    if (JSON.stringify(back) !== JSON.stringify({ ref, shots })) bad.push(`挑戦状が元にもどらない ${JSON.stringify(ref)} ${n}打`);
  }
  for (const text of ["", "s", "s.mikan-1", "s.mikan-1.", "s.mikan-1.abc", "s.mikan-1.zzzz", "s.MIKAN-1.0000", "d.20261399.0000", "d.20260230.0000", "n.0.0000", "n.1000000.0000", "x.1.0000", "n.1.0000.0", `n.1.${"0000".repeat(13)}`]) {
    if (K.decodeChallenge(text) !== null) bad.push(`こわれた挑戦状を読んでしまう：${text}`);
  }
  let save = R.emptySave();
  STAGES.forEach((s, i) => (save = R.recordStage(save, s.id, { score: 1 + (i % 5), shots: [s.ace] })));
  save = R.recordStage(save, STAGES[1].id, { score: 9, shots: [STAGES[1].ace] });
  if (save.best[STAGES[1].id].score !== 2) bad.push("わるいスコアで、ベストが上書きされる");
  save = R.recordNumber(R.recordDaily(save, "2026-12-24", { score: 2, shots: [shot(), shot()], par: 3 }), 42, { score: 3, shots: [shot()], par: 2 });
  save = { ...save, ball: "bidama", seen: ["howto"], strokes: 12 };
  if (JSON.stringify(R.parseSave(R.stringifySave(save))) !== JSON.stringify(save)) bad.push("記録が元にもどらない");
  for (const text of [null, "", "{", "[]", "null", '{"v":2}', '{"v":1,"best":[],"daily":7,"seen":{},"strokes":"9"}', '{"v":1,"best":{"mikan-1":{"s":0,"k":"0000"},"nai-1":{"s":1,"k":"0000"}},"ball":"tsuki"}']) {
    if (JSON.stringify(R.parseSave(text)) !== JSON.stringify(R.emptySave())) bad.push(`こわれた記録を読んでしまう：${text}`);
  }
  if (R.dailyStreak({ ...R.emptySave(), daily: { "2026-12-31": {}, "2027-01-01": {} } }, "2027-01-02") !== 2) bad.push("れんぞく日数が年をまたげない");
  if (R.BALLS.at(-1).need > R.MAX_HANAMARU) bad.push("最後のボールがとどかない");
  return bad;
}

if (cmd === "verify") {
  const results = await eachStage(STAGES.length, verifyStage);
  const bad = results.flatMap((list, i) => list.map((msg) => `${i + 1}「${STAGES[i].name}」 ${msg}`));
  bad.push(...(await verifyCodes()));
  // 端末で答えがちがう関数を、物理・解析・銀河づくりに使っていないか
  for (const file of ["dmath.ts", "physics.ts", "solver.ts", "generator.ts"]) {
    const code = readFileSync(path.join(ROOT, "src/lib/games/galaxy-golf", file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
    for (const m of code.matchAll(/Math\.(?!sqrt|abs|floor|ceil|round|trunc|max|min|imul|sign|PI\b)\w+/g)) bad.push(`${file} で ${m[0]} を使っている`);
  }
  // 三角関数が本物と合っているか
  let worst = 0;
  for (let i = -40000; i < 40000; i += 1) {
    const a = i * 0.00071;
    worst = Math.max(worst, Math.abs(M.dsin(a) - Math.sin(a)), Math.abs(M.dcos(a) - Math.cos(a)), Math.abs(M.datan2(M.dsin(a), M.dcos(a)) - Math.atan2(Math.sin(a), Math.cos(a))) % (M.TAU - 1e-6));
  }
  if (worst > 1e-9) bad.push(`三角関数の誤差が大きい: ${worst}`);
  if (STAGES.length !== CH.CHAPTERS.length * CH.STAGES_PER_CHAPTER) bad.push(`ステージの数が ${STAGES.length}`);
  if (new Set(STAGES.map((s) => s.id)).size !== STAGES.length) bad.push("id がかさなっている");
  STAGES.forEach((s, i) => {
    if (s.chapter !== CH.CHAPTERS[Math.floor(i / CH.STAGES_PER_CHAPTER)]?.id) bad.push(`${i + 1}「${s.name}」 章の順番がちがう`);
  });
  for (const msg of bad) console.log(`✗ ${msg}`);
  console.log(bad.length ? `${bad.length}件の問題があります` : `✓ ${STAGES.length}ステージぜんぶ、一筆書き（スコア1）の答えあり・行き止まりなし・計算の一致を確認`);
  process.exit(bad.length ? 1 : 0);
}

/* ---------- 人に近いボット ---------- */

/** いちど打つたびに、ねらいのずれ（思いちがい）が小さくなる人。角度は 0.1度、強さは 200 段階 */
const PEOPLE = {
  はじめて: { a: 60, p: 22, learn: 0.75, floor: 0.3 },
  ふつう: { a: 32, p: 12, learn: 0.7, floor: 0.25 },
  じょうず: { a: 14, p: 6, learn: 0.6, floor: 0.2 },
};

const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** おすすめの道を、ずれながら打っていく。同じ場所から打ちなおすほど、ずれが小さくなる */
function playHuman(stage, who, rng, cache) {
  const w = P.createWorld(stage.course);
  let lie = P.teeLie(stage.course);
  let got = 0;
  let same = 0;
  for (let strokes = 1; strokes <= 20; strokes += 1) {
    const key = `${lie.body}:${lie.nx.toFixed(1)}:${lie.ny.toFixed(1)}:${got}:${w.movers.length ? lie.t.toFixed(1) : 0}`;
    if (!cache.has(key)) cache.set(key, S.runNow(S.advise(w, lie, got, lie.t === 0 ? [stage.ace] : [])));
    const adv = cache.get(key);
    if (!adv) return { score: 20, strokes: 20 };
    const k = Math.max(who.floor, who.learn ** same);
    const shot = { a: S.wrapAngle(Math.round(adv.shots[0].a + gauss(rng) * who.a * k)), p: Math.max(0, Math.min(200, Math.round(adv.shots[0].p + gauss(rng) * who.p * k))) };
    if (!P.canShoot(lie, shot)) continue;
    const f = P.fly(w, lie, shot, got);
    if (f.end === "goal") return { score: strokes + S.missing(got | f.stars), strokes };
    if (f.end === "rest") {
      got |= f.stars;
      if (f.lie.body === lie.body && f.lie.nx * lie.nx + f.lie.ny * lie.ny > 0.97) same += 1;
      else same = 0;
      lie = f.lie;
    } else same += 1;
  }
  return { score: 20, strokes: 20 };
}

if (cmd === "human") {
  const n = Number(args[0] ?? 40);
  const rows = await eachStage(STAGES.length, (i) => {
    const stage = STAGES[i];
    const cache = new Map();
    return Object.entries(PEOPLE).map(([label, who]) => {
      const rng = M.createRng(i * 1000 + 7);
      const runs = Array.from({ length: n }, () => playHuman(stage, who, rng, cache));
      const rate = (ok) => Math.round((runs.filter(ok).length / n) * 100);
      return { label, avg: runs.reduce((s, r) => s + r.score, 0) / n, one: rate((r) => r.score === 1), par: rate((r) => r.score <= stage.course.par) };
    });
  });
  console.log(`スコア（打った数＋とりのこし）の平均・${n}人ずつ　＊は1（一筆書き）を出した人のわりあい`);
  rows.forEach((cols, i) => console.log(`${String(i + 1).padStart(2)} ${STAGES[i].name.padEnd(12, "　")} P${STAGES[i].course.par} 筆${STAGES[i].aceSure.toFixed(2)} | ${cols.map((c) => `${c.label} ${c.avg.toFixed(2)} ＊${c.one}% パー以内${c.par}%`).join(" | ")}`));
  console.log("平均", Object.keys(PEOPLE).map((label, k) => `${label} ${(rows.reduce((s, r) => s + r[k].avg, 0) / rows.length).toFixed(2)}`).join(" / "));
}

/* ---------- きょうの銀河 ---------- */

if (cmd === "daily") {
  const days = Number(args[0] ?? 60);
  const start = Date.UTC(2026, 11, 20);
  const pars = {};
  let most = 0;
  let sum = 0;
  let fails = 0;
  for (let d = 0; d < days; d += 1) {
    const date = new Date(start + d * 86400000).toISOString().slice(0, 10);
    const work = G.makeCourse(G.dailySeed(date), G.dailyRecipe(date).recipe);
    let shots = 0;
    let step = work.next();
    while (!step.done) {
      shots += step.value;
      step = work.next();
    }
    if (!step.value) {
      fails += 1;
      console.log(`✗ ${date} は作れなかった`);
      continue;
    }
    const m = step.value;
    const check = S.playShots(m.course, [m.ace]);
    if (!check.ok || check.score !== 1) {
      fails += 1;
      console.log(`✗ ${date} の一筆書きが合わない`);
    }
    pars[m.course.par] = (pars[m.course.par] ?? 0) + 1;
    most = Math.max(most, shots);
    sum += shots;
  }
  console.log(`${days}日ぶん：失敗 ${fails}・パー ${JSON.stringify(pars)}・計算した打ち方 平均 ${Math.round(sum / days).toLocaleString()} 最大 ${most.toLocaleString()}`);
  process.exit(fails ? 1 : 0);
}
