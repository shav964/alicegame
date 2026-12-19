import { abilityOf, DOLLS, SPIRITS, spiritOf } from '../data/dolls';
import { guardedAt, huntActive, isGuided } from '../engine/moves';
import type { Board } from '../engine/board';
import { FIELDS, type FieldDef } from '../data/fields';
import { fieldArt } from './fieldArt';
import type { DollId, GameState, Piece } from '../engine/types';
import { dollImage, spiritImage } from './images';

export interface BoardUi {
  selected: string | null;
  movable: Set<string>;
  dests: { node: number; label: string }[];
  trail: number[] | null;
  onPiece: (id: string) => void;
  onDest: (node: number) => void;
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

export function dollChip(d: DollId, cls = 'chip'): string {
  const def = DOLLS[d];
  const img = dollImage(d);
  return `<span class="${cls}" style="--c:${def.color};--tc:${def.textColor}">${
    img ? `<img src="${img}" alt="">` : def.short
  }</span>`;
}

export class BoardView {
  readonly el: HTMLElement;
  private tokenLayer: HTMLElement;
  private trapLayer: HTMLElement;
  private auraLayer: HTMLElement;
  private boxLayer: HTMLElement;
  private destLayer: HTMLElement;
  private tagLayer: HTMLElement;
  private trail: SVGPolylineElement;
  private gimUnder: SVGGElement;
  private gimOver: SVGGElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;
  private tokens = new Map<string, HTMLElement>();
  private ui: BoardUi | null = null;

  constructor(
    readonly board: Board,
    order: DollId[],
    private field: FieldDef,
  ) {
    this.el = document.createElement('div');
    this.el.className = `board field-${field.id}${field.theme.light ? ' light' : ''}`;
    const th = field.theme;
    this.el.style.setProperty('--sq', th.sq);
    this.el.style.setProperty('--sq-line', th.line);
    this.el.style.setProperty('--field-accent', th.accent);
    this.el.innerHTML = `${this.svg(order)}<div class="aura-layer"></div><div class="box-layer"></div><div class="trap-layer"></div><div class="token-layer"></div><div class="tag-layer"></div><div class="dest-layer"></div><div class="toast" aria-live="polite"></div>`;
    this.toastEl = this.el.querySelector('.toast')!;
    this.tokenLayer = this.el.querySelector('.token-layer')!;
    this.trapLayer = this.el.querySelector('.trap-layer')!;
    this.auraLayer = this.el.querySelector('.aura-layer')!;
    this.boxLayer = this.el.querySelector('.box-layer')!;
    this.destLayer = this.el.querySelector('.dest-layer')!;
    this.tagLayer = this.el.querySelector('.tag-layer')!;
    this.trail = this.el.querySelector('.trail')!;
    this.gimUnder = this.el.querySelector('.gim-under')!;
    this.gimOver = this.el.querySelector('.gim-over')!;
    this.el.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      const dest = t.closest<HTMLElement>('[data-dest]');
      if (dest) return this.ui?.onDest(Number(dest.dataset.dest));
      const tok = t.closest<HTMLElement>('[data-piece]');
      if (tok) this.ui?.onPiece(tok.dataset.piece!);
    });
  }

  private svg(order: DollId[]): string {
    const { nodes } = this.board;
    const P = (n: { x: number; y: number }) => [n.x * 100, n.y * 100];
    let edges = '';
    let edgeShadows = '';
    for (const n of nodes) {
      for (const nb of n.neighbors) {
        if (nb < n.id) continue;
        const [x1, y1] = P(n);
        const [x2, y2] = P(nodes[nb]);
        // 線の下に暗い影の線を敷いて、明るい背景でも見えるようにする
        if (nodes[nb].kind !== 'bag') edgeShadows += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="edge-shadow"/>`;
        edges += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${nodes[nb].kind === 'bag' ? 'edge bag-edge' : 'edge'}"/>`;
      }
    }
    let marks = '';
    for (const n of nodes) {
      const [x, y] = P(n);
      if (n.kind === 'bag') {
        marks += bagMark(x, y, DOLLS[order[n.seat]]);
      } else if (this.board.mirrors[n.id] !== undefined) {
        marks += `<circle cx="${x}" cy="${y}" r="2.1" class="sq ${n.kind}"/>`;
        marks += mirrorMark(x, y, mirrorPairIndex(this.board.mirrors, n.id));
      } else if (n.kind === 'center') {
        marks += `<circle cx="${x}" cy="${y}" r="5" class="center"/><text x="${x}" y="${y - 0.4}" class="center-label">世界樹</text><text x="${x}" y="${y + 2.4}" class="center-label">の根</text>`;
      } else {
        marks += `<circle cx="${x}" cy="${y}" r="2.1" class="sq ${n.kind}"/>`;
      }
    }
    return `<svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="bagFace" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2232" stop-opacity="0.45"/><stop offset="1" stop-color="#0e0a12" stop-opacity="0.65"/></linearGradient>
        <linearGradient id="gilt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3e2b0"/><stop offset="0.5" stop-color="#b8975a"/><stop offset="1" stop-color="#e8d29a"/></linearGradient>
        <filter id="bagBlur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>
        <linearGradient id="mirrorGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef3ff"/><stop offset="0.5" stop-color="#9aa6c8"/><stop offset="1" stop-color="#4a5270"/></linearGradient>
        <radialGradient id="sqGlass" cx="0.42" cy="0.36" r="0.7">
          <stop offset="0" stop-color="#fff8e8" stop-opacity="0.32"/>
          <stop offset="0.45" stop-color="#3a3044" stop-opacity="0.55"/>
          <stop offset="1" stop-color="#0b080e" stop-opacity="0.82"/>
        </radialGradient>
        <radialGradient id="centerGlass" cx="0.5" cy="0.4" r="0.7">
          <stop offset="0" stop-color="#fff2cf" stop-opacity="0.45"/>
          <stop offset="0.6" stop-color="#3a2c1c" stop-opacity="0.6"/>
          <stop offset="1" stop-color="#0b080e" stop-opacity="0.85"/>
        </radialGradient>
      </defs>
      <defs><linearGradient id="sky-${this.field.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${this.field.theme.sky[0]}"/><stop offset="1" stop-color="${this.field.theme.sky[1]}"/></linearGradient></defs>
      <rect x="0" y="0" width="100" height="100" rx="3" fill="url(#sky-${this.field.id})"/>
      <g class="field-art">${fieldArt(this.field)}</g>
      ${edgeShadows}${edges}<g class="gim-under"></g><polyline class="trail" points=""/>${marks}<g class="gim-over"></g>
    </svg>`;
  }

  update(s: GameState, ui: BoardUi) {
    this.ui = ui;
    const { nodes } = this.board;

    this.trail.setAttribute(
      'points',
      ui.trail ? ui.trail.map((id) => `${nodes[id].x * 100},${nodes[id].y * 100}`).join(' ') : '',
    );

    const visible = Object.values(s.pieces).filter((p) => !p.removed && p.node !== null);
    const groups = new Map<number, Piece[]>();
    for (const p of visible) {
      const g = groups.get(p.node!) ?? [];
      g.push(p);
      groups.set(p.node!, g);
    }
    const rank = (p: Piece) => (p.kind === 'spirit' ? 2 : p.faction === p.origin ? 0 : 1);
    const seen = new Set<string>();
    for (const [nodeId, group] of groups) {
      group.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
      const n = nodes[nodeId];
      const rr = n.kind === 'bag' ? 0.03 : 0.022;
      group.forEach((p, i) => {
        const a = (i * 2 * Math.PI) / group.length - Math.PI / 2;
        const off = group.length > 1 ? rr : 0;
        this.placeToken(s, p, n.x + off * Math.cos(a), n.y + off * Math.sin(a), ui);
        seen.add(p.id);
      });
    }
    for (const [id, el] of this.tokens) {
      if (!seen.has(id)) {
        el.remove();
        this.tokens.delete(id);
      }
    }

    // 自分の人工精霊が効く範囲（導き・守護・狩り）をうっすら光らせる
    const human = s.human;
    const sp = s.pieces[`${human}~spirit`];
    const def = spiritOf(human);
    let aura = '';
    if (sp && def && !sp.removed && sp.node !== null && nodes[sp.node].kind !== 'bag' && s.factions[human]?.status === 'alive') {
      const ab = abilityOf(human);
      const r = Math.max(def.guide, ab === 'guard' || ab === 'hunt' ? def.range : 0);
      this.board.dist[sp.node].forEach((d, n) => {
        if (d <= r && nodes[n].kind !== 'bag') {
          aura += `<i class="aura" style="left:${pct(nodes[n].x)};top:${pct(nodes[n].y)};--c:${SPIRITS[def.id].color}"></i>`;
        }
      });
    }
    this.auraLayer.innerHTML = aura;

    // フィールドのギミック
    this.drawGimmicks(s);

    // 謎の箱（開けたものは消える）
    const opened = new Set(s.openedBoxes ?? []);
    this.boxLayer.innerHTML = this.board.boxes
      .filter((b) => !opened.has(b))
      .map((b) => `<i class="mbox" style="left:${pct(nodes[b].x)};top:${pct(nodes[b].y)}" title="謎の箱"></i>`)
      .join('');

    // 苺わだち
    this.trapLayer.innerHTML = (s.traps ?? [])
      .map((tr) => {
        const n = nodes[tr.node];
        return `<i class="trap" style="left:${pct(n.x)};top:${pct(n.y)};--c:${DOLLS[tr.by].color}" title="${DOLLS[tr.by].name}の苺わだち"></i>`;
      })
      .join('');

    // コマが乗っていても特別なマスだとわかるよう、マスの左上に小さな札を出す
    this.tagLayer.innerHTML = this.squareTags(s)
      .map(
        (t) =>
          `<i class="sq-tag sq-tag-${t.kind}" style="left:${pct(nodes[t.node].x - 0.036)};top:${pct(nodes[t.node].y - 0.036)};${t.color ? `--tc:${t.color}` : ''}" title="${t.title}">${t.label}</i>`,
      )
      .join('');

    this.destLayer.innerHTML = ui.dests
      .map(({ node, label }) => {
        const n = nodes[node];
        return `<button class="dest ${n.kind === 'bag' ? 'dest-bag' : ''}" data-dest="${node}" style="left:${pct(n.x)};top:${pct(n.y)}" aria-label="ここへ移動">${
          label ? `<span>${label}</span>` : ''
        }</button>`;
      })
      .join('');
  }

  /** コマが乗っている特別なマスの札 */
  private squareTags(s: GameState): { node: number; kind: string; label: string; title: string; color?: string }[] {
    const occupied = new Set(Object.values(s.pieces).filter((p) => !p.removed && p.node !== null).map((p) => p.node!));
    const out: { node: number; kind: string; label: string; title: string; color?: string }[] = [];
    const add = (node: number, kind: string, label: string, title: string, color?: string) => {
      if (occupied.has(node) && !out.some((o) => o.node === node)) out.push({ node, kind, label, title, color });
    };
    for (const [id, to] of Object.entries(this.board.mirrors)) {
      const n = Number(id);
      add(n, 'mirror', '鏡', '鏡（ワープ）', MIRROR_COLORS[mirrorPairIndex(this.board.mirrors, n) % MIRROR_COLORS.length]);
      void to;
    }
    const opened = new Set(s.openedBoxes ?? []);
    for (const b of this.board.boxes) if (!opened.has(b)) add(b, 'box', '?', '謎の箱');
    if (this.board.center >= 0) add(this.board.center, 'center', '樹', '世界樹の根');
    const collapsed = new Set(s.collapsed ?? []);
    for (const [id, kind] of Object.entries(this.board.specials)) {
      const n = Number(id);
      if (kind === 'crack' && !collapsed.has(n)) add(n, 'crack', '裂', 'ひび割れた床');
      if (kind === 'note') add(n, 'note', '♪', '音符');
      if (kind === 'petal') add(n, 'petal', '❀', '薔薇の花びら');
    }
    for (const h of s.hazards ?? []) add(h.node, h.kind, h.kind === 'vine' ? '蔓' : '茨', h.kind === 'vine' ? 'つる' : '白い茨');
    for (const t of s.traps ?? []) add(t.node, 'trap', '苺', '苺わだち');
    return out;
  }

  /** フィールドのギミックを描く（時計の針・崩れる床・音符・花びら・つる・茨） */
  private drawGimmicks(s: GameState) {
    const { nodes } = this.board;
    const P = (id: number) => [nodes[id].x * 100, nodes[id].y * 100];
    let under = '';
    let over = '';

    // 時計の針（中央から外周へ伸びる金の針）
    if (FIELDS[this.board.field].gimmick?.kind === 'clock' && this.board.roads.length) {
      const road = this.board.roads[(s.clockRoad ?? 0) % this.board.roads.length];
      const ring = nodes[road[0]].neighbors.find((n) => nodes[n].kind === 'ring') ?? road[0];
      const [x1, y1] = this.board.center >= 0 ? P(this.board.center) : P(road[road.length - 1]);
      const [x2, y2] = P(ring);
      under += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="clock-hand"/>`;
      over += `<circle cx="${x1}" cy="${y1}" r="1.3" fill="url(#gilt)"/>`;
      for (const n of road) {
        const [x, y] = P(n);
        over += `<circle cx="${x}" cy="${y}" r="2.3" class="clock-block"/>`;
      }
    }

    // 特別なマス
    const collapsed = new Set(s.collapsed ?? []);
    for (const [id, kind] of Object.entries(this.board.specials)) {
      const n = Number(id);
      const [x, y] = P(n);
      if (kind === 'crack') {
        if (collapsed.has(n)) {
          over += `<circle cx="${x}" cy="${y}" r="2.6" class="hole"/><path d="M${x - 2.4} ${y - 0.4} L${x - 1.2} ${y - 1.4} L${x} ${y - 0.6} L${x + 1.3} ${y - 1.6} L${x + 2.5} ${y - 0.2}" class="hole-edge"/>`;
        } else {
          const lv = (s.cracks ?? {})[n] ?? 0;
          over += `<path d="M${x - 1.6} ${y - 0.8} L${x - 0.4} ${y + 0.2} L${x + 0.3} ${y - 0.9} L${x + 1.6} ${y + 0.9}" class="crack${lv ? ' deep' : ''}"/>`;
          if (lv) over += `<path d="M${x - 0.4} ${y + 0.2} L${x - 0.9} ${y + 1.6} M${x + 0.3} ${y - 0.9} L${x + 0.6} ${y - 1.8}" class="crack deep"/>`;
        }
      } else if (kind === 'note') {
        over += `<text x="${x}" y="${y + 1.1}" class="note-mark">♪</text>`;
      } else if (kind === 'petal') {
        over += `<path d="M${x} ${y - 1.5} C${x + 1.6} ${y - 0.6} ${x + 1.2} ${y + 1.1} ${x} ${y + 1.5} C${x - 1.2} ${y + 1.1} ${x - 1.6} ${y - 0.6} ${x} ${y - 1.5}Z" class="petal-mark"/>`;
      }
    }

    // つる・白い茨
    for (const h of s.hazards ?? []) {
      const [x, y] = P(h.node);
      if (h.kind === 'vine') {
        over += `<path d="M${x - 2} ${y + 1.2} C${x - 1} ${y - 1.6} ${x + 0.6} ${y + 1.6} ${x + 2} ${y - 1.2}" class="vine"/><circle cx="${x + 0.9}" cy="${y - 0.3}" r="0.55" class="vine-leaf"/><circle cx="${x - 1}" cy="${y + 0.2}" r="0.5" class="vine-leaf"/>`;
      } else {
        over += `<path d="M${x - 2} ${y} Q${x} ${y - 1.4} ${x + 2} ${y} M${x - 1.4} ${y - 0.5} l-0.4 -0.7 M${x} ${y - 0.7} l0 -0.8 M${x + 1.4} ${y - 0.5} l0.4 -0.7" class="thorn"/>`;
      }
    }

    this.gimUnder.innerHTML = under;
    this.gimOver.innerHTML = over;
  }

  /** コマを経路に沿って1マスずつ動かす */
  async animatePath(pieceId: string, path: number[], stepMs: number, onStep: () => void) {
    const el = this.tokens.get(pieceId);
    if (!el || path.length < 2) return;
    const { nodes } = this.board;
    el.classList.add('moving');
    el.style.transition = `left ${stepMs * 0.85}ms ease-in-out, top ${stepMs * 0.85}ms ease-in-out`;
    for (const id of path.slice(1)) {
      el.style.left = pct(nodes[id].x);
      el.style.top = pct(nodes[id].y);
      onStep();
      await sleep(stepMs);
    }
    el.style.transition = '';
    el.classList.remove('moving');
  }

  toast(text: string, kind: string, ms: number) {
    clearTimeout(this.toastTimer);
    this.toastEl.className = `toast show toast-${kind}`;
    this.toastEl.textContent = text;
    this.toastTimer = window.setTimeout(() => (this.toastEl.className = 'toast'), ms);
  }

  private placeToken(s: GameState, p: Piece, x: number, y: number, ui: BoardUi) {
    let el = this.tokens.get(p.id);
    if (!el) {
      el = document.createElement('div');
      el.dataset.piece = p.id;
      this.tokenLayer.appendChild(el);
      this.tokens.set(p.id, el);
    }
    const def = DOLLS[p.origin];
    const cls = ['tok', p.kind];
    if (s.factions[p.faction]?.human) cls.push('mine');
    if (p.kind === 'doll' && p.faction !== p.origin) cls.push('follower');
    if (ui.movable.has(p.id)) cls.push('movable');
    if (ui.selected === p.id) cls.push('selected');
    el.className = cls.join(' ');

    let inner: string;
    if (p.kind === 'spirit') {
      const sp = def.spirit ? SPIRITS[def.spirit] : null;
      const img = sp ? spiritImage(sp.id) : null;
      el.style.setProperty('--c', sp?.color ?? '#ccc');
      el.style.setProperty('--tc', '#241a2a');
      el.style.setProperty('--ring', def.color);
      // 人工精霊は光の輪で表す（画像があれば画像）
      inner = img ? `<img src="${img}" alt="">` : '<span class="glow-ring"></span>';
      el.style.animationDelay = `${(p.origin.length * 0.37) % 1.6}s`;
    } else {
      const img = dollImage(p.origin);
      el.style.setProperty('--c', def.color);
      el.style.setProperty('--tc', def.textColor);
      el.style.setProperty('--ring', def.color);
      // 所属チーム（お供なら主）の色でほんのり光らせる
      el.style.setProperty('--team', DOLLS[p.faction].color);
      inner = img ? `<img src="${img}" alt="">` : `<span>${def.short}</span>`;
      if (p.faction !== p.origin) {
        el.style.setProperty('--mc', DOLLS[p.faction].color);
        inner += `<b class="fol-badge">従</b>`;
      }
      // ドールにかかっている人工精霊の効果
      if (p.faction === p.origin && p.node !== null && this.board.nodes[p.node].kind !== 'bag') {
        const marks: string[] = [];
        if (guardedAt(this.board, s, p.origin, p.node)) marks.push('守');
        if (huntActive(this.board, s, p.origin, p.node)) marks.push('狩');
        if (isGuided(this.board, s, p)) marks.push('導');
        if (marks.length) inner += `<b class="fx-badge" style="--c:${def.spirit ? SPIRITS[def.spirit].color : '#fff'}">${marks.join('')}</b>`;
      }
      if (p.cargo.length) {
        const dots = p.cargo.map((id) => `<i style="--c:${DOLLS[s.pieces[id].origin].color}"></i>`).join('');
        inner += `<b class="cargo">${dots}</b>`;
      }
    }
    if (el.dataset.html !== inner) {
      el.innerHTML = inner;
      el.dataset.html = inner;
    }
    el.title = p.kind === 'spirit' ? `${def.spirit ? SPIRITS[def.spirit].name : ''}（${def.name}の人工精霊）` : def.name;
    el.style.left = pct(x);
    el.style.top = pct(y);
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** ドールの鞄（トランク）：ガラスのような面、ドール色と金の二重の縁、持ち手・留め金・四隅の飾り、名前の札 */
function bagMark(x: number, y: number, d: { name: string; color: string }): string {
  const top = y < 50;
  const corner = (cx: number, cy: number) => `<path d="M${cx} ${cy - 0.6} L${cx + 0.6} ${cy} L${cx} ${cy + 0.6} L${cx - 0.6} ${cy}Z" fill="url(#gilt)" opacity="0.9"/>`;
  const ly = top ? y - 10.4 : y + 10.6;
  return `
    <g class="bag-g" style="--c:${d.color}">
      <circle cx="${x}" cy="${y}" r="7" fill="${d.color}" opacity="0.18" filter="url(#bagBlur)"/>
      <path d="M${x - 2.6} ${y - 5.4} C${x - 2.6} ${y - 8}, ${x + 2.6} ${y - 8}, ${x + 2.6} ${y - 5.4}" fill="none" stroke="url(#gilt)" stroke-width="0.45" stroke-linecap="round" opacity="0.9"/>
      <rect x="${x - 5.4}" y="${y - 5.4}" width="10.8" height="10.8" rx="1.4" class="bag" fill="url(#bagFace)"/>
      <rect x="${x - 4.7}" y="${y - 4.7}" width="9.4" height="9.4" rx="0.9" fill="none" stroke="url(#gilt)" stroke-width="0.16" opacity="0.6"/>
      ${corner(x - 5.4, y - 5.4)}${corner(x + 5.4, y - 5.4)}${corner(x - 5.4, y + 5.4)}${corner(x + 5.4, y + 5.4)}
      <rect x="${x - 0.9}" y="${y + 4.6}" width="1.8" height="1.4" rx="0.3" fill="url(#gilt)" opacity="0.9"/>
    </g>
    <text x="${x}" y="${ly}" class="bag-label">${d.name}の鞄</text>
    <g stroke="url(#gilt)" stroke-width="0.18" opacity="0.8">
      <line x1="${x - 5.5}" y1="${ly + 1.1}" x2="${x - 0.8}" y2="${ly + 1.1}"/><line x1="${x + 0.8}" y1="${ly + 1.1}" x2="${x + 5.5}" y2="${ly + 1.1}"/>
    </g>
    <path d="M${x} ${ly + 0.55} L${x + 0.55} ${ly + 1.1} L${x} ${ly + 1.65} L${x - 0.55} ${ly + 1.1}Z" fill="url(#gilt)"/>`;
}

/** 鏡：銀の楕円の鏡。対になった鏡どうしは、まわりの輪の色で見分ける */
const MIRROR_COLORS = ['#9fd3ff', '#f5a8d8', '#c6f29c', '#ffd98a'];

/** 何組目の鏡か（対になった鏡は同じ番号） */
function mirrorPairIndex(mirrors: Record<number, number>, id: number): number {
  const firsts = [...new Set(Object.entries(mirrors).map(([a, b]) => Math.min(Number(a), b)))].sort((a, b) => a - b);
  return firsts.indexOf(Math.min(id, mirrors[id]));
}

function mirrorMark(x: number, y: number, pair: number): string {
  const color = MIRROR_COLORS[pair % MIRROR_COLORS.length];
  return `
    <g class="mirror">
      <ellipse cx="${x}" cy="${y}" rx="1.55" ry="2.05" fill="url(#mirrorGlass)" stroke="url(#gilt)" stroke-width="0.32"/>
      <path d="M${x - 0.6} ${y - 1.1} Q${x - 0.2} ${y - 1.5} ${x + 0.4} ${y - 1.3}" stroke="#ffffff" stroke-width="0.22" stroke-opacity="0.8" fill="none"/>
      <circle cx="${x}" cy="${y}" r="2.9" fill="none" stroke="${color}" stroke-width="0.28" stroke-dasharray="0.7 0.45" class="mirror-ring"/>
    </g>`;
}
