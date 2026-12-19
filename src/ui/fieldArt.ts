import type { FieldDef } from '../data/fields';
import { fieldImage } from './images';

/**
 * フィールドごとの背景の絵（SVG、座標は 0〜100）。盤の後ろに描くので、コマが見えるよう暗く薄めにする。
 */
export function fieldArt(field: FieldDef): string {
  // 用意された背景画像があれば、それを少しぼかして暗めに敷く
  const img = fieldImage(field.id);
  if (img) {
    const blur = field.imageBlur ?? 0;
    return `
      <defs>
        ${blur ? `<filter id="imgBlur-${field.id}" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${blur}"/></filter>` : ''}
        <radialGradient id="imgVig-${field.id}" cx="0.5" cy="0.5" r="0.75"><stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${field.imageVignette ?? 0.55}"/></radialGradient>
      </defs>
      <image href="${img}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid slice" ${blur ? `filter="url(#imgBlur-${field.id})"` : ''}/>
      <rect width="100" height="100" fill="#000" opacity="${field.imageDim ?? 0.25}"/>
      ${field.imageHaze ? `<rect width="100" height="100" fill="#fffaf0" opacity="${field.imageHaze}"/>` : ''}
      <rect width="100" height="100" fill="url(#imgVig-${field.id})"/>`;
  }
  switch (field.id) {
    case 'suigintou':
      return ruinedChurch();
    case 'kanaria':
      return sunnyGarden();
    default:
      return `<circle cx="50" cy="50" r="46" fill="none" stroke="${field.theme.accent}" stroke-opacity="0.12" stroke-width="0.6"/>`;
  }
}

/** 決まった並びの疑似乱数（描くたびに星の位置が変わらないように） */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/* ---------------- 水銀燈：夜の廃教会 ---------------- */

function ruinedChurch(): string {
  const r = seeded(7);

  // 星
  let stars = '';
  for (let i = 0; i < 46; i++) {
    // 盤の邪魔にならないよう、空の上の方と左右の端だけに置く
    const x = r() * 100;
    const y = x < 12 || x > 88 ? r() * 60 : r() * 15;
    const size = 0.15 + r() * 0.35;
    stars += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${size.toFixed(2)}" fill="#dcd6f0" class="fa-star" style="animation-delay:${(r() * 4).toFixed(2)}s"/>`;
  }

  // バラ窓（盤の外周に重なる、ひび割れて欠けたステンドグラス）
  let tracery = '';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const x1 = 50 + 12 * Math.cos(a);
    const y1 = 50 + 12 * Math.sin(a);
    const x2 = 50 + 42 * Math.cos(a);
    const y2 = 50 + 42 * Math.sin(a);
    tracery += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    // 花びら形の窓枠
    const pa = a + Math.PI / 12;
    tracery += `<circle cx="${(50 + 27 * Math.cos(pa)).toFixed(1)}" cy="${(50 + 27 * Math.sin(pa)).toFixed(1)}" r="6.5"/>`;
  }
  const glass = [
    // 割れ残ったガラスの欠片（くすんだ紫・赤・青）
    { d: 'M50 8 L58 9 L56 20 L50 21Z', c: '#5b3a7a' },
    { d: 'M72 18 L80 26 L71 31 L66 25Z', c: '#6a2a3a' },
    { d: 'M86 46 L92 52 L84 56 L80 50Z', c: '#2a3f6a' },
    { d: 'M24 70 L30 78 L22 82 L17 75Z', c: '#5b3a7a' },
    { d: 'M14 40 L20 36 L24 44 L17 48Z', c: '#6a2a3a' },
  ]
    .map((g) => `<path d="${g.d}" fill="${g.c}" opacity="0.35"/>`)
    .join('');
  const cracks = `
    <path d="M50 50 L62 38 L70 33 L79 22" />
    <path d="M62 38 L66 44 L78 47" />
    <path d="M50 50 L38 61 L33 72 L26 79" />
    <path d="M38 61 L30 58 L19 60" />`;

  // 左右の崩れかけた柱とアーチ
  const pillar = (x: number, top: number, broken: boolean) => `
    <rect x="${x}" y="${top}" width="5" height="${100 - top}" />
    <rect x="${x - 1}" y="${top}" width="7" height="2" />
    ${broken ? `<path d="M${x} ${top} L${x + 2} ${top - 4} L${x + 3} ${top - 1} L${x + 5} ${top - 6} L${x + 5} ${top}Z"/>` : ''}`;
  const arch = (x1: number, x2: number, y: number) =>
    `<path d="M${x1} ${y} Q${(x1 + x2) / 2} ${y - 22} ${x2} ${y}" fill="none" stroke-width="2.2"/>`;

  // 黒い羽根
  let feathers = '';
  for (let i = 0; i < 9; i++) {
    const x = 5 + r() * 90;
    const dur = 9 + r() * 7;
    const delay = -r() * dur;
    const size = 0.9 + r() * 0.6;
    feathers += `<g class="fa-feather" style="--x:${x.toFixed(1)}px;animation-duration:${dur.toFixed(1)}s;animation-delay:${delay.toFixed(1)}s">
      <path transform="scale(${size.toFixed(2)})" d="M0 -3.4 C1.6 -2 1.6 1.6 0 3.4 C-1.6 1.6 -1.6 -2 0 -3.4Z" fill="#15111e" stroke="#9a8fc0" stroke-width="0.3" stroke-opacity="0.8"/><path transform="scale(${size.toFixed(2)})" d="M0 -3 L0 3" stroke="#9a8fc0" stroke-width="0.2" stroke-opacity="0.7"/>
    </g>`;
  }

  return `
    <defs>
      <radialGradient id="moonGlow"><stop offset="0" stop-color="#cfc8ee" stop-opacity="0.35"/><stop offset="1" stop-color="#cfc8ee" stop-opacity="0"/></radialGradient>
      <linearGradient id="fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2438" stop-opacity="0"/><stop offset="1" stop-color="#2a2438" stop-opacity="0.85"/></linearGradient>
    </defs>
    <g class="fa-stars">${stars}</g>
    <circle cx="50" cy="7" r="9" fill="url(#moonGlow)"/>
    <path d="M47.5 3.2 A4 4 0 1 0 52.8 9.6 A3.2 3.2 0 1 1 47.5 3.2Z" fill="#e6e1f7" opacity="0.85"/>
    <g fill="#120f18" stroke="none" opacity="0.95">
      ${pillar(1, 30, false)}${pillar(9, 44, true)}
      ${pillar(94, 24, true)}${pillar(86, 40, false)}
    </g>
    <g stroke="#120f18" opacity="0.95">${arch(3.5, 11.5, 31)}${arch(88.5, 96.5, 25)}</g>
    <g fill="none" stroke="#6e6488" stroke-width="0.35" opacity="0.32">
      <circle cx="50" cy="50" r="42"/><circle cx="50" cy="50" r="12"/>${tracery}
    </g>
    ${glass}
    <g fill="none" stroke="#0b0910" stroke-width="0.35" opacity="0.35">${cracks}</g>
    <path d="M0 100 L0 88 L6 86 L9 90 L15 87 L22 92 L30 89 L38 93 L46 90 L55 94 L63 90 L71 93 L80 88 L88 91 L94 86 L100 89 L100 100Z" fill="#0d0b12"/>
    <rect x="0" y="70" width="100" height="30" fill="url(#fog)"/>
    <g class="fa-feathers">${feathers}</g>`;
}

/* ---------------- 金糸雀：光の差す庭園と白い館（ぼかした幻想的な絵） ---------------- */

function sunnyGarden(): string {
  const r = seeded(11);

  // 花のボケ（やわらかい光の玉）
  let bokeh = '';
  const colors = ['#fff1b0', '#ffffff', '#f6c9dc', '#ffe08a', '#e8f3c8'];
  for (let i = 0; i < 26; i++) {
    const x = r() * 100;
    const y = 55 + r() * 45;
    const c = colors[Math.floor(r() * colors.length)];
    bokeh += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.2 + r() * 2.6).toFixed(1)}" fill="${c}" opacity="${(0.25 + r() * 0.35).toFixed(2)}"/>`;
  }

  // 光の中を漂う粒
  let motes = '';
  for (let i = 0; i < 18; i++) {
    const x = 40 + r() * 60;
    const y = 10 + r() * 80;
    const dur = 8 + r() * 8;
    motes += `<circle class="fa-mote" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(0.25 + r() * 0.35).toFixed(2)}" fill="#fffbe6" style="animation-duration:${dur.toFixed(1)}s;animation-delay:${(-r() * dur).toFixed(1)}s"/>`;
  }

  return `
    <defs>
      <filter id="kBlurS" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.9"/></filter>
      <filter id="kBlurL" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter>
      <linearGradient id="kSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c9dadf"/><stop offset="0.35" stop-color="#e9e1bf"/><stop offset="0.6" stop-color="#9fb88a"/><stop offset="1" stop-color="#5f7d55"/>
      </linearGradient>
      <radialGradient id="kVignette" cx="0.5" cy="0.45" r="0.75">
        <stop offset="0.55" stop-color="#1a160c" stop-opacity="0"/><stop offset="1" stop-color="#1a160c" stop-opacity="0.6"/>
      </radialGradient>
      <radialGradient id="kPool"><stop offset="0" stop-color="#fffbe8" stop-opacity="0.85"/><stop offset="0.5" stop-color="#bfe3ee" stop-opacity="0.45"/><stop offset="1" stop-color="#bfe3ee" stop-opacity="0"/></radialGradient>
      <linearGradient id="kShaft" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbe0" stop-opacity="0.55"/><stop offset="1" stop-color="#fffbe0" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="100" height="100" fill="url(#kSky)"/>
    <!-- 奥の白い館（霧の向こう） -->
    <g filter="url(#kBlurS)" opacity="0.8">
      <rect x="26" y="10" width="48" height="18" fill="#f7f4ea"/>
      <path d="M24 10.5 L50 2.5 L76 10.5Z" fill="#efece2"/>
      <path d="M38 17 L50 12.5 L62 17Z" fill="#fbf9f2"/>
      <g fill="#c9d3d6" opacity="0.7">
        <rect x="33" y="13" width="2.4" height="4"/><rect x="40" y="13" width="2.4" height="4"/><rect x="57.6" y="13" width="2.4" height="4"/><rect x="64.6" y="13" width="2.4" height="4"/>
        <rect x="33" y="20" width="2.4" height="5"/><rect x="40" y="20" width="2.4" height="5"/><rect x="57.6" y="20" width="2.4" height="5"/><rect x="64.6" y="20" width="2.4" height="5"/>
      </g>
      <rect x="47.5" y="19" width="5" height="9" rx="2.5" fill="#d9cfae"/>
    </g>
    <!-- 木々と生け垣（暗い緑のかたまり） -->
    <g filter="url(#kBlurL)">
      <ellipse cx="6" cy="34" rx="14" ry="18" fill="#3f5a36" opacity="0.85"/>
      <ellipse cx="95" cy="30" rx="13" ry="17" fill="#3f5a36" opacity="0.85"/>
      <ellipse cx="50" cy="31" rx="60" ry="5" fill="#6d8a58" opacity="0.7"/>
      <ellipse cx="8" cy="90" rx="22" ry="14" fill="#34502e" opacity="0.8"/>
      <ellipse cx="94" cy="92" rx="22" ry="14" fill="#34502e" opacity="0.8"/>
    </g>
    <!-- 差し込む光 -->
    <g class="fa-shafts" filter="url(#kBlurL)">
      <path d="M100 0 L82 0 L30 100 L52 100Z" fill="url(#kShaft)"/>
      <path d="M100 8 L92 0 L62 100 L76 100Z" fill="url(#kShaft)" opacity="0.7"/>
    </g>
    <!-- 花のボケ -->
    <g filter="url(#kBlurS)">${bokeh}</g>
    <!-- 内側の輪の中：光る泉 -->
    <circle cx="50" cy="50" r="16" fill="#7f9d6a" opacity="0.35" filter="url(#kBlurL)"/>
    <circle cx="50" cy="50" r="10" fill="url(#kPool)" filter="url(#kBlurS)"/>
    <g>${motes}</g>
    <rect width="100" height="100" fill="url(#kVignette)"/>`;
}
