import { abilityOf, DOLLS, PLAYABLE_DOLLS, skillOf, SKILLS, SPIRITS, spiritOf } from '../data/dolls';
import { DEFAULT_SETTINGS, RULES } from '../data/rules';
import { boardOf, type Board } from './board';
import { FIELDS, pickFields } from '../data/fields';
import { bagOf, destinations, fieldBlocked, guardedAt, huntActive, huntZone, isMaster, legalMoves, piecesAt, rescueRange, rescueUsesLeft, spiritId } from './moves';
import { die, rand, shuffle } from './rng';
import type { DollId, GameEvent, GameState, LogEntry, LogKind, Move, PendingDecision, Piece, Settings, Sfx, SkillId, SkillOption } from './types';

export type Choice = 'absorb' | 'follower';

export type Action =
  | { type: 'roll' }
  | { type: 'skill'; option: SkillOption }
  | { type: 'skipSpirit' }
  | { type: 'surrender'; to: DollId }
  | { type: 'move'; pieceId: string; dest: number }
  | { type: 'decide'; choice: Choice }
  | { type: 'nextRound' };

export interface NewGameOptions {
  human: DollId;
  players?: number;
  seed?: number;
  settings?: Partial<Settings>;
  /** 指定しなければ残りのドールからランダム */
  opponents?: DollId[];
}

const nameOf = (d: DollId) => DOLLS[d].name;

function log(s: GameState, text: string, kind: LogKind = 'info', sfx?: Sfx, cutin?: LogEntry['cutin'], event?: GameEvent) {
  s.logSeq = (s.logSeq ?? 0) + 1;
  s.log.push({ text, kind, sfx, seq: s.logSeq, cutin, event });
  if (s.log.length > 100) s.log.splice(0, s.log.length - 100);
}

export function newGame(o: NewGameOptions): GameState {
  const players = o.players ?? 4;
  const seed = (o.seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
  const s: GameState = {
    version: 1,
    seed,
    rng: seed,
    players,
    order: [],
    human: o.human,
    settings: { ...DEFAULT_SETTINGS, ...o.settings },
    round: 1,
    turnCount: 0,
    current: 0,
    phase: 'awaitRoll',
    roll: null,
    lastRoll: null,
    moves: [],
    pieces: {},
    factions: {},
    pending: [],
    totals: {},
    results: [],
    log: [],
  };
  const others = o.opponents ?? shuffle(s, PLAYABLE_DOLLS.filter((d) => d !== o.human)).slice(0, players - 1);
  if (others.length !== players - 1) throw new Error('参加ドールの数が人数と合いません');
  s.order = shuffle(s, [o.human, ...others]);
  s.fields = pickFields(s.order, RULES.rounds, (xs) => shuffle(s, xs));
  for (const d of s.order) s.totals[d] = { points: 0, roundWins: 0, absorbedTotal: 0, history: [] };
  initRound(s);
  return s;
}

/** ラウンド開始：全ドール復活、盤面リセット */
function initRound(s: GameState) {
  const board = boardOf(s);
  s.pieces = {};
  s.factions = {};
  for (const d of s.order) {
    const bag = bagOf(board, s, d);
    const base = { origin: d, faction: d, node: bag, carriedBy: null, cargo: [], firstCapturer: null, removed: false };
    s.pieces[d] = { id: d, kind: 'doll', ...base };
    s.pieces[spiritId(d)] = { id: spiritId(d), kind: 'spirit', ...base, cargo: [] };
    s.factions[d] = {
      id: d, human: d === s.human, status: 'alive', master: null,
      followers: [], absorbed: [], rejection: 0, slowed: false,
    };
  }
  s.turnCount = 0;
  s.current = (s.round - 1) % s.players;
  s.phase = 'awaitRoll';
  s.roll = null;
  s.lastRoll = null;
  s.moves = [];
  s.pending = [];
  s.traps = [];
  s.openedBoxes = [];
  s.extraTurn = false;
  setupGimmick(board, s);
  s.skillUsedThisTurn = false;
  log(s, `―― 第${s.round}ラウンド開始：${FIELDS[s.fields?.[s.round - 1] ?? 'classic'].name} ――`, 'round');
}

/** いま操作を待っている陣営 */
export function actorOf(s: GameState): DollId {
  if (s.phase === 'awaitDecision' && s.pending.length) return s.pending[0].capturer;
  return s.order[s.current];
}

export function step(prev: GameState, action: Action): GameState {
  const s = structuredClone(prev);
  const board = boardOf(s);
  switch (action.type) {
    case 'roll':
      if (s.phase !== 'awaitRoll') throw new Error('いまはサイコロを振れません');
      doRoll(board, s);
      break;
    case 'skill': {
      const key = JSON.stringify(normalize(action.option));
      if (!skillOptions(board, s).some((o) => JSON.stringify(normalize(o)) === key)) throw new Error('その固有能力は使えません');
      applySkill(board, s, action.option);
      break;
    }
    case 'move': {
      if (s.phase !== 'awaitMove' && s.phase !== 'awaitSpirit') throw new Error('いまは移動できません');
      const mv = s.moves.find((m) => m.pieceId === action.pieceId && m.dest === action.dest);
      if (!mv) throw new Error('その移動はできません');
      const bonusPhase = s.phase === 'awaitSpirit';
      const bonusKind = s.bonusKind;
      s.noteBonus = false;
      applyMove(board, s, mv);
      s.moves = [];
      s.roll = null;
      resolveFinalDeliveries(board, s);
      const me = s.order[s.current];
      if (s.pending.length) s.phase = 'awaitDecision';
      else if (!bonusPhase && s.noteBonus && mv.pieceId === me) startNoteBonus(board, s);
      else if ((!bonusPhase || bonusKind === 'note') && mv.pieceId === me) startSpiritBonus(board, s);
      else afterAction(s);
      break;
    }
    case 'surrender': {
      if (s.phase !== 'awaitRoll' || !surrenderTargets(s).includes(action.to)) throw new Error('差し出せません');
      surrender(board, s, s.order[s.current], action.to);
      afterAction(s);
      break;
    }
    case 'skipSpirit':
      if (s.phase !== 'awaitSpirit') throw new Error('いまは選べません');
      s.moves = [];
      // 音符で進まなかったときも、人工精霊のおまけ移動はある
      if (s.bonusKind === 'note') startSpiritBonus(board, s);
      else afterAction(s);
      break;
    case 'decide': {
      if (s.phase !== 'awaitDecision') throw new Error('いまは選べません');
      const d = s.pending.shift()!;
      applyDecision(board, s, d, action.choice);
      resolveFinalDeliveries(board, s);
      if (!s.pending.length) afterAction(s);
      break;
    }
    case 'nextRound':
      if (s.phase !== 'roundOver') throw new Error('ラウンドが終わっていません');
      if (s.round >= RULES.rounds) s.phase = 'gameOver';
      else {
        s.round++;
        initRound(s);
      }
      break;
  }
  return s;
}

function doRoll(board: Board, s: GameState) {
  const me = s.order[s.current];
  const f = s.factions[me];
  if (f.rejection > 0) {
    const r = die(s);
    s.lastRoll = { doll: me, value: r, kind: 'rejection' };
    if (r === RULES.rejectionSkipFace) {
      log(s, `${nameOf(me)}：拒絶反応（${r}）。取り込んだローザミスティカが抵抗して動けない`, 'warn', 'rejection');
      endTurn(s);
      return;
    }
  }
  s.dollLocked = f.slowed;
  if (f.slowed) {
    // 足止め：この手番はドール本体を動かせない（人工精霊・お供は動ける）
    log(s, `${nameOf(me)}は足止めされていて、ドールが動けない`, 'ability', 'slow');
    f.slowed = false;
  }
  rollForMove(board, s, me);
}

/* ---------------- ドール本体の固有能力 ---------------- */

const normalize = (o: SkillOption) => ({ skill: o.skill, target: o.target, node: o.node, amount: o.amount, faction: o.faction });

/** このラウンドに残っている固有能力の回数 */
export function skillUsesLeft(s: GameState, d: DollId): number {
  const def = skillOf(d);
  if (!def) return 0;
  return def.uses - (s.factions[d].skillUsed ?? 0);
}

/** いま使える固有能力（自分の能力と、取り込んで奪った能力）と、その残り回数 */
export function availableSkills(s: GameState, d: DollId): { skill: SkillId; uses: number; stolen: boolean }[] {
  const out: { skill: SkillId; uses: number; stolen: boolean }[] = [];
  const own = skillOf(d);
  if (own && skillUsesLeft(s, d) > 0) out.push({ skill: own.id, uses: skillUsesLeft(s, d), stolen: false });
  const extra = DOLLS[d].extraSkill;
  if (extra) {
    const left = SKILLS[extra].uses - (s.factions[d].skillUsed2 ?? 0);
    if (left > 0) out.push({ skill: extra, uses: left, stolen: false });
  }
  for (const st of s.factions[d].stolenSkills ?? []) {
    if (st.uses > 0 && st.skill !== own?.id && st.skill !== extra) out.push({ skill: st.skill, uses: st.uses, stolen: true });
  }
  return out;
}

/** 黒い羽根：1〜6マスの好きな距離 */
function featherMoves(board: Board, s: GameState, me: DollId): Move[] {
  const seen = new Map<number, Move>();
  for (let steps = 1; steps <= 6; steps++) {
    for (const [dest, path] of destinations(board, s, s.pieces[me], steps)) {
      if (!seen.has(dest)) seen.set(dest, { pieceId: me, dest, path, steps });
    }
  }
  return [...seen.values()];
}

/** いまの手番の陣営が使える固有能力の選択肢（使えなければ空） */
export function skillOptions(board: Board, s: GameState): SkillOption[] {
  if (s.phase !== 'awaitMove') return [];
  const me = s.order[s.current];
  const f = s.factions[me];
  if (f.status !== 'alive' || s.skillUsedThisTurn) return [];
  return availableSkills(s, me).flatMap((a) => optionsFor(board, s, me, a.skill));
}

function optionsFor(board: Board, s: GameState, me: DollId, skill: SkillId): SkillOption[] {
  const doll = s.pieces[me];
  const free = !doll.removed && doll.node !== null;
  const out: SkillOption[] = [];
  switch (skill) {
    case 'feather':
      if (free && !s.dollLocked && featherMoves(board, s, me).length) out.push({ skill: 'feather' });
      break;
    case 'petals':
      if (!free) break;
      for (const d of s.order) {
        const e = s.pieces[d];
        if (d === me || s.factions[d].status !== 'alive' || e.node === null || e.removed) continue;
        if (board.nodes[e.node].kind === 'bag' || board.dist[doll.node!][e.node] > 2) continue;
        for (const n of board.nodes[e.node].neighbors) {
          if (board.nodes[n].kind !== 'bag' && !piecesAt(s, n).some(isMaster)) out.push({ skill: 'petals', target: d, node: n });
        }
      }
      break;
    case 'scissors':
      if (!free) break;
      for (const p of Object.values(s.pieces)) {
        if (p.faction === me || p.removed || p.node === null || board.nodes[p.node].kind === 'bag') continue;
        if (board.dist[doll.node!][p.node] > 2) continue;
        if (!isMaster(p) || p.cargo.length || !s.factions[p.faction].slowed) out.push({ skill: 'scissors', target: p.id });
      }
      break;
    case 'watering':
      // +1 しても動ける手があるときだけ
      if (s.roll !== null && mainMoves(board, s, me, s.roll + 1).length) out.push({ skill: 'watering', amount: 1 });
      break;
    case 'violin':
      for (const d of s.order) {
        if (d !== me && s.factions[d].status === 'alive' && !s.factions[d].skipNext) out.push({ skill: 'violin', faction: d });
      }
      break;
    case 'march':
      if (!free) break;
      for (const d of s.order) {
        const e = s.pieces[d];
        if (d === me || s.factions[d].status !== 'alive' || e.node === null || e.removed) continue;
        if (board.nodes[e.node].kind === 'bag' || board.dist[doll.node!][e.node] > 3) continue;
        out.push({ skill: 'march', target: d });
      }
      break;
    case 'strawberry':
      if (free && doll.node !== bagOf(board, s, me) && !(s.traps ?? []).some((t) => t.node === doll.node)) out.push({ skill: 'strawberry' });
      break;
  }
  return out;
}

/** 固有能力を使う。CPUの先読みでも使う */
export function applySkill(board: Board, s: GameState, opt: SkillOption) {
  const me = s.order[s.current];
  const def = SKILLS[opt.skill];
  const f = s.factions[me];
  if (skillOf(me)?.id === opt.skill && skillUsesLeft(s, me) > 0) {
    f.skillUsed = (f.skillUsed ?? 0) + 1;
  } else if (DOLLS[me].extraSkill === opt.skill) {
    f.skillUsed2 = (f.skillUsed2 ?? 0) + 1;
  } else {
    f.stolenSkills = (f.stolenSkills ?? []).map((st) => (st.skill === opt.skill ? { ...st, uses: st.uses - 1 } : st));
  }
  s.skillUsedThisTurn = true;
  const doll = s.pieces[me];
  let detail = '';
  switch (opt.skill) {
    case 'feather':
      s.moves = featherMoves(board, s, me);
      s.roll = null;
      s.dollLocked = false;
      s.lastRoll = { doll: me, value: 0, kind: 'skill' };
      s.phase = 'awaitMove';
      detail = '好きな距離を飛べる';
      break;
    case 'petals': {
      const t = s.pieces[opt.target!];
      t.node = opt.node!;
      detail = `${nameOf(t.faction)}を花びらで押し流した`;
      triggerTrap(board, s, t);
      break;
    }
    case 'scissors': {
      const t = s.pieces[opt.target!];
      if (isMaster(t) && !t.cargo.length) {
        s.factions[t.faction].slowed = true;
        detail = `${nameOf(t.faction)}と人工精霊の絆を断ち、次の手番動けなくした`;
      } else if (isMaster(t)) {
        const freed = t.cargo.map((id) => s.pieces[id]);
        for (const c of freed) {
          c.carriedBy = null;
          c.firstCapturer = null;
          c.node = bagOf(board, s, c.faction);
        }
        t.cargo = [];
        detail = `${freed.map((c) => nameOf(c.origin)).join('・')}を${nameOf(t.faction)}から切り離した`;
      } else {
        t.node = bagOf(board, s, t.faction);
        detail = `${pieceLabel(t)}を鞄へ送り返した`;
      }
      break;
    }
    case 'watering':
      s.roll = (s.roll ?? 0) + opt.amount!;
      s.moves = mainMoves(board, s, me, s.roll);
      s.lastRoll = { doll: me, value: Math.min(6, s.roll), kind: 'skill' };
      detail = `出目が${s.roll}になった`;
      break;
    case 'violin':
      s.factions[opt.faction!].skipNext = true;
      detail = `${nameOf(opt.faction!)}は次の手番を休む`;
      break;
    case 'march': {
      const t = s.pieces[opt.target!];
      const d = board.dist[doll.node!][t.node!];
      const blocked = new Set(fieldBlocked(board, s));
      const step1 = board.nodes[t.node!].neighbors.find(
        (n) => board.nodes[n].kind !== 'bag' && !blocked.has(n) && board.dist[doll.node!][n] === d - 1 && !piecesAt(s, n).some(isMaster),
      );
      if (d > 1 && step1 !== undefined) {
        t.node = step1;
        detail = `おもちゃたちが${nameOf(t.faction)}を引き寄せた`;
        triggerTrap(board, s, t);
      } else {
        s.factions[t.faction].slowed = true;
        detail = `おもちゃたちが${nameOf(t.faction)}にまとわりついた。次の手番は動けない`;
      }
      break;
    }
    case 'strawberry':
      s.traps = [...(s.traps ?? []), { node: doll.node!, by: me }];
      detail = '苺のわだちを置いた';
      break;
  }
  log(s, `${nameOf(me)}「${def.name}」！ ${detail}`, 'skill', 'skill', { doll: me, skill: def.id });
  // 盤面が変わったので、出目で動ける手を数え直す
  if (opt.skill !== 'feather' && opt.skill !== 'watering' && s.roll !== null) s.moves = mainMoves(board, s, me, s.roll);
  if (s.phase === 'awaitMove') {
    if (!s.moves.length) {
      log(s, `${nameOf(me)}：動かせるコマがない`, 'warn', 'stop');
      endTurn(s);
    }
  }
}

/** とどめの持ち帰り（これでラウンドが決着する）は、お供にしても相手に得点を渡すだけなので必ず取り込む */
function resolveFinalDeliveries(board: Board, s: GameState) {
  while (s.pending.length) {
    const victims = new Set(s.pending.map((p) => p.victim));
    const remaining = s.order.filter((d) => s.factions[d].status === 'alive' && !victims.has(d));
    if (remaining.length > 1) return;
    const d = s.pending.shift()!;
    log(s, `とどめの持ち帰り。${nameOf(d.victim)}は取り込まれる`, 'info');
    applyDecision(board, s, d, 'absorb');
  }
}

/** 世界樹の根（中央のマス）：主のドールが止まると、固有能力と人工精霊の能力の回数が1回ぶん増える（1体につき1ラウンド RULES.centerBlessUses 回） */
function dreamDoor(board: Board, s: GameState, p: Piece) {
  if (!isMaster(p) || p.node !== board.center || board.center < 0) return;
  const f = s.factions[p.origin];
  if (f.status !== 'alive' || (f.blessed ?? 0) >= RULES.centerBlessUses) return;
  f.blessed = (f.blessed ?? 0) + 1;
  const got: string[] = [];
  const k = FIELDS[board.field].gimmick?.kind === 'light' ? 2 : 1;
  const sk = skillOf(p.origin);
  if (sk) {
    f.skillUsed = (f.skillUsed ?? 0) - k;
    got.push(`「${sk.name}」`);
  }
  const ab = abilityOf(p.origin);
  if (ab === 'guard') f.guardUsed = (f.guardUsed ?? 0) - k;
  if (ab === 'slow') f.slowUsed = (f.slowUsed ?? 0) - k;
  // 救出はどの人工精霊も持っている
  f.abilityUsed = (f.abilityUsed ?? 0) - k;
  const sp = spiritOf(p.origin);
  if (sp) got.push(`${sp.name}の${ab === 'guard' ? '守護・' : ab === 'slow' ? '足止め・' : ''}救出`);
  log(s, `${nameOf(p.origin)}が世界樹の根から力を受けた：${got.join('と')}の回数が${k}回増えた`, 'ability', 'bless');
}

/** 謎の箱：ドールが止まると開いて、ランダムでいいこと／悪いことが起きる（開けた箱はそのラウンドは消える） */
function openBox(board: Board, s: GameState, p: Piece) {
  if (p.kind !== 'doll' || p.node === null || !board.boxes.includes(p.node) || (s.openedBoxes ?? []).includes(p.node)) return;
  s.openedBoxes = [...(s.openedBoxes ?? []), p.node];
  const me = p.origin;
  const f = s.factions[me];
  const toys = FIELDS[board.field].gimmick?.kind === 'toys';
  // おもちゃ箱は悪いこと（茨）とからっぽが出にくい
  const roll = toys ? rand(s) * 0.72 : rand(s);
  const canSkill = f.status === 'alive' && !!skillOf(me);
  let text: string;
  if (roll < 0.25 && canSkill) {
    f.skillUsed = (f.skillUsed ?? 0) - 1;
    text = `固有能力「${skillOf(me)!.name}」の回数が1回増えた`;
  } else if (roll < 0.5) {
    s.extraTurn = true;
    text = 'この手番のあと、もう一度手番がくる';
  } else if (roll < 0.65 && f.status === 'alive') {
    const sp = s.pieces[spiritId(me)];
    if (sp && !sp.removed && sp.node !== null) {
      sp.node = p.node;
      text = `${pieceLabel(sp)}がそばへ飛んできた`;
    } else {
      text = 'からっぽだった';
    }
  } else if (roll < 0.85) {
    f.slowed = true;
    text = '茨が飛び出した！ 次の手番は動けない';
  } else {
    text = 'からっぽだった';
  }
  log(s, `${nameOf(me)}が謎の箱を開けた：${text}`, 'ability', 'box');
}

/** 苺わだち：相手のわだちに止まった主ドールは、次の手番ドール本体を動かせない */
function triggerTrap(board: Board, s: GameState, p: Piece) {
  if (p.kind !== 'doll' || p.node === null) return;
  const traps = s.traps ?? [];
  // 作った本人（お供になっていても）と、その本人のチームには効かない
  const i = traps.findIndex((t) => t.node === p.node && t.by !== p.origin && s.pieces[t.by]?.faction !== p.faction);
  if (i < 0 || board.nodes[p.node].kind === 'bag') return;
  const t = traps[i];
  s.traps = traps.filter((_, j) => j !== i);
  s.factions[p.origin].slowed = true;
  log(s, `${nameOf(p.origin)}が${nameOf(t.by)}の苺わだちにはまった！`, 'ability', 'trap');
}

/**
 * 出目で動かせる手。ドールが動けるならドールを必ず動かす（そのあと人工精霊がおまけで動ける）。
 * ドールが捕まっている・足止めされているなどで動けないときだけ、人工精霊が出目で動く
 */
export function mainMoves(board: Board, s: GameState, me: DollId, roll: number): Move[] {
  const all = legalMoves(board, s, me, roll);
  const doll = s.dollLocked ? [] : all.filter((m) => m.pieceId === me);
  return doll.length ? doll : all.filter((m) => m.pieceId !== me);
}

function rollForMove(board: Board, s: GameState, me: DollId) {
  const r = die(s);
  s.roll = r;
  s.moves = mainMoves(board, s, me, r);
  s.lastRoll = { doll: me, value: r, kind: s.dollLocked ? 'slowed' : 'move' };
  if (!s.moves.length) {
    log(s, `${nameOf(me)}：${r}の目。動かせるコマがない`, 'warn', 'stop');
    endTurn(s);
    return;
  }
  s.phase = 'awaitMove';
}

/** 移動とその結果（捕獲・持ち帰り・人工精霊の能力）を処理する。CPUの先読みでも使う */
export function applyMove(board: Board, s: GameState, inMove: Move) {
  const p = s.pieces[inMove.pieceId];
  const F = p.faction;
  p.node = inMove.dest;
  // 鏡：止まったマスが鏡なら、対になった鏡へ抜ける
  const warpTo = board.mirrors[inMove.dest];
  const move = warpTo === undefined ? inMove : { ...inMove, dest: warpTo };
  if (warpTo !== undefined) p.node = warpTo;
  const pieceName = pieceLabel(p);
  const who = p.kind === 'doll' && p.origin === F ? pieceName : `${nameOf(F)}の${pieceName}${p.kind === 'doll' ? '（お供）' : ''}`;
  const steps = move.steps ?? move.path.length - 1;
  const guide = s.roll !== null && steps !== s.roll ? `（導き${steps > s.roll ? `+${steps - s.roll}` : `−${s.roll - steps}`}）` : '';

  if (board.nodes[move.dest].kind === 'bag') {
    log(s, `${who}が鞄に戻った${guide}`, 'move', 'move');
    if (p.kind === 'doll' && p.cargo.length) {
      for (const id of p.cargo) {
        const v = s.pieces[id];
        v.carriedBy = null;
        s.pending.push({ capturer: p.origin, team: F, victim: v.origin, stolen: v.firstCapturer !== F });
      }
      log(s, `${pieceName}が${p.cargo.map((id) => nameOf(s.pieces[id].origin)).join('・')}を鞄に持ち帰った`, 'deliver', 'deliver', undefined, {
        type: 'deliver',
        actor: p.origin,
        target: s.pieces[p.cargo[0]].origin,
      });
      p.cargo = [];
    }
    return;
  }
  log(s, `${who}が${steps}マス進んだ${guide}`, 'move', 'move');
  if (warpTo !== undefined) log(s, `${who}が鏡を抜けて、反対側の鏡から現れた`, 'ability', 'warp');

  const others = piecesAt(s, move.dest).filter((o) => o.id !== p.id);
  if (p.kind === 'doll') {
    const caught: string[] = [];
    let firstCaught: DollId | null = null;
    // 狩り：人工精霊が近くにいれば、隣のマスの相手ドールにも飛びかかれる（お供には人工精霊がいないので使えない）
    const zone = huntZone(board, s, p.origin, move.dest);
    const pounced = zone.flatMap((n) => piecesAt(s, n).filter((e) => isMaster(e) && e.faction !== F));
    if (pounced.length) log(s, `${pieceLabel(s.pieces[spiritId(p.origin)])}の羽根に導かれ、${pieceName}が飛びかかった`, 'ability', 'hunt');
    for (const e of [...others, ...pounced]) {
      if (e.faction === F || !isMaster(e)) continue;
      // 返り討ち：狩りが有効な相手に止まると、逆に捕らえられる（お供は鞄へ追い返される）
      if (e.node === move.dest && huntActive(board, s, e.faction, e.node)) {
        if (isMaster(p)) {
          capture(s, e, p);
          log(s, `${nameOf(e.faction)}が${pieceName}を返り討ちにした！`, 'capture', 'capture', undefined, { type: 'counter', actor: e.faction, target: p.origin });
        } else {
          sendHome(board, s, p, e);
          log(s, `${nameOf(e.faction)}が${pieceName}を返り討ちにして鞄へ追い返した！`, 'capture', 'sendHome', undefined, { type: 'counter', actor: e.faction, target: p.origin });
        }
        return;
      }
      if (s.factions[e.faction].petalShield) {
        log(s, `${nameOf(e.faction)}は薔薇の花びらに守られて捕まらない`, 'ability', 'guard');
        continue;
      }
      const guard = guardedAt(board, s, e.faction, e.node!);
      if (guard) {
        guard.node = bagOf(board, s, e.faction);
        const gf = s.factions[e.faction];
        gf.guardUsed = (gf.guardUsed ?? 0) + 1;
        const left = (spiritOf(e.faction)!.uses ?? Infinity) - gf.guardUsed;
        log(s, `${pieceLabel(guard)}が身を挺して${nameOf(e.faction)}を守った（${pieceLabel(guard)}は鞄へ。身代わりは残り${left}回）`, 'ability', 'guard', undefined, {
          type: 'guard',
          actor: e.faction,
          target: p.origin,
        });
      } else {
        caught.push(nameOf(e.origin), ...e.cargo.map((id) => nameOf(s.pieces[id].origin)));
        firstCaught ??= e.origin;
        capture(s, p, e);
      }
    }
    for (const e of others) {
      if (e.faction === F || isMaster(e) || e.node !== move.dest) continue;
      const stolen = e.cargo.map((id) => nameOf(s.pieces[id].origin));
      sendHome(board, s, e, p);
      log(s, `${pieceName}が${pieceLabel(e)}を鞄へ送り返した${stolen.length ? `（運んでいた${stolen.join('・')}を奪った）` : ''}`, 'capture', 'sendHome');
    }
    if (caught.length) log(s, `${pieceName}が${caught.join('・')}を捕らえた！`, 'capture', 'capture', undefined, { type: 'capture', actor: p.origin, target: firstCaught! });
    triggerTrap(board, s, p);
    openBox(board, s, p);
    dreamDoor(board, s, p);
    landGimmick(board, s, p, inMove.path);
  } else if (p.kind === 'spirit') {
    const ab = abilityOf(p.origin);
    // 救出：どの人工精霊も、運び手のマスに止まれば自分のドールを取り返せる（回数制限あり）
    if (rescueUsesLeft(s, F) > 0) {
      for (const o of Object.values(s.pieces)) {
        if (o.removed || o.node === null || !o.cargo.length) continue;
        if (board.dist[o.node][move.dest] > rescueRange(F)) continue;
        for (const cid of [...o.cargo]) {
          const c = s.pieces[cid];
          if (c.origin === F && isMaster(c) && rescueUsesLeft(s, F) > 0) {
            o.cargo = o.cargo.filter((x) => x !== cid);
            c.carriedBy = null;
            c.firstCapturer = null;
            c.node = bagOf(board, s, F);
            s.factions[F].abilityUsed = (s.factions[F].abilityUsed ?? 0) + 1;
            log(s, `${pieceName}が${nameOf(F)}を救出した！`, 'ability', 'rescue', undefined, { type: 'rescue', actor: F, target: o.origin });
          }
        }
      }
    }
    // まとわりつく：取り返せなくても、自分のドールを運んでいる相手は次の手番動けなくなる
    for (const o of piecesAt(s, move.dest)) {
      const f = s.factions[F];
      if (o.kind === 'doll' && o.cargo.includes(F) && !s.factions[o.origin].slowed && (f.clingUsed ?? 0) < RULES.cling.uses) {
        s.factions[o.origin].slowed = true;
        f.clingUsed = (f.clingUsed ?? 0) + 1;
        log(s, `${pieceName}が${nameOf(o.origin)}にまとわりついた！ 次の手番は動けない（残り${RULES.cling.uses - f.clingUsed}回）`, 'ability', 'slow');
      }
    }
    if (ab === 'slow') {
      for (const d of s.order) {
        if (d === F || s.factions[d].status !== 'alive') continue;
        const m = s.pieces[d];
        if (m.node === null || m.node === bagOf(board, s, d)) continue;
        const fF = s.factions[F];
        const limit = spiritOf(F)!.uses ?? Infinity;
        if (board.dist[m.node][move.dest] <= spiritOf(F)!.range && !s.factions[d].slowed && (fF.slowUsed ?? 0) < limit) {
          s.factions[d].slowed = true;
          fF.slowUsed = (fF.slowUsed ?? 0) + 1;
          log(s, `${pieceName}の音色が${nameOf(d)}を足止めした`, 'ability', 'slow');
        }
      }
    }
  }
}

/** 人工精霊・お供を持ち主の鞄へ送り返す。お供が運んでいたドールは、送り返した側が奪う */
function sendHome(board: Board, s: GameState, e: Piece, by: Piece) {
  if (e.cargo.length && by.kind === 'doll' && by.node !== null) {
    for (const id of e.cargo) s.pieces[id].carriedBy = by.id;
    by.cargo.push(...e.cargo);
    e.cargo = [];
  }
  e.node = bagOf(board, s, e.faction);
}

/** ドールを動かしたあと、人工精霊がおまけで1〜3マス（ランダム）動ける */
function startSpiritBonus(board: Board, s: GameState) {
  const me = s.order[s.current];
  const sp = s.pieces[spiritId(me)];
  const alive = s.order.filter((d) => s.factions[d].status === 'alive');
  if (alive.length <= 1 || !sp || sp.removed || sp.node === null || s.factions[me].status !== 'alive') {
    afterAction(s);
    return;
  }
  const { min, max } = RULES.spiritBonus;
  const r = min + Math.floor(rand(s) * (max - min + 1));
  s.moves = [...destinations(board, s, sp, r)].map(([dest, path]) => ({ pieceId: sp.id, dest, path, steps: r }));
  s.lastRoll = { doll: me, value: r, kind: 'spirit' };
  s.bonusKind = 'spirit';
  if (!s.moves.length) {
    afterAction(s);
    return;
  }
  s.phase = 'awaitSpirit';
}

/** 音符：止まったドールが、メロディに乗ってもう1〜2マス進める */
function startNoteBonus(board: Board, s: GameState) {
  const me = s.order[s.current];
  const doll = s.pieces[me];
  const r = 1 + Math.floor(rand(s) * 2);
  s.moves = [...destinations(board, s, doll, r)].map(([dest, path]) => ({ pieceId: me, dest, path, steps: r }));
  if (!s.moves.length) {
    startSpiritBonus(board, s);
    return;
  }
  s.lastRoll = { doll: me, value: r, kind: 'spirit' };
  s.bonusKind = 'note';
  s.phase = 'awaitSpirit';
}

/* ---------------- フィールドのギミック ---------------- */

/** ラウンド開始時の準備 */
function setupGimmick(board: Board, s: GameState) {
  s.cracks = {};
  s.collapsed = [];
  s.hazards = [];
  s.clockRoad = 0;
  s.noteBonus = false;
  const g = FIELDS[board.field].gimmick;
  if (g?.kind === 'thorns') placeHazards(board, s, 'thorn', s.players * 2);
  if (g?.kind === 'vines') placeHazards(board, s, 'vine', 2);
}

/** つる・茨を置ける空いたマス */
function freeNodes(board: Board, s: GameState): number[] {
  const busy = new Set<number>([
    ...Object.keys(board.mirrors).map(Number),
    ...board.boxes,
    ...Object.keys(board.specials).map(Number),
    ...board.entrance,
    ...(s.hazards ?? []).map((h) => h.node),
    ...(s.collapsed ?? []),
    ...Object.values(s.pieces).filter((p) => !p.removed && p.node !== null).map((p) => p.node!),
  ]);
  return board.nodes.filter((n) => (n.kind === 'ring' || n.kind === 'road') && !busy.has(n.id)).map((n) => n.id);
}

function placeHazards(board: Board, s: GameState, kind: 'vine' | 'thorn', count: number) {
  for (let i = 0; i < count; i++) {
    const free = freeNodes(board, s);
    if (!free.length) return;
    s.hazards = [...(s.hazards ?? []), { node: free[Math.floor(rand(s) * free.length)], kind }];
  }
}

/** 何手番かごとに起きるギミック（つるが伸びる・茨が動く・時計の針が進む） */
function tickGimmick(board: Board, s: GameState) {
  const g = FIELDS[board.field].gimmick;
  if (!g?.every || s.turnCount % g.every !== 0) return;
  if (g.kind === 'vines' && (s.hazards ?? []).length < 8) {
    placeHazards(board, s, 'vine', 1);
    log(s, '温室のつるが少し伸びた', 'ability', 'vine');
  } else if (g.kind === 'thorns') {
    s.hazards = [];
    placeHazards(board, s, 'thorn', s.players * 2);
    log(s, '白い茨がうごめき、場所を変えた', 'ability', 'vine');
  } else if (g.kind === 'clock' && board.roads.length) {
    moveClockHand(board, s);
  }
}

/** 時計の針が次の道へ進む。針の上のコマは一緒に運ばれ、行き先の道にいたコマは外周へ押し出される */
function moveClockHand(board: Board, s: GameState) {
  const from = board.roads[(s.clockRoad ?? 0) % board.roads.length];
  const nextIdx = ((s.clockRoad ?? 0) + 1) % board.roads.length;
  const to = board.roads[nextIdx];
  const ringOf = (road: number[]) => board.nodes[road[0]].neighbors.find((n) => board.nodes[n].kind === 'ring') ?? road[0];
  for (const p of Object.values(s.pieces)) {
    if (p.removed || p.node === null) continue;
    const k = to.indexOf(p.node);
    if (k >= 0) p.node = ringOf(to);
  }
  for (const p of Object.values(s.pieces)) {
    if (p.removed || p.node === null) continue;
    const k = from.indexOf(p.node);
    if (k >= 0) p.node = to[Math.min(k, to.length - 1)];
  }
  s.clockRoad = nextIdx;
  log(s, '時計の針が進んだ', 'ability', 'clock');
}

/** 止まったマス・通ったマスのギミック（ドールのみ） */
function landGimmick(board: Board, s: GameState, p: Piece, path: number[]) {
  if (p.kind !== 'doll' || p.node === null) return;
  // 崩れる床：ドールが通る（止まる）たびにひびが進み、2回で崩れる
  for (const n of path.slice(1)) {
    if (board.specials[n] !== 'crack' || (s.collapsed ?? []).includes(n)) continue;
    const cracks = { ...(s.cracks ?? {}) };
    cracks[n] = (cracks[n] ?? 0) + 1;
    s.cracks = cracks;
    if (cracks[n] >= 2) collapse(board, s, n);
  }
  if (p.node === null) return;
  const node = p.node;
  // 音符（ふつうの移動で止まったときだけ）
  if (board.specials[node] === 'note' && s.phase === 'awaitMove') {
    s.noteBonus = true;
    log(s, `${nameOf(p.origin)}が音符に乗った。メロディでもう少し進める`, 'ability', 'note');
  }
  // 薔薇の花びら
  if (board.specials[node] === 'petal') {
    s.factions[p.origin].petalShield = true;
    log(s, `${nameOf(p.origin)}は薔薇の花びらに包まれた。次の手番まで捕まらない`, 'ability', 'petal');
  }
  // つる・白い茨
  const hz = (s.hazards ?? []).find((h) => h.node === node);
  if (hz) {
    s.factions[p.origin].slowed = true;
    log(s, `${nameOf(p.origin)}が${hz.kind === 'vine' ? 'つる' : '白い茨'}に絡まった！ 次の手番は動けない`, 'warn', 'trap');
  }
}

/** 床が崩れる：上にいたコマは鞄へ落ち、運ばれていたドールも解放される */
function collapse(board: Board, s: GameState, n: number) {
  s.collapsed = [...(s.collapsed ?? []), n];
  const fallen: string[] = [];
  for (const p of Object.values(s.pieces)) {
    if (p.removed || p.node !== n) continue;
    for (const id of p.cargo) {
      const c = s.pieces[id];
      c.carriedBy = null;
      c.firstCapturer = null;
      c.node = bagOf(board, s, c.faction);
    }
    p.cargo = [];
    p.node = bagOf(board, s, p.faction);
    fallen.push(pieceLabel(p));
  }
  log(s, `床が崩れ落ちた！${fallen.length ? `（${fallen.join('・')}は鞄へ落ちた）` : ''}`, 'warn', 'collapse');
}

function capture(s: GameState, by: Piece, victim: Piece) {
  const moved = [victim.id, ...victim.cargo];
  victim.cargo = [];
  if (victim.firstCapturer === null) victim.firstCapturer = by.faction;
  for (const id of moved) {
    const v = s.pieces[id];
    v.node = null;
    v.carriedBy = by.id;
  }
  by.cargo.push(...moved);
}

function applyDecision(board: Board, s: GameState, d: PendingDecision, choice: Choice) {
  const vf = s.factions[d.victim];
  const cf = s.factions[d.capturer];
  const team = d.team ?? d.capturer;
  const vp = s.pieces[d.victim];
  // 主が倒れたら、そのお供も止まる（運んでいたドールは解放）
  for (const fol of vf.followers) {
    const fp = s.pieces[fol];
    for (const id of fp.cargo) {
      const c = s.pieces[id];
      c.carriedBy = null;
      c.firstCapturer = null;
      c.node = bagOf(board, s, c.faction);
    }
    fp.cargo = [];
    s.factions[fol].status = 'stopped';
    fp.removed = true;
    fp.node = null;
    log(s, `主を失い、お供の${nameOf(fol)}も止まった`, 'warn', 'stop');
  }
  vf.followers = [];
  const sp = s.pieces[spiritId(d.victim)];
  sp.removed = true;
  sp.node = null;
  vp.carriedBy = null;
  vp.firstCapturer = null;

  if (choice === 'absorb') {
    vf.status = 'absorbed';
    vp.removed = true;
    vp.node = null;
    cf.absorbed.push(d.victim);
    log(s, `${nameOf(d.capturer)}が${nameOf(d.victim)}のローザミスティカを取り込んだ`, 'deliver', 'absorb', undefined, { type: 'absorb', actor: d.capturer, target: d.victim });
    // 取り込んだドールの固有能力を奪う（相手の残り回数ぶん、最低1回）。お供が取り込んだときは主が受け取る
    const vsk = skillOf(d.victim);
    const taker = s.factions[d.capturer].status === 'alive' ? d.capturer : team;
    if (vsk && s.factions[taker].status === 'alive') {
      const uses = Math.max(1, vsk.uses - (vf.skillUsed ?? 0));
      const tf = s.factions[taker];
      const list = tf.stolenSkills ?? [];
      const prev = list.find((x) => x.skill === vsk.id);
      tf.stolenSkills = prev ? list.map((x) => (x === prev ? { ...x, uses: x.uses + uses } : x)) : [...list, { skill: vsk.id, uses }];
      log(s, `${nameOf(taker)}は${nameOf(d.victim)}の固有能力「${vsk.name}」を奪った（${uses}回）`, 'skill', 'absorb');
    }
    if (d.stolen) {
      cf.rejection++;
      log(s, `横取りしたローザミスティカに拒絶反応が起きている…`, 'warn', 'rejection');
    }
  } else {
    vf.status = 'follower';
    vf.master = team;
    s.factions[team].followers.push(d.victim);
    vp.faction = team;
    vp.node = bagOf(board, s, team);
    log(s, `${nameOf(d.victim)}は${nameOf(team)}のお供になった`, 'deliver', 'follower', undefined, { type: 'follower', actor: team, target: d.victim });
  }
}

/** 差し出せる相手（自分のドールが捕まっているとき）。差し出すとラウンドが決着してしまう場合は差し出せない */
export function surrenderTargets(s: GameState): DollId[] {
  if (s.phase !== 'awaitRoll') return [];
  const me = s.order[s.current];
  if (s.factions[me].status !== 'alive' || !s.pieces[me].carriedBy) return [];
  const others = s.order.filter((d) => d !== me && s.factions[d].status === 'alive');
  return others.length >= 2 ? others : [];
}

/** 自分から差し出す：捕まっているドールが、選んだ主のお供になる（拒絶反応は起きない） */
function surrender(board: Board, s: GameState, me: DollId, to: DollId) {
  const p = s.pieces[me];
  const carrier = s.pieces[p.carriedBy!];
  carrier.cargo = carrier.cargo.filter((id) => id !== me);
  log(s, `${nameOf(me)}は自分から${nameOf(to)}にローザミスティカを差し出した`, 'deliver', 'follower', undefined, { type: 'surrender', actor: me, target: to });
  applyDecision(board, s, { capturer: to, team: to, victim: me, stolen: false }, 'follower');
}

/** 1対1で、捕まった側に救出の手段がないなら、その場で取り込んで決着 */
function settleStalemate(board: Board, s: GameState) {
  const alive = s.order.filter((d) => s.factions[d].status === 'alive');
  if (alive.length !== 2) return;
  for (const a of alive) {
    const p = s.pieces[a];
    if (!p.carriedBy) continue;
    const carrier = s.pieces[p.carriedBy];
    const other = alive.find((d) => d !== a)!;
    if (carrier.faction !== other || rescueUsesLeft(s, a) > 0) continue;
    carrier.cargo = carrier.cargo.filter((id) => id !== a);
    log(s, `${nameOf(a)}にはもう救出の手段がない。${nameOf(other)}の勝ちが決まった`, 'round');
    applyDecision(board, s, { capturer: carrier.origin, team: other, victim: a, stolen: false }, 'absorb');
    return;
  }
}

function afterAction(s: GameState) {
  settleStalemate(boardOf(s), s);
  const alive = s.order.filter((d) => s.factions[d].status === 'alive');
  if (alive.length <= 1) {
    finishRound(s, alive[0] ?? null);
    return;
  }
  endTurn(s);
}

function endTurn(s: GameState) {
  const again = s.extraTurn && s.factions[s.order[s.current]].status !== 'absorbed';
  s.extraTurn = false;
  s.turnCount++;
  s.bonusKind = undefined;
  if (s.phase !== 'roundOver') tickGimmick(boardOf(s), s);
  s.roll = null;
  s.moves = [];
  s.skillUsedThisTurn = false;
  if (s.turnCount >= RULES.turnLimitPerPlayer * s.players) {
    log(s, '手番の上限に達した。このラウンドは引き分け', 'round');
    finishRound(s, null);
    return;
  }
  for (let i = again ? 0 : 1; i <= s.players; i++) {
    const idx = (s.current + i) % s.players;
    const st = s.factions[s.order[idx]].status;
    if (st === 'alive' || st === 'follower') {
      s.current = idx;
      break;
    }
  }
  s.phase = 'awaitRoll';
  s.factions[s.order[s.current]].petalShield = false;
  // バイオリン：次の手番をまるごと休む
  const next = s.factions[s.order[s.current]];
  if (next.skipNext) {
    next.skipNext = false;
    log(s, `${nameOf(next.id)}はバイオリンの音色に囚われ、この手番を休む`, 'warn', 'stop');
    endTurn(s);
  }
}

function finishRound(s: GameState, winner: DollId | null) {
  const sc = RULES.scoring;
  const pts: Record<string, number> = Object.fromEntries(s.order.map((d) => [d, 0]));
  if (winner) {
    pts[winner] = sc.winner;
    s.factions[winner].followers.forEach((f, i) => (pts[f] = sc.followers[i] ?? sc.followerRest));
  } else {
    for (const d of s.order) {
      const f = s.factions[d];
      if (f.status !== 'alive') continue;
      pts[d] = sc.draw.survivor;
      for (const x of f.followers) pts[x] = sc.draw.follower;
    }
  }
  const mult = s.settings.lastRoundDouble && s.round === RULES.rounds ? sc.lastRoundMultiplier : 1;
  for (const d of s.order) {
    pts[d] *= mult;
    const t = s.totals[d];
    t.points += pts[d];
    t.history.push(pts[d]);
    t.absorbedTotal += s.factions[d].absorbed.length;
  }
  if (winner) s.totals[winner].roundWins++;
  s.results.push({ round: s.round, winner, points: pts });
  s.phase = 'roundOver';
  s.roll = null;
  s.moves = [];
  log(s, winner ? `第${s.round}ラウンドは${nameOf(winner)}の勝利` : `第${s.round}ラウンドは引き分け`, 'round', 'round', undefined, winner ? { type: 'win', actor: winner } : undefined);
}

/** 合計ポイント → ラウンド勝利数 → 取り込んだローザミスティカ総数 の順 */
export function ranking(s: GameState): DollId[] {
  return [...s.order].sort((a, b) => {
    const A = s.totals[a];
    const B = s.totals[b];
    return B.points - A.points || B.roundWins - A.roundWins || B.absorbedTotal - A.absorbedTotal;
  });
}

export function pieceLabel(p: Piece): string {
  if (p.kind === 'spirit') {
    const sp = DOLLS[p.origin].spirit;
    return sp ? SPIRITS[sp].name : '人工精霊';
  }
  return nameOf(p.origin);
}
