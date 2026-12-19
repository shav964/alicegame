import type { DollId, SkillId, SpiritAbility, SpiritId } from '../engine/types';

/** CPUの性格（評価関数の重み）。1.0 が標準 */
export interface Personality {
  /** 攻撃（捕獲・接近）を重視 */
  aggression: number;
  /** 捕らえられる危険を嫌う */
  caution: number;
  /** 捕らえたら急いで鞄へ帰る */
  homing: number;
  /** 取り込みを選ぶ確率のベース（0〜1）。低いほどお供派 */
  absorb: number;
  /** 守りたい相手（双子など） */
  protect?: DollId;
  /** 救出を優先する度合い */
  rescueBias?: number;
}

export interface DollDef {
  id: DollId;
  name: string;
  /** コマに表示する1文字 */
  short: string;
  color: string;
  textColor: string;
  spirit: SpiritId | null;
  /** 現バージョンで選べるか */
  available: boolean;
  /** ドール本体の固有能力（未実装のドールは null） */
  skill: SkillId | null;
  /** 2つめの固有能力 */
  extraSkill?: SkillId;
  personality: Personality;
}

export interface SkillDef {
  id: SkillId;
  name: string;
  /** 1ラウンドに使える回数 */
  uses: number;
  desc: string;
  /** いつ使えるか：振る前（roll）／振った後（move） */
  timing: 'roll' | 'move';
  /** カットインの演出 */
  effect: 'feather' | 'petal' | 'slash' | 'water' | 'note' | 'berry' | 'toy';
}

/** ドール本体の固有能力（自分の手番に1回まで。回数はラウンドごと） */
export const SKILLS: Record<SkillId, SkillDef> = {
  feather: {
    id: 'feather', name: '黒い羽根', uses: 2, timing: 'move', effect: 'feather',
    desc: '出た目の代わりに、ドールを1〜6マスの好きな距離だけ飛ばして動かす',
  },
  petals: {
    id: 'petals', name: '薔薇の花びら', uses: 2, timing: 'move', effect: 'petal',
    desc: 'ドールから2マス以内の相手ドール1体を、隣のマスへ1マス動かす',
  },
  scissors: {
    id: 'scissors', name: '庭師の鋏', uses: 2, timing: 'move', effect: 'slash',
    desc: 'ドールから2マス以内の相手コマを切る。運ばれているドールは解放、人工精霊やお供は鞄へ送り返し、相手ドールは次の手番動けなくなる',
  },
  watering: {
    id: 'watering', name: '庭師の如雨露', uses: 2, timing: 'move', effect: 'water',
    desc: 'サイコロを振ったあと、出目を+1する',
  },
  violin: {
    id: 'violin', name: 'バイオリン', uses: 2, timing: 'move', effect: 'note',
    desc: '相手1体を選ぶ。その相手は次の手番をまるごと休む',
  },
  march: {
    id: 'march', name: 'おもちゃの行進', uses: 2, timing: 'move', effect: 'toy',
    desc: 'ドールから3マス以内の相手ドール1体を、おもちゃたちが雛苺のほうへ1マス引き寄せる。隣にいる相手なら、まとわりついて次の手番動けなくする',
  },
  strawberry: {
    id: 'strawberry', name: '苺わだち', uses: 3, timing: 'move', effect: 'berry',
    desc: 'ドールのいるマスに苺のわだちを置く。そこに止まった相手ドールは、次の手番ドール本体を動かせない',
  },
};

export interface SpiritDef {
  id: SpiritId;
  name: string;
  short: string;
  color: string;
  ability: SpiritAbility;
  /** 能力の効果範囲（マス）。妨害は「止まれない範囲」 */
  range: number;
  /** 導き：ドールからこの距離以内なら出目±1（0なら導きなし） */
  guide: number;
  /** 狩り：主のドールが止まったマスから、この距離以内の相手も捕らえられる（省略なら1） */
  pounce?: number;
  /** 妨害：相手ドールが通り抜けられない範囲（省略なら0＝自分のマスだけ） */
  wall?: number;
  /** 導きで増減できる幅（省略なら1） */
  guideStep?: number;
  /** 1ラウンドに使える回数（省略なら無制限） */
  uses?: number;
}

export const SPIRITS: Record<SpiritId, SpiritDef> = {
  meimei: { id: 'meimei', name: 'メイメイ', short: 'メ', color: '#9b7bff', ability: 'hunt', range: 2, guide: 3, pounce: 1 },
  pizzicato: { id: 'pizzicato', name: 'ピチカート', short: 'ピ', color: '#ffd23f', ability: 'slow', range: 2, guide: 3, uses: 3 },
  suidream: { id: 'suidream', name: 'スィドリーム', short: 'ス', color: '#35d07f', ability: 'rescue', range: 0, guide: 0, uses: 3 },
  lempicka: { id: 'lempicka', name: 'レンピカ', short: 'レ', color: '#3d8bff', ability: 'guard', range: 1, guide: 2, uses: 3 },
  holie: { id: 'holie', name: 'ホーリエ', short: 'ホ', color: '#ff4060', ability: 'guard', range: 1, guide: 2, uses: 3 },
  berrybell: { id: 'berrybell', name: 'ベリーベル', short: 'ベ', color: '#ff7ab0', ability: 'rescue', range: 0, guide: 2, uses: 3 },
};

export const ABILITY_TEXT: Record<SpiritAbility, { name: string }> = {
  guard: { name: '守護' },
  rescue: { name: '救出' },
  block: { name: '妨害' },
  hunt: { name: '狩り' },
  slow: { name: '足止め' },
};

const within = (n: number) => (n === 0 ? '同じマス' : `${n}マス以内`);

/** 人工精霊ごとの能力説明（範囲の数値入り） */
export function spiritDesc(sp: SpiritDef): string {
  switch (sp.ability) {
    case 'guard':
      return `${within(sp.range)}にいる自分のドールは捕らえられない。守ったときは身代わりに鞄へ戻る${sp.uses ? `（1ラウンド${sp.uses}回まで）` : ''}`;
    case 'rescue':
      return `救出が得意。捕らわれた自分のドールの運び手から${within(sp.range)}に止まると、ドールを解放して鞄へ戻す${sp.uses ? `（1ラウンド${sp.uses}回まで）` : ''}`;
    case 'block':
      return `相手ドールは、このコマから${within(sp.wall ?? 0)}を通れず、${within(sp.range)}には止まれない`;
    case 'hunt':
      return `主のドールから${within(sp.range)}にいる間、主のドールは相手ドールの${within(sp.pounce ?? 1)}に止まるだけで捕らえられる。さらに主のドールに止まった相手を返り討ちにして捕らえる`;
    case 'slow':
      return `止まったマスから${within(sp.range)}の相手ドールは、次の手番ドール本体を動かせない${sp.uses ? `（1ラウンド${sp.uses}回まで）` : ''}`;
  }
}

export function guideDesc(sp: SpiritDef): string {
  return sp.guide ? `ドールから${sp.guide}マス以内にいれば、ドールの出目を±${sp.guideStep ?? 1}まで変えられる` : 'なし';
}

export const DOLLS: Record<DollId, DollDef> = {
  suigintou: {
    id: 'suigintou', name: '水銀燈', short: '銀', color: '#4a4560', textColor: '#f2eefc',
    spirit: 'meimei', available: true, skill: 'feather',
    personality: { aggression: 1.5, caution: 0.7, homing: 1.0, absorb: 0.85 },
  },
  kanaria: {
    id: 'kanaria', name: '金糸雀', short: '金', color: '#e6c229', textColor: '#2a2205',
    spirit: 'pizzicato', available: true, skill: 'violin',
    personality: { aggression: 1.1, caution: 0.9, homing: 1.0, absorb: 0.5 },
  },
  suiseiseki: {
    id: 'suiseiseki', name: '翠星石', short: '翠', color: '#2f9e5b', textColor: '#f3fff7',
    spirit: 'suidream', available: true, skill: 'watering',
    personality: { aggression: 0.9, caution: 1.2, homing: 1.1, absorb: 0.4, protect: 'souseiseki', rescueBias: 1.6 },
  },
  souseiseki: {
    id: 'souseiseki', name: '蒼星石', short: '蒼', color: '#3567c4', textColor: '#f2f6ff',
    spirit: 'lempicka', available: true, skill: 'scissors',
    personality: { aggression: 1.0, caution: 1.0, homing: 1.0, absorb: 0.5, protect: 'suiseiseki' },
  },
  shinku: {
    id: 'shinku', name: '真紅', short: '紅', color: '#c41e3a', textColor: '#fff2f4',
    spirit: 'holie', available: true, skill: 'petals',
    personality: { aggression: 0.8, caution: 1.3, homing: 1.1, absorb: 0.2 },
  },
  hinaichigo: {
    id: 'hinaichigo', name: '雛苺', short: '苺', color: '#f29bbd', textColor: '#3a0f20',
    spirit: 'berrybell', available: true, skill: 'strawberry', extraSkill: 'march',
    personality: { aggression: 0.8, caution: 0.9, homing: 1.0, absorb: 0.3, rescueBias: 1.2 },
  },
  kirakishou: {
    id: 'kirakishou', name: '雪華綺晶', short: '雪', color: '#e9e3f5', textColor: '#3a2f52',
    spirit: null, available: false, skill: null,
    personality: { aggression: 1.3, caution: 0.8, homing: 1.0, absorb: 0.9 },
  },
};

export const DOLL_IDS = Object.keys(DOLLS) as DollId[];
export const PLAYABLE_DOLLS = DOLL_IDS.filter((d) => DOLLS[d].available);

export function spiritOf(doll: DollId): SpiritDef | null {
  const sp = DOLLS[doll].spirit;
  return sp ? SPIRITS[sp] : null;
}

export function skillOf(doll: DollId): SkillDef | null {
  const sk = DOLLS[doll].skill;
  return sk ? SKILLS[sk] : null;
}

export function abilityOf(doll: DollId): SpiritAbility | null {
  const sp = DOLLS[doll].spirit;
  return sp ? SPIRITS[sp].ability : null;
}
