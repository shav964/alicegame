import { DOLLS, type SkillDef } from '../data/dolls';
import type { FieldDef } from '../data/fields';
import type { DollId, GameEvent, GameEventType } from '../engine/types';
import { dollChip } from './boardView';

/** 演出ごとの舞い散るパーツ（インラインSVG） */
const PARTICLE: Record<SkillDef['effect'], (i: number) => string> = {
  feather: () =>
    `<svg viewBox="0 0 20 40"><path d="M10 0 C18 10 18 26 10 40 C2 26 2 10 10 0Z" fill="#141018" stroke="#5b4f73" stroke-width="1"/><path d="M10 4 L10 38" stroke="#6e6488" stroke-width="0.8"/></svg>`,
  petal: (i) =>
    `<svg viewBox="0 0 20 24"><path d="M10 0 C20 6 18 20 10 24 C2 20 0 6 10 0Z" fill="${i % 3 ? '#c8102e' : '#e8435f'}"/></svg>`,
  slash: () => `<svg viewBox="0 0 60 6"><rect width="60" height="3" y="1.5" rx="1.5" fill="#e8f0ff"/></svg>`,
  water: (i) =>
    `<svg viewBox="0 0 16 22"><path d="M8 0 C14 9 16 13 16 15 A8 8 0 0 1 0 15 C0 13 2 9 8 0Z" fill="${i % 2 ? '#7fd6ff' : '#4fb3e8'}" opacity="0.9"/></svg>`,
  note: (i) => `<svg viewBox="0 0 20 24"><text x="2" y="20" font-size="22" fill="${i % 2 ? '#ffe26a' : '#fff4b8'}">${i % 3 ? '♪' : '♫'}</text></svg>`,
  toy: (i) =>
    i % 2
      ? `<svg viewBox="0 0 20 24"><rect x="6" y="8" width="8" height="12" rx="2" fill="#c8102e"/><circle cx="10" cy="6" r="4" fill="#ffe0c8"/><rect x="5" y="1" width="10" height="4" rx="1" fill="#2a2a5a"/><rect x="6" y="20" width="3" height="4" fill="#2a2a5a"/><rect x="11" y="20" width="3" height="4" fill="#2a2a5a"/></svg>`
      : `<svg viewBox="0 0 20 20"><circle cx="5" cy="5" r="3.5" fill="#c9905a"/><circle cx="15" cy="5" r="3.5" fill="#c9905a"/><circle cx="10" cy="11" r="7" fill="#d9a46a"/><circle cx="7.5" cy="10" r="1" fill="#2a1a10"/><circle cx="12.5" cy="10" r="1" fill="#2a1a10"/><ellipse cx="10" cy="13.5" rx="2" ry="1.5" fill="#f3d6b0"/></svg>`,
  berry: () =>
    `<svg viewBox="0 0 20 22"><path d="M10 5 C17 5 19 11 15 17 C13 20 11 22 10 22 C9 22 7 20 5 17 C1 11 3 5 10 5Z" fill="#e8304f"/><path d="M5 5 L10 1 L15 5 L10 7Z" fill="#3fae5b"/><circle cx="8" cy="11" r="0.8" fill="#ffd8a8"/><circle cx="12" cy="14" r="0.8" fill="#ffd8a8"/><circle cx="9" cy="17" r="0.8" fill="#ffd8a8"/></svg>`,
};

/** 固有能力のカットイン。ms ミリ秒で消える */
export function showCutin(doll: DollId, skill: SkillDef, ms: number) {
  const def = DOLLS[doll];
  const el = document.createElement('div');
  el.className = `cutin cutin-${skill.effect}`;
  el.style.setProperty('--c', def.color);
  el.style.setProperty('--dur', `${ms}ms`);
  const parts = Array.from({ length: skill.effect === 'slash' ? 5 : 26 }, (_, i) => {
    const x = Math.random() * 100;
    const delay = Math.random() * 0.35;
    const size = 14 + Math.random() * 22;
    const rot = Math.floor(Math.random() * 360);
    const drift = (Math.random() - 0.5) * 40;
    return `<i class="cutin-p" style="left:${x}%;--size:${size}px;--rot:${rot}deg;--drift:${drift}vw;animation-delay:${delay}s">${PARTICLE[skill.effect](i)}</i>`;
  }).join('');
  el.innerHTML = `
    <div class="cutin-flash"></div>
    <div class="cutin-band">
      ${dollChip(doll, 'portrait cutin-portrait')}
      <div class="cutin-text">
        <span class="cutin-doll">${def.name}</span>
        <span class="cutin-skill">${skill.name}</span>
      </div>
    </div>
    <div class="cutin-parts">${parts}</div>`;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}

/** ラウンド開始：これから戦うフィールドの紹介 */
export function showFieldIntro(round: number, field: FieldDef, ms: number) {
  const el = document.createElement('div');
  el.className = 'field-intro';
  el.style.setProperty('--c', field.theme.accent);
  el.style.setProperty('--dur', `${ms}ms`);
  el.style.setProperty('--sky0', field.theme.sky[0]);
  el.style.setProperty('--sky1', field.theme.sky[1]);
  el.innerHTML = `
    <div class="field-intro-card">
      <div class="field-intro-round">${field.id === 'final' ? '最終ラウンド' : `第${round}ラウンド`}</div>
      <div class="field-intro-name">${field.name}</div>
      ${field.gimmick ? `<div class="field-intro-gimmick">ギミック：${field.gimmick.name}</div><div class="field-intro-desc">${field.gimmick.desc}</div>` : ''}
    </div>`;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}

/* ---------------- 大きなできごとの演出 ---------------- */

const EVENT_STYLE: Record<GameEventType, { title: string; arrow: string; particle: (i: number) => string; count: number; anim: string }> = {
  capture: {
    title: '捕獲',
    arrow: '⟶',
    count: 18,
    anim: 'burst',
    particle: (i) => `<svg viewBox="0 0 10 10"><polygon points="0,0 10,3 4,10" fill="${i % 2 ? '#ff3b5c' : '#5a0b1c'}"/></svg>`,
  },
  counter: {
    title: '返り討ち',
    arrow: '⟵',
    count: 18,
    anim: 'burst',
    particle: (i) => `<svg viewBox="0 0 10 10"><polygon points="0,0 10,3 4,10" fill="${i % 2 ? '#9b7bff' : '#2a1e4a'}"/></svg>`,
  },
  deliver: {
    title: '持ち帰り',
    arrow: '⟶',
    count: 22,
    anim: 'rise',
    particle: () => `<svg viewBox="0 0 10 10"><path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4Z" fill="#ffd76a"/></svg>`,
  },
  absorb: {
    title: '取り込み',
    arrow: '⟵',
    count: 16,
    anim: 'swirl',
    particle: () => `<svg viewBox="0 0 10 10"><path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4Z" fill="#ffe9f3"/></svg>`,
  },
  follower: {
    title: 'お供',
    arrow: '⟵',
    count: 18,
    anim: 'fall',
    particle: (i) => `<svg viewBox="0 0 20 8"><path d="M0 4 Q5 0 10 4 T20 4" stroke="${i % 2 ? '#ff9ec4' : '#ffd1e3'}" stroke-width="2.4" fill="none"/></svg>`,
  },
  rescue: {
    title: '救出',
    arrow: '⟵',
    count: 14,
    anim: 'burst',
    particle: () => `<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#eafff2" opacity="0.9"/></svg>`,
  },
  guard: {
    title: '守護',
    arrow: '⟵',
    count: 0,
    anim: 'burst',
    particle: () => '',
  },
  surrender: {
    title: '差し出す',
    arrow: '⟶',
    count: 18,
    anim: 'fall',
    particle: () => `<svg viewBox="0 0 20 24"><path d="M10 0 C20 6 18 20 10 24 C2 20 0 6 10 0Z" fill="#f4f0ff"/></svg>`,
  },
  win: {
    title: '勝利',
    arrow: '',
    count: 30,
    anim: 'fall',
    particle: (i) =>
      i % 3 === 0
        ? `<svg viewBox="0 0 20 24"><path d="M10 0 C20 6 18 20 10 24 C2 20 0 6 10 0Z" fill="#c8102e"/></svg>`
        : `<svg viewBox="0 0 10 6"><rect width="10" height="6" fill="${i % 2 ? '#ffd76a' : '#fff4c2'}"/></svg>`,
  },
};

/** 捕獲・持ち帰り・取り込みなどの演出。ms ミリ秒で消える */
export function showEventCutin(ev: GameEvent, text: string, ms: number) {
  const st = EVENT_STYLE[ev.type];
  const actor = DOLLS[ev.actor];
  const el = document.createElement('div');
  el.className = `evcut evcut-${ev.type}`;
  el.style.setProperty('--c', actor.color);
  el.style.setProperty('--c2', ev.target ? DOLLS[ev.target].color : actor.color);
  el.style.setProperty('--dur', `${ms}ms`);
  const parts = Array.from({ length: st.count }, (_, i) => {
    const x = 20 + Math.random() * 60;
    const angle = Math.random() * Math.PI * 2;
    const dist = 25 + Math.random() * 35;
    return `<i class="evcut-p anim-${st.anim}" style="left:${x}%;--dx:${Math.cos(angle) * dist}vw;--dy:${Math.sin(angle) * dist}vh;--rot:${Math.floor(
      Math.random() * 360,
    )}deg;animation-delay:${Math.random() * 0.25}s">${st.particle(i)}</i>`;
  }).join('');
  const gem = ev.type === 'absorb' ? '<i class="evcut-gem"></i>' : '';
  const shield = ev.type === 'guard' ? '<i class="evcut-shield"></i>' : '';
  el.innerHTML = `
    <div class="evcut-flash"></div>
    <div class="evcut-card">
      <div class="evcut-title">${st.title}</div>
      <div class="evcut-row">
        ${dollChip(ev.actor, 'portrait evcut-face')}
        ${ev.target ? `<span class="evcut-arrow">${st.arrow}</span>${dollChip(ev.target, 'portrait evcut-face')}` : ''}
        ${gem}${shield}
      </div>
      <div class="evcut-text">${text}</div>
    </div>
    <div class="evcut-parts">${parts}</div>`;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}
