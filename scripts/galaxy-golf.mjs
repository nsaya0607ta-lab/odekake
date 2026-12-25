#!/usr/bin/env node
/**
 * まんまる銀河ゴルフの道具箱（ステージさがし・確かめ・バランス）
 * =============================================================
 * 本番と同じ物理・解析・銀河づくり（src/lib/games/galaxy-golf/*.ts）を、Node でそのまま動かす。
 *
 *   node scripts/galaxy-golf.mjs verify [難易度]          … 全部のステージの答え・パー・決まりごとを確かめる（数字を変えたら必ず）
 *   node scripts/galaxy-golf.mjs human [人数(40)] [難易度] … 手がぶれるボットに遊ばせて、ステージごとの平均の手数と点数を出す
 *   node scripts/galaxy-golf.mjs daily [日数(60)] [難易度] … きょうの銀河が、かならず作れるか・どれくらい計算するか
 *   node scripts/galaxy-golf.mjs search <章> <段> [個数(12)] [出力.html] [種のはじめ] … ステージの候補をさがして、絵の一覧を書き出す
 *        章は chapters.ts の id（むずかしいは h-mikan のように h- をつける）、段は recipes の番号
 *   node scripts/galaxy-golf.mjs sheet [出力.html] [難易度] … いまのステージ全部の絵の一覧（白い線が一筆書き）
 *   難易度は normal か hard。書かなければ、両方。verify・human は、章だけ（mikan・hume のように）でもよい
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
const PT = await load("points.ts");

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

const F = C.FIELD;
const COLORS = { mikan: "#ff9d3c", suika: "#3f9b4b", daifuku: "#f6e9ea", temari: "#e2527a", dango: "#fff3c4", ume: "#c22b3e", mame: "#000", home: "#8fd16a" };

function drawCourse(course, ace, label) {
  const w = P.createWorld(course);
  const tr = P.fly(w, P.teeLie(course), ace, 0, true);
  P.setClock(w, 0);
  let s = `<svg width="240" height="${Math.round((240 * (F.h + 80)) / (F.w + 40))}" viewBox="-20 -30 ${F.w + 40} ${F.h + 80}" style="background:#171c3c;margin:3px"><rect width="${F.w}" height="${F.h}" fill="none" stroke="#fff3"/>`;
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
  return `${s}<text x="0" y="${F.h + 34}" font-size="23" fill="#fff">${label}</text></svg>`;
}

const page = (body) => `<!doctype html><meta charset="utf-8"><body style="margin:4px;background:#333">${body}`;

/* ---------- 遊びの選びがい ---------- */

/** 長く飛んでから着く道とみなす秒数と、その道の見込みの下限 */
const LONG = 7;
const MIN_LONG = 0.2;
/** 星を使わずにまっすぐ入る見込みの上限 */
const MAX_STRAIGHT = 0.85;
/** 星を使わずにまっすぐ入る見込み（低いほど、星を使う道をさがすことになる）と、長く飛んで着く道の見込み */
function choicesOf(course) {
  const w = P.createWorld(course, true);
  const tee = P.teeLie(course);
  const first = S.runNow(S.scan(w, tee, 10, 5));
  const sure = (ok, tries) => Number((S.runNow(S.surest(w, tee, first, ok, tries))?.sure ?? 0).toFixed(3));
  return { straight: sure(G.isStraight, 20), long: sure((f) => f.end === "goal" && f.time >= LONG, 30) };
}

/** 2打で花丸3つに届く道の、見込みの下限（1打めの着地と、2打めのそれぞれ） */
const MIN_SLOW = 0.3;
/** 手がぶれても3割は着地できるところから、花丸3つに届くゴールの見込み。いちばんいい道で */
function slowThree(w, tee, first, par) {
  let best = 0;
  for (const spot of S.landingSpots(first, 40)) {
    const near = (f) => f.end === "rest" && f.lie.body === spot.lie.body && f.lie.nx * spot.lie.nx + f.lie.ny * spot.lie.ny > 0.88;
    if (S.sureness(w, tee, spot.shot, near) < MIN_SLOW) continue;
    const { lie, stars } = P.fly(w, tee, spot.shot);
    const ok = (f) => f.end === "goal" && PT.pointsOf({ score: 2 + S.missing(stars | f.stars), air: PT.airOf(f.time) }, 1) >= PT.targetOf(par, 1, 3);
    best = Math.max(best, S.runNow(S.surest(w, lie, S.runNow(S.scan(w, lie, 20, 10, stars)), ok, 12, stars))?.sure ?? 0);
    if (best >= 0.4) break;
  }
  return Number(best.toFixed(2));
}

/* ---------- ステージさがし ---------- */

if (cmd === "search") {
  const hard = args[0]?.startsWith("h-");
  const chapter = CH.CHAPTERS.find((c) => c.id === (hard ? args[0].slice(2) : args[0]));
  const recipe = (hard ? chapter?.hard : chapter)?.recipes[Number(args[1] ?? 0)];
  if (!recipe) throw new Error("章の id と段の番号をたしかめてください");
  const want = Number(args[2] ?? 12);
  const out = args[3] ?? "galaxy-golf-search.html";
  const from = Number(args[4] ?? 1);
  let html = "";
  for (let i = 0; i < want; i += 1) {
    const seed = M.hashSeed(`${args[0]}:${args[1]}:${from + i}`);
    const m = S.runNow(G.makeCourse(seed, recipe, { fine: true, maxTries: 3000 }));
    if (!m) continue;
    const ways = choicesOf(m.course);
    html += drawCourse(m.course, m.ace, `#${from + i} P${m.course.par} 直${ways.straight.toFixed(2)} 長${ways.long.toFixed(2)} 筆${m.aceSure.toFixed(2)} ${m.aceFlight.time.toFixed(1)}秒`);
    console.log(JSON.stringify({ id: `${args[0]}:${args[1]}:${from + i}`, ace: m.ace, sure: Number(m.aceSure.toFixed(3)), rate: PT.rateOf(hard ? "hard" : "normal", { ...m, aceSure: Number(m.aceSure.toFixed(3)) }), ...ways, time: Number(m.aceFlight.time.toFixed(1)), bend: Number(m.aceFlight.bend.toFixed(1)), course: m.course }));
  }
  writeFileSync(out, page(html));
  process.exit(0);
}

const T = await load("stages.ts");
const R = await load("progress.ts");
const only = args.find((a) => a === "normal" || a === "hard");
const LEVELS = only ? [only] : ["normal", "hard"];
/** verify hume・human 12 mikan のように、id のはじめを書くと、その章だけ */
const part = args.find((a) => /^h?(?:mikan|daifuku|temari|ume|tsukimi|chikuwa)/.test(a));
const EVERY = [...T.stagesOf("normal"), ...T.stagesOf("hard")];
const STAGES = LEVELS.flatMap((level) => T.stagesOf(level)).filter((s) => !part || s.id.startsWith(part));
const label = (i) => `${T.levelOf(STAGES[i].id) === "hard" ? "むずかしい" : ""}${CH.CHAPTERS.find((c) => c.id === STAGES[i].chapter)?.name ?? "？"}${STAGES[i].id.slice(-1)}「${STAGES[i].name}」`;

if (cmd === "sheet") {
  writeFileSync(args.find((a) => a.endsWith(".html")) ?? "galaxy-golf-stages.html", page(STAGES.map((s, i) => drawCourse(s.course, s.ace, `${i + 1} ${s.name} P${s.course.par} 筆${s.aceSure}`)).join("")));
}

/* ---------- 確かめ ---------- */

function verifyStage(i) {
  const bad = [];
  const stage = STAGES[i];
  const { course } = stage;
  if (course.bodies.filter((b) => b.k === "home").length !== 1) bad.push("ゴールが1つでない");
  if (course.stars.length !== C.STAR_COUNT) bad.push(`金平糖が${C.STAR_COUNT}つでない`);
  const played = S.playShots(course, [stage.ace]);
  if (!played.ok || played.score !== 1) bad.push(`一筆書きが手数1にならない（${JSON.stringify(played)}）`);
  const w = P.createWorld(course);
  const graded = P.createWorld(course, true);
  const tee = P.teeLie(course);
  if (JSON.stringify(P.fly(w, tee, stage.ace)) !== JSON.stringify(P.fly(graded, tee, stage.ace))) bad.push("一筆書きが、難しさの計算のときと、遊ぶときでちがう");
  // 記録つきと記録なしで、同じ結末になるか。何秒飛んでも、いつか自然に終わるか（打ち切りにならないか）
  for (let a = 0; a < 3600; a += 97) {
    for (let p = 0; p <= 200; p += 50) {
      const shot = { a, p };
      if (!P.canShoot(tee, shot)) continue;
      const f = P.fly(w, tee, shot);
      const t = P.fly(w, tee, shot, 0, true);
      if (f.end !== t.end || f.x !== t.x || f.y !== t.y || f.stars !== t.stars) bad.push(`記録つきの計算がちがう ${a}/${p}`);
      if (!Number.isFinite(f.x + f.y + f.time) || f.time >= C.MAX_FLIGHT) bad.push(`数がこわれた・終わらない ${a}/${p}`);
      if (t.n !== Math.round(f.time / C.DT) + 1 || t.xs.length !== t.n || t.ys[t.n - 1] !== Math.fround(t.y)) bad.push(`長い飛行の記録が、とちゅうで切れている ${a}/${p}`);
      const g = P.fly(graded, tee, shot);
      if (f.time <= C.GRADE_TIRED_AT ? JSON.stringify(f) !== JSON.stringify(g) : g.time > C.GRADE_MAX_FLIGHT + 0.1) bad.push(`難しさの計算のときの飛びかたがおかしい ${a}/${p}`);
    }
  }
  // 着地できる全部の場所から、ゴールへ行けるか（行き止まりがないか）。月が動く銀河は、着いたときの時計で確かめる
  const first = S.runNow(S.scan(w, tee, 20, 8));
  for (const spot of S.landingSpots(first, 40)) {
    const adv = S.runNow(S.advise(w, spot.lie, 0));
    if (!adv || adv.cost >= 99) bad.push(`${C.BODIES[course.bodies[spot.lie.body].k].name}（${spot.lie.nx.toFixed(2)},${spot.lie.ny.toFixed(2)}）から先が見つからない`);
  }
  // 花丸3つに、1打で入れなくても届くか（着地してから、もう1打。手が少しぶれても届く見込みが、いちばんいい道で）
  const slow = slowThree(w, tee, first, course.par);
  if (slow < MIN_SLOW) bad.push(`2打で花丸3つに届く道が、ほとんどない（${slow}）`);
  // 遊びの選びがい：まっすぐ打つだけでは決まりにくく、長く飛んで着く道もある（はじめの2つは、練習なのでまっすぐでもよい）
  const ways = choicesOf(course);
  if (!["mikan-1", "mikan-2"].includes(stage.id) && ways.straight > MAX_STRAIGHT) bad.push(`星を使わずに、まっすぐ入ってしまう（${ways.straight}）`);
  if (ways.long < MIN_LONG) bad.push(`${LONG}秒より長く飛んで着く道が、ほとんどない（${ways.long}）`);
  if (course.bodies.length > 12) bad.push("星が多すぎて、画面に描ききれない");
  for (const b of course.bodies) if (b.k !== "suika" && (b.x < b.r || b.x > F.w - b.r || b.y < b.r || b.y > F.h - b.r)) bad.push(`${C.BODIES[b.k].name}が、画面からはみ出している`);
  const grade = S.runNow(S.parOf(course, true));
  if (grade.par !== course.par) bad.push(`パーが ${course.par}、計算では ${grade.par}`);
  const rate = PT.rateOf(T.levelOf(stage.id), { aceSure: stage.aceSure, sure2: grade.sure2, sure3: grade.sure3 });
  if (rate !== stage.rate) bad.push(`難しさ（rate）が ${stage.rate}、計算では ${rate}`);
  return bad;
}

/** 挑戦状の文字と、端末に保存する記録：書いて読むと元にもどる・こわれたものは捨てる */
async function verifyCodes() {
  const K = await load("code.ts");
  const bad = [];
  const rng = M.createRng(7);
  const shot = () => ({ a: Math.floor(rng() * C.ANGLE_STEPS), p: Math.floor(rng() * (C.POWER_STEPS + 1)) });
  const all = [...T.stagesOf("normal"), ...T.stagesOf("hard")];
  const refs = [...all.map((s) => ({ kind: "stage", id: s.id })), { kind: "daily", date: "2026-12-24" }, { kind: "number", no: 1 }, { kind: "number", no: K.MAX_GALAXY_NO }, { kind: "daily", date: "2026-12-24", hard: true }, { kind: "number", no: 77, hard: true }];
  for (const ref of refs) for (let n = 1; n <= K.MAX_CODE_SHOTS; n += 1) {
    const shots = Array.from({ length: n }, shot);
    const back = K.decodeChallenge(K.encodeChallenge(ref, shots));
    if (JSON.stringify(back) !== JSON.stringify({ ref, shots })) bad.push(`挑戦状が元にもどらない ${JSON.stringify(ref)} ${n}打`);
  }
  for (const text of ["", "2", "s2", "s2.mikan-1", "s2.mikan-1.", "s2.mikan-1.abc", "s2.mikan-1.zzzz", "s2.MIKAN-1.0000", "d2.20261399.0000", "d2.20260230.0000", "n2.0.0000", "n2.1000000.0000", "x2.1.0000", "n2.1.0000.0", "sh2.mikan-1.0000", "h2.1.0000", "nh2.0.0000", `n2.1.${"0000".repeat(13)}`]) {
    if (K.decodeChallenge(text) !== null) bad.push(`こわれた挑戦状を読んでしまう：${text}`);
  }
  // ひろくなる前の挑戦状は、読まない（別の銀河の打ち方なので）。でも「前のもの」とはわかる
  for (const text of ["s.mikan-1.0000", "s.hmikan-1.00000000", "d.20261224.0000", "dh.20261224.0000", "n.7.0000", "nh.7.0000"]) {
    if (K.decodeChallenge(text) !== null || !K.isOldChallenge(text)) bad.push(`前の挑戦状のあつかいがおかしい：${text}`);
  }
  if (K.isOldChallenge("s2.mikan-1.0000") || K.isOldChallenge("s.mikan-1.abc")) bad.push("前の挑戦状ではないものを、前のものだと思ってしまう");
  let save = R.emptySave();
  all.forEach((s, i) => (save = R.recordStage(save, s.id, { score: 1 + (i % 5), air: (7 * i) % 200, shots: [s.ace] })));
  save = R.recordStage(save, all[1].id, { score: 9, air: 20, shots: [all[1].ace] });
  if (save.best[all[1].id].score !== 2) bad.push("わるい記録で、ベストが上書きされる");
  save = R.recordStage(save, all[1].id, { score: 3, air: 70, shots: [all[1].ace] });
  if (save.best[all[1].id].air !== 70) bad.push("点の高い記録で、ベストが上書きされない");
  // 何秒飛んでも、点も記録もその分ふえる。長く飛んだ記録が一筆書きの点をこえても、花丸も旗も消えない
  save = R.recordStage(save, all[0].id, { score: 2, air: 1234, shots: [shot(), shot()] });
  if (save.best[all[0].id].air !== 1234 || R.flowersOf(save, all[0]) !== 3 || R.flagOf(save.best[all[0].id]) !== 2 || R.nextStageId(save, "normal") === all[0].id) bad.push("長く飛んだ記録で、一筆書きの花丸か旗が消える");
  // 旗：1打で着けば1、一筆書きなら2。点で負けた回の旗もつき、低いほうへはもどらない。ヒントを見ても、1打は1打
  const flags = (...recs) => R.flagOf(recs.reduce((s, r) => R.recordStage(s, "mikan-1", r), R.emptySave()).best["mikan-1"]);
  const [ace, one, slow] = [{ score: 1, air: 20, shots: [shot()] }, { score: 4, air: 20, shots: [shot()] }, { score: 3, air: 900, shots: [shot(), shot()] }];
  if (flags(slow) !== 0 || flags(one) !== 1 || flags(ace) !== 2 || flags(slow, one) !== 1 || flags(one, slow) !== 1 || flags(slow, ace) !== 2 || flags(ace, slow, one) !== 2 || flags(one, slow, ace) !== 2) bad.push("1打ゴールの旗がおかしい");
  if (R.flagOf(R.parseSave('{"v":2,"best":{"mikan-1":{"s":3,"k":"00000000","f":900,"a":1}}}').best["mikan-1"]) !== 2) bad.push("旗ができる前の、一筆書きのしるしが読めない");
  // 花丸は点だけで決まる。一筆書きなら、かならず3つ。1打で入れても、まっすぐ短く飛んだだけでは3つにならない
  for (let par = 2; par <= 4; par += 1) {
    if (R.hanamaruOf({ score: 1, air: 0 }, par) !== 3 || R.hanamaruOf({ score: par, air: 45 }, par) !== 3 || R.hanamaruOf({ score: par, air: 43 }, par) !== 2 || R.hanamaruOf({ score: par, air: 13 }, par) !== 1 || R.hanamaruOf({ score: 4, air: 30 }, par) === 3) bad.push(`花丸の数がおかしい（パー${par}）`);
  }
  for (const level of ["normal", "hard"]) save = R.recordNumber(R.recordDaily(save, "2026-12-24", { score: 2, air: 34, shots: [shot(), shot()], par: 3, rate: 2.4 }, level), 42, { score: 3, air: 0, shots: [shot()], par: 2, rate: 1.7 }, level);
  save = { ...save, kept: { "mikan-1": 3, "hume-2": 1 }, days: ["2026-12-22", "2026-12-23"], ball: "bidama", level: "hard", seen: ["howto"], strokes: 12 };
  if (JSON.stringify(R.parseSave(R.stringifySave(save))) !== JSON.stringify(save)) bad.push("記録が元にもどらない");
  for (const text of [null, "", "{", "[]", "null", '{"v":3}', '{"v":2,"best":[],"kept":7,"days":{},"daily":7,"seen":{},"strokes":"9"}', '{"v":2,"best":{"mikan-1":{"s":0,"k":"0000"},"nai-1":{"s":1,"k":"0000"}},"kept":{"mikan-1":9,"nai-1":3},"days":[1,"きのう"],"ball":"tsuki"}']) {
    if (JSON.stringify(R.parseSave(text)) !== JSON.stringify(R.emptySave()) || JSON.stringify(R.parseSave(null, text)) !== JSON.stringify(R.emptySave())) bad.push(`こわれた記録を読んでしまう：${text}`);
  }
  // ひろくなる前の記録（v1）：花丸・ボール・ひらいた銀河・れんぞく日数はそのまま。点と番号は引きつがない
  const before = JSON.stringify({ v: 1, best: { "mikan-1": { s: 1, k: "0000" }, "mikan-2": { s: 2, k: "0000", f: 0 }, "mikan-3": { s: 2, k: "0000" }, "daifuku-2": { s: 3, k: "", f: 15 }, "hume-5": { s: 9, k: "0000", f: 200 }, "nai-1": { s: 1, k: "" } }, daily: { "2026-12-23": { s: 2, k: "0000", p: 3 } }, hardDaily: { "2026-12-24": { s: 2, k: "0000", p: 3, r: 4, f: 9 } }, numbers: { 7: { s: 3, k: "0000", p: 2 } }, ball: "bidama", seen: ["howto"], strokes: 5, level: "hard" });
  const moved = R.parseSave(null, before);
  if (JSON.stringify(moved.kept) !== '{"mikan-1":3,"mikan-2":1,"mikan-3":2,"daifuku-2":1,"hume-5":1}') bad.push(`前の花丸の引きつぎがおかしい ${JSON.stringify(moved.kept)}`);
  if (Object.keys(moved.best).length || Object.keys(moved.numbers).length || moved.strokes !== 5 || moved.level !== "hard" || moved.ball !== "bidama" || moved.seen[0] !== "howto") bad.push("前の記録の引きつぎがおかしい");
  if (R.hanamaruTotal(moved, "normal") !== 7 || !R.isChapterOpen(moved, 1, "normal") || R.nextStageId(moved, "normal") !== "mikan-1" || R.pointsTotal(moved, "normal") !== 0) bad.push("前の花丸が、花丸の数・ひらく銀河に入っていない");
  if (R.dailyStreak(moved, "2026-12-25") !== 2) bad.push("れんぞく日数が、ひろくなる前から続かない");
  if (JSON.stringify(R.parseSave(R.stringifySave(moved), before)) !== JSON.stringify(moved)) bad.push("引きついだ記録が元にもどらない");
  const again = R.recordStage(moved, "mikan-1", { score: 4, air: 0, shots: [shot()] });
  if (R.flowersOf(again, all[0]) !== 3 || again.best["mikan-1"].score !== 4) bad.push("新しい銀河で遊ぶと、前の花丸がへる");
  if (Object.keys(R.parseSave(R.stringifySave(R.emptySave()), before).kept).length) bad.push("新しい記録があるのに、前の記録を読んでしまう");
  if (R.dailyStreak({ ...R.emptySave(), daily: { "2026-12-31": {} }, hardDaily: { "2027-01-01": {} } }, "2027-01-02") !== 2) bad.push("れんぞく日数が年をまたげない");
  // 点数：手数が少ないほど高い（最低点になるまで）。内わけをたすと、ちょうどその点になる
  if (PT.KONPEITO_POINTS !== PT.STROKE_COST) bad.push("金平糖1つと1打の点がちがう（点の順番と、手数の順番がずれる）");
  for (const s of all) for (let n = 1; n < 40; n += 1) {
    const [a, b] = [PT.pointsOf({ score: n, air: 0 }, s.rate), PT.pointsOf({ score: n + 1, air: 0 }, s.rate)];
    if (!Number.isInteger(a) || a % 10 !== 0 || (b >= a && a > Math.round(PT.LEAST_POINTS * s.rate)) || b > a || b < PT.LEAST_POINTS) bad.push(`${s.id} の点数がおかしい（手数${n}：${a}点、手数${n + 1}：${b}点）`);
  }
  for (let strokes = 1; strokes < 30; strokes += 1) for (let got = 0; got <= C.STAR_COUNT; got += 1) {
    const ace = strokes === 1 && got === C.STAR_COUNT ? PT.ACE_BONUS : 0;
    const sum = Math.max(PT.LEAST_POINTS, PT.GOAL_POINTS + got * PT.KONPEITO_POINTS + ace - (strokes - 1) * PT.STROKE_COST);
    if (sum !== PT.pointsOf({ score: strokes + C.STAR_COUNT - got, air: 0 }, 1)) bad.push(`点の内わけが合わない（${strokes}打・金平糖${got}）`);
  }
  // 飛行：0.2秒ごとに10点。何秒でもふえる
  for (let air = 0; air <= C.MAX_FLIGHT * 10; air += air < 250 ? 1 : 37) {
    const now = PT.airPoints(air);
    if (now !== Math.floor(air / 2) * 10 || PT.airPoints(air + 2) !== now + 10) bad.push(`飛行の点がおかしい（${air / 10}秒：${now}点）`);
    for (const s of all) if (PT.pointsOf({ score: 3, air }, s.rate) !== Math.round(PT.pointsOf({ score: 3, air: 0 }, s.rate) + now * s.rate)) bad.push(`${s.id} の飛行の点が、内わけと合わない（${air / 10}秒）`);
  }
  for (const s of all) if (PT.pointsOf({ score: 4, air: 20 }, 1) >= PT.targetOf(Math.min(3, s.course.par), 1, 2)) bad.push(`${s.id} の花丸2つが、まっすぐ2秒で届いてしまう`);
  for (const air of [0, 100, 1000, 6000]) if (PT.pointsOf({ score: 2, air }, 1) >= PT.pointsOf({ score: 1, air }, 1)) bad.push("同じ時間飛んだのに、一筆書きのほうが低い");
  const top = (level) => T.stagesOf(level).map((s) => s.rate);
  if (Math.min(...top("hard")) <= Math.max(...top("normal"))) bad.push("むずかしいの難しさが、ふつうより小さいステージがある");
  for (const b of R.BALLS) if (b.need > R.MAX_HANAMARU) bad.push(`ボール「${b.name}」がとどかない`);
  return bad;
}

if (cmd === "verify") {
  const results = await eachStage(STAGES.length, verifyStage);
  const bad = results.flatMap((list, i) => list.map((msg) => `${label(i)} ${msg}`));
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
  const all = [...T.stagesOf("normal"), ...T.stagesOf("hard")];
  const each = CH.CHAPTERS.length * CH.STAGES_PER_CHAPTER;
  if (all.length !== each * 2) bad.push(`ステージの数が ${all.length}`);
  if (new Set(all.map((s) => s.id)).size !== all.length) bad.push("id がかさなっている");
  if (new Set(all.map((s) => s.name)).size !== all.length) bad.push("名前がかさなっている");
  all.forEach((s, i) => {
    const chapter = CH.CHAPTERS[Math.floor((i % each) / CH.STAGES_PER_CHAPTER)]?.id;
    if (s.chapter !== chapter || s.id !== `${i >= each ? "h" : ""}${chapter}-${(i % CH.STAGES_PER_CHAPTER) + 1}`) bad.push(`${s.id}「${s.name}」 順番か id がちがう`);
    if (i >= each && s.course.par < 3) bad.push(`${s.id}「${s.name}」 むずかしいのに、パーが ${s.course.par}`);
  });
  for (const msg of bad) console.log(`✗ ${msg}`);
  console.log(bad.length ? `${bad.length}件の問題があります` : `✓ ${STAGES.length}ステージぜんぶ、一筆書きの答えあり・点数の決まりどおり・行き止まりなし・計算の一致を確認`);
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
    if (!adv) return { score: 20, air: 0, strokes: 20 };
    const k = Math.max(who.floor, who.learn ** same);
    const shot = { a: S.wrapAngle(Math.round(adv.shots[0].a + gauss(rng) * who.a * k)), p: Math.max(0, Math.min(200, Math.round(adv.shots[0].p + gauss(rng) * who.p * k))) };
    if (!P.canShoot(lie, shot)) continue;
    const f = P.fly(w, lie, shot, got);
    if (f.end === "goal") return { score: strokes + S.missing(got | f.stars), air: PT.airOf(f.time), strokes };
    if (f.end === "rest") {
      got |= f.stars;
      if (f.lie.body === lie.body && f.lie.nx * lie.nx + f.lie.ny * lie.ny > 0.97) same += 1;
      else same = 0;
      lie = f.lie;
    } else same += 1;
  }
  return { score: 20, air: 0, strokes: 20 };
}

if (cmd === "human") {
  const n = Number(args[0] ?? 40);
  const rows = await eachStage(STAGES.length, (i) => {
    const stage = STAGES[i];
    const cache = new Map();
    return Object.entries(PEOPLE).map(([label, who]) => {
      // 種は、しぼりこみに関係なくステージごとに決める（片方だけ回しても、同じ数字になる）
      const rng = M.createRng(EVERY.indexOf(stage) * 1000 + 7);
      const runs = Array.from({ length: n }, () => playHuman(stage, who, rng, cache));
      const rate = (ok) => Math.round((runs.filter(ok).length / n) * 100);
      return { label, avg: runs.reduce((s, r) => s + r.score, 0) / n, pts: runs.reduce((s, r) => s + PT.pointsOf(r, stage.rate), 0) / n, air: runs.reduce((s, r) => s + r.air, 0) / n / 10, one: rate((r) => r.score === 1), flag: rate((r) => r.strokes === 1), two: rate((r) => R.hanamaruOf(r, stage.course.par) >= 2), three: rate((r) => R.hanamaruOf(r, stage.course.par) === 3), slow: rate((r) => r.strokes > 1 && R.hanamaruOf(r, stage.course.par) === 3) };
    });
  });
  console.log(`手数（打った数＋とりのこし）と点数の平均・${n}人ずつ　花丸は「2つ以上・3つ（かっこの中は、2打以上かけて3つ）」、旗は「1打ゴール（かっこの中は一筆書き）」のわりあい`);
  rows.forEach((cols, i) => console.log(`${label(i).padEnd(20, "　")} P${STAGES[i].course.par} 筆${STAGES[i].aceSure.toFixed(2)} ×${STAGES[i].rate.toFixed(1)} | ${cols.map((c) => `${c.label} ${c.avg.toFixed(2)} ${Math.round(c.pts)}点 飛行${c.air.toFixed(1)}秒 花丸${c.two}・${c.three}（${c.slow}）% 旗${c.flag}（${c.one}）%`).join(" | ")}`));
  for (const level of LEVELS) {
    const mine = rows.filter((_, i) => T.levelOf(STAGES[i].id) === level);
    if (!mine.length) continue;
    console.log(level === "hard" ? "むずかしい" : "ふつう", "の平均：", Object.keys(PEOPLE).map((who, k) => `${who} ${(mine.reduce((s, r) => s + r[k].avg, 0) / mine.length).toFixed(2)}（${Math.round(mine.reduce((s, r) => s + r[k].pts, 0) / mine.length)}点）`).join(" / "));
    const mean = (k, key) => Math.round(mine.reduce((s, r) => s + r[k][key], 0) / mine.length);
    console.log("  花丸2つ以上・3つ（うち2打以上）・1打ゴールの旗（うち一筆書き）：", Object.keys(PEOPLE).map((who, k) => `${who} ${mean(k, "two")}・${mean(k, "three")}（${mean(k, "slow")}）・${mean(k, "flag")}（${mean(k, "one")}）%`).join(" / "));
  }
}

/* ---------- きょうの銀河 ---------- */

if (cmd === "daily") {
  const days = Number(args[0] ?? 60);
  const start = Date.UTC(2026, 11, 20);
  const makeDay = (job) => {
    const level = LEVELS[Math.floor(job / days)];
    const date = new Date(start + (job % days) * 86400000).toISOString().slice(0, 10);
    const work = G.makeCourse(G.dailySeed(date, level), G.dailyRecipe(date, level).recipe);
    let shots = 0;
    let step = work.next();
    while (!step.done) {
      shots += step.value;
      step = work.next();
    }
    const m = step.value;
    if (!m) return { shots, bad: `${date} は作れなかった` };
    const check = S.playShots(m.course, [m.ace]);
    return { shots, par: m.course.par, rate: PT.rateOf(level, m), bad: check.ok && check.score === 1 ? "" : `${date} の一筆書きが合わない` };
  };
  const rows = await eachStage(days * LEVELS.length, makeDay);
  LEVELS.forEach((level, k) => {
    const mine = rows.slice(k * days, (k + 1) * days);
    const pars = {};
    for (const r of mine) if (r.par) pars[r.par] = (pars[r.par] ?? 0) + 1;
    const counts = mine.map((r) => r.shots).sort((a, b) => a - b);
    for (const r of mine) if (r.bad) console.log(`✗ ${level} ${r.bad}`);
    console.log(`${level} ${days}日ぶん：失敗 ${mine.filter((r) => r.bad).length}・パー ${JSON.stringify(pars)}・難しさ ×${Math.min(...mine.map((r) => r.rate ?? 9)).toFixed(1)}〜×${Math.max(...mine.map((r) => r.rate ?? 0)).toFixed(1)}・計算した打ち方 平均 ${Math.round(counts.reduce((a, b) => a + b, 0) / days).toLocaleString()} まん中 ${counts[Math.floor(days / 2)].toLocaleString()} 最大 ${counts.at(-1).toLocaleString()}`);
  });
  process.exit(rows.some((r) => r.bad) ? 1 : 0);
}
