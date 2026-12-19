import { FIELDS, type FieldId, type LayoutSpec, type SpecialKind } from '../data/fields';

export type NodeKind = 'ring' | 'road' | 'center' | 'bag';

export interface BoardNode {
  id: number;
  kind: NodeKind;
  /** 盤面上の座標（0〜1） */
  x: number;
  y: number;
  /** 鞄・道の持ち主の席番号（それ以外は -1） */
  seat: number;
  neighbors: number[];
}

export interface Board {
  players: number;
  field: FieldId;
  nodes: BoardNode[];
  ringSize: number;
  /** 席番号 → 鞄のマス */
  bag: number[];
  /** 席番号 → 鞄の出入口（外周マス） */
  entrance: number[];
  /** 中央（世界樹の根）。ない盤面では -1 */
  center: number;
  /** 鏡：マス → 対になった鏡のマス */
  mirrors: Record<number, number>;
  /** 謎の箱のマス */
  boxes: number[];
  /** 外周から内側へ向かう道（外周側から順に、道のマスだけ） */
  roads: number[][];
  /** フィールドの特別なマス（ひび割れ床・音符・花びら） */
  specials: Record<number, SpecialKind>;
  /** 全マス間の最短距離 */
  dist: number[][];
}

const RING_RADIUS = 0.34;
const BAG_RADIUS = 0.445;

/**
 * 人数 N とフィールドの形から盤面を生成する。
 * 外周（nのフィールド）＋ 各席の鞄（外周の外側に1マス） ＋ 中央への道・内側の輪・近道（フィールドごと）
 */
export function generateBoard(players: number, layout: LayoutSpec = FIELDS.classic.layout, field: FieldId = 'classic'): Board {
  const nodes: BoardNode[] = [];
  const L = layout.ringPerPlayer;
  const ringSize = players * L;
  const angle = (k: number) => ((-135 + (360 * k) / ringSize) * Math.PI) / 180;
  const add = (kind: NodeKind, x: number, y: number, seat: number) => {
    const id = nodes.length;
    nodes.push({ id, kind, x, y, seat, neighbors: [] });
    return id;
  };
  const polar = (kind: NodeKind, r: number, a: number, seat: number) => add(kind, 0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a), seat);
  const link = (a: number, b: number) => {
    if (a === b || nodes[a].neighbors.includes(b)) return;
    nodes[a].neighbors.push(b);
    nodes[b].neighbors.push(a);
  };
  /** a と b の間をまっすぐ k マスでつなぐ */
  const bridge = (a: number, b: number, k: number, seat: number): number[] => {
    let prev = a;
    const made: number[] = [];
    for (let i = 1; i <= k; i++) {
      const t = i / (k + 1);
      const id = add('road', nodes[a].x + (nodes[b].x - nodes[a].x) * t, nodes[a].y + (nodes[b].y - nodes[a].y) * t, seat);
      link(prev, id);
      prev = id;
      made.push(id);
    }
    link(prev, b);
    return made;
  };
  const roads: number[][] = [];

  // 外周
  for (let k = 0; k < ringSize; k++) polar('ring', RING_RADIUS, angle(k), -1);
  for (let k = 0; k < ringSize; k++) link(k, (k + 1) % ringSize);

  // 中央（世界樹の根）
  const center = layout.center ? add('center', 0.5, 0.5, -1) : -1;

  // 内側の輪
  const inner: number[] = [];
  if (layout.innerRing) {
    const { radius, count } = layout.innerRing;
    for (let i = 0; i < count; i++) inner.push(polar('road', radius, angle((i * ringSize) / count + (layout.innerRing.offset ?? 0) * L), -1));
    for (let i = 0; i < count; i++) link(inner[i], inner[(i + 1) % count]);
    if (center >= 0 && layout.innerRing.spokes) {
      for (let i = 0; i < count; i += Math.max(1, Math.floor(count / layout.innerRing.spokes))) bridge(inner[i], center, 1, -1);
    }
  }
  const nearestInner = (x: number, y: number) =>
    inner.reduce((best, id) => (Math.hypot(nodes[id].x - x, nodes[id].y - y) < Math.hypot(nodes[best].x - x, nodes[best].y - y) ? id : best), inner[0]);

  // 道：外周から内側（内側の輪 or 中央）へ
  for (let seat = 0; seat < players; seat++) {
    for (const road of layout.roads) {
      const start = (seat * L + Math.round(road.at * L)) % ringSize;
      const end = inner.length ? nearestInner(nodes[start].x, nodes[start].y) : center;
      if (end < 0) continue;
      roads.push(bridge(start, end, road.length, seat));
    }
  }

  // 近道：外周の2点を直接つなぐ
  for (const c of layout.chords ?? []) {
    for (let seat = 0; seat < players; seat += c.every ?? 1) {
      const a = (seat * L + Math.round(c.from * L)) % ringSize;
      const b = (seat * L + Math.round(c.to * L)) % ringSize;
      bridge(a, b, c.length, -1);
    }
  }

  // 鞄
  const bag: number[] = [];
  const entrance: number[] = [];
  for (let i = 0; i < players; i++) {
    const ent = i * L;
    const id = polar('bag', BAG_RADIUS, angle(ent), i);
    link(ent, id);
    bag.push(id);
    entrance.push(ent);
  }

  // 鏡：向かい合う席どうし（人数が奇数なら余った1枚は置かない）
  const mirrors: Record<number, number> = {};
  const mirrorPos = (seat: number) => (seat * L + Math.round((layout.mirrorAt ?? 0.25) * L)) % ringSize;
  const half = layout.noEvents ? 0 : Math.floor(players / 2);
  for (let i = 0; i < half; i++) {
    const a = mirrorPos(i);
    const b = mirrorPos(i + half);
    mirrors[a] = b;
    mirrors[b] = a;
  }
  // 謎の箱：各席に1つ
  const boxes: number[] = [];
  for (let i = 0; i < (layout.noEvents ? 0 : players); i++) boxes.push((i * L + Math.round((layout.boxAt ?? 0.75) * L)) % ringSize);
  if (layout.extraBoxAt !== undefined) {
    for (let i = 0; i < players; i++) boxes.push((i * L + Math.round(layout.extraBoxAt * L)) % ringSize);
  }
  // 特別なマス（鏡・箱・鞄の出入口とは重ねない）
  const specials: Record<number, SpecialKind> = {};
  if (layout.special) {
    for (let i = 0; i < players; i++) {
      for (const at of layout.special.at) {
        const n = (i * L + Math.round(at * L)) % ringSize;
        if (mirrors[n] === undefined && !boxes.includes(n) && n % L !== 0) specials[n] = layout.special.kind;
      }
    }
  }

  return { players, field, nodes, ringSize, bag, entrance, center, mirrors, boxes, roads, specials, dist: allPairs(nodes) };
}

function allPairs(nodes: BoardNode[]): number[][] {
  return nodes.map((_, from) => {
    const d = new Array<number>(nodes.length).fill(Infinity);
    d[from] = 0;
    const q = [from];
    while (q.length) {
      const n = q.shift()!;
      for (const nb of nodes[n].neighbors) {
        if (d[nb] === Infinity) {
          d[nb] = d[n] + 1;
          q.push(nb);
        }
      }
    }
    return d;
  });
}

const cache = new Map<string, Board>();

export function getBoard(players: number, field: FieldId = 'classic'): Board {
  const key = `${players}:${field}`;
  let b = cache.get(key);
  if (!b) {
    b = generateBoard(players, FIELDS[field].layout, field);
    cache.set(key, b);
  }
  return b;
}

/** いまのラウンドのフィールド */
export function fieldOf(s: { round: number; fields?: FieldId[] }): FieldId {
  return s.fields?.[s.round - 1] ?? 'classic';
}

/** いまのラウンドの盤面 */
export function boardOf(s: { players: number; round: number; fields?: FieldId[] }): Board {
  return getBoard(s.players, fieldOf(s));
}
