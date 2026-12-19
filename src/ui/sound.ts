import type { Sfx } from '../engine/types';

/**
 * 効果音。音声ファイルは使わず Web Audio で合成する（オフラインでも鳴る・追加の素材不要）。
 * iPhone では最初のタップで AudioContext を有効にする必要がある。
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;

/** 音量（0〜1）。全体の大きさ＝これ×（最大の大きさ） */
let volume = 0.5;
const MAX_GAIN = 1.6;

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.value = volume * MAX_GAIN;
}

export function setSoundEnabled(on: boolean) {
  enabled = on;
}

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume * MAX_GAIN;
    // 音を大きくしても割れないよう、最後に音量をそろえる
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 6;
    comp.ratio.value = 4;
    master.disconnect();
    master.connect(comp).connect(ctx.destination);
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

interface ToneOpts {
  type?: OscillatorType;
  vol?: number;
  at?: number;
  attack?: number;
  to?: number;
}

function tone(freq: number, dur: number, o: ToneOpts = {}) {
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + (o.at ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
  const vol = o.vol ?? 0.2;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + (o.attack ?? 0.008));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur: number, vol: number, at = 0, freq = 2000) {
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + at;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

const SOUNDS: Record<Sfx | 'dice' | 'step' | 'turn' | 'win' | 'lose' | 'select', () => void> = {
  dice: () => {
    for (let i = 0; i < 5; i++) noise(0.04, 0.35, i * 0.07 + Math.random() * 0.02, 1800 + Math.random() * 1500);
  },
  step: () => tone(880, 0.05, { type: 'triangle', vol: 0.06 }),
  select: () => tone(660, 0.06, { type: 'triangle', vol: 0.08 }),
  move: () => {},
  turn: () => {
    tone(659, 0.18, { vol: 0.12 });
    tone(988, 0.3, { vol: 0.1, at: 0.12 });
  },
  capture: () => {
    tone(160, 0.25, { type: 'triangle', vol: 0.35, to: 70 });
    tone(440, 0.18, { type: 'sawtooth', vol: 0.05, at: 0.02 });
    tone(415, 0.35, { type: 'sine', vol: 0.12, at: 0.1 });
  },
  sendHome: () => tone(700, 0.18, { type: 'square', vol: 0.05, to: 250 }),
  deliver: () => [523, 659, 784].forEach((f, i) => tone(f, 0.3, { vol: 0.12, at: i * 0.09 })),
  absorb: () => {
    [220, 262, 330].forEach((f) => tone(f, 1.0, { type: 'sine', vol: 0.1, attack: 0.25 }));
    tone(110, 1.1, { type: 'triangle', vol: 0.15, attack: 0.2 });
  },
  follower: () => [392, 494, 587, 784].forEach((f, i) => tone(f, 0.35, { type: 'triangle', vol: 0.1, at: i * 0.08 })),
  rescue: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.22, { vol: 0.09, at: i * 0.06 })),
  guard: () => {
    tone(1319, 0.6, { vol: 0.08 });
    tone(1976, 0.5, { vol: 0.05, at: 0.04 });
    noise(0.12, 0.08, 0, 5000);
  },
  hunt: () => {
    tone(1200, 0.08, { type: 'square', vol: 0.05 });
    tone(600, 0.25, { type: 'sawtooth', vol: 0.06, at: 0.05, to: 300 });
  },
  slow: () => [587, 523, 440].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.14, at: i * 0.11 })),
  rejection: () => {
    tone(233, 0.5, { type: 'sawtooth', vol: 0.06 });
    tone(330, 0.5, { type: 'sawtooth', vol: 0.06 });
  },
  skill: () => {},
  warp: () => {
    [1568, 1319, 1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.25, { vol: 0.06, at: i * 0.05 }));
    noise(0.4, 0.08, 0, 6000);
  },
  collapse: () => {
    noise(0.7, 0.45, 0, 300);
    tone(90, 0.8, { type: 'triangle', vol: 0.2, to: 40 });
  },
  note: () => [784, 988, 1175].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.1, at: i * 0.1 })),
  petal: () => {
    [1319, 1568, 1760].forEach((f, i) => tone(f, 0.5, { vol: 0.05, at: i * 0.08, attack: 0.05 }));
    noise(0.4, 0.06, 0, 5000);
  },
  clock: () => {
    tone(1200, 0.05, { type: 'square', vol: 0.06 });
    tone(900, 0.05, { type: 'square', vol: 0.06, at: 0.25 });
    tone(196, 1.0, { type: 'sine', vol: 0.12, at: 0.5, attack: 0.01 });
  },
  vine: () => noise(0.5, 0.15, 0, 900),
  bless: () => {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.6, { vol: 0.07, at: i * 0.09, attack: 0.05 }));
    tone(262, 1.2, { type: 'triangle', vol: 0.08, attack: 0.2 });
  },
  box: () => {
    tone(392, 0.12, { type: 'triangle', vol: 0.1 });
    [523, 784, 1047].forEach((f, i) => tone(f, 0.3, { vol: 0.08, at: 0.12 + i * 0.07 }));
  },
  trap: () => {
    noise(0.15, 0.2, 0, 600);
    [523, 440, 349].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.12, at: 0.05 + i * 0.1 }));
  },
  stop: () => tone(300, 0.25, { type: 'triangle', vol: 0.08, to: 200 }),
  round: () => {},
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.8 : 0.22, { type: 'triangle', vol: 0.14, at: i * 0.13 })),
  lose: () => [440, 392, 349, 294].forEach((f, i) => tone(f, 0.35, { type: 'sine', vol: 0.1, at: i * 0.16 })),
};

export function play(name: keyof typeof SOUNDS) {
  if (!enabled || !ctx) return;
  try {
    SOUNDS[name]();
  } catch {
    /* 音が鳴らなくてもゲームは続ける */
  }
}

/** 固有能力のカットインの音（演出ごと） */
const SKILL_SOUNDS: Record<string, () => void> = {
  feather: () => {
    noise(0.6, 0.25, 0, 900);
    tone(220, 0.8, { type: 'sawtooth', vol: 0.05, attack: 0.1, to: 880 });
    tone(110, 0.9, { type: 'triangle', vol: 0.12, attack: 0.05 });
  },
  petal: () => {
    [659, 784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.5, { vol: 0.07, at: i * 0.07 }));
    noise(0.5, 0.1, 0, 4000);
  },
  slash: () => {
    noise(0.12, 0.4, 0, 6000);
    noise(0.12, 0.4, 0.16, 7000);
    tone(1760, 0.3, { type: 'square', vol: 0.04, at: 0.16, to: 440 });
  },
  water: () => {
    for (let i = 0; i < 6; i++) tone(900 + i * 140, 0.12, { vol: 0.07, at: i * 0.06, to: 500 + i * 100 });
  },
  note: () => [784, 988, 1175, 988, 1319].forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.1, at: i * 0.12 })),
  toy: () => {
    for (let i = 0; i < 6; i++) tone(i % 2 ? 330 : 392, 0.08, { type: 'square', vol: 0.06, at: i * 0.12 });
    noise(0.05, 0.2, 0, 2500);
    noise(0.05, 0.2, 0.36, 2500);
  },
  berry: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, { type: 'square', vol: 0.05, at: i * 0.08 })),
};

export function playSkill(effect: string) {
  if (!enabled || !ctx) return;
  try {
    SKILL_SOUNDS[effect]?.();
  } catch {
    /* 音が鳴らなくてもゲームは続ける */
  }
}
