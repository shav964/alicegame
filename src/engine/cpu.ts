import { abilityOf, DOLLS, type Personality } from '../data/dolls';
import { RULES } from '../data/rules';
import { boardOf, type Board } from './board';
import { actorOf, applyMove, applySkill, skillOptions, skillUsesLeft, surrenderTargets, type Action, type Choice } from './game';
import { bagOf, guardedAt, huntActive, huntZone, isGuided, reachable, rescueRange, rescueUsesLeft, spiritOnBoard } from './moves';
import { hashString, rand, type RngHolder } from './rng';
import type { DollId, GameState, Move, Piece, SkillOption } from './types';

/**
 * ルールベースのCPU。AI（LLM）は使わない。
 * 「動かせるコマ × 行き先」をすべて試し、動かした後の局面を評価して最も良い手を選ぶ。
 *
 * 評価の考え方
 * - 次の自分の手番までに、相手の主ドールが自分のドールにぴったり止まれる確率（危険度）
 * - 次の自分の手番で、相手ドールを捕らえられる確率（チャンス）
 * - 出目の確率は「足止め（2個振って低い方）」「拒絶反応（1/6で休み）」「導き（±1）」を正確に反映する
 * - 運んでいるドールの価値、鞄までの距離、救出の見込み、双子の安全など
 */
export function cpuAct(s: GameState): Action {
  switch (s.phase) {
    case 'awaitRoll': {
      const to = chooseSurrender(s);
      return to ? { type: 'surrender', to } : { type: 'roll' };
    }
    case 'awaitMove': {
      const sk = chooseSkill(s);
      if (sk) return { type: 'skill', option: sk };
      const m = chooseMove(s);
      return { type: 'move', pieceId: m.pieceId, dest: m.dest };
    }
    case 'awaitSpirit': {
      // おまけの人工精霊の移動：動かした方が良くなるときだけ動かす
      const board = boardOf(s);
      const F = actorOf(s);
      const stay = evaluate(board, s, F, DOLLS[F].personality);
      const best = bestMove(s, s.moves, true);
      return best.score > stay ? { type: 'move', pieceId: best.move.pieceId, dest: best.move.dest } : { type: 'skipSpirit' };
    }
    case 'awaitDecision':
      return { type: 'decide', choice: chooseDecision(s) };
    case 'roundOver':
      return { type: 'nextRound' };
    case 'gameOver':
      throw new Error('ゲームは終了しています');
  }
}

/** ゲーム本体の乱数を消費しないCPU専用の乱数（同じ局面なら同じ判断になる） */
function cpuRng(s: GameState, salt: string): RngHolder {
  return { rng: (s.rng ^ hashString(`${salt}:${s.turnCount}:${s.round}`)) | 0 };
}

export function chooseMove(s: GameState): Move {
  return bestMove(s, s.moves, true).move;
}

function bestMove(s: GameState, moves: Move[], withNoise: boolean): { move: Move; score: number } {
  const board = boardOf(s);
  const F = actorOf(s);
  const pers = DOLLS[F].personality;
  const r = cpuRng(s, F);
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const after = lightClone(s);
    applyMove(board, after, m);
    const noise = withNoise ? (rand(r) - 0.5) * 2 * s.settings.cpuNoise * 60 : 0;
    const score = evaluate(board, after, F, pers) + noise;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return { move: best, score: bestScore };
}

/** 先読み用の軽いコピー（ログ・結果履歴はコピーしない） */
function lightClone(s: GameState): GameState {
  const pieces: GameState['pieces'] = {};
  for (const [k, p] of Object.entries(s.pieces)) pieces[k] = { ...p, cargo: [...p.cargo] };
  const factions: GameState['factions'] = {};
  for (const [k, f] of Object.entries(s.factions)) factions[k] = { ...f, followers: [...f.followers], absorbed: [...f.absorbed] };
  return { ...s, pieces, factions, pending: [...s.pending], log: [], traps: [...(s.traps ?? [])] };
}

/** 詰んでいる（捕まって救出も使い切った）うえに、もうすぐ持ち帰られそうなら、勝ちそうな主に差し出す */
function chooseSurrender(s: GameState): DollId | null {
  const targets = surrenderTargets(s);
  if (!targets.length) return null;
  const board = boardOf(s);
  const F = actorOf(s);
  if (rescueUsesLeft(s, F) > 0) return null;
  const carrier = s.pieces[s.pieces[F].carriedBy!];
  if (carrier.node === null || board.dist[carrier.node][bagOf(board, s, carrier.faction)] > 6) return null;
  // お供が多く、自分が捕まっていない主ほど勝ちそう
  const score = (d: DollId) => (s.pieces[d].carriedBy ? -10 : 0) + s.factions[d].followers.length * 3 + s.pieces[d].cargo.length * 2;
  return [...targets].sort((a, b) => score(b) - score(a))[0];
}

/* ---------------- 固有能力の判断 ---------------- */

/** 使う価値がはっきりあるときだけ固有能力を使う（残り回数が多いほど気軽に使う） */
function chooseSkill(s: GameState): SkillOption | null {
  const board = boardOf(s);
  const opts = skillOptions(board, s);
  if (!opts.length) return null;
  const F = actorOf(s);
  const pers = DOLLS[F].personality;

  // 能力を使った後に打てる最善手と、使わずに打てる最善手を比べる
  const now = bestMove(s, s.moves, false).score;
  let best: SkillOption | null = null;
  let bestGain = 30 / Math.max(1, skillUsesLeft(s, F));
  for (const o of opts) {
    if (o.skill === 'strawberry') continue;
    const after = lightClone(s);
    applySkill(board, after, o);
    const value = after.phase === 'awaitMove' && after.moves.length ? bestMove(after, after.moves, false).score : evaluate(board, after, F, pers);
    if (value - now > bestGain) {
      bestGain = value - now;
      best = o;
    }
  }
  const berry = opts.find((o) => o.skill === 'strawberry');
  if (!best && berry) {
    // 相手が近くにいるときに足元へ罠を置く
    const me = s.pieces[F].node!;
    const near = s.order.some((d) => {
      const e = s.pieces[d];
      return d !== F && s.factions[d].status === 'alive' && e.node !== null && !e.removed && board.dist[me][e.node] <= 5;
    });
    if (near) return berry;
  }
  return best;
}

export function chooseDecision(s: GameState): Choice {
  const d = s.pending[0];
  const pers = DOLLS[d.capturer].personality;
  const me = s.totals[d.capturer].points;
  const victim = s.totals[d.victim].points;
  const leader = Math.max(...s.order.filter((x) => x !== d.capturer).map((x) => s.totals[x].points));
  const roundsLeft = RULES.rounds - s.round;
  let p = pers.absorb;
  // 総合順位で競っている相手・首位の相手にはポイントを渡さない
  if (victim >= me - 8) p += 0.3;
  if (victim === leader && victim > 0) p += 0.2;
  // 大差で下位の相手なら、お供にして手駒を増やしてもよい
  if (victim < me - 15) p -= 0.25;
  // 横取りしたものは拒絶反応（毎手番1/6で休み）がつく
  if (d.stolen) p -= 0.3;
  // 最終盤はポイントを渡さないことを最優先
  if (roundsLeft === 0 && victim >= me - 10) p += 0.3;
  // 双子はお供にしたい
  if (pers.protect === d.victim) p = 0;
  // 性格は「傾向」にとどめ、どちらも必ず一定の確率で選ばれるようにする
  p = Math.min(RULES.cpuDecision.maxAbsorb, Math.max(RULES.cpuDecision.minAbsorb, p));
  return rand(cpuRng(s, `decide:${d.victim}`)) < p ? 'absorb' : 'follower';
}

/* ---------------- 確率計算 ---------------- */

/** 次の手番で各出目が出る確率（1〜6）。足止めと拒絶反応を反映 */
export function rollDistribution(s: GameState, d: DollId): number[] {
  const f = s.factions[d];
  const dist = [0, 0, 0, 0, 0, 0, 0];
  for (let r = 1; r <= 6; r++) dist[r] = 1 / 6;
  if (f.rejection > 0) for (let r = 1; r <= 6; r++) dist[r] *= 5 / 6;
  return dist;
}

/** 出目ごとに到達できるマスの集合 */
function reachByRoll(board: Board, s: GameState, p: Piece): Set<number>[] {
  const out: Set<number>[] = [new Set()];
  for (let r = 1; r <= 6; r++) {
    const set = new Set<number>();
    for (const n of reachable(board, s, p, r).keys()) set.add(board.mirrors[n] ?? n);
    out.push(set);
  }
  return out;
}

interface Hunter {
  id: DollId;
  dist: number[];
  reach: Set<number>[];
}

/** 相手チームの、捕獲できるドール（主とお供）。exclude はチーム（主）の集合 */
function hunters(board: Board, s: GameState, exclude: ReadonlySet<DollId>): Hunter[] {
  const out: Hunter[] = [];
  for (const d of s.order) {
    const f = s.factions[d];
    const e = s.pieces[d];
    // 足止め・バイオリンで休む相手は、次の手番ドールを動かせない
    if ((f.status !== 'alive' && f.status !== 'follower') || f.slowed || f.skipNext) continue;
    if (e.node === null || e.removed || exclude.has(e.faction)) continue;
    out.push({ id: d, dist: rollDistribution(s, d), reach: reachByRoll(board, s, e) });
  }
  return out;
}

/** 次に自分の番が来るまでに、node にいる陣営 F の主ドールが捕らえられる確率 */
function captureRisk(board: Board, s: GameState, node: number, F: DollId, hs: Hunter[]): number {
  if (board.nodes[node].kind === 'bag' || guardedAt(board, s, F, node) || huntActive(board, s, F, node) || s.factions[F].petalShield) return 0;
  let safe = 1;
  for (const h of hs) {
    // 狩りの相手には、隣のマスに止まられても捕まる
    let p = 0;
    for (let r = 1; r <= 6; r++) {
      for (const n of h.reach[r]) {
        if (n === node || huntZone(board, s, h.id, n).includes(node)) {
          p += h.dist[r];
          break;
        }
      }
    }
    safe *= 1 - p;
  }
  return 1 - safe;
}

/* ---------------- 局面の評価 ---------------- */

const V_CAPTURED_SELF = 320;
const V_CARGO = 170;
const V_DELIVERED = 420;

function evaluate(board: Board, s: GameState, F: DollId, pers: Personality): number {
  let sc = 0;
  const me = s.pieces[F];
  const team = me.faction;
  const isFollower = team !== F;
  const myBag = bagOf(board, s, team);
  const hs = hunters(board, s, new Set([team]));
  const aliveCount = s.order.filter((d) => s.factions[d].status === 'alive').length;
  // 手番上限が近いほど、また残り陣営が少ないほど攻めに出る（にらみ合い防止）
  const urgency = (1 + (2 * s.turnCount) / (RULES.turnLimitPerPlayer * s.players)) * (aliveCount <= 2 ? 1.5 : 1);

  // つる・茨に絡まった（次の手番動けない）
  if (s.factions[F].slowed) sc -= 35;

  // 鞄に持ち帰った（確定）
  sc += s.pending.filter((p) => p.capturer === F).length * V_DELIVERED;

  if (me.carriedBy) {
    // 自分が捕まっている：大きなマイナス。救出の見込みがあれば少し戻す。運び手が動けないなら時間を稼げる
    sc -= V_CAPTURED_SELF;
    sc += rescueChance(board, s, F) * 220 * (pers.rescueBias ?? 1);
    if (s.factions[s.pieces[me.carriedBy].origin].slowed) sc += 40;
  } else if (!me.removed && me.node !== null) {
    const inBag = me.node === myBag;
    const cargo = me.cargo.length;
    const risk = captureRisk(board, s, me.node, F, hs);

    // 運んでいるドール：鞄に近いほど、安全なほど価値が高い
    if (cargo) {
      sc += cargo * V_CARGO;
      sc -= board.dist[me.node][myBag] * 14 * pers.homing;
      sc += homeChance(board, s, me, myBag) * cargo * 120;
    }
    // 危険度（運んでいる分も一緒に失う）。お供は捕まらず鞄へ戻されるだけなので軽い
    sc -= risk * ((isFollower ? 40 : V_CAPTURED_SELF) + cargo * V_CARGO) * (cargo ? 1 : pers.caution / urgency);

    // チャンス：次の手番で相手ドールに止まれる確率 × 獲物の価値（相手が先に動く分を割り引く）
    if (!cargo) sc += huntChance(board, s, me, F) * 0.3 * pers.aggression * urgency;

    if (!cargo) {
      let nearest = Infinity;
      for (const h of hs) {
        const e = s.pieces[h.id];
        if (e.node !== bagOf(board, s, h.id)) nearest = Math.min(nearest, board.dist[me.node][e.node!]);
      }
      if (nearest < Infinity) sc -= nearest * 2.5 * pers.aggression * urgency;
      if (inBag) sc -= 12 * urgency;
    }
  }

  // 人工精霊
  const sp = spiritOnBoard(s, F);
  if (sp && me.node !== null && !me.removed) {
    if (isGuided(board, s, me)) sc += 14;
    const ab = abilityOf(F);
    if (ab === 'guard' && me.node !== myBag && guardedAt(board, s, F, me.node)) sc += 10;
    sc -= Math.max(0, board.dist[sp.node!][me.node] - 2) * 1.5;
  }

  // 相手の人工精霊が鞄に戻っている（導き・守護が使えない）・足止め中
  for (const d of s.order) {
    if (d === F || d === team || s.factions[d].status !== 'alive') continue;
    const esp = s.pieces[`${d}~spirit`];
    if (esp && !esp.removed && esp.node === bagOf(board, s, d)) sc += 6;
    // 相手が運んでいるドールは、相手の得点に近づく
    if (!s.pieces[d].removed) sc -= s.pieces[d].cargo.length * 60;
    if (s.factions[d].skipNext) sc += 25;
    if (s.factions[d].slowed) sc += 25;
  }

  // 双子を守る
  const tw = pers.protect;
  if (tw && s.factions[tw]?.status === 'alive') {
    const t = s.pieces[tw];
    if (t.carriedBy === F) sc += 150;
    else if (t.carriedBy) sc -= 60;
    else if (t.node !== null) sc -= captureRisk(board, s, t.node, tw, hunters(board, s, new Set([team, tw]))) * 90;
  }

  return sc;
}

/** 次の手番で、どれかの相手主ドールにぴったり止まれる期待価値 */
function huntChance(board: Board, s: GameState, me: Piece, F: DollId): number {
  const dist = rollDistribution(s, F);
  const targets: { node: number; value: number }[] = [];
  const team = me.faction;
  for (const d of s.order) {
    if (d === F || d === team || s.factions[d].status !== 'alive') continue;
    const e = s.pieces[d];
    if (e.node === null || e.removed || e.node === bagOf(board, s, d)) continue;
    if (guardedAt(board, s, d, e.node) || huntActive(board, s, d, e.node) || s.factions[d].petalShield) continue;
    // 運んでいるドールごと奪えるので価値が上がる。総合で上の相手も価値が高い
    targets.push({ node: e.node, value: 150 + e.cargo.length * 140 + (s.totals[d].points > s.totals[F].points ? 30 : 0) });
  }
  if (!targets.length) return 0;
  let ev = 0;
  for (let r = 1; r <= 6; r++) {
    const reach = reachable(board, s, me, r);
    let best = 0;
    for (const n of reach.keys()) {
      const zone = [n, ...huntZone(board, s, F, n)];
      for (const t of targets) if (zone.includes(t.node)) best = Math.max(best, t.value);
    }
    ev += dist[r] * best;
  }
  return ev;
}

/** 次の手番で鞄に入れる確率 */
function homeChance(board: Board, s: GameState, me: Piece, bag: number): number {
  const dist = rollDistribution(s, me.faction);
  let p = 0;
  for (let r = 1; r <= 6; r++) if (reachable(board, s, me, r).has(bag)) p += dist[r];
  return p;
}

/** 捕まっている自分のドールを、次の手番で救出の人工精霊が助けられる確率 */
function rescueChance(board: Board, s: GameState, F: DollId): number {
  if (rescueUsesLeft(s, F) <= 0) return 0;
  const sp = spiritOnBoard(s, F);
  const carrier = s.pieces[s.pieces[F].carriedBy!];
  if (!sp || carrier.node === null) return 0;
  const dist = rollDistribution(s, F);
  let p = 0;
  for (let r = 1; r <= 6; r++) {
    for (const dest of reachable(board, s, sp, r).keys()) {
      if (board.dist[dest][carrier.node] <= rescueRange(F)) {
        p += dist[r];
        break;
      }
    }
  }
  return p;
}
