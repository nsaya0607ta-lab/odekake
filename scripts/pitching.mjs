#!/usr/bin/env node
/**
 * わんこバッティングセンター「ピッチャー」の道具箱（確かめ・バランス）
 * =============================================================
 *   node scripts/pitching.mjs verify             … 決まりごとを確かめる（数字を変えたら必ず）
 *   node scripts/pitching.mjs bots [試合数(150)] [腕前] … 3つの腕前のボットに投げさせて、失点・三振・ヒットなどの平均を出す
 *   node scripts/pitching.mjs tricks [試合数(150)] … 同じ球ばかり投げるなどの、ずるい投げかたの強さ
 *   node scripts/pitching.mjs games [試合数(80)] [回(3)] [腕前|all] [バットのid] … CPU との試合（表は投げる・裏は打つ）。勝率・得点・失点・ホームランなど
 *   node scripts/pitching.mjs forms [試合数(150)] … 投げかた3つ（オーバー・サイド・アンダー）の強さ
 *   node scripts/pitching.mjs show [チーム] [種] … 1試合の、1球ごとの記録を読む
 */
import { load } from "./lib/load-ts.mjs";

const dir = "lib/games/batting/pitching/";
const T = await load(`${dir}throwing.ts`);
const A = await load(`${dir}teams.ts`);
const M = await load(`${dir}match.ts`);
const F = await load(`${dir}field.ts`);
const D = await load(`${dir}defense.ts`);
const B = await load(`${dir}batter-ai.ts`);
const R = await load(`${dir}record.ts`);
const P = await load(`${dir}pitcher-ai.ts`);
const H = await load(`${dir}hands.ts`);
const G = await load(`${dir}game.ts`);
const GR = await load(`${dir}game-record.ts`);
const L = await load(`${dir}game-log.ts`);
const { batOf } = await load("lib/games/batting/bats.ts");
const { swingOf } = await load("lib/games/batting/swings.ts");
const K = await load("lib/games/batting/contact.ts");
const C = await load("lib/games/batting/config.ts");
const { createRng } = await load("lib/games/batting/cages.ts");
const { fly, flightAt } = await load("lib/games/batting/flight.ts");
const { pitchAt, pitchTime, markAt } = await load("lib/games/batting/pitch.ts");
const { emptySave, parseSave, stringifySave } = await load("lib/games/batting/progress.ts");

const [cmd = "bots", ...args] = process.argv.slice(2);
const ALL = T.THROWS.map((t) => t.id);
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const pick = (r, list) => list[Math.floor(r() * list.length)];

/** 投げる腕前。sigma はリリースのぶれ（秒） */
export const BOTS = {
  はじめて: { sigma: 0.055, bias: 0.012, kinds: 4, plan: (m, r) => ({ kind: r() < 0.5 ? "straight" : pick(r, m.kinds), aim: { x: (r() - 0.5) * 0.62, y: 0.46 + r() * 0.62 } }) },
  ふつう: {
    sigma: 0.034, bias: 0.004, kinds: 5,
    plan: (m, r) => {
      const two = m.strikes === 2 && m.balls < 3;
      const behind = m.balls >= 3;
      const kind = r() < 0.42 ? "straight" : pick(r, m.kinds.filter((k) => k !== "slow"));
      const s = r() < 0.5 ? -1 : 1;
      const wide = behind ? 0.17 : two ? 0.33 : 0.25;
      return { kind, aim: { x: s * wide, y: behind ? 0.75 : r() < 0.65 ? 0.48 : 1.03 } };
    },
  },
  じょうず: {
    sigma: 0.021, bias: 0, kinds: 7,
    plan: (m, r) => {
      const g = M.guessOf(m);
      const last = m.past[m.past.length - 1];
      const two = m.strikes === 2 && m.balls < 3;
      const behind = m.balls >= 3;
      const slow = g.show ? g.pace === "fast" : last?.now ? T.throwOf(last.kind).speed > 122 ? r() < 0.55 : r() < 0.25 : r() < 0.4;
      const fast = ["straight", "straight", "slider", "shoot"];
      const off = ["curve", "change", "change"];
      let kind = pick(r, slow ? off : fast);
      if (two && r() < 0.5) kind = pick(r, ["fork", "slider"]);
      if (behind) kind = slow ? "change" : "straight";
      if (!m.kinds.includes(kind)) kind = "straight";
      const love = M.batterOf(m).love;
      const s = love.x > 0.02 ? -1 : love.x < -0.02 ? 1 : r() < 0.5 ? -1 : 1;
      const low = love.y < -0.05 ? r() < 0.4 : r() < 0.8;
      if (two && kind === "fork") return { kind, aim: { x: s * 0.1, y: 0.36 } };
      if (two && kind === "slider") return { kind, aim: { x: (m.hand === "right" ? 1 : -1) * 0.36, y: 0.52 } };
      return { kind, aim: { x: s * (behind ? 0.19 : 0.27), y: low ? 0.47 : 1.05 } };
    },
  },
};

/** ずるい投げかた：どれか1つだけが強いと、ゲームがつまらない（どれも「ふつう」より、ずっとよくならないように） */
const only = (kind, x, y) => ({ sigma: 0.021, bias: 0, kinds: 7, plan: () => ({ kind, aim: { x, y } }) });
export const TRICKS = {
  まっすぐ外低: only("straight", 0.27, 0.46),
  まっすぐ内高: only("straight", -0.27, 1.06),
  超スロー中: only("slow", 0, 0.75),
  超スロー低: only("slow", 0.1, 0.47),
  フォークだけ: only("fork", 0, 0.42),
  フォーク低め: only("fork", 0, 0.3),
  スライダー外: only("slider", 0.33, 0.55),
  カーブ低: only("curve", 0.2, 0.44),
  チェンジ低: only("change", -0.1, 0.44),
  シュート内: only("shoot", -0.3, 0.55),
  ボール球: only("slider", 0.45, 0.4),
  まんなか: only("straight", 0, 0.77),
};

export function playMatch(team, seed, bot, onTurn, form = "over") {
  const r = createRng(seed * 7919 + 13);
  let m = M.newMatch(team, seed, "right", ALL.slice(0, bot.kinds), { form });
  let n = 0;
  while (!m.over && n < 400) {
    const { kind, aim } = bot.plan(m, r);
    const err = bot.bias + gauss(r) * bot.sigma;
    const out = M.throwPitch(m, { kind, aim, err: Math.abs(err) > T.TOO_LATE ? null : err });
    onTurn?.(out.turn, m, out.match);
    m = out.match;
    n += 1;
  }
  return m;
}

/* ---------- CPU との試合：打つほうのボット ---------- */

/** 打つ腕前。はじめの8つは scripts/batting.mjs の SKILLS と同じ。chase は、ボール球を振ってしまう度合い */
export const BATS = {
  はじめて: { sd: 0.05, bias: 0.012, aim: 0.048, course: 0, low: 0, lag: 0.2, read: 0, chase: 0.55, bat: "wood" },
  ふつう: { sd: 0.032, bias: 0.004, aim: 0.032, course: 0.3, low: 0.5, lag: 0.17, read: 0.35, chase: 0.34, bat: "metal" },
  じょうず: { sd: 0.021, bias: 0, aim: 0.021, course: 0.65, low: 0.8, lag: 0.15, read: 0.65, chase: 0.17, bat: "bone" },
};
const outside = (x, y) => Math.max(Math.abs(x) - T.FRAME.x, T.FRAME.low - y, y - T.FRAME.high);

/** 1球に、どう振るか。見のがすときは null */
function hitter(pitch, m, k, r, last) {
  const time = pitchTime(pitch);
  const style = m.strikes === 2 ? "meet" : "normal";
  const batter = M.batterOf(m);
  const wide = K.fairWindow(H.matchWindow(pitch, batter), batOf(k.bat), swingOf(style));
  const jump = last ? Math.sign(pitch.speed - last.speed) * Math.min(1, Math.max(0, Math.abs(pitch.speed - last.speed) - 30) / 50) : 0;
  const wobble = (0.82 + 0.18 * (pitch.speed / 100)) * (pitch.kind === "straight" ? 1 : 1.18);
  const err = K.bestTiming(pitch, "right") * wide * k.course + k.bias + (gauss(r) * (1 + 0.3 * Math.abs(jump)) + 0.6 * jump) * k.sd * wobble;
  const seen = markAt(pitch, time + err - C.SWING_LEAD - k.lag);
  const at = { x: seen.x + (pitch.x - seen.x) * k.read, y: seen.y + (pitch.y - seen.y) * k.read };
  // 見きわめ：ボールに見えたら見おくる（うまい人ほど、よく見える）
  const out = outside(at.x + gauss(r) * k.aim, at.y + gauss(r) * k.aim);
  const want = out > 0 ? (m.strikes === 2 ? 1.3 : 1) * k.chase * Math.exp(-out / 0.12) : m.strikes === 2 ? 0.96 : m.balls === 3 ? 0.6 : 0.74;
  if (r() > want) return null;
  const late = k.aim * (0.7 + 0.3 * (pitch.speed / 100));
  const pull = Math.min(0.5, late * 5);
  return { err, aim: { x: at.x * (1 - pull) + gauss(r) * late * 1.3, y: at.y + (0.77 - at.y) * pull - C.BEST_DY * k.low + gauss(r) * late }, swing: style };
}

/** 1試合。name は腕前（投げるのも打つのも同じ腕前）。batId を入れると、そのバットを使う */
export function playGame(foe, seed, name, innings = 3, onTurn, form = "over", batId = BATS[name].bat) {
  const r = createRng(seed * 6151 + 29);
  const bot = BOTS[name];
  const bat = { ...BATS[name], bat: batId };
  const ace = A.teamOf(foe).ace;
  let g = G.newGame({ foe, seed, innings, hand: "right", form, kinds: ALL.slice(0, bot.kinds) });
  const log = { v: L.LOG_VERSION, setup: { foe, seed, innings, hand: "right", form, kinds: ALL.slice(0, bot.kinds) }, bats: { mode: "self", hand: "right", bat: bat.bat }, moves: [] };
  let d = GR.newGameDiary();
  const thrown = [];
  let n = 0;
  while (!g.end && n < 900) {
    const m = G.nowOf(g);
    let out;
    if (g.half === "top") {
      const { kind, aim } = bot.plan(m, r);
      const err = bot.bias + gauss(r) * bot.sigma;
      const move = { kind, aim, err: Math.abs(err) > T.TOO_LATE ? null : err };
      log.moves.push(move);
      out = M.throwPitch(m, move);
    } else {
      const sign = P.callPitch(ace, m, thrown);
      const { pitch } = M.pitchOf(m, sign);
      const swing = hitter(pitch, m, bat, r, m.past[m.past.length - 1]);
      log.moves.push(swing);
      out = M.throwPitch(m, sign, (p) => H.swung(p, swing, M.batterOf(m), { hand: "right", mode: "self", bat: batOf(bat.bat) }));
      thrown.push(out.turn);
    }
    const next = G.advance(g, out.match, out.turn);
    d = GR.noteGame(d, g, out.turn, next);
    onTurn?.(out.turn, g, next);
    g = next;
    n += 1;
  }
  return { g, d, n, log };
}

/** 項目のならび順によらずに比べるための文字 */
const sorted = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/* ---------- 決まりごとの確かめ ---------- */

function verify() {
  let ok = 0;
  const bad = [];
  const check = (good, text) => (good ? (ok += 1) : bad.push(text));
  const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

  /* 球：ねらった所を通る・はなす場所・左投げは左右が反対 */
  for (const t of T.THROWS) for (const aim of [{ x: 0, y: 0.77 }, { x: 0.3, y: 0.43 }, { x: -0.3, y: 1.11 }]) {
    const base = { kind: t.id, aim, stamina: 1 };
    const right = T.throwBall({ ...base, err: 0, hand: "right" });
    check(right.grade === "perfect" && right.miss === 0 && near(right.pitch.x, aim.x) && near(right.pitch.y, aim.y), `${t.id} ぴったりは、ねらいどおり`);
    const end = pitchAt(right.pitch, pitchTime(right.pitch));
    check(near(end.x, aim.x, 1e-6) && near(end.y, aim.y, 1e-6), `${t.id} ホームの上で、ねらった所を通る`);
    const from = pitchAt(right.pitch, 0);
    check(near(from.x, T.HAND.x) && near(from.y, T.HAND.y) && near(from.z, T.HAND.z), `${t.id} 手からはなれる`);
    const last = markAt(right.pitch, pitchTime(right.pitch));
    check(near(last.x, aim.x, 1e-6) && near(last.y, aim.y, 1e-6), `${t.id} しるしも、同じ所へ`);
    const left = T.throwBall({ ...base, aim: { x: -aim.x, y: aim.y }, err: 0, hand: "left" });
    for (const k of [0, 0.3, 0.6, 0.9, 1]) {
      const a = pitchAt(right.pitch, pitchTime(right.pitch) * k);
      const b = pitchAt(left.pitch, pitchTime(left.pitch) * k);
      check(near(a.x, -b.x, 1e-9) && near(a.y, b.y, 1e-9), `${t.id} 左投げは、右投げのうらがえし`);
    }
    const good = T.throwBall({ ...base, err: T.RELEASE_WINDOW * 0.5, hand: "right" });
    check(right.pitch.speed > good.pitch.speed && right.pitch.bend.x > good.pitch.bend.x, `${t.id} ぴったりは、速くて、よく曲がる`);
    let far = 0;
    for (let e = 0; e <= T.RELEASE_WINDOW; e += 0.004) {
      const late = T.throwBall({ ...base, err: e, hand: "right" });
      const early = T.throwBall({ ...base, err: -e, hand: "right" });
      check(late.miss >= far - 1e-9 && near(late.miss, early.miss), `${t.id} ずれるほど、遠くへそれる`);
      check(late.pitch.y <= aim.y + 1e-9 && early.pitch.y >= aim.y - 1e-9, `${t.id} 早いと高め、おそいと低め`);
      far = late.miss;
    }
    const wild = T.throwBall({ ...base, err: null, hand: "right" });
    check(wild.grade === "wild" && Math.hypot(wild.pitch.x, wild.pitch.y - 0.8) < 0.36, `${t.id} すっぽぬけは、まんなかのほうへ`);
    check(T.windupTime(t.id, false) > 0.9 && T.windupTime(t.id, false) < 1.5 && T.windupTime(t.id, true) < T.windupTime(t.id, false), `${t.id} ふりかぶる長さ`);
  }
  check(T.releaseWindow(0.2) < T.releaseWindow(1), "つかれると、タイミングがきびしくなる");
  check(T.THROWS.filter((t) => t.need === 0).length === 4 && T.THROWS.every((t) => t.need <= R.PITCHER_STAMPS.length), "はじめは4球種。ほかは、スタンプでおぼえる");

  /* チーム */
  const names = A.TEAMS.flatMap((t) => t.lineup.map((b) => b.name));
  check(new Set(names).size === names.length, "選手の名前は、みんなちがう");
  for (const t of A.TEAMS) {
    check(t.lineup.length === 9 && t.medals[0] > t.medals[1] && t.medals[1] > t.medals[2] && t.medals[2] >= 0, `${t.id} 9人・メダルの順`);
    check(t.lineup.every((b) => Object.values(b.stats).every((v) => v >= 0 && v <= 1) && b.honest >= 0 && b.honest <= 1), `${t.id} とくいの数字は 0〜1`);
  }

  /* 守備：いろいろな打球と、いろいろなランナー */
  const reached = { t: 0, n: 0 };
  let n = 0;
  for (let ev = 40; ev <= 170; ev += 13) for (let la = -30; la <= 75; la += 7) for (let spray = -62; spray <= 62; spray += 15.5) {
    const flight = fly({ ev, la, spray, spin: Math.max(-1500, Math.min(3200, la * 80)), side: spray * 12 }, { x: 0, y: 0.8, z: 0.12 }, { wind: { x: 0, z: 0 }, clock: 0, plain: true });
    n += 1;
    const outs = n % 3;
    const on = n % 8;
    const bases = [0, 1, 2].map((i) => (on & (1 << i) ? { id: 20 + i, legs: ((n * 7 + i * 3) % 10) / 10 } : null));
    const batter = { id: 3, legs: (n % 10) / 10 };
    const p = D.runPlay(flight, { outs, bases, batter });
    const tag = `打球 ev${ev} la${la} sp${spray} ${outs}死 塁${on} ${p.kind}`;
    if (p.kind === "foul") {
      check(p.outs.length === 0 && p.score === 0 && !p.hit, `${tag} ファウルでは、なにもおきない`);
      continue;
    }
    // 人が消えたり、ふえたりしない：打者＋ランナー ＝ アウト＋点＋塁にのこる
    const total = 1 + bases.filter(Boolean).length;
    const left = p.after.filter(Boolean);
    const ended = outs + p.outs.length >= 3;
    if (!ended) check(p.outs.length + p.score + left.length === total, `${tag} 人数が合わない（アウト${p.outs.length} 点${p.score} 塁${left.length} / ${total}）`);
    else check(p.outs.length + p.score + left.length <= total, `${tag} 人がふえた`);
    check(outs + p.outs.length <= 3, `${tag} アウトは3つまで`);
    check(new Set(left.map((r) => r.id)).size === left.length, `${tag} 同じ人が、2つの塁にいる`);
    check([p.at.t, p.at.x, p.at.z, p.end, ...p.tosses.flatMap((s) => [s.t0, s.t1, s.a.x, s.b.z])].every(Number.isFinite), `${tag} 数でないもの`);
    if (p.kind === "homer") check(p.score === total && p.hit === 4 && !p.outs.length, `${tag} ホームランは、みんなかえる`);
    // 時間が、前後しない
    let t = p.at.t;
    for (const s of p.tosses) {
      check(s.t0 >= t - 1e-6 && s.t1 > s.t0, `${tag} 送球の時間がもどった`);
      const v = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) / (s.t1 - s.t0);
      check(v < 48, `${tag} 送球が速すぎる ${v.toFixed(1)}m/s`);
      t = s.t1;
    }
    for (const id of F.POSITIONS) {
      const keys = p.moves[id];
      for (let i = 1; i < keys.length; i += 1) {
        const d = Math.hypot(keys[i].x - keys[i - 1].x, keys[i].z - keys[i - 1].z);
        check(keys[i].t >= keys[i - 1].t - 1e-9, `${tag} ${id} の時間がもどった`);
        if (d > 0.5) check(d / Math.max(1e-6, keys[i].t - keys[i - 1].t) < 10.5, `${tag} ${id} が速すぎる ${(d / (keys[i].t - keys[i - 1].t)).toFixed(1)}m/s`);
      }
    }
    for (const r of p.runs) for (let i = 1; i < r.path.length; i += 1) {
      const d = Math.hypot(r.path[i].x - r.path[i - 1].x, r.path[i].z - r.path[i - 1].z);
      check(r.path[i].t >= r.path[i - 1].t - 1e-9 && (d < 0.5 || d / Math.max(1e-6, r.path[i].t - r.path[i - 1].t) < 11), `${tag} ランナーが速すぎる`);
    }
    // 捕る人は、球のところにいる。球は、とぎれずに動く
    if (p.by) {
      const man = D.along(p.moves[p.by], p.at.t, { x: 0, z: 0 });
      check(Math.hypot(man.x - p.at.x, man.z - p.at.z) < 1.6, `${tag} 捕る人が、球からはなれている ${Math.hypot(man.x - p.at.x, man.z - p.at.z).toFixed(2)}m`);
      const a = flightAt(flight, p.at.t, { x: 0, y: 0, z: 0 });
      check(Math.hypot(a.x - p.at.x, a.z - p.at.z) < 1.6, `${tag} 捕った場所が、打球の上にない`);
      if (p.outs.length && p.tosses.length) (reached.t += p.outs[0].t), (reached.n += 1);
    }
    let was = D.ballAt(p, flight, 0.02, { x: 0, y: 0, z: 0 });
    for (let s = 0.05; s < Math.min(p.end, 14); s += 0.03) {
      const now = D.ballAt(p, flight, s, { x: 0, y: 0, z: 0 });
      check(Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) < 2.6, `${tag} 球がとんだ t=${s.toFixed(2)}`);
      was = now;
    }
  }
  check(reached.n > 50, "ゴロで、アウトが取れる");

  /* 試合：同じ種なら同じ試合・カウントと点のつじつま・もとの状況を変えない */
  for (const team of A.TEAMS) for (const [name, bot] of Object.entries(BOTS)) for (let seed = 1; seed <= 6; seed += 1) {
    const tag = `${team.id} ${name} 種${seed}`;
    const seen = [];
    let runs = 0;
    let pitches = 0;
    const m = playMatch(team.id, seed, bot, (t) => {
      seen.push(`${t.call}${t.finish}${t.pitch.x.toFixed(6)}${t.play?.name ?? ""}`);
      runs += t.scored;
      pitches += 1;
      check(t.before.balls <= 3 && t.before.strikes <= 2 && t.before.outs <= 2, `${tag} カウントがおかしい`);
      check((t.call === "inplay") === !!(t.play && t.play.kind !== "foul"), `${tag} 打球とコール`);
      check(t.call !== "strike" || T.isStrike(t.pitch), `${tag} ボール球の見のがしは、ボール`);
      check(t.call !== "ball" || (!T.isStrike(t.pitch) && !t.reaction.swing), `${tag} ストライクの見のがしは、ストライク`);
      check(Number.isFinite(t.pitch.speed) && t.pitch.speed > 50 && t.pitch.speed <= 146, `${tag} 球速 ${t.pitch.speed}`);
      check(typeof R.turnNote(t) === "string" && !/undefined|NaN/.test(R.turnNote(t)), `${tag} ひとこと`);
    });
    check(m.runs === runs && m.line.reduce((a, b) => a + b, 0) === runs && m.tally.pitches === pitches, `${tag} 点と球数の合計`);
    check(m.over && (m.runs >= M.MERCY || m.line.length === M.INNINGS), `${tag} 3回で終わる`);
    check(m.stamina >= 0 && m.stamina <= 1, `${tag} スタミナ`);
    const twice = [];
    playMatch(team.id, seed, bot, (t) => twice.push(`${t.call}${t.finish}${t.pitch.x.toFixed(6)}${t.play?.name ?? ""}`));
    check(seen.join() === twice.join(), `${tag} 同じ種なら、同じ試合`);
  }
  {
    const m = M.newMatch("tora", 9, "right", ALL);
    const before = JSON.stringify(m);
    M.throwPitch(m, { kind: "straight", aim: { x: 0, y: 0.8 }, err: 0 });
    check(JSON.stringify(m) === before, "投げても、もとの状況は変わらない");
    check(JSON.stringify(M.guessOf(m)) === JSON.stringify(M.guessOf(m)), "待っている球は、なんど見ても同じ");
    // 人の打者（対戦）を入れられる
    const { turn } = M.throwPitch(m, { kind: "straight", aim: { x: 0, y: 0.8 }, err: 0 }, () => ({ swing: null, contact: null }));
    check(turn.call === "strike", "打者を差しかえると、その人の振りで決まる");
    check(B.paceOf("straight") === "fast" && B.paceOf("curve") === "slow", "速い球とおそい球");
  }
  // フォアボールのおし出し
  for (let on = 0; on < 8; on += 1) {
    const bases = [0, 1, 2].map((i) => (on & (1 << i) ? { id: 20 + i, legs: 0.5 } : null));
    const { match, turn } = M.throwPitch({ ...M.newMatch("neko", 1, "right", ALL), balls: 3, bases }, { kind: "straight", aim: { x: 0.45, y: 1.3 }, err: 0 }, () => ({ swing: null, contact: null }));
    check(turn.finish === "walk" && match.bases.filter(Boolean).length + turn.scored === bases.filter(Boolean).length + 1 && turn.scored === (on === 7 ? 1 : 0), `フォアボール 塁${on}`);
    check(match.bases[0]?.id === 0, `フォアボール 塁${on}：打者は1塁へ`);
  }

  /* 記録：行って帰ってきても同じ・こわれていても動く */
  let save = R.emptyPitcher();
  for (let i = 0; i < 24; i += 1) {
    let d = R.newDiary();
    const m = playMatch(A.TEAMS[i % 5].id, 40 + i, BOTS["じょうず"], (t) => (d = R.note(d, t)));
    const was = save;
    const rep = R.recordMatch(save, m, d);
    save = rep.save;
    check(was.stamps.every((s) => save.stamps.includes(s)) && save.stamps.length === was.stamps.length + rep.newStamps.length, "スタンプは、へらない");
    const r = save.teams[m.team];
    check(r.runs <= m.runs && (!was.teams[m.team] || r.runs <= was.teams[m.team].runs), "ベストは、わるくならない");
    check(R.knownKinds(save).length >= R.knownKinds(was).length, "おぼえた球は、わすれない");
    check(!/undefined|NaN/.test(R.pitcherAdvice(m, [])), "ひとこと");
    check(d.book.length === d.book.filter((b) => b.what && b.name).length && d.book.length >= 9, "打席ごとの記録");
  }
  const all = parseSave(stringifySave({ ...emptySave(), pitcher: { ...save, hand: "left", ease: true, team: "tora", seen: true } }));
  check(JSON.stringify(all.pitcher) === JSON.stringify({ ...save, hand: "left", ease: true, team: "tora", seen: true }), "記録の往復");
  for (const raw of [undefined, null, 3, "x", [], { teams: 3, stamps: "p-look", hand: 1, total: [] }, { teams: { neko: { runs: "a", plays: 2 }, zzz: { runs: 1, plays: 1 } }, stamps: ["p-look", "zzz", 4], team: "zzz", total: { games: -3, pitches: 1e99 } }]) {
    const p = R.parsePitcher(raw);
    check(p.team === "neko" && p.hand === "right" && p.stamps.every((s) => R.pitcherStampOf(s)) && Object.keys(p.teams).length === 0 && p.total.games === 0, `こわれた記録 ${JSON.stringify(raw)}`);
  }
  check(JSON.stringify(parseSave(JSON.stringify({ v: 2 })).pitcher) === JSON.stringify(R.emptyPitcher()), "前の記録（ピッチャーなし）も読める");
  check(new Set(R.PITCHER_STAMPS.map((s) => s.id)).size === R.PITCHER_STAMPS.length, "スタンプの id は、みんなちがう");

  /* バランス：うまいほど点を取られない・同じ球ばかりより、まぜるほうがいい（数字は bots・tricks で見る） */
  const lost = (team, bot, games = 40, form = "over") => {
    let r = 0;
    for (let i = 0; i < games; i += 1) r += playMatch(team, 500 + i, bot, null, form).runs;
    return r / games;
  };
  for (const team of ["shiba", "kuma", "tora"]) {
    const [a, b, c] = Object.values(BOTS).map((x) => lost(team, x));
    check(a > b * 1.1 && b > c, `${team} うまいほど、点を取られない（${a.toFixed(2)} / ${b.toFixed(2)} / ${c.toFixed(2)}）`);
  }
  const mixed = lost("tora", BOTS["じょうず"]);
  for (const [name, bot] of Object.entries(TRICKS)) {
    const v = lost("tora", bot);
    check(v > mixed, `とらの穴に「${name}」が強すぎる（${v.toFixed(2)} ／ まぜると ${mixed.toFixed(2)}）`);
  }

  /* 投げかた：どれでも、ねらったところに来る。どれか1つが、いつも得にはならない */
  for (const { id } of T.FORMS) for (const hand of ["right", "left"]) for (const kind of ALL) {
    const { pitch } = T.throwBall({ kind, aim: { x: 0.2, y: 0.5 }, err: 0, stamina: 1, hand, form: id });
    const end = pitchAt(pitch, pitchTime(pitch), { x: 0, y: 0, z: 0 });
    check(Math.abs(end.x - 0.2) < 0.02 && Math.abs(end.y - 0.5) < 0.02 && Math.abs(end.z) < 0.02, `${id} ${hand} ${kind} が、ねらったところに来ない（${end.x.toFixed(2)}, ${end.y.toFixed(2)}, ${end.z.toFixed(2)}）`);
  }
  for (const name of ["ふつう", "じょうず"]) {
    const by = T.FORMS.map((f) => ["shiba", "kuma", "tora"].reduce((n, team) => n + lost(team, BOTS[name], 60, f.id), 0));
    check(Math.max(...by) < Math.min(...by) * 1.4, `${name}：投げかたで、差がつきすぎる（${by.map((v) => v.toFixed(2)).join(" / ")}）`);
  }

  /* CPU との試合 */
  let games = GR.emptyGames();
  let count = 0;
  for (const team of A.TEAMS) for (const name of Object.keys(BATS)) for (let i = 0; i < 6; i += 1) {
    count += 1;
    const innings = i % 3 === 2 ? 1 : 3;
    const form = T.FORMS[i % 3].id;
    let last = null;
    const { g, d, n, log } = playGame(team.id, 900 + i, name, innings, (t, was, now) => {
      last = { t, was, now };
      const m = G.nowOf(was);
      check(m.outs < 3 && m.balls < 4 && m.strikes < 3, "カウントが、ふえすぎ");
      if (!now.end) check((was.half !== now.half) === t.change, "チェンジのときだけ、表と裏が入れかわる");
      if (was.half === "bottom") check(team.ace.kinds.some(([k]) => k === t.pitch.kind), "エースが、持っていない球を投げた");
    }, form);
    const { us, foe } = G.score(g);
    const at = `${team.short}・${name}・${i}`;
    check(!!g.end && n < 700, `${at}：試合が、おわらない`);
    check(g.end.winner === (us > foe ? "us" : us < foe ? "foe" : "draw"), `${at}：勝ち負けと点が合わない`);
    check(g.inning <= innings + G.EXTRA, `${at}：延長が長すぎる`);
    if (g.end.winner === "draw") check(g.inning === innings + G.EXTRA, `${at}：延長のまえに、引き分け`);
    if (g.end.how === "walkoff") check(g.half === "bottom" && us > foe && g.inning >= innings && last.t.scored > 0, `${at}：サヨナラ`);
    if (g.end.how === "mercy") check(Math.abs(us - foe) >= G.GAP, `${at}：コールド`);
    if (G.skipped(g)) check(us > foe && g.inning >= innings, `${at}：裏をやらないのは、勝っているときだけ`);
    for (const half of ["top", "bottom"]) {
      check(g[half].line.reduce((a, b) => a + b, 0) === g[half].runs, `${at}：回ごとの点の合計`);
      check(g[half].line.every((v) => v < G.CAP + 4), `${at}：1つの回に、点が入りすぎ`);
      check(G.lineOf(g, half).reduce((a, b) => a + (b ?? 0), 0) === g[half].runs, `${at}：スコアボード`);
    }
    // したことの記録から、まったく同じ試合ができる（とちゅうまででも）
    const read = L.parseLog(JSON.stringify(log));
    check(sorted(read) === sorted(log), `${at}：記録の、行って帰って`);
    const again = L.replay(read);
    check(!!again && JSON.stringify(again.game) === JSON.stringify(g) && JSON.stringify(again.diary) === JSON.stringify(d), `${at}：記録から、同じ試合にならない`);
    const half = L.replay({ ...log, moves: log.moves.slice(0, Math.floor(n / 2)) });
    check(!!half && !half.game.end && half.top.length + half.bottom.length === Math.floor(n / 2), `${at}：とちゅうから`);
    const was = games;
    const rep = GR.recordGameEnd(games, g, d);
    games = rep.save;
    check(was.stamps.every((s) => games.stamps.includes(s)) && games.stamps.length === was.stamps.length + rep.newStamps.length, "試合のスタンプは、へらない");
    check(rep.firstWin === (g.end.winner === "us" && !(was.teams[team.id]?.win > 0)), "はじめての勝ち");
  }
  const sum = Object.values(games.teams).reduce((n, v) => n + v.win + v.lose + v.draw, 0);
  check(sum === count, "勝ち・負け・引き分けの数");
  check(JSON.stringify(parseSave(stringifySave({ ...emptySave(), game: games })).game) === JSON.stringify(games), "試合の記録の往復");
  check(new Set(GR.GAME_STAMPS.map((s) => s.id)).size === GR.GAME_STAMPS.length, "試合のスタンプの id は、みんなちがう");
  for (const raw of [undefined, null, 3, "x", [], { teams: 3, stamps: "g-first", row: "a", innings: 2 }, { teams: { neko: { win: -1 }, zzz: { win: 3 } }, stamps: ["zzz", 1], row: -4 }]) check(JSON.stringify(GR.parseGames(raw)) === JSON.stringify(GR.emptyGames()), `こわれた試合の記録 ${JSON.stringify(raw)}`);
  const good = playGame("shiba", 5, "ふつう", 1).log;
  for (const [what, text] of [["空", ""], ["なし", null], ["とちゅうで切れた", JSON.stringify(good).slice(0, 200)], ["前の決まり", JSON.stringify({ ...good, v: 0 })], ["知らない相手", JSON.stringify({ ...good, setup: { ...good.setup, foe: "zzz" } })], ["へんな1球", JSON.stringify({ ...good, moves: [{ kind: "straight", aim: { x: 99, y: 0 }, err: 0 }] })], ["持っていない球", JSON.stringify({ ...good, moves: [{ kind: "slow", aim: { x: 0, y: 0.7 }, err: 0 }] })]]) check(L.parseLog(text) === null, `こわれた「つづきから」（${what}）`);
  check(L.replay({ ...good, moves: [null] }) === null, "表なのに、見のがし");
  check(L.replay({ ...good, moves: [...good.moves, good.moves[0]] }) === null, "おわったあとの1球");
  // 同じ状況なら、いつも同じ配球
  for (const team of A.TEAMS) for (let i = 0; i < 40; i += 1) {
    const m = { ...M.newMatch("wanko", i, team.ace.hand, team.ace.kinds.map(([k]) => k), { form: team.ace.form, arm: team.ace.arm }), balls: i % 4, strikes: i % 3 };
    const sign = P.callPitch(team.ace, m, []);
    check(JSON.stringify(sign) === JSON.stringify(P.callPitch(team.ace, m, [])), "配球が、毎回ちがう");
    check(Math.abs(sign.aim.x) < 0.75 && sign.aim.y > 0.05 && sign.aim.y < 1.6, `${team.short} の球が、とんでもないところへ`);
    const { pitch } = M.pitchOf(m, sign);
    const batter = M.batterOf(m);
    const hands = { hand: "right", mode: "self", bat: batOf("wood") };
    check(H.swung(pitch, null, batter, hands).swing === null, "見のがし");
    const swing = { err: 0, aim: { x: pitch.x, y: pitch.y - C.BEST_DY }, swing: "normal" };
    const hit = H.swung(pitch, swing, batter, hands);
    check(!!hit.contact && JSON.stringify(hit) === JSON.stringify(H.swung(pitch, swing, batter, hands)), "ぴったり振ったら、いつも同じ当たり");
    check(H.swung(pitch, { ...swing, err: 0.4 }, batter, hands).contact === null, "おそすぎたら、空振り");
  }
  // うまいほど勝ち、相手が強いほど勝ちにくい
  const wins = (foe, name) => {
    let w = 0;
    for (let i = 0; i < 24; i += 1) w += playGame(foe, 300 + i, name).g.end.winner === "us" ? 1 : 0;
    return w / 24;
  };
  const table = A.TEAMS.map((t) => Object.keys(BATS).map((k) => wins(t.id, k)));
  table.forEach(([a, b, c], i) => check(a <= b && b <= c, `${A.TEAMS[i].short} うまいほど、勝てる（${a.toFixed(2)} / ${b.toFixed(2)} / ${c.toFixed(2)}）`));
  check(table[0][0] > 0.6 && table[4][1] < 0.4 && table[4][2] > 0.55, `はじめてでも、こねこには勝てる・とらは、むずかしい（${table.map((r) => r.map((v) => v.toFixed(2)).join("/")).join(" ")}）`);

  if (bad.length) {
    console.log(`だめ ${bad.length}こ（よし ${ok}こ）`);
    const kinds = new Map();
    for (const b of bad) kinds.set(b.replace(/[-\d.]+/g, "#"), b);
    for (const b of [...kinds.values()].slice(0, 30)) console.log(" ・", b);
    process.exit(1);
  }
  console.log(`ぜんぶ通った（${ok}こ）`);
}

if (cmd === "verify") verify();
else if (cmd === "bots" || cmd === "tricks") {
  const games = Number(args[0]) || 150;
  console.log("相手\t腕前\t失点\t三振\t四球\t安打\t本塁打\t球数\t打率\tBABIP\tボール率\t空振り率\tファウル率\t速さ\t併殺\t長打\t銅\t銀\t金\t秒");
  for (const team of cmd === "tricks" ? [A.TEAMS[1], A.TEAMS[4]] : A.TEAMS) for (const [name, bot] of Object.entries(cmd === "tricks" ? TRICKS : BOTS)) {
    if (args[1] && args[1] !== name) continue;
    const s = { runs: 0, ks: 0, walks: 0, hits: 0, hr: 0, n: 0, ab: 0, inplay: 0, swings: 0, whiff: 0, ball: 0, foul: 0, ev: 0, dp: 0, xb: 0, medal: [0, 0, 0], sec: 0 };
    for (let i = 0; i < games; i += 1) {
      const m = playMatch(team.id, i + 1, bot, (t) => {
        if (t.finish && t.finish !== "walk") s.ab += 1;
        if (t.call === "inplay" && t.play.kind !== "homer") s.inplay += 1;
        if (t.reaction.swing) s.swings += 1;
        if (t.call === "ball") s.ball += 1;
        if (t.call === "swing") s.whiff += 1;
        if (t.call === "foul") s.foul += 1;
        if (t.call === "inplay") s.ev += t.contact.launch.ev;
        if (t.play?.kind === "double") s.dp += 1;
        if (t.play?.kind === "two" || t.play?.kind === "three") s.xb += 1;
        s.sec += 4.2 + (t.play && t.call === "inplay" ? t.play.end : 0) + (t.finish ? 1.5 : 0);
      });
      s.runs += m.runs; s.ks += m.tally.ks; s.walks += m.tally.walks; s.hits += m.tally.hits; s.hr += m.tally.homers; s.n += m.tally.pitches;
      team.medals.forEach((k, j) => { if (m.runs <= k) s.medal[j] += 1; });
    }
    const a = (v) => (v / games).toFixed(2);
    const p = (v, d) => (v / (d || 1)).toFixed(3);
    console.log([team.short, name, a(s.runs), a(s.ks), a(s.walks), a(s.hits), a(s.hr), a(s.n), p(s.hits, s.ab), p(s.hits - s.hr, s.inplay), p(s.ball, s.n), p(s.whiff, s.swings), p(s.foul, s.swings), Math.round(s.ev / (s.inplay + s.hr)), a(s.dp), a(s.xb), ...s.medal.map((v) => `${Math.round((v / games) * 100)}%`), Math.round(s.sec / games)].join("\t"));
  }
} else if (cmd === "forms") {
  const games = Number(args[0]) || 150;
  console.log("相手\t腕前\t投げかた\t失点\t三振\t四球\t本塁打\t球数\tのこりスタミナ");
  for (const team of A.TEAMS) for (const [name, bot] of Object.entries(BOTS)) for (const f of T.FORMS) {
    const s = { runs: 0, ks: 0, walks: 0, homers: 0, pitches: 0, left: 0 };
    for (let i = 0; i < games; i += 1) {
      const m = playMatch(team.id, i + 1, bot, null, f.id);
      s.runs += m.runs;
      s.left += m.stamina;
      for (const k of ["ks", "walks", "homers", "pitches"]) s[k] += m.tally[k];
    }
    console.log([team.short, name, f.name, ...Object.values(s).map((v) => (v / games).toFixed(2))].join("\t"));
  }
} else if (cmd === "games") {
  const games = Number(args[0]) || 80;
  const innings = Number(args[1]) || 3;
  console.log("相手\t腕前\t勝ち\t引分\t負け\t得点\t失点\t安打\tHR\t三振\t四球\t打率\t球速\tボール\t空振り\tファウル\t球数(投)\t球数(打)\t延長\tｻﾖﾅﾗ\tｺｰﾙﾄﾞ\t分");
  for (const team of A.TEAMS) for (const name of Object.keys(BATS)) {
    if (args[2] && args[2] !== "all" && args[2] !== name) continue;
    const s = { w: 0, d: 0, l: 0, us: 0, foe: 0, h: 0, hr: 0, k: 0, bb: 0, ab: 0, v: 0, ball: 0, whiff: 0, foul: 0, sw: 0, top: 0, bot: 0, ex: 0, sa: 0, me: 0, sec: 0 };
    for (let i = 0; i < games; i += 1) {
      const { g } = playGame(team.id, i + 1, name, innings, (t, was) => {
        s.sec += (was.half === "top" ? 4.2 : 3.6) + (t.play && t.call === "inplay" ? t.play.end : 0) + (t.finish ? 1.5 : 0) + (t.change ? 4 : 0);
        if (was.half === "top") return void (s.top += 1);
        s.bot += 1;
        s.v += t.pitch.speed;
        if (t.finish && t.finish !== "walk") s.ab += 1;
        if (t.reaction.swing) s.sw += 1;
        if (!T.isStrike(t.pitch)) s.ball += 1;
        if (t.call === "swing") s.whiff += 1;
        if (t.call === "foul") s.foul += 1;
      }, "over", args[3]);
      const { us, foe } = G.score(g);
      s.us += us; s.foe += foe; s.h += g.bottom.tally.hits; s.hr += g.bottom.tally.homers; s.k += g.bottom.tally.ks; s.bb += g.bottom.tally.walks;
      s[{ us: "w", foe: "l", draw: "d" }[g.end.winner]] += 1;
      if (g.inning > g.innings) s.ex += 1;
      if (g.end.how === "walkoff") s.sa += 1;
      if (g.end.how === "mercy") s.me += 1;
    }
    const a = (v) => (v / games).toFixed(1);
    const p = (v, d = games) => `${Math.round((v / d) * 100)}%`;
    console.log([team.short, name, p(s.w), p(s.d), p(s.l), a(s.us), a(s.foe), a(s.h), a(s.hr), a(s.k), a(s.bb), (s.h / s.ab).toFixed(3), Math.round(s.v / s.bot), p(s.ball, s.bot), p(s.whiff, s.sw), p(s.foul, s.sw), a(s.top), a(s.bot), p(s.ex), p(s.sa), p(s.me), a(s.sec / 60)].join("\t"));
  }
} else if (cmd === "show") {
  const team = args[0] ?? "neko";
  const m = playMatch(team, Number(args[1]) || 1, BOTS[args[2]] ?? BOTS["ふつう"], (t, b) => {
    const bases = t.before.bases.map((r) => (r ? "●" : "○")).join("");
    const c = t.contact;
    console.log(`${t.before.inning}回 ${t.before.outs}死 ${bases} ${t.before.balls}-${t.before.strikes}  ${t.batter.name}（${t.guess.show ? "" : "かくして"}${t.guess.kind}待ち）← ${t.pitch.kind} ${t.pitch.speed} (${t.pitch.x.toFixed(2)},${t.pitch.y.toFixed(2)}) ${t.grade}  ${t.call}${t.reaction.swing ? ` ずれ${(t.reaction.swing.err * 1000).toFixed(0)}ms` : ""}${c ? ` ev${c.launch.ev.toFixed(0)} la${c.launch.la.toFixed(0)} sp${c.launch.spray.toFixed(0)}` : ""} ${t.play ? `${t.play.name} t=${t.play.at.t.toFixed(1)} end=${t.play.end.toFixed(1)}` : ""} ${t.finish ?? ""} ${t.scored ? `${t.scored}点` : ""}`);
  });
  console.log(m.line, m.tally);
}
