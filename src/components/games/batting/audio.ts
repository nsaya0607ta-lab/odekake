/**
 * わんこバッティングセンターの音（お祝いの曲のほかは、Web Audio でその場で作る）
 * =============================================================
 * ・バットごとの当たりの音、マシンの音、的の音、歓声、花火
 * ・ホームランなどのお祝いの曲は、ほんものの楽器の録音で作った演奏（public/audio/batting。作りかたは scripts/batting-music.py）
 * ・打席ごとの曲と、その季節の音（うぐいす・ひぐらし・鈴虫・こおろぎ・風など）
 * ・音量はアプリの設定（BGM・タップ音のスライダー）にしたがう。遊んでいる間はアプリのBGMを止める
 */
import { getAudioContext, resumeAudioContext } from "@/lib/audio-context";
import { setBgmSuppressed } from "@/lib/bgm-engine";
import type { BatSpec } from "@/lib/games/batting/bats";
import type { ThemeId } from "@/lib/games/batting/cages";
import { targetOf } from "@/lib/games/batting/config";
import type { TargetId } from "@/lib/games/batting/types";
import { DEFAULT_BGM_VOLUME, getBgmVolume, getTapVolume, SOUND_SETTINGS_EVENT, sliderToGain } from "@/lib/sound-settings";

type Rig = { ac: AudioContext; master: GainNode; sfx: GainNode; bgm: GainNode; amb: GainNode; duck: GainNode; /** お祝いの曲のあいだ、打席の曲をとめておくところ */ under: GainNode; tune: GainNode; echo: DelayNode; noise: AudioBuffer };

/** お祝いの曲。先に使いそうなものから読みこむ。どれも変ロ長調なので、かさねても、つづけても、にごらない */
const TUNES = ["homer-1", "hit-1", "medal", "big", "catch", "sparkle", "homer-2", "hit-2", "close", "result", "homer-3"] as const;
type Tune = (typeof TUNES)[number];
const HOMER_TUNES = ["homer-1", "homer-2", "homer-3"] as const;
/** 的そのものの音をきかせてから、お祝いの曲がはじまるまで（秒） */
const TARGET_WAIT: Partial<Record<TargetId, number>> = { taiko: 0.6, bell: 0.55, daruma: 0.4, neko: 0.3, tako: 0.3, machine: 0.35 };
/** 効果音にくらべた、お祝いの曲の大きさ */
const TUNE_LEVEL = 0.66;

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const _ = null;

/** 曲の骨組み（ルートからの半音）。王道進行を、打席ごとに速さ・高さ・音色を変えて */
const CHORDS: number[][] = [[5, 9, 12, 16], [7, 11, 14, 17], [4, 7, 11, 14], [9, 12, 16, 19], [2, 5, 9, 12], [7, 11, 14, 17], [0, 4, 7, 11], [0, 4, 7, 10]];
const LEADS: (number | null)[][] = [
  [9, _, 7, 9, _, 12, _, _, 11, _, 9, 7, _, 2, _, _, 7, _, 4, 7, _, 11, _, _, 12, _, 11, 9, _, 4, _, _, 5, _, 9, 12, _, 9, _, 5, 7, _, 11, 14, _, 11, _, 7, 16, _, 14, 12, _, 7, _, _, _, _, 4, 7, 10, _, _, _],
  [_, 12, _, 9, 12, _, 16, _, 14, _, _, 11, _, 7, _, _, _, 11, _, 7, 11, _, 14, _, 12, _, _, 9, _, 4, _, _, _, 5, 9, _, 14, _, 12, _, 11, _, 14, _, 17, _, 14, _, 16, _, _, 12, _, 14, 16, _, 12, _, _, _, _, _, _, _],
];
/** お祭りの曲（ふえ） */
const MATSURI: (number | null)[] = [12, _, 12, 15, 17, _, 15, _, 12, _, 10, 12, 7, _, _, _, 10, _, 10, 12, 15, _, 12, _, 10, 7, 5, 7, 10, _, _, _, 12, _, 12, 15, 17, _, 19, _, 17, _, 15, 17, 12, _, _, _, 15, 12, 10, 12, 7, _, 10, _, 12, _, _, _, _, _, _, _];

type Song = { root: number; beat: number; lead: "keys" | "flute" | "bell"; drums: "soft" | "festival" | "brush" | "none"; swing: number };
const SONGS: Record<ThemeId, Song> = {
  hiru: { root: 60, beat: 0.27, lead: "keys", drums: "soft", swing: 0.14 },
  yuyake: { root: 57, beat: 0.31, lead: "keys", drums: "brush", swing: 0.2 },
  sakura: { root: 62, beat: 0.29, lead: "flute", drums: "brush", swing: 0.1 },
  matsuri: { root: 57, beat: 0.235, lead: "flute", drums: "festival", swing: 0.22 },
  yuki: { root: 65, beat: 0.34, lead: "bell", drums: "none", swing: 0 },
  hoshi: { root: 59, beat: 0.28, lead: "bell", drums: "soft", swing: 0.08 },
  aurora: { root: 62, beat: 0.25, lead: "bell", drums: "soft", swing: 0.06 },
  momiji: { root: 64, beat: 0.255, lead: "flute", drums: "soft", swing: 0.2 },
};

/**
 * 当たりの「キーン」。pitch はいちばん下の高さ（Hz）、ring は強さ、long は長さ（秒）。
 * ほんものの金属バットは、2,000〜2,200Hz あたりの、ほぼ1つの澄んだ音がひびく。木のバットも、気もちよく鳴るようにしてある
 */
const RINGS: Record<BatSpec["sound"], { pitch: number; ring: number; long: number }> = {
  wood: { pitch: 2080, ring: 0.82, long: 1.45 },
  metal: { pitch: 2290, ring: 0.9, long: 1.85 },
  gold: { pitch: 2560, ring: 0.85, long: 2.05 },
  iron: { pitch: 1560, ring: 0.95, long: 1.7 },
  bone: { pitch: 2760, ring: 0.7, long: 1 },
  bread: { pitch: 1900, ring: 0.34, long: 0.7 },
  daikon: { pitch: 1740, ring: 0.34, long: 0.7 },
  negi: { pitch: 2460, ring: 0.4, long: 0.8 },
  bamboo: { pitch: 2210, ring: 0.7, long: 1.2 },
  roll: { pitch: 1680, ring: 0.26, long: 0.6 },
  board: { pitch: 2380, ring: 0.6, long: 1 },
  paper: { pitch: 2040, ring: 0.26, long: 0.5 },
  ice: { pitch: 2840, ring: 0.72, long: 1.3 },
  rocket: { pitch: 1720, ring: 0.95, long: 1.9 },
  spring: { pitch: 2120, ring: 0.55, long: 1.3 },
  star: { pitch: 2640, ring: 0.8, long: 2.2 },
};
/** 「ーン」とのこる音：高さ（倍）・大きさ・長さ（倍）。1.5倍・2.5倍は、きれいにひびき合う高さ */
const KEEN = [[1, 1, 1], [1.5, 0.6, 0.8], [2.5, 0.3, 0.45]] as const;
/** はじめの「キ」：つつの形の金属がふるえるときの、にごった高い音。すぐに消える（高さは倍、長さは秒） */
const CLANG = [[1.27, 0.5, 0.05], [2.83, 0.55, 0.16], [3.71, 0.4, 0.1], [4.6, 0.3, 0.08], [5.4, 0.24, 0.06]] as const;

export class BattingAudio {
  private rig: Rig | null = null;
  private timer = 0;
  private step = 0;
  private nextAt = 0;
  private ambAt = 0;
  private paused = false;
  private song: ThemeId = "hiru";
  private motor: { osc: OscillatorNode; gain: GainNode } | null = null;
  private tunes = new Map<Tune, AudioBuffer>();
  private loading = false;
  /** いま鳴っているお祝いの曲 */
  private playing: { name: Tune; gain: GainNode; node: AudioBufferSourceNode; until: number } | null = null;
  private sparkled = -9;
  private homerTurn = Math.floor(Math.random() * HOMER_TUNES.length);
  private onSettings = () => this.applyVolume();
  private onVisible = () => this.applyVolume();

  constructor() {
    setBgmSuppressed(true);
    window.addEventListener(SOUND_SETTINGS_EVENT, this.onSettings);
    document.addEventListener("visibilitychange", this.onVisible);
  }

  /** 画面に触れたときに呼ぶ（iPhone は、それまで音を出せない） */
  ensure(): void {
    if (!this.rig) {
      try {
        const ac = getAudioContext();
        const gain = () => ac.createGain();
        const master = gain();
        const sfx = gain();
        const bgm = gain();
        const amb = gain();
        const duck = gain();
        const under = gain();
        const tune = gain();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 5;
        comp.attack.value = 0.002;
        // 球場らしい、少しおくれたひびき
        const echo = ac.createDelay(1);
        echo.delayTime.value = 0.19;
        const back = gain();
        back.gain.value = 0.3;
        const soft = ac.createBiquadFilter();
        soft.type = "lowpass";
        soft.frequency.value = 2600;
        echo.connect(soft);
        soft.connect(back);
        back.connect(echo);
        soft.connect(master);
        sfx.connect(master);
        bgm.connect(under);
        under.connect(duck);
        amb.connect(duck);
        duck.connect(master);
        master.connect(comp);
        comp.connect(ac.destination);
        // お祝いの曲は、仕上げずみ。花火や歓声につられて大きさがゆれないように、べつの道を通す
        tune.gain.value = 0;
        tune.connect(ac.destination);
        const noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 2), ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
        this.rig = { ac, master, sfx, bgm, amb, duck, under, tune, echo, noise };
        this.applyVolume();
        this.timer = window.setInterval(() => this.playAhead(), 90);
        void this.loadTunes(this.rig);
      } catch {
        this.rig = null;
      }
    }
    void resumeAudioContext();
  }

  private applyVolume(): void {
    const rig = this.rig;
    if (!rig) return;
    const slider = getBgmVolume();
    const scale = slider <= 0 ? 0 : Math.min(1.6, sliderToGain(slider) / sliderToGain(DEFAULT_BGM_VOLUME));
    const t = rig.ac.currentTime;
    rig.master.gain.setTargetAtTime(document.hidden ? 0 : 0.92, t, 0.04);
    rig.sfx.gain.setTargetAtTime(sliderToGain(getTapVolume()), t, 0.03);
    rig.tune.gain.setTargetAtTime(document.hidden ? 0 : sliderToGain(getTapVolume()) * TUNE_LEVEL, t, 0.04);
    rig.bgm.gain.setTargetAtTime(scale * (this.paused ? 0.16 : 0.42), t, 0.12);
    rig.amb.gain.setTargetAtTime(scale * 0.5, t, 0.1);
  }

  /** ひとやすみ・もどる・はじめる・もう1ゲーム。どれも場面が変わるので、お祝いの曲はそこでおわり */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.endTune(0.45);
    this.applyVolume();
  }

  setSong(song: ThemeId): void {
    if (this.song === song) return;
    this.song = song;
    this.step = 0;
    this.nextAt = 0;
    this.ambAt = 0;
  }

  destroy(): void {
    window.clearInterval(this.timer);
    window.removeEventListener(SOUND_SETTINGS_EVENT, this.onSettings);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.stopMotor();
    if (this.rig) {
      const { master, ac, echo, tune } = this.rig;
      this.endTune(0.25);
      this.tunes.clear();
      master.gain.setTargetAtTime(0, ac.currentTime, 0.05);
      window.setTimeout(() => {
        master.disconnect();
        tune.disconnect();
        echo.disconnect();
      }, 400);
      this.rig = null;
    }
    setBgmSuppressed(false);
  }

  /* ---------- お祝いの曲 ---------- */

  /** はじめて画面に触れたあと、1曲ずつ読みこむ。読めない曲は、その場で作る音で鳴らす */
  private async loadTunes(rig: Rig): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    for (const name of TUNES) {
      try {
        const res = await fetch(`/audio/batting/${name}.mp3`);
        if (!res.ok) continue;
        const buffer = await rig.ac.decodeAudioData(await res.arrayBuffer());
        if (this.rig !== rig) return;
        this.tunes.set(name, buffer);
      } catch {
        if (this.rig !== rig) return;
      }
    }
  }

  /** まだ sec 秒よりも長く、お祝いの曲がつづくか */
  private tuneLeft(sec: number): boolean {
    return !!this.rig && !!this.playing && this.playing.until - this.rig.ac.currentTime > sec;
  }

  /** お祝いの曲を鳴らす（前の曲とは入れかわる）。over なら、いまの曲にかさねる。まだ読めていなければ false */
  private play(name: Tune, delay = 0, over = false): boolean {
    const rig = this.rig;
    const buffer = this.tunes.get(name);
    if (!rig || !buffer) return false;
    if (!over) this.endTune(0.16, delay);
    const at = rig.ac.currentTime + delay;
    const node = rig.ac.createBufferSource();
    node.buffer = buffer;
    const gain = rig.ac.createGain();
    node.connect(gain);
    gain.connect(rig.tune);
    node.start(at);
    node.onended = () => gain.disconnect();
    if (!over) {
      this.playing = { name, gain, node, until: at + buffer.duration };
      const g = rig.under.gain;
      g.cancelScheduledValues(rig.ac.currentTime);
      g.setTargetAtTime(0, at, 0.07);
      g.setTargetAtTime(1, at + buffer.duration - 0.5, 0.5);
    }
    return true;
  }

  /** お祝いの曲を、すっと小さくしておわらせる */
  endTune(fade = 0.6, delay = 0): void {
    const { rig, playing } = this;
    if (!rig || !playing) return;
    this.playing = null;
    const t = rig.ac.currentTime + delay;
    if (playing.until <= t) return;
    playing.gain.gain.cancelScheduledValues(t);
    const g = playing.gain.gain;
    g.setValueAtTime(1, t);
    g.linearRampToValueAtTime(0, t + fade);
    playing.node.stop(t + fade + 0.02);
    rig.under.gain.cancelScheduledValues(t);
    rig.under.gain.setTargetAtTime(1, t + fade * 0.6, 0.4);
  }

  /** 柵をこえた！ grand は、特大・広角打法・金のボール */
  homer(grand: boolean): void {
    if (grand && this.play("big")) return;
    for (let i = 0; i < HOMER_TUNES.length; i += 1) {
      const name = HOMER_TUNES[(this.homerTurn + i) % HOMER_TUNES.length]!;
      if (!this.play(name)) continue;
      this.homerTurn += i + 1;
      return;
    }
    this.fanfare();
  }

  /** 的やキャッチ・メダルの、短い曲。ほかの曲のとちゅうなら、きらきらをかさねる */
  private accent(name: Tune, delay: number, level: number): void {
    if (!this.tuneLeft(delay + 0.9)) {
      if (!this.play(name, delay)) this.chime(level, delay);
      return;
    }
    // きらきらは、つづけて何度も鳴らさない。キャッチの曲は、ほかの曲のあいだは鳴らさない
    const at = this.rig!.ac.currentTime + delay;
    if (name === "catch" || at - this.sparkled < 0.9) return;
    this.sparkled = at;
    if (!this.play("sparkle", delay, true)) this.chime(level, delay);
  }

  /** メダルの点にとどいた。level は 0〜2 */
  medal(level: number): void {
    this.accent("medal", 0.2, level);
  }

  /** プラチナメダルにとどいた。いちばん大きい曲で（特大ホームランで、もう鳴っていたら、きらきらをかさねる） */
  platinum(): void {
    if (this.playing?.name === "big" && this.tuneLeft(1.5)) this.accent("medal", 0.2, 2);
    else if (!this.play("big", 0.15)) this.chime(2, 0.15);
  }

  /** 結果のカード。proud は、メダルかベストのとき（曲の山が、メダルの出る 1.35 秒にくる） */
  result(proud: boolean, level: number): void {
    this.endTune(0.8);
    if (!this.play(proud ? "result" : "close") && proud) this.chime(level, 1.35);
  }

  /* ---------- 音のもと ---------- */

  /** 高さが freq から to へ動く、短い音 */
  private tone(freq: number, to: number, dur: number, vol: number, opts: { type?: OscillatorType; delay?: number; attack?: number; dest?: AudioNode; echo?: number } = {}): void {
    const rig = this.rig;
    if (!rig) return;
    const { type = "sine", delay = 0, attack = 0.003, dest = rig.sfx, echo = 0 } = opts;
    const at = rig.ac.currentTime + delay;
    const o = rig.ac.createOscillator();
    const g = rig.ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, freq), at);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.01, dur));
    o.connect(g);
    g.connect(dest);
    if (echo) {
      const s = rig.ac.createGain();
      s.gain.value = echo;
      g.connect(s);
      s.connect(rig.echo);
    }
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  /** ざらっとした音 */
  private puff(freq: number, to: number, dur: number, vol: number, opts: { q?: number; delay?: number; type?: BiquadFilterType; attack?: number; dest?: AudioNode; echo?: number } = {}): void {
    const rig = this.rig;
    if (!rig) return;
    const { q = 1, delay = 0, type = "bandpass", attack = 0.002, dest = rig.sfx, echo = 0 } = opts;
    const at = rig.ac.currentTime + delay;
    const src = rig.ac.createBufferSource();
    src.buffer = rig.noise;
    src.loop = true;
    const f = rig.ac.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), at + dur);
    const g = rig.ac.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.01, dur));
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    if (echo) {
      const s = rig.ac.createGain();
      s.gain.value = echo;
      g.connect(s);
      s.connect(rig.echo);
    }
    src.start(at, Math.random() * 1.2);
    src.stop(at + dur + 0.05);
  }

  /** いくつもの高さが、いっしょに鳴ってのこる（金属・鐘） */
  private ring(parts: readonly (readonly [number, number, number])[], vol: number, echo = 0.25, delay = 0): void {
    for (const [freq, amp, dur] of parts) this.tone(freq, freq * 0.997, dur, vol * amp, { echo, delay, attack: 0.0015 });
  }

  /* ---------- 画面 ---------- */

  tap(): void {
    this.tone(620, 760, 0.07, 0.1);
  }
  beep(high = false): void {
    this.tone(high ? 1320 : 880, high ? 1320 : 880, high ? 0.22 : 0.1, 0.1, { type: "triangle", echo: 0.2 });
  }
  tick(i: number): void {
    this.tone(700 + i * 26, 760 + i * 26, 0.05, 0.07, { type: "triangle" });
  }
  stamp(delay = 0): void {
    this.tone(170, 80, 0.13, 0.34, { delay });
    this.puff(900, 300, 0.07, 0.16, { delay });
  }
  private chime(level: number, delay = 0): void {
    const notes = [0, 4, 7, 12, 16, 19, 24].slice(0, 3 + level * 2);
    notes.forEach((n, i) => this.tone(mtof(72 + n), mtof(72 + n), 0.55, 0.14, { delay: delay + i * 0.075, echo: 0.35, type: "triangle" }));
  }

  /* ---------- マシン ---------- */

  windup(dur: number): void {
    const rig = this.rig;
    if (!rig) return;
    this.stopMotor();
    const t = rig.ac.currentTime;
    const osc = rig.ac.createOscillator();
    const f = rig.ac.createBiquadFilter();
    const gain = rig.ac.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(46, t);
    osc.frequency.linearRampToValueAtTime(78, t + dur * 0.76);
    osc.frequency.exponentialRampToValueAtTime(150, t + dur);
    f.type = "lowpass";
    f.frequency.value = 420;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.055, t + 0.12);
    gain.gain.setValueAtTime(0.055, t + dur * 0.95);
    gain.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    osc.connect(f);
    f.connect(gain);
    gain.connect(rig.sfx);
    osc.start(t);
    osc.stop(t + dur + 0.1);
    this.motor = { osc, gain };
    for (let i = 0; i < 7; i += 1) this.puff(2400, 1700, 0.02, 0.05, { delay: (i / 7) * dur * 0.8, q: 5 });
  }

  /** マシンの音をとめる（とちゅうで休んだとき） */
  hush(): void {
    this.stopMotor();
  }

  private stopMotor(): void {
    if (!this.motor || !this.rig) return;
    const { osc, gain } = this.motor;
    this.motor = null;
    gain.gain.cancelScheduledValues(this.rig.ac.currentTime);
    gain.gain.setTargetAtTime(0, this.rig.ac.currentTime, 0.02);
    try {
      osc.stop(this.rig.ac.currentTime + 0.1);
    } catch {
      // もう止まっている
    }
  }

  /** うでがはじけて、球が出る。dur は、手もとに届くまで */
  release(dur: number, gold: boolean): void {
    this.endTune(0.7);
    this.puff(1900, 500, 0.09, 0.22, { q: 0.8 });
    this.ring([[880, 0.5, 0.12], [1460, 0.35, 0.09]], 0.12, 0.2);
    this.puff(500, 1500, dur, 0.09, { attack: dur * 0.94, q: 1.4 });
    if (gold) for (let i = 0; i < 5; i += 1) this.tone(mtof(84 + [0, 4, 7, 12, 16][i]!), mtof(84 + [0, 4, 7, 12, 16][i]!), 0.4, 0.06, { delay: i * 0.05, echo: 0.4 });
  }

  /** 後ろのマットに当たる */
  thud(speed: number): void {
    const v = Math.min(1, speed / 150);
    this.tone(150, 62, 0.14, 0.36 * (0.6 + v * 0.4));
    this.puff(1300, 420, 0.09, 0.26 * (0.6 + v * 0.4), { q: 0.7, echo: 0.25 });
  }

  whiff(): void {
    this.puff(500, 2600, 0.11, 0.22, { attack: 0.07, q: 1.2 });
    this.puff(2400, 700, 0.14, 0.12, { delay: 0.09, q: 1.1 });
  }

  /* ---------- 当たり ---------- */

  /**
   * 「カキーン」。硬い「カッ」のすぐあとに、澄んだ高い音が、球場に長くのこる。
   * いい当たりほど大きく長くひびき、つまった当たりは、にぶい音だけになる
   */
  hit(sound: BatSpec["sound"], quality: number, just: boolean): void {
    const q = Math.max(0.2, quality);
    const v = 0.3 + 0.7 * q;
    const { pitch, ring, long } = RINGS[sound];
    // どれだけ「キーン」とひびくか（0 はつまった当たり、1 はしんで打った当たり）
    const clear = just ? 1 : Math.min(0.92, Math.max(0, (q - 0.3) / 0.6));
    const wet = just ? 0.6 : 0.16 + clear * 0.3;

    // カッ：硬いものどうしが当たる音と、手ごたえ
    this.puff(2700, 1700, 0.014, 0.72 * v, { q: 0.7, echo: wet * 0.12, attack: 0.0008 });
    this.puff(6400, 4200, 0.01, 0.4 * v * (0.3 + 0.7 * clear), { q: 0.6, attack: 0.0008 });
    this.tone(1240, 1080, 0.032, 0.42 * v, { attack: 0.0008 });
    this.tone(190, 72, 0.1, 0.46 * v);

    // キーン：いちばん下の高さと、きれいにひびき合う 1.5倍・2.5倍。ほんの少しずれた音をかさねて、ふるえを出す
    if (clear > 0) {
      const power = ring * v * (0.12 + 0.88 * clear);
      const dur = long * (0.16 + 0.84 * clear) * (just ? 1.3 : 1);
      for (const [ratio, amp, stay] of KEEN) {
        const f = pitch * ratio;
        const vol = 0.3 * power * amp;
        this.tone(f * 1.006, f, dur * stay, vol, { delay: 0.009, attack: 0.002, echo: wet });
        this.tone(f * 1.0035, f * 1.0035, dur * stay * 0.8, vol * 0.45, { delay: 0.009, attack: 0.004 });
      }
      for (const [ratio, amp, stay] of CLANG) this.tone(pitch * ratio * 1.012, pitch * ratio, stay * (0.4 + 0.6 * clear), 0.26 * power * amp, { delay: 0.005, attack: 0.001, echo: wet * 0.3 });
      if (clear > 0.45) this.duck(clear, dur);
    }

    this.batVoice(sound, v, clear, wet);
  }

  /** バットごとの、もともとの音（木・骨・パン・だいこん…） */
  private batVoice(sound: BatSpec["sound"], v: number, clear: number, wet: number): void {
    if (sound === "gold") {
      for (let i = 0; i < 5; i += 1) this.tone(mtof(81 + [0, 4, 7, 11, 14][i]!), mtof(81 + [0, 4, 7, 11, 14][i]!), 0.7, 0.055 * v * clear, { delay: 0.05 + i * 0.045, echo: 0.5 });
    } else if (sound === "iron") {
      this.tone(120, 44, 0.24, 0.38 * v);
      this.ring([[612, 1, 0.7], [1010, 0.6, 0.5]], 0.2 * v, wet);
    } else if (sound === "bone") {
      this.ring([[1130, 1, 0.14], [1790, 0.7, 0.1]], 0.3 * v, wet);
    } else if (sound === "bread") {
      this.puff(900, 380, 0.1, 0.5 * v, { q: 0.9, echo: wet * 0.5 });
      this.ring([[410, 1, 0.11], [690, 0.5, 0.07]], 0.4 * v, wet);
    } else if (sound === "daikon") {
      this.tone(330, 150, 0.17, 0.6 * v, { echo: wet });
      this.puff(1500, 600, 0.06, 0.3 * v, { q: 0.8 });
    } else if (sound === "negi") {
      this.puff(2400, 1200, 0.07, 0.55 * v, { q: 0.7, echo: wet });
      this.tone(520, 1150, 0.09, 0.26 * v, { echo: wet });
    } else if (sound === "bamboo") {
      this.ring([[940, 1, 0.13], [1570, 0.8, 0.1], [2420, 0.4, 0.06]], 0.32 * v, wet * 0.7);
    } else if (sound === "roll") {
      this.tone(190, 84, 0.18, 0.62 * v, { echo: wet * 0.5 });
      this.puff(620, 240, 0.14, 0.46 * v, { q: 0.8 });
    } else if (sound === "board") {
      this.ring([[1460, 1, 0.17], [2340, 0.55, 0.11]], 0.34 * v, wet * 0.8);
    } else if (sound === "paper") {
      this.puff(3300, 1500, 0.05, 0.8 * v, { q: 0.6, echo: wet });
      this.puff(1900, 800, 0.12, 0.4 * v, { q: 0.8, delay: 0.012, echo: wet });
    } else if (sound === "ice") {
      this.ring([[3140, 1, 0.24], [4710, 0.5, 0.15]], 0.18 * v, wet);
      for (let i = 0; i < 4; i += 1) this.tone(3600 + i * 520, 3500 + i * 520, 0.09, 0.05 * v * clear, { delay: 0.06 + i * 0.035, echo: 0.4 });
    } else if (sound === "rocket") {
      // ドカーン、のあとに、シューッと飛んでいく
      this.tone(110, 30, 0.5, 0.5 * v);
      this.puff(820, 150, 0.42, 0.5 * v, { q: 0.5, type: "lowpass", echo: wet * 0.5 });
      if (clear > 0.3) this.puff(520, 3400, 0.7, 0.2 * v * clear, { q: 1.1, delay: 0.09, attack: 0.16, echo: 0.3 });
    } else if (sound === "spring") {
      for (let i = 0; i < 5; i += 1) this.tone(i % 2 ? 430 - i * 28 : 210, i % 2 ? 210 : 400 - i * 28, 0.085, (0.3 - i * 0.045) * v, { type: "triangle", delay: 0.012 + i * 0.075, echo: wet * 0.6 });
    } else if (sound === "star") {
      for (let i = 0; i < 6; i += 1) this.tone(mtof(93 - [0, 2, 5, 7, 9, 12][i]!), mtof(93 - [0, 2, 5, 7, 9, 12][i]!), 0.8, 0.05 * v * clear, { delay: 0.04 + i * 0.05, echo: 0.55 });
    } else if (sound === "wood") {
      this.ring([[792, 1, 0.09], [1310, 0.7, 0.07]], 0.3 * v, wet * 0.6);
    }
  }

  /** いい当たりのあいだだけ、曲を小さくする */
  private duck(clear: number, dur: number): void {
    const rig = this.rig;
    if (!rig) return;
    const t = rig.ac.currentTime;
    const g = rig.duck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - 0.7 * clear, t, 0.008);
    g.setTargetAtTime(1, t + 0.25 + dur * 0.35, 0.3);
  }

  bounce(speed: number): void {
    const v = Math.min(1, speed / 32);
    this.tone(170, 84, 0.08, 0.16 * v);
    this.puff(700, 260, 0.06, 0.14 * v, { q: 0.7 });
  }

  fence(): void {
    this.tone(150, 80, 0.14, 0.34, { echo: 0.3 });
    this.ring([[372, 0.8, 0.3], [618, 0.6, 0.24], [1010, 0.35, 0.16]], 0.16, 0.4);
    for (let i = 0; i < 5; i += 1) this.puff(1900, 1300, 0.03, 0.09 / (i + 1), { delay: 0.05 + i * 0.045, q: 3 });
  }

  /** 落ちたところに、飛距離のふだが立つ */
  landed(homer: boolean): void {
    this.tone(homer ? 150 : 180, 62, 0.16, homer ? 0.4 : 0.2);
    for (const [i, m] of (homer ? [79, 84, 91] : [76, 83]).entries()) this.tone(mtof(m), mtof(m), 0.24, homer ? 0.12 : 0.07, { type: "triangle", delay: 0.05 + i * 0.06, echo: 0.2 });
  }

  caught(): void {
    this.puff(1100, 380, 0.07, 0.3, { q: 0.8, echo: 0.2 });
    this.tone(210, 110, 0.09, 0.26);
    this.bark(0.16, 1.05);
    this.accent("catch", 0.14, 0);
  }

  /* ---------- 的 ---------- */

  target(id: TargetId): void {
    if (id === "taiko") {
      for (const [d, v] of [[0, 1], [0.21, 0.7], [0.4, 1.1]] as const) {
        this.tone(118, 52, 0.75, 0.75 * v, { delay: d, echo: 0.35 });
        this.puff(420, 120, 0.12, 0.34 * v, { delay: d, q: 0.6 });
      }
    } else if (id === "bell") {
      this.ring([[116, 1, 4.6], [117.3, 0.8, 4.2], [232, 0.7, 3.2], [311, 0.6, 2.6], [463, 0.42, 1.7], [622, 0.28, 1.1], [905, 0.18, 0.6]], 0.34, 0.45);
      this.puff(1400, 500, 0.05, 0.2);
    } else if (id === "balloonA" || id === "balloonB") {
      this.puff(2600, 500, 0.1, 0.62, { q: 0.5, echo: 0.4 });
      this.tone(420, 90, 0.12, 0.34);
    } else if (id === "machine") {
      this.ring([[520, 1, 0.32], [1240, 0.7, 0.24], [2110, 0.4, 0.16]], 0.32, 0.3);
      for (let i = 0; i < 6; i += 1) this.tone(230 + (i % 2) * 190, 330 - (i % 2) * 120, 0.09, 0.15 * (1 - i / 7), { delay: 0.12 + i * 0.075, type: "triangle" });
    } else if (id === "screen") {
      this.tone(130, 46, 0.4, 0.55, { echo: 0.4 });
      this.puff(2400, 700, 0.3, 0.3, { q: 0.6, echo: 0.3 });
    } else if (id === "board") {
      this.ring([[660, 1, 0.8], [990, 0.8, 0.7], [1480, 0.5, 0.5]], 0.28, 0.5);
    } else if (id === "daruma") {
      // ぼよん、ぼよん、とゆれて、目が入る
      for (let i = 0; i < 5; i += 1) this.tone(150 + i * 14, 62 + i * 6, 0.42, 0.62 * 0.72 ** i, { delay: i * 0.3, echo: 0.3 });
      this.puff(620, 180, 0.12, 0.4, { q: 0.6 });
      this.ring([[1180, 1, 0.9], [1770, 0.6, 0.7]], 0.2, 0.5, 0.42);
    } else if (id === "tako") {
      // ぷにっ、と当たって、くるくる
      this.tone(210, 520, 0.16, 0.42, { type: "triangle" });
      this.puff(900, 240, 0.16, 0.42, { q: 0.8, echo: 0.3 });
      for (let i = 0; i < 9; i += 1) this.tone(380 + (i % 3) * 120, 620 + (i % 3) * 120, 0.1, 0.17 * (1 - i / 11), { delay: 0.2 + i * 0.1, type: "triangle", echo: 0.3 });
    } else if (id === "neko") {
      this.meow();
      for (let i = 0; i < 9; i += 1) this.ring([[2300 + (i % 3) * 260, 1, 0.22], [3900 + (i % 3) * 300, 0.5, 0.14]], 0.1, 0.35, 0.3 + i * 0.07);
    } else {
      this.ring([[523, 1, 1.1], [784, 0.7, 0.9], [1318, 0.4, 0.6]], 0.2, 0.5);
    }
    // 的そのものの音が鳴ってから、お祝い
    const { points } = targetOf(id);
    this.accent(points >= 2000 ? "hit-2" : "hit-1", TARGET_WAIT[id] ?? 0.12, points >= 2000 ? 2 : 1);
  }

  private meow(): void {
    const rig = this.rig;
    if (!rig) return;
    const at = rig.ac.currentTime + 0.04;
    const o = rig.ac.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(430, at);
    o.frequency.linearRampToValueAtTime(720, at + 0.16);
    o.frequency.linearRampToValueAtTime(610, at + 0.42);
    o.frequency.linearRampToValueAtTime(420, at + 0.68);
    const g = rig.ac.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.4, at + 0.07);
    g.gain.setValueAtTime(0.4, at + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.72);
    for (const [from, mid, to, q, vol] of [[500, 1250, 700, 6, 0.55], [2100, 2700, 1900, 8, 0.24]] as const) {
      const f = rig.ac.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = q;
      f.frequency.setValueAtTime(from, at);
      f.frequency.linearRampToValueAtTime(mid, at + 0.2);
      f.frequency.linearRampToValueAtTime(to, at + 0.66);
      const a = rig.ac.createGain();
      a.gain.value = vol;
      o.connect(f);
      f.connect(a);
      a.connect(g);
    }
    g.connect(rig.sfx);
    o.start(at);
    o.stop(at + 0.76);
  }

  /** わん！（母音の山を2つ通した、短い声） */
  bark(delay = 0, pitch = 1): void {
    const rig = this.rig;
    if (!rig) return;
    const at = rig.ac.currentTime + delay;
    const o = rig.ac.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(250 * pitch, at);
    o.frequency.exponentialRampToValueAtTime(470 * pitch, at + 0.045);
    o.frequency.exponentialRampToValueAtTime(210 * pitch, at + 0.17);
    const g = rig.ac.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.42, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.19);
    for (const [freq, q, vol] of [[780, 5, 0.55], [1500, 7, 0.32], [2700, 6, 0.1]] as const) {
      const f = rig.ac.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = freq * (0.9 + pitch * 0.1);
      f.Q.value = q;
      const a = rig.ac.createGain();
      a.gain.value = vol;
      o.connect(f);
      f.connect(a);
      a.connect(g);
    }
    g.connect(rig.sfx);
    o.start(at);
    o.stop(at + 0.22);
  }

  /* ---------- ピッチャーの試合 ---------- */

  /** ふりかぶる、服の音 */
  wind(dur: number): void {
    this.puff(420, 900, dur * 0.42, 0.05, { attack: dur * 0.2, q: 0.9 });
    this.puff(260, 180, 0.09, 0.1, { delay: dur * 0.72, q: 0.7 });
  }

  /** うでを振って、球が手をはなれる。dur は、ミットに届くまで。ぴったりだと、指先が「ピシッ」と鳴る */
  sling(dur: number, perfect: boolean): void {
    this.endTune(0.6);
    this.puff(700, 3000, 0.1, 0.2, { attack: 0.06, q: 1.1 });
    this.puff(420, perfect ? 1900 : 1300, dur, perfect ? 0.1 : 0.07, { attack: dur * 0.9, q: 1.5 });
    if (!perfect) return;
    this.puff(5200, 3800, 0.012, 0.3, { q: 0.8, attack: 0.0008 });
    this.ring([[1980, 0.5, 0.3], [2970, 0.28, 0.22]], 0.12, 0.4);
  }

  /** ミットに入る「パァン」 */
  mitt(speed: number, perfect: boolean): void {
    const v = 0.55 + 0.45 * Math.min(1, Math.max(0, (speed - 60) / 85));
    this.puff(1900, 640, 0.045, 0.62 * v, { q: 0.6, attack: 0.0008, echo: 0.34 * v });
    this.puff(4200, 2200, 0.016, 0.34 * v, { q: 0.6, attack: 0.0006 });
    this.tone(230, 92, 0.1, 0.44 * v, { attack: 0.001, echo: 0.16 });
    if (perfect) this.tone(640, 420, 0.07, 0.2 * v, { attack: 0.001, echo: 0.4 });
  }

  /** 審判の太鼓。0 はボール（木の音）、1 はストライク（ドン）、2 は三振（ドドン！） */
  umpire(level: 0 | 1 | 2): void {
    if (!level) {
      this.ring([[1040, 1, 0.06], [1690, 0.5, 0.05]], 0.16, 0.12);
      return;
    }
    const don = (delay: number, v: number) => {
      this.tone(132, 56, 0.3, 0.5 * v, { delay, attack: 0.002, echo: 0.22 });
      this.puff(900, 260, 0.05, 0.24 * v, { delay, q: 0.7 });
    };
    if (level === 1) don(0, 0.8);
    else {
      don(0, 0.7);
      don(0.15, 0.7);
      don(0.34, 1.15);
      this.ring([[1318, 0.6, 0.5], [1975, 0.35, 0.4]], 0.14, 0.4, 0.34);
    }
  }

  /** いい守り・三振・チェンジの、短い曲。1 から 3 まで、だんだん大きく */
  praise(level: 1 | 2 | 3): void {
    if (level === 1) this.accent("catch", 0.12, 0);
    else if (level === 2) this.accent("hit-1", 0.1, 1);
    else if (!this.play("big")) this.chime(2, 0.1);
  }

  /** 打たれたときの、客席のためいき */
  groan(): void {
    for (const [f, k] of [[620, 1], [930, 0.7], [1500, 0.3]] as const) this.puff(f, f * 0.62, 1.3, 0.09 * k, { q: 1.7, attack: 0.18, echo: 0.2 });
  }

  /** 塁やグラブに、球がとどく */
  glove(): void {
    this.puff(1400, 520, 0.04, 0.3, { q: 0.7, attack: 0.001, echo: 0.16 });
    this.tone(200, 100, 0.06, 0.2);
  }

  /* ---------- 歓声と花火 ---------- */

  /** level 0〜1 */
  cheer(level: number, dur = 1.8): void {
    const v = 0.05 + level * 0.13;
    for (const [f, k] of [[760, 1], [1250, 0.8], [2100, 0.4]] as const) this.puff(f, f * 1.16, dur, v * k, { q: 1.5, attack: dur * 0.2, echo: 0.2 });
    // はくしゅ
    const n = Math.round(14 + level * 46);
    for (let i = 0; i < n; i += 1) this.puff(1500 + Math.random() * 1400, 1100, 0.02, 0.035 + level * 0.04 * Math.random(), { delay: 0.08 + Math.random() * dur * 0.9, q: 1.8 });
    if (level > 0.7) for (const d of [0.25, 0.75]) this.tone(1700, 2500, 0.26, 0.035, { delay: d, attack: 0.04, echo: 0.3 });
  }

  /** ここ一番の球の前に、客席から手びょうし（パン・パン・パパパン） */
  clap(): void {
    [0, 0.34, 0.68, 0.85, 1.02].forEach((d) => {
      for (let i = 0; i < 7; i += 1) this.puff(1350 + Math.random() * 900, 1000, 0.035, 0.05, { delay: d + Math.random() * 0.03, q: 1.6, echo: 0.25 });
    });
  }

  /** リプレイのはじまり */
  rewind(): void {
    this.endTune(0.4);
    this.puff(500, 3600, 0.34, 0.16, { q: 2.2, attack: 0.2, echo: 0.2 });
    this.tone(330, 990, 0.32, 0.06, { type: "triangle", attack: 0.12, echo: 0.3 });
  }

  boom(size: number): void {
    const v = Math.min(1, size);
    this.tone(96, 38, 0.55, 0.36 * v, { echo: 0.4 });
    this.puff(900, 120, 0.42, 0.26 * v, { q: 0.5, type: "lowpass", echo: 0.35 });
    for (let i = 0; i < 9; i += 1) this.puff(4200, 3000, 0.02, 0.05 * v, { delay: 0.25 + Math.random() * 0.6, q: 2 });
  }

  /** お祝いの曲が読めないときの、かわりのファンファーレ */
  private fanfare(): void {
    const rig = this.rig;
    if (!rig) return;
    const root = SONGS[this.song].root;
    const notes: [number, number, number][] = [[7, 0, 0.12], [7, 0.13, 0.12], [7, 0.26, 0.12], [12, 0.39, 0.3], [9, 0.7, 0.16], [12, 0.87, 0.16], [16, 1.04, 0.7]];
    for (const [n, d, len] of notes) for (const [add, vol] of [[0, 0.09], [-5, 0.05], [-12, 0.05]] as const) {
      const at = rig.ac.currentTime + d;
      const o = rig.ac.createOscillator();
      const f = rig.ac.createBiquadFilter();
      const g = rig.ac.createGain();
      o.type = "sawtooth";
      o.frequency.value = mtof(root + 12 + n + add);
      f.type = "lowpass";
      f.frequency.setValueAtTime(700, at);
      f.frequency.linearRampToValueAtTime(3400, at + 0.05);
      f.frequency.linearRampToValueAtTime(1500, at + len);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.02);
      g.gain.setValueAtTime(vol * 0.85, at + len * 0.7);
      g.gain.linearRampToValueAtTime(0, at + len + 0.06);
      o.connect(f);
      f.connect(g);
      g.connect(rig.sfx);
      g.connect(rig.echo);
      o.start(at);
      o.stop(at + len + 0.1);
    }
  }

  /* ---------- 曲 ---------- */

  private playAhead(): void {
    const rig = this.rig;
    if (!rig || document.hidden || rig.ac.state !== "running") return;
    const s = SONGS[this.song];
    const now = rig.ac.currentTime;
    if (this.nextAt < now - 0.4) this.nextAt = now + 0.12;
    while (this.nextAt < now + 0.34) {
      this.note(s, this.step, this.nextAt - now + (this.step % 2 ? s.beat * s.swing : 0));
      this.step += 1;
      this.nextAt += s.beat;
    }
    if (now > this.ambAt) this.ambAt = now + this.ambience();
  }

  private note(s: Song, step: number, delay: number): void {
    const rig = this.rig!;
    const i = step % 64;
    const bar = Math.floor(i / 8);
    const k = i % 8;
    const round = Math.floor(step / 64);
    const chord = s.drums === "festival" ? [[0, 7, 12], [0, 7, 12], [-2, 5, 10], [-2, 5, 10], [0, 7, 12], [3, 7, 12], [-2, 5, 10], [0, 7, 12]][bar]! : CHORDS[bar]!;
    const to = rig.bgm;
    // 低い音
    if (k === 0 || k === 3 || k === 4 || (k === 7 && bar % 2)) {
      const low = chord[0]! % 12;
      const f = mtof(s.root - 24 + low + (k === 4 ? 7 : 0));
      this.tone(f, f, s.beat * 1.7, k === 3 ? 0.13 : 0.2, { type: "triangle", delay, dest: to, attack: 0.008 });
    }
    // 和音
    if (s.drums !== "festival" && (k === 0 || k === 3 || k === 6)) {
      const dur = k === 0 ? s.beat * 2.8 : s.beat * 1.3;
      for (const n of chord) {
        const f = mtof(s.root + (n > 14 ? n - 12 : n));
        this.tone(f, f, dur, 0.034, { type: "triangle", delay, dest: to, attack: 0.012 });
        this.tone(f * 2, f * 2, dur * 0.5, 0.011, { delay, dest: to });
      }
    }
    // メロディ（2まわりに1回は、お休み）
    if (round % 4 !== 3) {
      const line = s.drums === "festival" ? MATSURI : LEADS[round % 2]!;
      const n = line[i];
      if (n !== null && n !== undefined) {
        const f = mtof(s.root + 12 + n);
        if (s.lead === "flute") {
          this.tone(f * 0.985, f, s.beat * 1.5, 0.075, { delay, dest: to, attack: 0.03, echo: 0.12 });
          this.puff(f * 2, f * 2, s.beat * 1.1, 0.02, { delay, dest: to, q: 9, attack: 0.02 });
        } else if (s.lead === "bell") {
          this.tone(f, f, s.beat * 4, 0.075, { delay, dest: to, echo: 0.24 });
          this.tone(f * 3.01, f * 3, s.beat * 1.6, 0.018, { delay, dest: to });
        } else {
          this.tone(f, f, s.beat * 2.2, 0.07, { type: "triangle", delay, dest: to, echo: 0.14 });
          this.tone(f * 4, f * 4, 0.08, 0.018, { delay, dest: to });
        }
      }
    }
    // リズム
    const kick = (v: number) => this.tone(125, 46, 0.15, v, { delay, dest: to });
    const snare = (v: number) => this.puff(2000, 1300, 0.1, v, { delay, dest: to, q: 0.7 });
    const hat = (v: number) => this.puff(7800, 7200, 0.035, v, { delay, dest: to, type: "highpass" });
    if (s.drums === "soft") {
      if (k === 0 || k === 5) kick(0.24);
      if (k === 2 || k === 6) snare(0.075);
      hat(k % 2 ? 0.022 : 0.036);
    } else if (s.drums === "brush") {
      if (k === 0) kick(0.17);
      if (k === 2 || k === 6) snare(0.04);
      if (k % 2 === 0) hat(0.02);
    } else if (s.drums === "festival") {
      if (k === 0 || k === 3 || k === 4 || (bar % 4 === 3 && k > 4)) {
        this.tone(k === 0 ? 105 : 140, 58, 0.24, k === 0 ? 0.32 : 0.2, { delay, dest: to });
        this.puff(500, 200, 0.05, 0.08, { delay, dest: to, q: 0.7 });
      }
      if (k === 2 || k === 6 || k === 7) this.ring_(2500, delay, 0.028, to);
    }
  }

  /** お祭りの、かね（ちゃんちき） */
  private ring_(freq: number, delay: number, vol: number, dest: AudioNode): void {
    for (const [r, a] of [[1, 1], [1.52, 0.7], [2.31, 0.4]] as const) this.tone(freq * r, freq * r, 0.13, vol * a, { delay, dest });
  }

  /** 季節の音。つぎまでの秒数を返す */
  private ambience(): number {
    const dest = this.rig!.amb;
    const r = Math.random;
    if (this.song === "hiru") {
      // すずめ
      const n = 2 + Math.floor(r() * 3);
      const base = 3600 + r() * 900;
      for (let i = 0; i < n; i += 1) this.tone(base * (1 + r() * 0.12), base * 0.8, 0.07, 0.05, { delay: i * 0.13, dest });
      return 1.6 + r() * 3.4;
    }
    if (this.song === "sakura") {
      // ホー……ホケキョ
      this.tone(1180, 1220, 0.85, 0.055, { attack: 0.3, dest, echo: 0.25 });
      this.tone(1900, 3000, 0.09, 0.07, { delay: 0.95, dest, echo: 0.25 });
      this.tone(3150, 2300, 0.1, 0.07, { delay: 1.06, dest, echo: 0.25 });
      this.tone(2300, 2900, 0.2, 0.06, { delay: 1.18, dest, echo: 0.25 });
      return 7 + r() * 7;
    }
    if (this.song === "yuyake") {
      // ひぐらし（カナカナカナ…）
      const base = 3500 + r() * 350;
      for (let i = 0; i < 17; i += 1) this.tone(base * (1 + i * 0.004), base * 0.985, 0.07, 0.042 * Math.sin(((i + 2) / 19) * Math.PI), { delay: i * (0.094 - i * 0.0014), type: "triangle", dest });
      return 5 + r() * 5;
    }
    if (this.song === "matsuri" || this.song === "hoshi") {
      // 鈴虫（リーン、リーン）
      const base = 4150 + r() * 260;
      for (let k = 0; k < 2; k += 1) for (let i = 0; i < 13; i += 1) this.tone(base, base * 1.004, 0.045, 0.028 * Math.sin(((i + 1) / 14) * Math.PI), { delay: k * 0.62 + i * 0.038, dest });
      return 2.2 + r() * 2.2;
    }
    if (this.song === "momiji") {
      // こおろぎ（コロコロコロ、リー）
      const base = 3900 + r() * 260;
      for (let i = 0; i < 9; i += 1) this.tone(base * 0.97, base, 0.05, 0.03 * Math.sin(((i + 2) / 11) * Math.PI), { delay: i * 0.066, dest });
      for (let i = 0; i < 12; i += 1) this.tone(base * 1.02, base * 1.025, 0.03, 0.024 * (1 - i / 14), { delay: 0.64 + i * 0.026, dest });
      return 2.6 + r() * 3;
    }
    if (this.song === "aurora") {
      // 北の空の、氷がふれあうような音
      for (let i = 0; i < 4; i += 1) this.tone(2350 * [1, 1.25, 1.5, 1.875, 2][Math.floor(r() * 5)]!, 2350, 0.9, 0.012, { delay: i * (0.3 + r() * 0.5), dest, echo: 0.4 });
    }
    // 雪の夜の、風
    this.puff(330, 520, 4.4, 0.075, { attack: 2, q: 1.8, dest });
    return 4.4 + r() * 3;
  }
}
