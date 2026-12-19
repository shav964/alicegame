import type { DollId } from '../engine/types';

/** フィールド：各ドールの nのフィールド ＋ 最終ラウンド用の舞台（classic は旧セーブ・テスト用の基本形） */
export type FieldId = DollId | 'final' | 'classic';

/** 盤の形 */
export interface LayoutSpec {
  /** 1人あたりの外周マス数（外周 = 人数 × この値） */
  ringPerPlayer: number;
  /** 中央（アリスの座）があるか */
  center: boolean;
  /** 各席から内側へ伸びる道（at：鞄の位置から次の鞄までの何割の所から出るか、length：道のマス数） */
  roads: { at: number; length: number }[];
  /** 内側の輪（道は一番近い内側のマスにつながる） */
  innerRing?: { radius: number; count: number; offset?: number; spokes?: number };
  /** 外周の2点を結ぶ近道（every：何席ごとに作るか） */
  chords?: { from: number; to: number; length: number; every?: number }[];
  /** 鏡の位置（各席の外周のどこか。割合）。向かい合う席の鏡どうしがつながる。省略は0.25 */
  mirrorAt?: number;
  /** 謎の箱の位置（各席の外周のどこか。割合）。省略は0.75 */
  boxAt?: number;
  /** 鏡も謎の箱も置かない（基本形・テスト用） */
  noEvents?: boolean;
  /** 追加の謎の箱の位置（おもちゃ箱） */
  extraBoxAt?: number;
  /** 特別なマス（各席の外周の割合の位置に置く） */
  special?: { kind: SpecialKind; at: number[] };
}

/** フィールドの特別なマス */
export type SpecialKind = 'crack' | 'note' | 'petal';

/** フィールドごとの名物ギミック */
export interface Gimmick {
  name: string;
  desc: string;
  kind: 'crumble' | 'notes' | 'vines' | 'clock' | 'petals' | 'toys' | 'thorns' | 'light';
  /** 何手番ごとに起きるか（つる・茨・時計の針） */
  every?: number;
}

/** 見た目（背景は今後、ユーザーの指定に合わせて描く） */
export interface FieldTheme {
  /** 背景の上下のグラデーション */
  sky: [string, string];
  /** マスの色・線の色・アクセント */
  sq: string;
  line: string;
  accent: string;
  /** 明るい背景（マスや光る行き先を濃い色にする） */
  light?: boolean;
}

export interface FieldDef {
  id: FieldId;
  name: string;
  owner: DollId | null;
  layout: LayoutSpec;
  theme: FieldTheme;
  gimmick?: Gimmick;
  /** 背景画像を使うときのぼかしの強さ（省略・0ならぼかさない） */
  imageBlur?: number;
  /** 背景画像を使うときに暗くする度合い（0〜1。省略は0.25） */
  imageDim?: number;
  /** 背景画像に重ねる白いもや（0〜1。省略は0） */
  imageHaze?: number;
  /** 背景画像のふちを暗くする度合い（0〜1。省略は0.55） */
  imageVignette?: number;
}

export const FIELDS: Record<FieldId, FieldDef> = {
  classic: {
    id: 'classic', name: 'nのフィールド', owner: null,
    layout: { ringPerPlayer: 8, center: true, roads: [{ at: 0.5, length: 3 }], noEvents: true },
    theme: { sky: ['#1d1922', '#1d1922'], sq: '#2a2430', line: '#554b5c', accent: '#cdb58a' },
  },
  suigintou: {
    id: 'suigintou', name: '水銀燈のnのフィールド', owner: 'suigintou',
    layout: { ringPerPlayer: 8, center: true, roads: [{ at: 0.5, length: 3 }], special: { kind: 'crack', at: [0.375, 0.625] } },
    theme: { sky: ['#14121c', '#2a2438'], sq: '#26222f', line: '#5b5470', accent: '#b9b0dc' },
    gimmick: { name: '崩れる床', kind: 'crumble', desc: 'ひび割れた床は、ドールが2回通ると崩れて通れなくなる。崩れたときに上にいたコマは鞄へ落ちる' },
  },
  kanaria: {
    id: 'kanaria', name: '金糸雀のnのフィールド', owner: 'kanaria',
    layout: { ringPerPlayer: 8, center: false, roads: [{ at: 0.5, length: 1 }], innerRing: { radius: 0.18, count: 12, spokes: 0 }, special: { kind: 'note', at: [0.375, 0.625] } },
    theme: { sky: ['#141a33', '#0c1020'], sq: '#20253a', line: '#6a6a8a', accent: '#e6c229' },
    gimmick: { name: '音符', kind: 'notes', desc: '音符のマスに止まったドールは、メロディに乗ってもう1〜2マス進める' },
  },
  suiseiseki: {
    id: 'suiseiseki', name: '翠星石のnのフィールド', owner: 'suiseiseki',
    layout: { ringPerPlayer: 8, center: true, roads: [{ at: 0, length: 3 }, { at: 0.5, length: 3 }] },
    theme: { sky: ['#0f1f16', '#1a2a1f'], sq: '#1f2e24', line: '#3f6b4f', accent: '#2f9e5b' },
    gimmick: { name: '伸びるつる', kind: 'vines', every: 6, desc: '手番が進むと、ところどころにつるが伸びる。つるに止まったドールは絡まって次の手番動けない' },
  },
  souseiseki: {
    id: 'souseiseki', name: '蒼星石のnのフィールド', owner: 'souseiseki',
    layout: { ringPerPlayer: 8, center: true, roads: [{ at: 0, length: 3 }] },
    theme: { sky: ['#0f1626', '#1a2238'], sq: '#1f2636', line: '#3f5788', accent: '#3567c4' },
    gimmick: { name: '時計の針', kind: 'clock', every: 3, desc: '中央へ向かう道の1本が時計の針。針の道は通れず、数手番ごとに次の道へ動き、針の上のコマを一緒に運ぶ' },
  },
  shinku: {
    id: 'shinku', name: '真紅のnのフィールド', owner: 'shinku',
    layout: { ringPerPlayer: 8, center: true, roads: [{ at: 0.25, length: 3 }, { at: 0.75, length: 3 }], special: { kind: 'petal', at: [0.375, 0.625] } },
    theme: { sky: ['#1f0f14', '#2e1a20'], sq: '#2e1f25', line: '#7a3a4a', accent: '#c41e3a' },
    gimmick: { name: '薔薇の花びら', kind: 'petals', desc: '花びらの積もったマスに止まったドールは、次の自分の手番まで捕まらない' },
  },
  hinaichigo: {
    id: 'hinaichigo', name: '雛苺のnのフィールド', owner: 'hinaichigo',
    layout: { ringPerPlayer: 6, center: true, roads: [{ at: 0.5, length: 2 }], extraBoxAt: 0.67 },
    theme: { sky: ['#2a1820', '#1f141a'], sq: '#2e2229', line: '#8a5a70', accent: '#f29bbd' },
    gimmick: { name: 'おもちゃ箱', kind: 'toys', desc: '謎の箱が2倍あり、いいことが出やすい' },
  },
  kirakishou: {
    id: 'kirakishou', name: '雪華綺晶のnのフィールド', owner: 'kirakishou',
    layout: { ringPerPlayer: 8, center: false, roads: [], chords: [{ from: 0.5, to: 1.5, length: 3 }] },
    theme: { sky: ['#1c1a24', '#2a2836'], sq: '#2a2834', line: '#6a6488', accent: '#e9e3f5' },
    gimmick: { name: '白い茨', kind: 'thorns', every: 5, desc: '白い茨のマスが多く、止まったドールは次の手番動けない。茨は数手番ごとに場所が変わる' },
  },
  final: {
    id: 'final', name: 'アリスゲーム 最終舞台', owner: null,
    layout: { ringPerPlayer: 8, center: true, roads: [{ at: 0.5, length: 2 }], innerRing: { radius: 0.17, count: 8, offset: 0.5, spokes: 4 } },
    theme: { sky: ['#1a0f14', '#0c080e'], sq: '#2a1f26', line: '#8c7a5a', accent: '#cdb58a' },
    imageDim: 0.05,
    imageHaze: 0.22,
    imageVignette: 0.3,
    gimmick: { name: '光の階段', kind: 'light', desc: '中央の世界樹の根の効果が2倍（回数が2回ぶん増える）' },
  },
};

/** ラウンド1〜4は参加ドールのフィールドをランダムな順に、ラウンド5は最終舞台 */
export function pickFields(participants: DollId[], rounds: number, shuffle: <T>(xs: readonly T[]) => T[]): FieldId[] {
  const pool = shuffle(participants.filter((d) => d in FIELDS) as FieldId[]);
  const out: FieldId[] = [];
  for (let r = 0; r < rounds - 1; r++) out.push(pool[r % pool.length]);
  out.push('final');
  return out;
}
