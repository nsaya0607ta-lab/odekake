/**
 * まんまる銀河ゴルフの音（Web Audio でその場で作る。音のファイルは使わない）
 * =============================================================
 * ・曲：銀河ごとの音階で、オルゴールとやわらかい和音を、少しずつちがう並びで鳴らしつづける
 * ・重力の声：飛んでいるあいだ、球の速さが音の高さ、星への近さが音の大きさになる（星をかすめると、ひゅうんと鳴く）
 * ・音量はアプリの設定（BGM・タップ音のスライダー）にしたがう。遊んでいる間はアプリのBGMを止める
 */
import { getAudioContext, resumeAudioContext } from "@/lib/audio-context";
import { setBgmSuppressed } from "@/lib/bgm-engine";
import type { ChapterId } from "@/lib/games/galaxy-golf/chapters";
import type { BodyKind } from "@/lib/games/galaxy-golf/config";
import { DEFAULT_BGM_VOLUME, getBgmVolume, getTapVolume, SOUND_SETTINGS_EVENT, sliderToGain } from "@/lib/sound-settings";

type Rig = { ac: AudioContext; master: GainNode; sfx: GainNode; bgm: GainNode; echo: DelayNode; noise: AudioBuffer };
type Voice = { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** 銀河ごとの曲：根音（MIDI）・5音の音階・和音の進み・1拍の秒数 */
const MUSIC: Record<ChapterId, { root: number; scale: number[]; chords: number[][]; beat: number }> = {
  mikan: { root: 60, scale: [0, 2, 4, 7, 9], chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]], beat: 0.42 },
  daifuku: { root: 62, scale: [0, 2, 4, 7, 11], chords: [[0, 4, 11], [-5, -1, 4], [-3, 0, 7], [-7, -3, 4]], beat: 0.5 },
  temari: { root: 57, scale: [0, 3, 5, 7, 10], chords: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-7, -4, 0]], beat: 0.36 },
  ume: { root: 62, scale: [0, 1, 5, 7, 8], chords: [[0, 5, 7], [-4, 0, 5], [-7, 0, 1], [-5, 0, 7]], beat: 0.46 },
  tsukimi: { root: 59, scale: [0, 2, 3, 7, 9], chords: [[0, 3, 7], [-5, -2, 2], [-3, 2, 5], [-7, -3, 2]], beat: 0.54 },
  chikuwa: { root: 55, scale: [0, 2, 5, 7, 9], chords: [[0, 5, 9], [-5, 0, 4], [-3, 2, 5], [-7, -2, 2]], beat: 0.4 },
};

export class GalaxyAudio {
  private rig: Rig | null = null;
  private voice: Voice | null = null;
  private timer = 0;
  private step = 0;
  private nextAt = 0;
  private walk = 4;
  private paused = false;
  private song: ChapterId;
  private onSettings = () => this.applyVolume();
  private onVisible = () => this.setPaused(document.hidden);

  constructor(song: ChapterId) {
    this.song = song;
    setBgmSuppressed(true);
    window.addEventListener(SOUND_SETTINGS_EVENT, this.onSettings);
    document.addEventListener("visibilitychange", this.onVisible);
  }

  setSong(song: ChapterId): void {
    this.song = song;
  }

  /** 画面に触れたときに呼ぶ（iPhone は、それまで音を出せない） */
  ensure(): void {
    if (!this.rig) {
      try {
        const ac = getAudioContext();
        const master = ac.createGain();
        const sfx = ac.createGain();
        const bgm = ac.createGain();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 4;
        // 宇宙らしい、短いこだま
        const echo = ac.createDelay(1);
        echo.delayTime.value = 0.31;
        const back = ac.createGain();
        back.gain.value = 0.36;
        const soft = ac.createBiquadFilter();
        soft.type = "lowpass";
        soft.frequency.value = 2400;
        echo.connect(soft);
        soft.connect(back);
        back.connect(echo);
        soft.connect(master);
        sfx.connect(master);
        bgm.connect(master);
        master.connect(comp);
        comp.connect(ac.destination);
        const noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.8), ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
        this.rig = { ac, master, sfx, bgm, echo, noise };
        this.applyVolume();
        this.timer = window.setInterval(() => this.playAhead(), 90);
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
    rig.master.gain.setTargetAtTime(this.paused ? 0 : 0.9, t, 0.04);
    rig.sfx.gain.setTargetAtTime(sliderToGain(getTapVolume()), t, 0.03);
    rig.bgm.gain.setTargetAtTime(scale * 0.5, t, 0.05);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyVolume();
  }

  destroy(): void {
    window.clearInterval(this.timer);
    window.removeEventListener(SOUND_SETTINGS_EVENT, this.onSettings);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.hush();
    if (this.rig) {
      const { master, ac, echo } = this.rig;
      master.gain.setTargetAtTime(0, ac.currentTime, 0.05);
      window.setTimeout(() => {
        master.disconnect();
        echo.disconnect();
      }, 400);
      this.rig = null;
    }
    setBgmSuppressed(false);
  }

  /* ---------- 曲 ---------- */

  private playAhead(): void {
    const rig = this.rig;
    if (!rig || this.paused || rig.ac.state !== "running") return;
    const m = MUSIC[this.song];
    const now = rig.ac.currentTime;
    if (this.nextAt < now - 0.5) this.nextAt = now + 0.1;
    while (this.nextAt < now + 0.35) {
      const at = this.nextAt;
      const beat = this.step % 32;
      const chord = m.chords[Math.floor(beat / 8)]!;
      if (beat % 8 === 0) this.pad(chord.map((c) => mtof(m.root + c - 12)), at, m.beat * 8.4);
      // オルゴール：となりの音へ行ったり来たりする散歩。拍のあたまほど鳴りやすい
      const chance = beat % 4 === 0 ? 0.86 : beat % 2 === 0 ? 0.5 : 0.24;
      if (Math.random() < chance) {
        this.walk += Math.floor(Math.random() * 5) - 2;
        if (this.walk < 0) this.walk = 2;
        if (this.walk > 11) this.walk = 8;
        const oct = Math.floor(this.walk / m.scale.length);
        this.bell(mtof(m.root + 12 + oct * 12 + m.scale[this.walk % m.scale.length]!), at, 0.085, rig.bgm, 1.5);
      }
      this.step += 1;
      this.nextAt += m.beat;
    }
  }

  private pad(freqs: number[], at: number, dur: number): void {
    const rig = this.rig!;
    const g = rig.ac.createGain();
    const f = rig.ac.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(420, at);
    f.frequency.linearRampToValueAtTime(980, at + dur * 0.5);
    f.frequency.linearRampToValueAtTime(420, at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.052, at + dur * 0.35);
    g.gain.linearRampToValueAtTime(0, at + dur);
    f.connect(g);
    g.connect(rig.bgm);
    for (const freq of freqs) {
      for (const cents of [-5, 5]) {
        const o = rig.ac.createOscillator();
        o.type = "triangle";
        o.frequency.value = freq;
        o.detune.value = cents;
        o.connect(f);
        o.start(at);
        o.stop(at + dur + 0.05);
      }
    }
  }

  private bell(freq: number, at: number, vol: number, dest: AudioNode, len = 1.1): void {
    const rig = this.rig!;
    const g = rig.ac.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(dest);
    const send = rig.ac.createGain();
    send.gain.value = 0.34;
    g.connect(send);
    if (dest === rig.sfx || dest === rig.bgm) send.connect(rig.echo);
    for (const [ratio, amp] of [
      [1, 1],
      [2.0, 0.28],
      [4.07, 0.12],
    ] as const) {
      const o = rig.ac.createOscillator();
      const a = rig.ac.createGain();
      a.gain.value = amp;
      o.frequency.value = freq * ratio;
      o.connect(a);
      a.connect(g);
      o.start(at);
      o.stop(at + len + 0.05);
    }
  }

  /* ---------- 効果音 ---------- */

  private tone(freq: number, to: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0): void {
    const rig = this.rig;
    if (!rig) return;
    const at = rig.ac.currentTime + delay;
    const o = rig.ac.createOscillator();
    const g = rig.ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(rig.sfx);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private puff(freq: number, to: number, dur: number, vol: number, q = 1, delay = 0): void {
    const rig = this.rig;
    if (!rig) return;
    const at = rig.ac.currentTime + delay;
    const src = rig.ac.createBufferSource();
    src.buffer = rig.noise;
    const f = rig.ac.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), at + dur);
    const g = rig.ac.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(rig.sfx);
    src.start(at, Math.random() * 0.2, dur + 0.05);
  }

  tap(): void {
    this.tone(660, 760, 0.07, 0.1);
  }

  /** ねらっているとき、強さが変わるたびの「きりっ」 */
  tick(power: number): void {
    this.tone(320 + power * 2.6, 330 + power * 2.6, 0.035, 0.045, "triangle");
  }

  shoot(power: number): void {
    this.tone(180 + power, 520 + power * 2.2, 0.18, 0.24, "sine");
    this.puff(700, 2600, 0.24, 0.16 + power / 1400);
  }

  bounce(kind: BodyKind, speed: number): void {
    const v = Math.min(1, 0.25 + speed / 260);
    if (kind === "temari") {
      this.tone(520, 300, 0.2, 0.3 * v);
      this.tone(1040, 900, 0.1, 0.1 * v, "triangle");
    } else if (kind === "daifuku") {
      this.tone(210, 90, 0.2, 0.32);
      this.puff(500, 180, 0.12, 0.14, 0.7);
    } else if (kind === "ume") {
      this.tone(300, 760, 0.16, 0.22 * v, "triangle");
    } else if (kind === "suika") {
      this.tone(150, 82, 0.22, 0.42 * v);
    } else if (kind === "home") {
      this.puff(1400, 500, 0.16, 0.18, 0.8);
      this.tone(240, 140, 0.12, 0.2);
    } else {
      this.tone(270, 150, 0.15, 0.32 * v);
    }
  }

  star(count: number): void {
    const rig = this.rig;
    if (!rig) return;
    const m = MUSIC[this.song];
    const base = m.root + 24;
    const notes = [0, 2, 4].map((i) => m.scale[i]!);
    this.bell(mtof(base + notes[Math.min(2, count)]!), rig.ac.currentTime, 0.24, rig.sfx);
    this.bell(mtof(base + notes[Math.min(2, count)]! + 12), rig.ac.currentTime + 0.07, 0.13, rig.sfx);
  }

  warp(): void {
    this.puff(3200, 300, 0.22, 0.24, 3);
    this.puff(300, 3600, 0.26, 0.22, 3, 0.1);
    this.tone(900, 180, 0.16, 0.14);
    this.tone(200, 1100, 0.2, 0.14, "sine", 0.1);
  }

  cloud(): void {
    this.puff(1800, 600, 0.4, 0.14, 0.5);
  }

  hole(): void {
    this.tone(420, 34, 0.75, 0.34, "sine");
    this.puff(1600, 70, 0.7, 0.2, 2);
  }

  lost(): void {
    this.tone(700, 170, 0.6, 0.15, "triangle");
  }

  near(): void {
    this.tone(500, 380, 0.16, 0.12, "triangle");
    this.tone(400, 290, 0.22, 0.12, "triangle", 0.14);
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
    g.gain.linearRampToValueAtTime(0.5, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.19);
    for (const [freq, q, vol] of [
      [780, 5, 0.55],
      [1500, 7, 0.32],
      [2700, 6, 0.1],
    ] as const) {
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

  goal(level: 1 | 2 | 3): void {
    const rig = this.rig;
    if (!rig) return;
    const m = MUSIC[this.song];
    const run = level === 3 ? [0, 1, 2, 3, 4, 5, 7, 9] : level === 2 ? [0, 2, 3, 5, 7] : [0, 2, 5];
    run.forEach((d, i) => {
      const note = m.root + 12 + Math.floor(d / 5) * 12 + m.scale[d % 5]!;
      this.bell(mtof(note), rig.ac.currentTime + 0.1 + i * 0.085, 0.24, rig.sfx, i === run.length - 1 ? 1.9 : 0.8);
    });
    this.bark(0.02);
    this.bark(0.26, 1.08);
    if (level === 3) this.bark(0.5, 1.16);
  }

  stamp(index: number): void {
    const rig = this.rig;
    if (!rig) return;
    this.tone(180, 90, 0.12, 0.3);
    this.bell(mtof(MUSIC[this.song].root + 24 + [0, 4, 7][index % 3]!), rig.ac.currentTime + 0.03, 0.18, rig.sfx, 0.9);
  }

  /* ---------- 重力の声 ---------- */

  /** speed: 球の速さ、pull: いちばん強い引力（加速度） */
  sing(speed: number, pull: number): void {
    const rig = this.rig;
    if (!rig) return;
    if (!this.voice) {
      const a = rig.ac.createOscillator();
      const b = rig.ac.createOscillator();
      const filter = rig.ac.createBiquadFilter();
      const gain = rig.ac.createGain();
      a.type = "sine";
      b.type = "triangle";
      b.detune.value = 7;
      filter.type = "lowpass";
      filter.frequency.value = 900;
      gain.gain.value = 0;
      a.connect(filter);
      b.connect(filter);
      filter.connect(gain);
      gain.connect(rig.sfx);
      a.start();
      b.start();
      this.voice = { a, b, filter, gain };
    }
    const t = rig.ac.currentTime;
    const f = 130 + Math.min(520, speed) * 0.95;
    this.voice.a.frequency.setTargetAtTime(f, t, 0.03);
    this.voice.b.frequency.setTargetAtTime(f * 1.5, t, 0.03);
    this.voice.filter.frequency.setTargetAtTime(500 + Math.min(420, pull) * 5, t, 0.04);
    this.voice.gain.gain.setTargetAtTime(0.012 + Math.min(0.085, pull / 3600), t, 0.04);
  }

  hush(): void {
    const { rig, voice } = this;
    if (!rig || !voice) return;
    this.voice = null;
    const t = rig.ac.currentTime;
    voice.gain.gain.setTargetAtTime(0, t, 0.05);
    voice.a.stop(t + 0.4);
    voice.b.stop(t + 0.4);
  }
}
