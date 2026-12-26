#!/usr/bin/env node
/**
 * わんこバッティングセンターの道具箱（確かめ・バランス）
 * =============================================================
 * 本番と同じ計算（src/lib/games/batting/*.ts）を、Node でそのまま動かす。
 *
 *   node scripts/batting.mjs verify            … 決まりごとを確かめる（数字を変えたら必ず）
 *   node scripts/batting.mjs bots [人数(120)] [auto|self] [meet|normal|full] … 手がぶれるボットに遊ばせて、打席ごとの点・ホームランの数・メダルのわりあいを出す
 *   node scripts/batting.mjs spray [人数(60)] [auto|self] [振りかた] … ホームランが飛ぶ向きと高さの、わりあい
 *   node scripts/batting.mjs swings [人数(60)] … 振りかた3つの、腕前ごとの平均点
 *   node scripts/batting.mjs bats [人数(60)] [振りかた|auto] [打席…] … バットごとの、腕前ごとの平均点と、いちばんいい当たりの飛距離
 *   node scripts/batting.mjs map               … タイミングと高さごとの、飛距離の表
 *   node scripts/batting.mjs targets [バットのid…] … それぞれの的に、どんなスイングで当たるか
 *
 * Node 22.18 以上（TypeScript の型をそのまま外して読み込める版）が必要。
 */
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { load as loadSrc } from "./lib/load-ts.mjs";

const load = (name) => loadSrc(`lib/games/batting/${name}`);
const C = await load("config.ts");
const P = await load("pitch.ts");
const K = await load("contact.ts");
const F = await load("flight.ts");
const G = await load("cages.ts");
const S = await load("score.ts");
const B = await load("bats.ts");
const R = await load("progress.ts");
const W = await load("swings.ts");
const H = await load("finger.ts");
const Y = await load("friends.ts");

const [cmd = "verify", ...args] = process.argv.slice(2);
const bat = B.batOf("wood");
const plain = W.swingOf("normal");

const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** 何も言わなければ「かんたん」（タイミングだけ）で打つ。self は「ねらって打つ」 */
function swing(pitch, err, { mode = "auto", aim = { x: 0, y: 0 }, window = 1, bat: b = bat, style = plain, hand = "right", wind = { x: 0, z: 0 }, clock = 0 } = {}) {
  const contact = K.meet({ pitch, err, mode, aim, hand, bat: b, swing: style, window });
  if (!contact) return null;
  const from = P.pitchAt(pitch, P.pitchTime(pitch) + err);
  from.z = Math.min(0.45, from.z);
  return { contact, flight: F.fly(contact.launch, from, { wind, clock }) };
}

/** 腕前：タイミングのぶれ（秒）・くせ・ミートのぶれ（m）・見のがし・コースに合わせてタイミングを変えられるか（0〜1）・
 *  球のすこし下をねらえるか（0 は、見えているバットのまんなかに合わせる）・
 *  動くしるしを追う指のおくれ（秒）・のこりの曲がりを先読みできるわりあい（0〜1） */
const SKILLS = {
  はじめて: { sd: 0.05, bias: 0.012, aim: 0.048, pass: 0.03, course: 0, low: 0, lag: 0.2, read: 0 },
  ふつう: { sd: 0.032, bias: 0.004, aim: 0.032, pass: 0.01, course: 0.3, low: 0.5, lag: 0.17, read: 0.35 },
  じょうず: { sd: 0.021, bias: 0, aim: 0.021, pass: 0, course: 0.65, low: 0.8, lag: 0.15, read: 0.65 },
  名人: { sd: 0.013, bias: 0, aim: 0.013, pass: 0, course: 0.9, low: 1, lag: 0.13, read: 0.85 },
};

/** まえの球とまるでちがう速さが来ると、目がなれていなくて、おくれたり早すぎたりする（−1〜1。30km/h までのちがいは、なんともない） */
const surprise = (pitch, last) => {
  const d = last ? pitch.speed - last.speed : 0;
  return Math.sign(d) * Math.min(1, Math.max(0, Math.abs(d) - 30) / 50);
};
/** 速い球・曲がる球ほど、ぶれる */
const wobble = (pitch) => (0.82 + 0.18 * (pitch.speed / 100)) * (["straight", "slow"].includes(pitch.kind) ? 1 : 1.18);

function playPitch(pitch, skill, rng, opts, last = null) {
  if (rng() < skill.pass) return null;
  const goal = K.bestTiming(pitch, opts.hand ?? "right") * K.fairWindow(opts.window ?? 1, opts.bat ?? bat, opts.style ?? plain) * skill.course;
  const jump = surprise(pitch, last);
  const err = goal + skill.bias + (gauss(rng) * (1 + 0.3 * Math.abs(jump)) + 0.6 * jump) * skill.sd * wobble(pitch);
  // しるしは見えている。変化球では動くので、指はすこしおくれて追い、うまい人ほど、のこりの曲がりを先読みする
  const seen = P.markAt(pitch, P.pitchTime(pitch) + err - C.SWING_LEAD - skill.lag);
  const at = { x: seen.x + (pitch.x - seen.x) * skill.read, y: seen.y + (pitch.y - seen.y) * skill.read };
  // 速い球ほど、合わせる時間がなく、まにあわないぶんは、まんなかへ寄る
  const late = skill.aim * (0.7 + 0.3 * (pitch.speed / 100));
  const pull = Math.min(0.5, late * 5);
  const mid = (C.ZONE.low + C.ZONE.high) / 2;
  const x = at.x * (1 - pull) + gauss(rng) * late * 1.3;
  const y = at.y + (mid - at.y) * pull - C.BEST_DY * skill.low + gauss(rng) * late;
  const aim = { x, y };
  return { err, out: swing(pitch, err, { ...opts, aim, clock: rng() * 100 }) };
}

function playGame(cage, pitches, skill, rng, opts) {
  let run = S.NEW_RUN;
  const results = [];
  for (const [i, pitch] of pitches.entries()) {
    const p = playPitch(pitch, skill, rng, { ...opts, window: G.windowOf(cage, pitch) }, pitches[i - 1]);
    const scored = p?.out ? S.scoreHit(pitch, p.out.contact, p.out.flight, p.err, run, opts.mode ?? "auto") : S.scoreMiss(pitch, p?.err ?? null, run);
    run = scored.run;
    results.push(scored.result);
  }
  return results;
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const pct = (v) => `${Math.round(v * 100)}%`.padStart(4);

/* ---------- 決まりごとの確かめ ---------- */

function verify() {
  let checks = 0;
  const bad = [];
  const ok = (cond, text) => {
    checks += 1;
    if (!cond && bad.length < 40) bad.push(text);
  };
  const near = (a, b, d = 1e-6) => Math.abs(a - b) <= d;
  const kinds = Object.keys(P.PITCH_KINDS);
  const part = (name, run) => {
    const before = [checks, bad.length, Date.now()];
    run();
    console.log(`${bad.length === before[1] ? "○" : "×"} ${name}（${checks - before[0]}こ・${((Date.now() - before[2]) / 1000).toFixed(1)}秒）`);
  };

  part("投球：どの球も、ねらった場所を、決まった時間に通る", () => {
    for (const kind of kinds) for (const speed of [60, 80, 110, 158]) for (const x of [-0.25, 0, 0.25]) for (const y of [0.45, 0.77, 1.1]) {
      const p = { kind, speed, x, y, gold: false };
      const at = P.pitchAt(p, P.pitchTime(p));
      ok(near(at.x, x) && near(at.y, y) && near(at.z, 0), `${kind} ${speed}km/h が (${x}, ${y}) を通らない`);
      const first = P.pitchAt(p, 0);
      ok(near(first.x, C.RELEASE.x) && near(first.y, C.RELEASE.y) && near(first.z, C.RELEASE.z), `${kind} がマシンの口から出ていない`);
      let z = -99;
      for (let i = 0; i <= 40; i += 1) {
        const q = P.pitchAt(p, (P.pitchTime(p) * i) / 36);
        ok(q.z > z && q.y >= 0.05 - 1e-9, `${kind} ${speed}km/h が、とちゅうで もどる・地面にもぐる`);
        z = q.z;
      }
    }
  });

  part("しるし：まっすぐは動かず、曲がる球は曲がるほうへだけ動いて、届くときにほんとうの場所に重なる", () => {
    for (const kind of kinds) for (const speed of [70, 95, 130, 158]) for (const hand of [-0.2, 0.1]) {
      const p = { kind, speed, x: hand, y: 0.7, gold: false };
      const { bx, by } = P.PITCH_KINDS[kind];
      const T = P.pitchTime(p);
      const first = P.markAt(p, 0);
      ok(near(first.x, p.x - bx) && near(first.y, p.y - by), `${kind} のしるしが、曲がらなかったときの場所から始まらない`);
      for (const t of [T, T + 0.3]) ok(near(P.markAt(p, t).x, p.x) && near(P.markAt(p, t).y, p.y), `${kind} のしるしが、届くときに球と重ならない`);
      const total = Math.hypot(bx, by);
      let before = total;
      for (let i = 1; i <= 60; i += 1) {
        const at = P.markAt(p, (T * i) / 60);
        const left = Math.hypot(at.x - p.x, at.y - p.y);
        ok(left <= before + 1e-9 && before - left <= total * 0.05 + 1e-9, `${kind} ${speed}km/h のしるしが、もどる・とぶ`);
        before = left;
      }
      // 指で追えるように、とちゅうの 80% までに、だいたい落ちつく
      const late = P.markAt(p, T * 0.8);
      ok(Math.hypot(late.x - p.x, late.y - p.y) <= 0.09, `${kind} のしるしが、手もとで動きすぎる`);
    }
  });

  part("当たり：早い・おそいで向きが変わり、ずれるほど弱くなる。左打ちは鏡うつし", () => {
    for (const b of B.BATS) for (const cage of G.CAGES) for (const style of W.SWINGS) {
      const pitch = { kind: "straight", speed: cage.speed[1], x: 0, y: 0.8, gold: false };
      const window = G.windowOf(cage, pitch);
      const w = K.fairWindow(window, b, style);
      const hit = (n, more = {}) => K.meet({ pitch, err: n * w, mode: "auto", aim: { x: 0, y: 0 }, hand: "right", bat: b, swing: style, window, ...more });
      ok(hit(C.TOUCH_RATIO + 0.01) === null && hit(-C.TOUCH_RATIO - 0.01) === null, `${b.name}：大きくずれても空振りにならない`);
      ok(hit(0).just && !hit(0.4).just && !hit(-0.4).just, `${b.name}：ジャストの判定がおかしい`);
      for (let i = 1; i <= 16; i += 1) {
        const n = i / 10;
        ok(hit(n).launch.ev < hit(n - 0.1).launch.ev + 1e-9 && hit(-n).launch.ev < hit(-n + 0.1).launch.ev + 1e-9, `${b.name}：ずれ ${n} のほうが強い`);
        ok(hit(-n).launch.spray < 0 && hit(n).launch.spray > 0, `${b.name}：早い・おそいの向きが逆`);
        ok(hit(-n).launch.la > hit(n).launch.la, `${b.name}：早いほど上がるはず`);
        ok(Math.abs(hit(n).launch.spray) > C.FAIR_DEG === n > 1, `${b.name}：ずれ ${n} のフェア・ファウルがおかしい`);
      }
      for (const mode of ["auto", "self"]) for (const n of [-0.7, -0.2, 0, 0.3, 0.9]) for (const [ax, ay] of [[0, 0.02], [0.08, -0.04], [-0.1, 0.05]]) {
        const base = { err: n * w, mode, bat: b, swing: style, window };
        const x = 0.13;
        const r = K.meet({ ...base, hand: "right", pitch: { ...pitch, x }, aim: { x: x + ax, y: pitch.y + ay } });
        const l = K.meet({ ...base, hand: "left", pitch: { ...pitch, x: -x }, aim: { x: -x - ax, y: pitch.y + ay } });
        ok((r === null) === (l === null) && (!r || (near(r.launch.ev, l.launch.ev) && near(r.launch.la, l.launch.la) && near(r.launch.spray, -l.launch.spray))), `${b.name}：左打ちが鏡うつしになっていない`);
      }
    }
  });

  part("コース：内角は早めに引っぱり、外角はおそめに流すと、いちばん飛ぶ", () => {
    for (const hand of ["right", "left"]) for (const style of W.SWINGS) {
      const side = hand === "right" ? 1 : -1;
      const w = K.fairWindow(1, bat, style);
      // course は、内角が −1・外角が ＋1
      const hit = (course, n) => {
        const pitch = { kind: "straight", speed: 110, x: course * side * C.ZONE.x, y: 0.8, gold: false };
        return K.meet({ pitch, err: n * w, mode: "self", aim: { x: pitch.x, y: pitch.y - C.BEST_DY }, hand, bat, swing: style, window: 1 });
      };
      for (const course of [-1, -0.5, 0, 0.5, 1]) {
        const best = K.bestTiming({ x: course * side * C.ZONE.x }, hand);
        ok(near(best, course * C.COURSE_SHIFT), "コースと、いちばん飛ぶタイミングが合わない");
        for (let i = -12; i <= 12; i += 1) if (i) ok((hit(course, best + i / 10)?.launch.ev ?? 0) < hit(course, best).launch.ev, `${style.name}：コース${course} で、合わないタイミングのほうが強い`);
        ok(hit(course, best).just, `${style.name}：コース${course} で、合ったタイミングがジャストにならない`);
        if (course) ok(Math.sign(hit(course, best).launch.spray * side) === Math.sign(course), `${style.name}：コース${course} の向きが逆`);
      }
    }
    const [meet, normal, full] = W.SWINGS;
    ok(meet.power < normal.power && normal.power < full.power && meet.timing > normal.timing && normal.timing > full.timing && meet.thick > normal.thick && normal.thick > full.thick, "振りかたの、当てやすさと強さの順番");
  });

  part("ねらって打つ：見えているバットの形に、球が重なれば当たる", () => {
    for (const b of B.BATS) for (const style of W.SWINGS) for (const hand of ["right", "left"]) {
      const side = hand === "right" ? 1 : -1;
      const pitch = { kind: "straight", speed: 110, x: 0, y: 0.8, gold: false };
      // バットの軸から上へ up、しんから先へ tip だけはなれた所に、球が来たとき
      const hit = (tip, up) => K.meet({ pitch, err: 0, mode: "self", hand, bat: b, swing: style, window: 1, aim: { x: pitch.x - tip * side, y: pitch.y - up + C.BAT_TILT * tip } });
      const reach = K.reachY(b, style);
      ok(near(reach, b.thick * style.thick + C.BALL_TOUCH), `${b.name}：太さと当たる広さが合わない`);
      for (let tip = -0.5; tip <= 0.4; tip += 0.05) for (let up = -0.13; up <= 0.13; up += 0.01) {
        const inside = Math.abs(up) < reach - 1e-6 && tip < C.TIP_REACH - 1e-6 && tip > -C.GRIP_REACH + 1e-6;
        const outside = Math.abs(up) > reach + 1e-6 || tip > C.TIP_REACH + 1e-6 || tip < -C.GRIP_REACH - 1e-6;
        const c = hit(tip, up);
        ok(!(inside && !c) && !(outside && c), `${b.name}：しんから${tip.toFixed(2)}・上へ${up.toFixed(2)} の当たりが、見た目と合わない`);
        if (c && Math.abs(tip) > 0.15) ok(c.launch.ev < hit(0, up).launch.ev, `${b.name}：はしに当たったほうが強い`);
      }
      ok(hit(0, C.BEST_DY).just, `${b.name}：しんで打ってもジャストにならない`);
      ok(hit(0, Math.min(0.065, reach - 0.002)).launch.la > hit(0, C.BEST_DY).launch.la && hit(0, C.BEST_DY - 0.06).launch.la < 5 + Math.max(0, b.lift), `${b.name}：球の下をたたくと上がり、上をたたくところがるはず`);
      ok(hit(0, 0).launch.la > 10 + Math.min(0, b.lift) && hit(0, 0).launch.la < hit(0, C.BEST_DY).launch.la && hit(0, 0).quality > 0.8, `${b.name}：見えているバットのまんなかで打っても、いい当たりにならない`);
    }
  });

  part("指：はなすときのずれ・はらう動きは消し、しるしを追う動き・合わせる動きは、そのまま", () => {
    // path(t) は、時刻 t（ms）の指の場所。hz ごとに知らせが来て、end にはなす。ねらいは、指の動きの 0.0034 倍
    const lift = (path, end, hz, late = 6) => {
      const steps = [];
      let seen = null;
      for (let t = 0; t <= end - late; t += 1000 / hz) {
        const [x, y] = path(t);
        if (seen && Math.hypot(x - seen[0], y - seen[1]) < 0.3) continue;
        seen = [x, y];
        steps.push({ at: t, x, y, aimX: x * 0.0034, aimY: -y * 0.0034 });
      }
      const from = steps.findIndex((s) => s.at > end - H.KEEP);
      const kept = steps.slice(Math.max(0, (from < 0 ? steps.length : from) - 1));
      const last = kept.at(-1);
      const aim = H.aimBeforeLift(kept, end);
      return aim ? [aim.x / 0.0034, -aim.y / 0.0034] : [last.x, last.y];
    };
    const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * k * (10 - 15 * k + 6 * k * k));
    for (const hz of [60, 90, 120]) for (let deg = 0; deg < 360; deg += 30) {
      const [ux, uy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      const tag = `${hz}Hz ${deg}度`;
      // 止めていた指を、はらうようにはなす
      for (const [ms, px] of [[40, 14], [50, 30], [60, 45], [75, 70]]) for (const phase of [0, 3, 7]) {
        const end = 600 + phase;
        const slide = (t) => 20 * ease(t / 200);
        const got = lift((t) => { const f = Math.max(0, t - (end - ms)) / ms; return [slide(t) + ux * px * f * f ** 0.3, uy * px * f * f ** 0.3]; }, end, hz);
        ok(gap(got, [20, 0]) <= Math.max(3, px * 0.16), `${tag} はらい${px}px/${ms}ms で ${gap(got, [20, 0]).toFixed(1)}px ずれた`);
      }
      // 小さなずれ
      { const end = 600; const got = lift((t) => [ux * 5 * Math.max(0, (t - 565) / 35), uy * 5 * Math.max(0, (t - 565) / 35)], end, hz); ok(gap(got, [0, 0]) <= 1.5, `${tag} 小さなずれがのこった ${gap(got, [0, 0]).toFixed(1)}`); }
      // しるしを追いながら、はなす（ずっと同じ速さ）。いまの場所のまま
      for (const v of [60, 120, 200, 300]) { const end = 700; const got = lift((t) => [ux * v * (t / 1000), uy * v * (t / 1000)], end, hz); ok(gap(got, [ux * v * 0.694, uy * v * 0.694]) <= v / hz + 1, `${tag} 追う動き ${v}px/秒 が、もどされた`); }
      // さっと合わせて、止めてはなす
      for (const [ms, px] of [[110, 20], [130, 40], [180, 70]]) { const end = 600; const got = lift((t) => [ux * px * ease((t - (end - ms)) / ms), uy * px * ease((t - (end - ms)) / ms)], end, hz); ok(gap(got, [ux * px, uy * px]) <= 3, `${tag} 合わせた動き ${px}px/${ms}ms が、もどされた（${gap(got, [ux * px, uy * px]).toFixed(1)}px）`); }
      // ふれて、すべらせて、そのまま打つ
      for (const ms of [90, 140, 220]) { const got = lift((t) => [ux * 60 * (t / ms), uy * 60 * (t / ms)], ms, hz); ok(gap(got, [ux * 60, uy * 60]) <= (60 / ms) * (6 + 1000 / hz) + 1, `${tag} すべらせて打つ ${ms}ms が、もどされた`); }
    }
  });

  part("打球：かならず終わり、記録のつじつまが合う", () => {
    const rng = G.createRng(20261225);
    const count = Number(args[0]) || 2400;
    const seen = { homer: 0, caught: 0, foul: 0, target: 0 };
    for (let i = 0; i < count; i += 1) {
      const l = { ev: 20 + rng() * 175, la: -38 + rng() * 116, spray: -75 + rng() * 150, spin: -2200 + rng() * 6400, side: -1350 + rng() * 2700 };
      const from = { x: -0.3 + rng() * 0.6, y: 0.3 + rng() * 0.9, z: -0.6 + rng() };
      const world = { wind: { x: -5 + rng() * 10, z: -5 + rng() * 10 }, clock: rng() * 500 };
      const f = F.fly(l, from, world);
      const tag = `打球 ${JSON.stringify(l)}`;
      ok([f.carry, f.time, f.apex, f.land.x, f.land.z, f.land.t].every(Number.isFinite) && f.xs.subarray(0, f.n).every(Number.isFinite) && f.ys.subarray(0, f.n).every(Number.isFinite) && f.zs.subarray(0, f.n).every(Number.isFinite), `${tag}：数がこわれた`);
      ok(f.n > 1 && f.time > 0 && f.time < 20 && f.carry >= 0 && f.carry < 220, `${tag}：終わらない・飛びすぎ（${f.time}秒 ${f.carry}m）`);
      let low = 9;
      for (let k = 0; k < f.n; k += 1) low = Math.min(low, f.ys[k]);
      ok(low > -0.05, `${tag}：地面にもぐる（${low}）`);
      ok(!f.homer || (f.fair && !f.caught), `${tag}：ファウルや捕ったのにホームラン`);
      if (f.homer) ok(Math.hypot(f.land.x, f.land.z) > C.fenceAt(Math.atan2(f.land.x, -f.land.z)) - 1.5, `${tag}：柵の手前なのにホームラン`);
      ok(new Set(f.hits).size === f.hits.length, `${tag}：同じ的に2回`);
      ok(f.events.every((e, k) => k === 0 || e.t >= f.events[k - 1].t - 1e-9), `${tag}：できごとの順番`);
      if (i % 12 === 0) {
        const g = F.fly(l, from, world);
        ok(g.carry === f.carry && g.n === f.n && g.xs[g.n - 1] === f.xs[f.n - 1] && g.hits.join() === f.hits.join(), `${tag}：2回めの答えがちがう`);
      }
      seen.homer += f.homer;
      seen.caught += f.caught;
      seen.foul += !f.fair;
      seen.target += f.hits.length > 0;
    }
    for (const [k, v] of Object.entries(seen)) ok(v > 0, `${k} が1回もない`);
  });

  part("的：はじめからある木のバットで、ぜんぶに当てられる。スタンプの距離にもとどく", () => {
    let far = 0;
    const TRY = 34;
    for (const mode of ["self", "auto"]) {
      const left = new Set(C.TARGETS.map((t) => t.id));
      // かんたんは球の高さ、ねらって打つは、バットをどれだけ下に通すかで、角度が変わる
      const heights = mode === "auto" ? [0.77, 0.64, 0.9, 0.5, 1.04] : [0, -0.014, 0.016, -0.028, 0.028, -0.042].map((d) => C.BEST_DY + d);
      search: for (const x of [0, -0.2, 0.2]) for (const speed of [110, 70, 150]) for (const h of heights) for (let i = -TRY; i <= TRY; i += 1) for (let c = 0; c < 3; c += 1) {
        const y = mode === "auto" ? h : 0.77;
        const r = swing({ kind: "straight", speed, x, y, gold: false }, (i / TRY) * (x ? 0.95 : 0.5) * C.FAIR_WINDOW, { mode, aim: { x, y: y - h }, clock: c * 5.7 + i });
        for (const id of r.flight.hits) left.delete(id);
        if (!left.size) break search;
      }
      ok(left.size === 0, `${mode}：木のバットで当てられない的：${[...left].join("・")}`);
    }
    const best = (id) => {
      far = 0;
      for (const y of [0.74, 0.77, 0.8, 0.83, 0.86]) far = Math.max(far, swing({ kind: "straight", speed: 156, x: 0, y, gold: false }, 0, { bat: B.batOf(id) }).flight.carry);
      return far;
    };
    ok(best("wood") >= 130, `木のバットで130mにとどかない（${far.toFixed(1)}m）`);
    ok(best("kanabo") >= 140, `鬼の金棒で140mにとどかない（${far.toFixed(1)}m）`);
  });

  part("バットのくせ：高く上がる・低くするどい・速い球に強い・おそい球に強い・威力MAX", () => {
    const solid = (b, v, style = plain) => swing({ kind: "straight", speed: v, x: 0, y: 0.8, gold: false }, 0, { mode: "self", bat: b, style, aim: { x: 0, y: 0.8 - C.BEST_DY } });
    for (const key of ["id", "name", "lead", "sound"]) ok(new Set(B.BATS.map((b) => b[key])).size === B.BATS.length, `バットの ${key} が重なっている`);
    for (const b of B.BATS) {
      ok(near(solid(b, 110).contact.launch.la - solid(bat, 110).contact.launch.la, b.lift), `${b.name}：打球の高さのくせ`);
      ok(near(K.batSpeed(C.EVEN_SPEED, b), K.solidSpeed(C.EVEN_SPEED) * b.power), `${b.name}：${C.EVEN_SPEED}km/h での打球の速さが、ほかのバットとそろわない`);
      // ほんものの式のとおり：はねかえり q のバットの、打球の速さ ＝ q × 届いた球の速さ ＋（1＋q）× そのバットの速さ
      const own = (K.solidSpeed(C.EVEN_SPEED) - b.bounce * C.PLATE_RATE * C.EVEN_SPEED) / (1 + b.bounce);
      for (const v of [70, 110, 150]) ok(near(K.batSpeed(v, b) / b.power, b.bounce * C.PLATE_RATE * v + (1 + b.bounce) * own) && own > 80 && own < 130, `${b.name}：打球の速さが、はねかえりの式とちがう`);
      const rate = (v) => K.batSpeed(v, b) / K.solidSpeed(v) / b.power;
      ok(Math.sign(Math.round((rate(150) - 1) * 1e6)) === Math.sign(Math.round((b.bounce - C.BOUNCE) * 1e6)) && Math.sign(Math.round((rate(70) - 1) * 1e6)) === -Math.sign(Math.round((b.bounce - C.BOUNCE) * 1e6)), `${b.name}：速い球・おそい球への強さが逆`);
    }
    // 威力MAX のロケットは、どの速さ・どの振りかたでも、いちばん飛ぶ。そのかわり、いちばん当てにくい
    const rocket = B.batOf("rocket");
    for (const b of B.BATS) if (b !== rocket) {
      for (const style of W.SWINGS) for (const v of [70, 110, 150]) ok(solid(rocket, v, style).flight.carry > solid(b, v, style).flight.carry + 4, `${v}km/h・${style.name}：ロケットより、${b.name}のほうが飛ぶ`);
      ok(rocket.timing < b.timing * 0.7 && rocket.meet < b.meet * 0.9, `ロケットより、${b.name}のほうが当てにくい`);
    }
    for (const style of W.SWINGS) for (const b of B.BATS) ok(solid(b, 156, style).flight.carry < 200, `${b.name}・${style.name}：飛びすぎる`);
  });

  part("打ち分け：左・まんなか・右のどこへも、ホームランが打てる。そろうとボーナス", () => {
    // ほんものの野球と同じ：打球の速さ ＝ 0.2 × 届いた球の速さ ＋ 1.2 × バットの速さ。同じ当たりなら、速い球ほど遠くへ飛ぶ
    {
      ok(near(K.solidSpeed(150) - K.solidSpeed(70), C.BOUNCE * C.PLATE_RATE * 80) && near(K.solidSpeed(0), (1 + C.BOUNCE) * C.BAT_SPEED), "打球の速さが、はねかえりの式とちがう");
      const end = (v) => { const p = { kind: "straight", speed: v, x: 0, y: 0.8, gold: false }; const t = P.pitchTime(p); return ((P.pitchAt(p, t + 1e-4).z - P.pitchAt(p, t - 1e-4).z) / 2e-4) * C.PACE * 3.6; };
      for (const v of [70, 110, 150]) ok(Math.abs(end(v) / v - C.PLATE_RATE) < 0.01, `${v}km/h：届くときの速さが、投球の計算とちがう`);
      for (const b of B.BATS) for (const style of W.SWINGS) for (const mode of ["self", "auto"]) for (const [n, up] of [[0, 0.02], [0.2, 0.03], [-0.3, 0.01]]) {
        const at = [70, 90, 110, 130, 150].map((v) => swing({ kind: "straight", speed: v, x: 0, y: 0.8, gold: false }, n * K.fairWindow(1, b, style), { mode, bat: b, style, aim: { x: 0, y: 0.8 - up } }));
        const same = at.every((r) => r && near(r.contact.launch.la, at[0].contact.launch.la) && near(r.contact.launch.spray, at[0].contact.launch.spray));
        // はねかえりのちいさいバットは、差もちいさい
        const k = Math.min(1, b.bounce / C.BOUNCE);
        ok(same && at.every((r, i) => !i || r.contact.launch.ev > at[i - 1].contact.launch.ev + 2 * k), `${b.name}・${style.name}：速い球なのに、打球が速くならない`);
        if (n === 0 && up === 0.02) ok(at.every((r, i) => !i || r.flight.carry > at[i - 1].flight.carry + 2 * k) && at[4].flight.carry - at[0].flight.carry > 10 * k, `${b.name}・${style.name}：いい当たりが、速い球で遠くへ飛ばない`);
      }
    }
    for (const mode of ["self", "auto"]) for (const hand of ["right", "left"]) for (const style of W.SWINGS) {
      const got = new Set();
      for (const x of [-0.2, 0, 0.2]) for (let i = -20; i <= 20; i += 1) {
        const r = swing({ kind: "straight", speed: 110, x, y: 0.8, gold: false }, (i / 20) * 0.9 * K.fairWindow(1, bat, style), { mode, hand, style, aim: { x, y: 0.8 - C.BEST_DY + style.lift / 480 } });
        if (r?.flight.homer) got.add(S.wayOf(r.flight.land));
      }
      ok(got.size === 3, `${mode}・${hand}・${style.name}：ホームランを打てない向きがある（打てたのは ${[...got].join("・")}）`);
    }
    // 点：3つの向きがそろった球だけにボーナス。そろったら、はじめにもどる
    const shot = (deg) => ({ fair: true, homer: true, carry: 110, apex: 25, caught: false, hits: [], events: [], land: { x: Math.sin((deg * Math.PI) / 180) * 110, z: -Math.cos((deg * Math.PI) / 180) * 110, t: 4 } });
    const pitch = { kind: "straight", speed: 110, x: 0, y: 0.8, gold: true };
    const contact = { launch: { ev: 150, la: 27, spray: 0, spin: 0, side: 0 }, quality: 1, just: false, dy: 0, dx: 0 };
    let run = S.NEW_RUN;
    const balls = [-25, -20, 0, 25, 25].map((deg) => {
      const r = S.scoreHit(pitch, contact, shot(deg), 0, run, "self");
      run = r.run;
      return r.result;
    });
    ok(balls.map((b) => b.wide).join() === "false,false,false,true,false" && run.ways.join() === "right", "広角打法の数えかた");
    ok(balls.map((b) => b.way).join() === "left,left,center,right,right", "向きの名前");
    const over = (deg, carry) => Math.max(0, carry - C.fenceAt((deg * Math.PI) / 180));
    ok(Math.abs(balls[3].points - (110 * S.POINTS.meter + over(25, 110) * (S.POINTS.over - S.POINTS.meter) + S.POINTS.homer) * 1.3 * 2 - S.POINTS.wide) <= 5, "広角打法の点");
    // 柵をこえた先は、1m ごとに150点。柵までと、柵をこえなかった球は、1m 10点のまま
    const far = (deg, carry, homer = true) => S.scoreHit({ ...pitch, gold: false }, contact, { ...shot(deg), homer, carry, land: { x: Math.sin((deg * Math.PI) / 180) * carry, z: -Math.cos((deg * Math.PI) / 180) * carry, t: 4 } }, 0, S.NEW_RUN, "self").result;
    for (const deg of [-40, -20, 0, 20, 40]) {
      const fence = C.fenceAt((deg * Math.PI) / 180);
      ok(Math.abs(far(deg, fence).points - fence * S.POINTS.meter - S.POINTS.homer) <= 5, `${deg}度：柵ぎりぎりのホームランの点`);
      for (const m of [1, 10, 30, 45]) ok(Math.abs(far(deg, fence + m).points - far(deg, fence).points - m * 150) <= 10 && near(S.overFence(far(deg, fence + m).land, fence + m), m), `${deg}度：柵を${m}m こえたぶんの点`);
      ok(Math.abs(far(deg, fence - 2, false).points - (fence - 2) * S.POINTS.meter) <= 5, `${deg}度：柵をこえなかった球の点`);
    }
    ok(S.derbyOuts([{ kind: "miss" }, { kind: "hit" }, ...balls.slice(0, 4)]) === 1 && S.derbyOuts([balls[3], { kind: "foul" }]) === 1, "ダービーのはずれの数えかた");
    ok(S.scoreMiss(pitch, 0.1, { streak: 5, ways: ["left"] }).run.ways.length === 1, "空振りで、打ち分けのしるしが消えた");
  });

  part("配球：同じたねなら同じ球。金のボールは決まった球に来る", () => {
    for (const cage of G.CAGES) {
      ok(cage.medals.length === 4 && cage.medals.every((m, i) => m > (cage.medals[i - 1] ?? 0)), `${cage.name}：メダルの順番`);
      for (let seed = 1; seed <= 60; seed += 1) {
        const a = G.cagePitches(cage, seed, C.GAME_BALLS);
        ok(JSON.stringify(a) === JSON.stringify(G.cagePitches(cage, seed, C.GAME_BALLS)), `${cage.name}：配球が毎回ちがう`);
        ok(a.length === C.GAME_BALLS && a.every((p, i) => p.gold === C.GOLD_BALLS.includes(i + 1)), `${cage.name}：金のボールの場所`);
        ok(a.every((p) => Math.abs(p.x) <= C.ZONE.x + 0.03 && p.y > 0.35 && p.y < 1.1 && p.speed <= cage.speed[1]), `${cage.name}：球がはずれすぎ`);
      }
    }
    // どの速さの打席にも、まっすぐと、曲がる球がまじる。まっすぐは4割より多い
    for (const cage of G.CAGES) {
      const balls = Array.from({ length: 200 }, (_, i) => G.cagePitches(cage, i + 1, C.GAME_BALLS)).flat();
      const rate = (list) => balls.filter((p) => list.includes(p.kind)).length / balls.length;
      ok(rate(["straight", "slow"]) > 0.37 && rate(["curve"]) > 0.06 && rate(["straight", "slow"]) < 0.82, `${cage.name}：まっすぐ・カーブのわりあい`);
    }
    // ランダムの打席：球種と速さが、ほんとうに1球ごとにばらばらか
    const any = G.cageOf("cany");
    const games = Array.from({ length: 300 }, (_, i) => G.cagePitches(any, i + 1, C.GAME_BALLS));
    const balls = games.flat();
    const straight = balls.filter((p) => p.kind === "straight");
    ok(Math.abs(straight.length / balls.length - 0.4) < 0.03, "ランダム：ストレートのわりあい");
    for (const kind of kinds) {
      const some = balls.filter((p) => p.kind === kind);
      ok(kind === "slow" ? some.length === 0 : some.length / balls.length > 0.09, `ランダム：${kind} の数がかたよっている`);
      ok(kind === "slow" || (Math.min(...some.map((p) => p.speed)) < 76 && Math.max(...some.map((p) => p.speed)) > 128), `ランダム：${kind} の速さが、ひろがっていない`);
    }
    ok(balls.every((p) => p.speed >= 60 && p.speed <= 155), "ランダム：速さが 60〜155 の外");
    ok(games.every((g) => Math.min(...g.map((p) => p.speed)) < 96 && Math.max(...g.map((p) => p.speed)) > 116 && new Set(g.map((p) => p.kind)).size >= 3), "ランダム：似た球ばかりのゲームがある");
    ok(mean(games.map((g) => mean(g.slice(1).map((p, i) => Math.abs(p.speed - g[i].speed))))) > 22, "ランダム：つづけて来る球の、速さのちがいが小さい");
    // タイミングの広さは、同じ速さの打席と同じ。速いほど、せまい
    for (const [id, speed] of [["c70", 70], ["c90", 90], ["c110", 110], ["c130", 130], ["c150", 150]]) ok(near(G.windowOf(any, { speed }), G.cageOf(id).window), `ランダム：${speed}km/h のタイミングの広さ`);
    for (let v = 55; v < 165; v += 1) ok(G.windowOf(any, { speed: v + 1 }) <= G.windowOf(any, { speed: v }) && G.windowOf(any, { speed: v }) >= 0.88 && G.windowOf(any, { speed: v }) <= 1.35, `ランダム：${v}km/h のタイミングの広さ`);
    const days = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10));
    ok(new Set(days.map((d) => G.dailyOf(d, 20).cage.id)).size === G.CAGES.length, "きょうの20球に、出てこない打席がある");
    // 160 をふやすまえの日の「きょうの20球」は、前のまま
    ok(["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-31"].map((d) => G.dailyOf(d, 20).cage.id).join() === "c70,c150,c110,cany", "前の日の「きょうの20球」が変わった");
    ok(days.every((d) => JSON.stringify(G.dailyOf(d, 20)) === JSON.stringify(G.dailyOf(d, 20))), "きょうの20球が毎回ちがう");
    ok(new Set(days.map((d) => JSON.stringify(G.dailyOf(d, 20).pitches))).size === days.length, "ちがう日に同じ配球");
    let slow = 0;
    for (let h = 0; h <= 60; h += 1) {
      const top = Math.max(...Array.from({ length: 40 }, (_, i) => G.derbyPitch(3, i, h).speed));
      ok(top <= 150 && top >= slow - 4, `ダービー：${h}本めの速さがおかしい（${top}）`);
      slow = Math.max(slow, top);
      ok(G.derbyWindow(h + 1) <= G.derbyWindow(h) && G.derbyWindow(h) >= 0.88, "ダービー：タイミングの広さ");
    }
  });

  part("点と記録：書いて読んでも同じ。こわれた記録は捨てる", () => {
    ok(new Set(R.STAMPS.map((s) => s.id)).size === R.STAMPS.length, "スタンプの id が重なっている");
    ok(B.BATS.every((b, i) => i === 0 || b.need > B.BATS[i - 1].need) && B.BATS.at(-1).need <= R.STAMPS.length && B.BATS[0].need === 0, "バットのひらく順番");
    const rng = G.createRng(77);
    let save = R.emptySave();
    const days = Array.from({ length: 70 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10));
    for (let i = 0; i < 70; i += 1) {
      const cage = G.CAGES[i % G.CAGES.length];
      const mode = i % 3 === 0 ? "daily" : i % 7 === 0 ? "derby" : "cage";
      const balls = playGame(cage, G.cagePitches(cage, i + 1, 8), SKILLS.じょうず, rng, { mode: i % 2 ? "self" : "auto", style: W.SWINGS[i % 3] });
      ok(balls.every((b) => b.points >= 0 && b.points % 10 === 0 && b.streak >= 1 && b.streak <= 2 && (b.kind === "foul" || b.kind === "miss" || b.kind === "take" || b.points >= S.POINTS.least * (i % 2 ? 1 : C.EASY_RATE))), "点がおかしい");
      const old = save;
      const r = R.recordGame(save, { mode, cage: cage.id, date: days[i], balls });
      ok(old.stamps.every((id) => r.save.stamps.includes(id)), "スタンプがへった");
      ok(r.newStamps.length === r.save.stamps.length - old.stamps.length, "新しいスタンプの数が合わない");
      for (const c of G.CAGES) ok((r.save.cages[c.id]?.score ?? 0) >= (old.cages[c.id]?.score ?? 0), "ベストが下がった");
      save = r.save;
      ok(isDeepStrictEqual(R.parseSave(R.stringifySave(save)), { ...save, daily: Object.fromEntries(Object.entries(save.daily).slice(-60)) }), `${i}回めの記録が、読みもどすと変わる`);
    }
    for (const text of [null, "", "{", "[]", "1", "null", '"x"', '{"v":2}', '{"v":1,"cages":[],"derby":3,"daily":{"x":1},"stamps":{"a":1},"total":null,"bat":"gold","cage":"zzz","swing":"home","hand":3}', '{"v":1,"cages":{"c70":{"score":null,"plays":-1}},"stamps":["f-first","なぞ","f-first"],"bat":"kanabo"}']) {
      const p = R.parseSave(text);
      ok(p.v === 2 && p.swing === "normal" && p.bat === "wood" && p.cage === "c70" && p.hand === "right" && p.stamps.length <= 1 && Object.keys(p.cages).length === 0 && p.derby === null, `こわれた記録がのこった：${text}`);
    }
    const v1 = R.parseSave('{"v":1,"cages":{"c70":{"score":91230,"homers":9,"far":131,"plays":4}},"derby":{"homers":6,"far":120,"plays":2},"daily":{"2026-12-25":5000},"stamps":["f-first","t-bell","m-c70-1"],"bat":"metal","hand":"left","aim":"auto","cage":"c90","total":{"swings":80,"fair":60,"homers":20,"catches":3,"far":131},"seen":true}');
    ok(v1.v === 2 && v1.stamps.length === 3 && v1.bat === "metal" && v1.hand === "left" && v1.cage === "c90" && v1.total.homers === 20 && v1.cages.c70.plays === 4 && v1.daily["2026-12-25"] === 0, "前の記録（v1）の、引きつぐものがへった");
    ok(v1.cages.c70.score === 0 && v1.derby === null && v1.aim === "self" && !v1.seen, "前の記録（v1）の点・打ちかたが、そのままのこっている");
    const full = { ...R.emptySave(), stamps: R.STAMPS.map((s) => s.id), bat: "gold", swing: "full" };
    // 「NEW」：とどいていて、まだ見ていないバットだけ。見たら消えて、書いて読んでものこる。まえの記録では、前からある8本は見たことにする
    ok(R.freshBats(full).length === B.BATS.length - 1 && R.freshBats(R.seeBats(full)).length === 0 && R.freshBats(R.parseSave(R.stringifySave(R.seeBats(full)))).length === 0 && R.freshBats(R.emptySave()).length === 0, "まだ見ていないバット");
    const before = JSON.parse(R.stringifySave(full));
    delete before.seenBats;
    ok(R.freshBats(R.parseSave(JSON.stringify(before))).map((b) => b.id).join() === "bamboo,ehomaki,hagoita,harisen,sanma,rocket,spring,galaxy", "まえの記録で「NEW」がつくバット");
    ok(R.freshBats(R.parseSave('{"v":2,"stamps":["f-first"],"seenBats":["gold","なぞ",3,"wood"]}')).map((b) => b.id).join() === "bamboo", "こわれた「見たバット」");
    ok(R.parseSave(R.stringifySave(full)).swing === "full" && R.parseSave(R.stringifySave(full)).bat === "gold" && B.BATS.every((b) => R.hasBat(full, b)), "スタンプをぜんぶ集めても、バットがひらかない");
    // なくなった打席（さくら打席）のメダルは、持っている人だけのもの。へらさず、数にも入れる。打席の記録は、のこっていてもこわれない
    const sakura = R.parseSave('{"v":2,"cages":{"cmix":{"score":60000,"homers":9,"far":131,"plays":4},"c70":{"score":12000,"homers":2,"far":120,"plays":1}},"stamps":["m-cmix-2","f-first","m-cmix-1"],"bat":"metal","cage":"cmix"}');
    ok(sakura.stamps.join() === "f-first,m-c70-1,m-cmix-1,m-cmix-2" && sakura.bat === "metal" && sakura.cage === "c70" && Object.keys(sakura.cages).join() === "c70", "さくら打席の記録の、引きつぎ");
    const later = R.recordGame(sakura, { mode: "cage", cage: "c70", date: "2026-12-27", balls: [] }).save;
    ok(later.stamps.filter((id) => id.startsWith("m-cmix")).length === 2 && R.stampsFor(later).length === R.STAMPS.length + 2 && R.stampsFor(R.emptySave()).length === R.STAMPS.length, "さくら打席のメダルが、きえた");
    // メダル（銅・銀・金・プラチナ）：とどいたところまで、ぜんぶもらえる。前のベストでとどいているぶんは、開いたときにもらえる
    for (const c of G.CAGES) for (let m = 0; m <= 4; m += 1) {
      const score = m ? c.medals[m - 1] : c.medals[0] - 10;
      const p = R.parseSave(JSON.stringify({ v: 2, cages: { [c.id]: { score, homers: 1, far: 100, plays: 1 } }, stamps: [] }));
      ok(R.medalOf(c.id, score) === m && R.shownMedal(p, c.id) === m && p.stamps.join() === [1, 2, 3, 4].slice(0, m).map((k) => `m-${c.id}-${k}`).join(), `${c.name}：メダル${m}`);
      ok(R.recordGame(p, { mode: "cage", cage: c.id, date: "2026-12-27", balls: [] }).newStamps.length === 0, `${c.name}：もうもらったメダルが、またとどいた`);
    }
    const party = R.parseSave(JSON.stringify({ v: 2, derby: { homers: G.DERBY_MEDALS[3], far: 100, plays: 1 } }));
    ok(G.DERBY_MEDALS.every((m, i) => m > (G.DERBY_MEDALS[i - 1] ?? 0) && R.derbyMedal(m) === i + 1 && R.derbyMedal(m - 1) === i) && R.shownMedal(party, "derby") === 4 && party.stamps.length === 4, "ダービーのメダル");
    ok(R.STAMPS.filter((s) => s.group === "medal").length === (G.CAGES.length + 1) * 4 && !R.stampsFor(sakura).some((s) => s.id === "m-cmix-4"), "メダルのスタンプの数");
    // 試合のスタンプでひらいたバットも、開きなおしたときに、もとにもどらない
    const games = R.parseSave(JSON.stringify({ v: 2, stamps: ["f-first"], bat: "metal", game: { stamps: ["g-first", "g-come"] } }));
    ok(games.bat === "metal", "試合のスタンプでひらいたバットが、木のバットにもどった");
    const three = { ...R.emptySave(), daily: { "2026-12-30": 1, "2026-12-31": 1, "2027-01-01": 1 } };
    ok(R.dailyStreak(three, "2027-01-01") === 3 && R.dailyStreak(three, "2027-01-02") === 3 && R.dailyStreak(three, "2027-01-03") === 0, "つづけての日数");
  });

  part("フレンドとくらべる（送るもの・順位・ぬいた人・データベースの決まり）", () => {
    const day = "2026-12-27";
    const save = R.parseSave(JSON.stringify({ v: 2, cages: { c90: { score: 60000, homers: 9, far: 131.4, plays: 3 }, c70: { score: 0, homers: 0, far: 0, plays: 1 } }, derby: { homers: 14, far: 128, plays: 2 }, daily: { [day]: 40000, "2026-12-26": 90000 } }));
    const sent = Y.scoresToSend(save, day);
    ok(isDeepStrictEqual(sent, [{ board: "c90", score: 60000, homers: 9, far: 131.4 }, { board: "derby", score: 14, homers: 14, far: 128 }, { board: day, score: 40000, homers: 0, far: 0 }]) && Y.scoresToSend(R.emptySave(), day).length === 0, "送るものは、0点でないベストと、きょうの20球だけ");
    ok(sent.every((x) => isDeepStrictEqual(Y.parseSent(JSON.parse(JSON.stringify(x))), x)), "送ったものが、受けとる側で通らない");
    for (const wrong of [null, [], "c90", { board: "cmix", score: 100, homers: 0, far: 0 }, { board: "c90", score: 0, homers: 0, far: 0 }, { board: "c90", score: 105, homers: 0, far: 0 }, { board: "c90", score: Y.MAX_POINTS + 10, homers: 0, far: 0 }, { board: "c90", score: 100, homers: 21, far: 0 }, { board: "c90", score: 100, homers: 0, far: 251 }, { board: "c90", score: "100", homers: 0, far: 0 }, { board: "derby", score: Y.MAX_DERBY + 1, homers: 1, far: 0 }, { board: "2026-1-1", score: 100, homers: 0, far: 0 }, { board: "constructor", score: 100, homers: 0, far: 0 }, { board: "c90", score: 100, far: 0 }]) ok(Y.parseSent(wrong) === null, `受けとってはいけない記録 ${JSON.stringify(wrong)}`);

    // 20球を、ぜんぶ「いちばん高い的・ジャスト・ホームラン」で打っても、受けとる点の上限をこえない（こえると、ほんとうの記録が送れない）
    const top = Math.max(...C.TARGETS.map((t) => t.points));
    // その打席のいちばん速い球を、いちばん飛ぶバットのしんで打った飛距離（追い風のぶんを 12m 足す）
    const longest = (v) => 12 + Math.max(...B.BATS.flatMap((b) => W.SWINGS.map((style) => swing({ kind: "straight", speed: v, x: 0, y: 0.8, gold: false }, 0, { mode: "self", bat: b, style, aim: { x: 0, y: 0.8 - C.BEST_DY } }).flight.carry)));
    for (const c of G.CAGES) for (let seed = 1, far = longest(Math.max(...G.cagePitches(c, 1, 400).map((p) => p.speed))); seed <= 200; seed += 1) {
      const total = G.cagePitches(c, seed, C.GAME_BALLS).reduce((sum, p, i) => sum + (91 * S.POINTS.meter + (far - 91) * S.POINTS.over + 2 * top + S.POINTS.homer + S.POINTS.just) * S.streakRate(i + 1) * (p.gold ? 2 : 1) + (i % 3 === 2 ? S.POINTS.wide : 0), 0);
      if (seed === 1 || total > Y.MAX_POINTS) ok(total <= Y.MAX_POINTS, `${c.name}：出せるかもしれない点 ${Math.round(total)} が、上限をこえる`);
    }

    const row = (id, scores, me = false) => ({ id, name: id, avatar: null, me, scores });
    const point = (score) => ({ score, homers: 1, far: 100 });
    const raw = { day, people: [row("me", { c90: point(50000) }, true), row("a", { c90: point(70000), daily: point(40000) }), row("b", { c90: point(60000) }), row("c", { c90: point(20000), derby: { score: 3, homers: 3, far: 99 } })] };
    const read = Y.parseBook(JSON.parse(JSON.stringify(raw)));
    ok(isDeepStrictEqual(read, raw), "フレンドの記録が、そのまま読めない");
    ok(Y.parseBook({ day }) === null && Y.parseBook(null) === null && Y.parseBook({ day, people: [{ id: 1 }, null, row("x", { c90: { score: "9" }, zzz: point(10) })] }).people.length === 1, "こわれた返事");
    const book = Y.withMine(read, save);
    ok(book.people[0].scores.c90.score === 60000 && book.people[0].scores.daily.score === 40000 && read.people[0].scores.c90.score === 50000, "端末のベストのほうが良いのに、使われない");
    ok(Y.withMine(Y.parseBook({ day, people: [row("me", { c90: point(99000) }, true)] }), save).people[0].scores.c90.score === 99000, "ほかの端末の、もっと良い記録が消えた");
    const list = Y.rankOf(book, "c90");
    ok(list.map((r) => `${r.rank}${r.id}`).join() === "1a,2me,2b,4c", `順位 ${list.map((r) => `${r.rank}${r.id}`).join()}`);
    const at = Y.standing(list);
    ok(at.me.rank === 2 && at.above.id === "a" && at.friends === 3 && Y.standing(Y.rankOf(book, "c110")).me === null, "自分と、すぐ上の人");
    ok(Y.standing(Y.rankOf(Y.withMine(read, R.emptySave()), "derby")).above.id === "c", "まだ遊んでいないときは、いちばん下の人が目標");
    ok(Y.passedBy(list, 20000, 60000).map((r) => r.id).join() === "c" && Y.passedBy(list, 20010, 60000).length === 0 && Y.passedBy(list, null, 60000).length === 1, "ぬいたフレンド（同じ点は、まだぬいていない）");
    ok(Y.passedBy(list, 60000, 60000).length === 0 && Y.passedBy(list, 20000, 40000).length === 0, "ベストでないのに、ぬいたことになった");
    // 点の決まりが変わって、いまの点ではとどかないメダルも、取った人のところには残る（ほかの人のぶんは、点で決まる）
    const kept = Y.withMine(Y.parseBook({ day, people: [row("me", { c70: point(20000) }, true), row("a", { c70: point(20000) })] }), R.parseSave(JSON.stringify({ v: 2, stamps: ["m-c70-4"], cages: { c70: { score: 20000, homers: 1, far: 100, plays: 1 } } })));
    ok(Y.rankOf(kept, "c70").map((r) => `${r.id}${r.medal}`).join() === "me4,a1" && Y.rankOf(kept, "daily").length === 0, "取ったメダルが、くらべるところで消えた");
    ok(Y.boardMedal("c90", G.cageOf("c90").medals[3]) === 4 && Y.boardMedal("derby", G.DERBY_MEDALS[0]) === 1 && Y.boardMedal("daily", 90000) === 0, "くらべるときのメダル");

    // データベースの決まり（板の名前・上限）が、アプリと同じか
    const boards = readFileSync(new URL("../supabase/migrations/20261227090000_batting_scores_160.sql", import.meta.url), "utf8");
    const sql = readFileSync(new URL("../supabase/migrations/20261226140000_batting_scores.sql", import.meta.url), "utf8");
    ok(boards.includes(`board in (${[...G.CAGES.map((c) => c.id), "derby"].map((id) => `'${id}'`).join(", ")})`) && Y.BOARDS.length === G.CAGES.length + 2, "データベースの、板の名前がちがう");
    ok(sql.includes(`then score <= ${Y.MAX_DERBY} else score <= ${Y.MAX_POINTS} and`) && sql.includes(`then ${Y.MAX_DERBY} else ${C.GAME_BALLS} end`), "データベースの、点の上限がちがう");
  });

  if (bad.length) {
    console.error(`\n× ${bad.length}こ だめだった`);
    for (const b of bad) console.error("  ・" + b);
    process.exit(1);
  }
  console.log(`\nぜんぶ通った（${checks}こ）`);
}

if (cmd === "verify") {
  verify();
} else if (cmd === "map") {
  for (const speed of [70, 110, 150]) {
    console.log(`\n球速 ${speed}（かんたん・ど真ん中・木のバット）。上から、ずれ ÷ ファウルまで の割合`);
    for (const n of [-1, -0.8, -0.6, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 1]) {
      const cells = [0.55, 0.65, 0.77, 0.9, 1.02].map((y) => {
        const r = swing({ kind: "straight", speed, x: 0, y, gold: false }, n * C.FAIR_WINDOW);
        return `${r.contact.launch.ev.toFixed(0)}km ${r.contact.launch.la.toFixed(0)}° ${r.flight.carry.toFixed(0)}m${r.flight.homer ? "HR" : r.flight.caught ? "犬" : "  "}${r.flight.hits.length ? "*" : " "}`.padEnd(20);
      });
      console.log(String(n).padStart(5), cells.join(""));
    }
  }
} else if (cmd === "bots") {
  const people = Number(args[0]) || 120;
  const modes = args[1] ? [args[1]] : ["self", "auto"];
  const style = W.swingOf(args[2] || "normal");
  for (const mode of modes) {
    console.log(`\n== ${mode === "auto" ? "かんたん" : `ねらって打つ・${style.name}`} ==`);
    for (const cage of G.CAGES) {
      const aims = []; // 目標のわりあい（はじめての人の85%が銅・ふつうの人の70%が銀・じょうずな人の半分が金・名人の半分がプラチナ）になる点
      for (const [name, skill] of Object.entries(SKILLS)) {
        const rng = G.createRng(G.hashText(cage.id + name + mode));
        const games = Array.from({ length: people }, (_, i) => playGame(cage, G.cagePitches(cage, i * 7919 + 1, C.GAME_BALLS), skill, rng, { mode, style }));
        const totals = games.map((g) => g.reduce((s, r) => s + r.points, 0)).sort((a, b) => a - b);
        const rate = (kind) => mean(games.map((g) => g.filter((r) => r.kind === kind).length));
        const medal = cage.medals.map((m) => pct(totals.filter((t) => t >= m).length / people));
        const q = (k) => String(totals[Math.floor(people * k)]).padStart(6);
        aims.push(totals[Math.floor(people * [0.15, 0.3, 0.5, 0.5][aims.length])]);
        console.log(`${cage.label.padEnd(4)} ${name.padEnd(4, "　")} 平均${String(Math.round(mean(totals))).padStart(6)} 中央${q(0.5)} 上10%${q(0.9)} | HR ${rate("homer").toFixed(1).padStart(4)} 長打${rate("long").toFixed(1).padStart(4)} ヒット${rate("hit").toFixed(1).padStart(4)} フライ${rate("fly").toFixed(1)} ゴロ${rate("ground").toFixed(1)} ファウル${rate("foul").toFixed(1).padStart(4)} 空振り${rate("miss").toFixed(1).padStart(4)} | 的${mean(games.map((g) => g.reduce((s, r) => s + r.hits.length, 0))).toFixed(1)} 最長${Math.max(...games.flat().map((r) => r.carry)).toFixed(0)}m メダル${medal.join("")}`);
      }
      if (mode === "self" && style.id === "normal") console.log(`     メダルの点の目安 ${aims.map((v) => v.toLocaleString("ja-JP")).join("／")}（いまは ${cage.medals.map((v) => v.toLocaleString("ja-JP")).join("／")}）`);
    }
  }
  console.log("\n== バットのちがい（ふつうの腕前・110km/h） ==");
  for (const b of B.BATS) {
    const row = modes.map((mode) => {
      const rng = G.createRng(5);
      const cage = G.cageOf("c110");
      return Math.round(mean(Array.from({ length: people }, (_, i) => playGame(cage, G.cagePitches(cage, i + 1, C.GAME_BALLS), SKILLS.ふつう, rng, { mode, style, bat: b }).reduce((s, r) => s + r.points, 0))));
    });
    console.log(b.name.padEnd(8, "　"), modes.map((m, i) => `${m} ${row[i]}`).join("  "));
  }
  console.log("\n== ホームランダービー ==");
  for (const mode of modes) for (const [name, skill] of Object.entries(SKILLS)) {
    const rng = G.createRng(9);
    const out = Array.from({ length: people }, (_, g) => {
      let homers = 0;
      let run = S.NEW_RUN;
      const balls = [];
      while (S.derbyOuts(balls) < (mode === "auto" ? C.DERBY_OUTS_EASY : C.DERBY_OUTS) && balls.length < 400) {
        const pitch = G.derbyPitch(g, balls.length, homers);
        const p = playPitch(pitch, skill, rng, { mode, style, window: G.derbyWindow(homers) });
        const scored = p?.out ? S.scoreHit(pitch, p.out.contact, p.out.flight, p.err, run, mode) : S.scoreMiss(pitch, p?.err ?? null, run);
        run = scored.run;
        balls.push(scored.result);
        homers += scored.result.kind === "homer";
      }
      return homers;
    }).sort((a, b) => a - b);
    console.log(mode, name, `メダル${G.DERBY_MEDALS.map((m) => pct(out.filter((h) => h >= m).length / people)).join("")} 平均${mean(out).toFixed(1)}本 中央${out[Math.floor(people / 2)]} 上10%${out[Math.floor(people * 0.9)]} 最高${out.at(-1)}`);
  }
} else if (cmd === "spray") {
  // ホームランが、どの向きへ・どんな高さで飛ぶか
  const people = Number(args[0]) || 60;
  const mode = args[1] || "self";
  const style = W.swingOf(args[2] || "normal");
  for (const cage of G.CAGES) for (const [name, skill] of Object.entries(SKILLS)) {
    const rng = G.createRng(G.hashText(cage.id + name + mode));
    const all = Array.from({ length: people }, (_, i) => playGame(cage, G.cagePitches(cage, i * 7919 + 1, C.GAME_BALLS), skill, rng, { mode, style })).flat();
    const hr = all.filter((r) => r.kind === "homer");
    const deg = hr.map((r) => (Math.atan2(r.land.x, -r.land.z) * 180) / Math.PI);
    const part = (from, to) => pct(deg.filter((d) => d >= from && d < to).length / (hr.length || 1));
    const wide = all.filter((r) => r.wide).length / people;
    console.log(`${cage.label.padEnd(4)} ${name.padEnd(4, "　")} HR ${(hr.length / people).toFixed(1).padStart(4)}本 | 左はし${part(-90, -27)} 左中間${part(-27, -9)} まんなか${part(-9, 9)} 右中間${part(9, 27)} 右はし${part(27, 90)} | ライナー${pct(hr.filter((r) => r.apex <= R.LINER_HEIGHT).length / (hr.length || 1))} 高い${pct(hr.filter((r) => r.apex >= R.MOON_HEIGHT).length / (hr.length || 1))} 広角${wide.toFixed(2)}回`);
  }
} else if (cmd === "swings") {
  // 振りかた3つの、腕前ごとの平均点・ホームラン・空振り
  const people = Number(args[0]) || 60;
  for (const cage of G.CAGES) for (const [name, skill] of Object.entries(SKILLS)) {
    const cells = W.SWINGS.map((style) => {
      const rng = G.createRng(G.hashText(cage.id + name));
      const games = Array.from({ length: people }, (_, i) => playGame(cage, G.cagePitches(cage, i * 7919 + 1, C.GAME_BALLS), skill, rng, { mode: "self", style }));
      const rate = (kind) => mean(games.map((g) => g.filter((r) => r.kind === kind).length)).toFixed(1);
      return `${style.name} ${String(Math.round(mean(games.map((g) => R.sumPoints(g))))).padStart(6)}点 HR${rate("homer").padStart(4)} 空振り${rate("miss").padStart(4)}`;
    });
    console.log(`${cage.label.padEnd(4)} ${name.padEnd(4, "　")} ${cells.join(" ｜ ")}`);
  }
} else if (cmd === "bats") {
  // バットごとの、腕前ごとの平均点・ホームラン・空振りと、いちばんいい当たりの飛距離。どれか1本だけがいつも得、にならないように
  const people = Number(args[0]) || 60;
  const mode = args[1] === "auto" ? "auto" : "self";
  const style = W.swingOf(mode === "auto" ? "normal" : args[1] || "normal");
  const cages = args.length > 2 ? args.slice(2) : ["c70", "c110", "c150"];
  const farthest = (b, speed) => {
    let far = 0;
    for (let up = 0; up <= 0.05; up += 0.002) far = Math.max(far, swing({ kind: "straight", speed, x: 0, y: 0.8, gold: false }, 0, { mode, bat: b, style, aim: { x: 0, y: 0.8 - up } })?.flight.carry ?? 0);
    return far.toFixed(0);
  };
  for (const id of cages) {
    const cage = G.cageOf(id);
    console.log(`\n${cage.label}・${mode === "auto" ? "かんたん" : style.name}（平均点・ホームラン・空振り）\n${"".padEnd(8, "　")}\t${Object.keys(SKILLS).join("\t\t")}\t\tいちばんいい当たり`);
    for (const b of B.BATS) {
      const cells = Object.entries(SKILLS).map(([name, skill]) => {
        const rng = G.createRng(G.hashText(cage.id + name));
        const games = Array.from({ length: people }, (_, i) => playGame(cage, G.cagePitches(cage, i * 7919 + 1, C.GAME_BALLS), skill, rng, { mode, style, bat: b }));
        const rate = (kind) => mean(games.map((g) => g.filter((r) => r.kind === kind).length)).toFixed(1);
        return `${Math.round(mean(games.map((g) => R.sumPoints(g))))} ${rate("homer")} ${rate("miss")}`;
      });
      console.log(`${b.name.padEnd(8, "　")}\t${cells.join("\t")}\t${farthest(b, Number(cage.id.slice(1)) || 110)}m`);
    }
  }
} else if (cmd === "targets") {
  // ほんとうのスイング（かんたん）だけで、的に当たるか。ずれと球の高さをぜんぶためす
  const TRY = 34;
  for (const name of args.length ? args : ["wood", "kanabo"]) {
    const b = B.batOf(name);
    const found = Object.fromEntries(C.TARGETS.map((t) => [t.id, { hit: 0, from: 9, to: -9 }]));
    let all = 0;
    for (const speed of [70, 110, 150]) for (const x of [-0.2, 0, 0.2]) for (let i = -TRY; i <= TRY; i += 1) for (const y of [0.5, 0.64, 0.77, 0.9, 1.04]) for (let c = 0; c < 2; c += 1) {
      const n = (i / TRY) * 0.99;
      const r = swing({ kind: "straight", speed, x, y, gold: false }, n * K.fairWindow(1, b, plain), { bat: b, clock: c * 5.7 + i });
      all += 1;
      for (const id of r.flight.hits) {
        const f = found[id];
        f.hit += 1;
        f.from = Math.min(f.from, n);
        f.to = Math.max(f.to, n);
      }
    }
    console.log(`\n${b.name}（フェアの打球 ${all}本のうち）`);
    for (const t of C.TARGETS) {
      const f = found[t.id];
      console.log(t.name.padEnd(12, "　"), `${((f.hit / all) * 100).toFixed(2)}%`.padStart(7), f.hit ? `ずれ ${f.from.toFixed(2)}〜${f.to.toFixed(2)}` : "とどかない");
    }
  }
}
