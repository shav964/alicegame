import type { Settings } from '../engine/types';

/** ルール調整用の数値はここにまとめる */
export const RULES = {
  rounds: 5,
  board: {
    /** 1人あたりの外周マス数（外周 = 人数 × この値） */
    ringPerPlayer: 8,
    /** 外周から中央（アリスの座）までの道のマス数 */
    roadLength: 3,
  },
  scoring: {
    winner: 10,
    /** お供になった順の得点。足りない分は followerRest */
    followers: [5, 3],
    followerRest: 1,
    /** 手番上限で引き分けたとき（仮ルール） */
    draw: { survivor: 3, follower: 1 },
    lastRoundMultiplier: 2,
  },
  /** 1ラウンドの手番上限 = 人数 × この値（仮ルール） */
  turnLimitPerPlayer: 40,
  /** CPUが「取り込む」を選ぶ確率の下限・上限（どちらも必ず20%以上の確率で選ばれる） */
  cpuDecision: { minAbsorb: 0.2, maxAbsorb: 0.8 },
  /** 救出：どの人工精霊も、運び手と同じマスに止まればこの回数まで取り返せる（救出が得意な人工精霊は SPIRITS の uses） */
  rescue: { baseUses: 1 },
  /** まとわりつく：1ラウンドに使える回数（無制限だと持ち帰りが永遠に止まるため） */
  cling: { uses: 2 },
  /** 中央のマス：1体が1ラウンドに力を受けられる回数 */
  centerBlessUses: 2,
  /** ドールを動かしたあと、人工精霊がおまけで動ける歩数（この範囲でランダム） */
  spiritBonus: { min: 1, max: 2 },
  /** 拒絶反応：手番開始時にサイコロを振り、この目なら動けない */
  rejectionSkipFace: 1,
  /** 選べる人数（今後 7・8 人へ拡張） */
  playerCountOptions: [4],
} as const;

export const DEFAULT_SETTINGS: Settings = {
  lastRoundDouble: false,
  cpuNoise: 0,
};

/** noise：CPUの評価に混ぜるゆらぎ。0 なら毎回いちばん良いと判断した手を打つ */
export const CPU_LEVELS = [
  { label: 'つよい', noise: 0 },
  { label: 'ふつう', noise: 0.15 },
  { label: 'よわい', noise: 0.7 },
] as const;

/** v0.2 以前のゆらぎの値を今の段階に読み替える */
export const LEGACY_NOISE: Record<number, number> = { 0.1: 0, 0.5: 0, 1.4: 0.7 };
