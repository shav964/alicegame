import { abilityOf, spiritOf } from '../data/dolls';
import { FIELDS } from '../data/fields';
import { RULES } from '../data/rules';
import type { Board } from './board';
import type { DollId, GameState, Move, Piece } from './types';

export const spiritId = (doll: DollId) => `${doll}~spirit`;

/** 自分の陣営の主ドール（お供ではない） */
export const isMaster = (p: Piece) => p.kind === 'doll' && p.faction === p.origin;

export const isFollower = (p: Piece) => p.kind === 'doll' && p.faction !== p.origin;

export function bagOf(board: Board, s: GameState, faction: DollId): number {
  return board.bag[s.order.indexOf(faction)];
}

export function piecesAt(s: GameState, node: number): Piece[] {
  return Object.values(s.pieces).filter((p) => !p.removed && p.node === node);
}

/** その陣営が自分の手番で動かせるコマ（自分のドールと人工精霊。お供になっていても自分のドールは自分で動かす） */
export function movablePieces(s: GameState, faction: DollId): Piece[] {
  return Object.values(s.pieces).filter((p) => !p.removed && p.node !== null && p.origin === faction);
}

/** 盤上にいる陣営 F の人工精霊（いなければ null） */
export function spiritOnBoard(s: GameState, F: DollId): Piece | null {
  const sp = s.pieces[spiritId(F)];
  return sp && !sp.removed && sp.node !== null ? sp : null;
}

/** 妨害：相手の「妨害」人工精霊のマスはドールが通れず、その範囲内には止まれない */
function blockedFor(board: Board, s: GameState, piece: Piece): { noPass: Set<number>; noStop: Set<number> } {
  const noPass = new Set<number>(fieldBlocked(board, s));
  const noStop = new Set<number>(noPass);
  if (piece.kind !== 'doll') return { noPass, noStop };
  for (const o of Object.values(s.pieces)) {
    if (o.removed || o.node === null || o.kind !== 'spirit' || o.faction === piece.faction || abilityOf(o.origin) !== 'block') continue;
    if (board.nodes[o.node].kind === 'bag') continue;
    const def = spiritOf(o.origin)!;
    board.dist[o.node].forEach((d, n) => {
      if (board.nodes[n].kind === 'bag') return;
      if (d <= (def.wall ?? 0)) noPass.add(n);
      if (d <= def.range) noStop.add(n);
    });
  }
  return { noPass, noStop };
}

/** 守護：陣営 F の主ドールが node にいるとき、守護の人工精霊が守れる距離にいるか */
export function guardedAt(board: Board, s: GameState, F: DollId, node: number): Piece | null {
  if (abilityOf(F) !== 'guard') return null;
  // 身代わりは回数制限あり
  if ((s.factions[F].guardUsed ?? 0) >= (spiritOf(F)!.uses ?? Infinity)) return null;
  const sp = spiritOnBoard(s, F);
  // 鞄の中からは守れない（入口に居座る無敵状態を防ぐ）
  if (!sp || board.nodes[sp.node!].kind === 'bag') return null;
  return board.dist[sp.node!][node] <= spiritOf(F)!.range ? sp : null;
}

/** 導き：主ドールの近くに自分の人工精霊がいれば出目±1を選べる */
export function isGuided(board: Board, s: GameState, piece: Piece): boolean {
  if (!isMaster(piece) || piece.node === null) return false;
  const sp = spiritOnBoard(s, piece.faction);
  const guide = spiritOf(piece.faction)?.guide ?? 0;
  return !!sp && guide > 0 && board.dist[sp.node!][piece.node] <= guide;
}

/** 狩り：陣営 F の主ドールが node に止まったとき、捕らえられる範囲（node 以外の追加分） */
export function huntZone(board: Board, s: GameState, F: DollId, node: number): number[] {
  if (!huntActive(board, s, F, node)) return [];
  const pounce = spiritOf(F)!.pounce ?? 1;
  const out: number[] = [];
  board.dist[node].forEach((d, n) => {
    if (d >= 1 && d <= pounce && board.nodes[n].kind !== 'bag') out.push(n);
  });
  return out;
}

/** 狩りが有効か：陣営 F の人工精霊が、node から能力範囲内にいる */
export function huntActive(board: Board, s: GameState, F: DollId, node: number): boolean {
  if (abilityOf(F) !== 'hunt' || board.nodes[node].kind === 'bag') return false;
  const sp = spiritOnBoard(s, F);
  return !!sp && board.nodes[sp.node!].kind !== 'bag' && board.dist[sp.node!][node] <= spiritOf(F)!.range;
}

/** フィールドのギミックで通れないマス（崩れた床・時計の針の道） */
export function fieldBlocked(board: Board, s: GameState): number[] {
  const out = [...(s.collapsed ?? [])];
  if (FIELDS[board.field].gimmick?.kind === 'clock' && board.roads.length) out.push(...board.roads[(s.clockRoad ?? 0) % board.roads.length]);
  return out;
}

/** 救出：どの人工精霊も使える。救出が得意な人工精霊は回数が多い */
export function rescueRange(F: DollId): number {
  return abilityOf(F) === 'rescue' ? spiritOf(F)!.range : 0;
}

export function rescueUsesLeft(s: GameState, F: DollId): number {
  const max = abilityOf(F) === 'rescue' ? (spiritOf(F)!.uses ?? Infinity) : RULES.rescue.baseUses;
  return max - (s.factions[F].abilityUsed ?? 0);
}

/** このコマが出目 roll のときに選べる歩数 */
export function stepOptions(board: Board, s: GameState, piece: Piece, roll: number): number[] {
  if (!isGuided(board, s, piece)) return [roll];
  const k = spiritOf(piece.faction)?.guideStep ?? 1;
  const out = [roll];
  for (let i = 1; i <= k; i++) out.push(roll - i, roll + i);
  return out.filter((n) => n >= 1);
}

/**
 * ちょうど steps マス進んで止まれるマスを列挙する（行き先 → 経路）。
 * - 向きは自由。分岐も選べる。ただし1歩前のマスへ引き返すことはできない
 * - 自分の鞄は出目が余っていても入れる（入った時点で止まる）。ただしドールを運んでいるときは出目ぴったりのときだけ
 * - 他人の鞄には入れない
 */
export function destinations(board: Board, s: GameState, piece: Piece, steps: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  if (piece.node === null) return out;
  const ownBag = bagOf(board, s, piece.faction);
  const { noPass, noStop } = blockedFor(board, s, piece);
  const walk = (node: number, prev: number, left: number, path: number[]) => {
    if (left === 0) {
      if (!out.has(node)) out.set(node, path);
      return;
    }
    for (const nb of board.nodes[node].neighbors) {
      if (nb === prev || noPass.has(nb)) continue;
      if (board.nodes[nb].kind === 'bag') {
        const exactOnly = piece.cargo.length > 0;
        if (nb === ownBag && !out.has(nb) && (!exactOnly || left === 1)) out.set(nb, [...path, nb]);
        continue;
      }
      walk(nb, node, left - 1, [...path, nb]);
    }
  };
  walk(piece.node, -1, steps, [piece.node]);
  out.delete(piece.node);
  for (const n of noStop) out.delete(n);
  return out;
}

/** 出目 roll で到達できるマス（導きの±1込み） */
export function reachable(board: Board, s: GameState, piece: Piece, roll: number): Map<number, { path: number[]; steps: number }> {
  const out = new Map<number, { path: number[]; steps: number }>();
  for (const steps of stepOptions(board, s, piece, roll)) {
    for (const [dest, path] of destinations(board, s, piece, steps)) {
      if (!out.has(dest)) out.set(dest, { path, steps });
    }
  }
  return out;
}

export function legalMoves(board: Board, s: GameState, faction: DollId, roll: number): Move[] {
  const moves: Move[] = [];
  for (const p of movablePieces(s, faction)) {
    for (const [dest, { path, steps }] of reachable(board, s, p, roll)) moves.push({ pieceId: p.id, dest, path, steps });
  }
  return moves;
}
