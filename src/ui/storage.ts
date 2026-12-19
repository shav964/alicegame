import { LEGACY_NOISE } from '../data/rules';
import type { DollId, GameState } from '../engine/types';

const SAVE_KEY = 'alicegame.save.v1';
const PREFS_KEY = 'alicegame.prefs.v1';

export interface Prefs {
  speed: 'slow' | 'normal' | 'fast';
  sound: boolean;
  /** 効果音の音量（0〜1） */
  volume: number;
  lastDoll: DollId | null;
  cpuNoise: number;
  lastRoundDouble: boolean;
}

const DEFAULT_PREFS: Prefs = { speed: 'normal', sound: true, volume: 0.5, lastDoll: null, cpuNoise: 0, lastRoundDouble: false };

export function saveGame(s: GameState) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* 保存できない環境でも遊べるようにする */
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as GameState;
    if (s.version !== 1) return null;
    s.settings.cpuNoise = LEGACY_NOISE[s.settings.cpuNoise] ?? s.settings.cpuNoise;
    return s;
  } catch {
    return null;
  }
}

export function clearGame() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* noop */
  }
}

export function loadPrefs(): Prefs {
  try {
    const p: Prefs = { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
    p.cpuNoise = LEGACY_NOISE[p.cpuNoise] ?? p.cpuNoise;
    return p;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* noop */
  }
}
