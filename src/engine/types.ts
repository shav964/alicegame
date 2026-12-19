export type DollId =
  | 'suigintou'
  | 'kanaria'
  | 'suiseiseki'
  | 'souseiseki'
  | 'shinku'
  | 'hinaichigo'
  | 'kirakishou';

export type SpiritId = 'meimei' | 'pizzicato' | 'suidream' | 'lempicka' | 'holie' | 'berrybell';

/** ドール本体の固有能力 */
export type SkillId = 'feather' | 'petals' | 'scissors' | 'watering' | 'violin' | 'strawberry' | 'march';

/** 固有能力の使い方（対象など）。skillOptions が列挙し、そのまま action に渡す */
export interface SkillOption {
  skill: SkillId;
  /** 対象のコマ */
  target?: string;
  /** 動かす先のマス */
  node?: number;
  /** 出目に足す数 */
  amount?: number;
  /** 対象の陣営 */
  faction?: DollId;
}

/** 守護 / 救出 / 妨害 / 足止め */
export type SpiritAbility = 'guard' | 'rescue' | 'block' | 'slow' | 'hunt';

export type PieceKind = 'doll' | 'spirit';

export interface Piece {
  id: string;
  kind: PieceKind;
  /** 本来の持ち主 */
  origin: DollId;
  /** いま操作している陣営（お供になると主の陣営に変わる） */
  faction: DollId;
  /** いるマス。捕らわれている・盤から消えている間は null */
  node: number | null;
  /** 自分を運んでいるコマのID（スタックの一番上） */
  carriedBy: string | null;
  /** 自分の下に捕らえているドール（捕らえた順・平坦化済み） */
  cargo: string[];
  /** このラウンドで最初に捕らえた陣営（横取り判定用） */
  firstCapturer: DollId | null;
  removed: boolean;
}

export type FactionStatus = 'alive' | 'absorbed' | 'follower' | 'stopped';

export interface Faction {
  id: DollId;
  human: boolean;
  status: FactionStatus;
  /** お供になったときの主 */
  master: DollId | null;
  /** 自分のお供（お供になった順） */
  followers: DollId[];
  /** このラウンドで取り込んだローザミスティカ */
  absorbed: DollId[];
  /** 横取りして取り込んだ数（拒絶反応） */
  rejection: number;
  /** 足止めされている（次の手番はドール本体を動かせない） */
  slowed: boolean;
  /** このラウンドで人工精霊の能力を使った回数（回数制限のある能力用） */
  abilityUsed?: number;
  /** このラウンドで守護の身代わりをした回数 */
  guardUsed?: number;
  /** 薔薇の花びら：次の自分の手番まで捕まらない */
  petalShield?: boolean;
  /** このラウンドで中央のマスの力を受けた回数 */
  blessed?: number;
  /** このラウンドで足止めを使った回数 */
  slowUsed?: number;
  /** このラウンドでまとわりついた回数 */
  clingUsed?: number;
  /** このラウンドで固有能力を使った回数 */
  skillUsed?: number;
  /** このラウンドで2つめの固有能力を使った回数 */
  skillUsed2?: number;
  /** バイオリン：次の手番をまるごと休む */
  skipNext?: boolean;
  /** 取り込んで奪った固有能力（残り回数） */
  stolenSkills?: { skill: SkillId; uses: number }[];
}

export interface Totals {
  points: number;
  roundWins: number;
  absorbedTotal: number;
  history: number[];
}

export interface Move {
  pieceId: string;
  dest: number;
  path: number[];
  /** 実際に進んだ歩数（導きで出目と変わることがある） */
  steps?: number;
}

export interface PendingDecision {
  /** 持ち帰ったドール（お供の場合もある）。この陣営が取り込む／お供にするを決める */
  capturer: DollId;
  /** 持ち帰った側のチーム（主）。お供にすると、この主のお供になる */
  team?: DollId;
  victim: DollId;
  stolen: boolean;
}

export type Phase = 'awaitRoll' | 'awaitMove' | 'awaitSpirit' | 'awaitDecision' | 'roundOver' | 'gameOver';

export type LogKind = 'info' | 'move' | 'capture' | 'deliver' | 'ability' | 'skill' | 'round' | 'warn';

/** 演出つきの大きなできごと */
export type GameEventType = 'capture' | 'counter' | 'deliver' | 'absorb' | 'follower' | 'rescue' | 'guard' | 'surrender' | 'win';

export interface GameEvent {
  type: GameEventType;
  actor: DollId;
  target?: DollId;
}

/** 効果音・演出のきっかけ */
export type Sfx =
  | 'move'
  | 'capture'
  | 'sendHome'
  | 'deliver'
  | 'absorb'
  | 'follower'
  | 'rescue'
  | 'guard'
  | 'slow'
  | 'hunt'
  | 'trap'
  | 'warp'
  | 'box'
  | 'bless'
  | 'collapse'
  | 'note'
  | 'petal'
  | 'clock'
  | 'vine'
  | 'skill'
  | 'rejection'
  | 'stop'
  | 'round';

export interface LogEntry {
  text: string;
  kind: LogKind;
  sfx?: Sfx;
  /** 通し番号（UIで新しいできごとを見分ける） */
  seq?: number;
  /** 固有能力のカットイン */
  cutin?: { doll: DollId; skill: SkillId };
  /** 大きなできごとの演出（actor が target に対して起こした） */
  event?: GameEvent;
}

export interface RoundResult {
  round: number;
  winner: DollId | null;
  points: Record<string, number>;
}

export interface Settings {
  lastRoundDouble: boolean;
  /** CPUの評価に混ぜるゆらぎ（大きいほど弱い） */
  cpuNoise: number;
}

export interface LastRoll {
  doll: DollId;
  value: number;
  kind: 'move' | 'rejection' | 'slowed' | 'skill' | 'spirit';
}

export interface GameState {
  version: 1;
  seed: number;
  rng: number;
  players: number;
  /** 席順（鞄の並び順） */
  order: DollId[];
  human: DollId;
  settings: Settings;
  round: number;
  turnCount: number;
  current: number;
  phase: Phase;
  roll: number | null;
  lastRoll: LastRoll | null;
  moves: Move[];
  pieces: Record<string, Piece>;
  factions: Record<string, Faction>;
  pending: PendingDecision[];
  totals: Record<string, Totals>;
  results: RoundResult[];
  log: LogEntry[];
  /** この手番は足止めでドール本体を動かせない */
  dollLocked?: boolean;
  /** この手番に固有能力を使った */
  skillUsedThisTurn?: boolean;
  /** 苺わだち */
  traps?: { node: number; by: DollId }[];
  /** このラウンドで開けた謎の箱のマス */
  openedBoxes?: number[];
  /** 謎の箱の「もう一度」：この手番のあと、同じ陣営がもう一度手番 */
  extraTurn?: boolean;
  /** 崩れる床：マス → ひびの数 */
  cracks?: Record<string, number>;
  /** 崩れて通れなくなったマス */
  collapsed?: number[];
  /** つる・白い茨（止まると次の手番動けない） */
  hazards?: { node: number; kind: 'vine' | 'thorn' }[];
  /** 時計の針になっている道の番号 */
  clockRoad?: number;
  /** 音符に止まった：このあとドールがもう少し進める */
  noteBonus?: boolean;
  /** おまけ移動の種類（人工精霊のおまけ／音符のメロディ） */
  bonusKind?: 'spirit' | 'note';
  /** ラウンドごとのフィールド（古いセーブには無い） */
  fields?: import('../data/fields').FieldId[];
  /** ログの通し番号（古いセーブには無い） */
  logSeq?: number;
}
