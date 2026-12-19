import { ABILITY_TEXT, abilityOf, DOLL_IDS, DOLLS, guideDesc, PLAYABLE_DOLLS, skillOf, SKILLS, spiritDesc, spiritOf, SPIRITS } from '../data/dolls';
import { CPU_LEVELS, RULES } from '../data/rules';
import { FIELDS } from '../data/fields';
import { boardOf, fieldOf } from '../engine/board';
import { cpuAct } from '../engine/cpu';
import { actorOf, availableSkills, newGame, ranking, skillOptions, step, surrenderTargets, type Action } from '../engine/game';
import type { DollId, GameState, LogEntry, SkillId, SkillOption } from '../engine/types';
import { rescueUsesLeft } from '../engine/moves';
import { BoardView, dollChip, sleep } from './boardView';
import { showCutin, showEventCutin, showFieldIntro } from './cutin';
import { preloadImages } from './images';
import { play, playSkill, setSoundEnabled, setVolume, unlockAudio } from './sound';
import { clearGame, loadGame, loadPrefs, saveGame, savePrefs, type Prefs } from './storage';

type Screen = 'title' | 'select' | 'rules' | 'game';

const root = document.getElementById('app')!;
let screen: Screen = 'title';
let state: GameState | null = loadGame();
let prefs = loadPrefs();
let view: BoardView | null = null;
let selected: string | null = null;
let trail: number[] | null = null;
let menuOpen = false;
let busy = false;
let timer = 0;
let pickDoll: DollId | null = prefs.lastDoll;
/** 固有能力の対象選び（花びら：対象→行き先、鋏：対象） */
let skillPick: { skill: SkillId; stage: 'target' | 'node'; target?: string } | null = null;
/** いま人間が選べる固有能力の選択肢 */
let humanSkillOpts: SkillOption[] = [];
/** 固有能力が使えないときの理由 */
const SKILL_UNAVAILABLE: Record<string, string> = {
  feather: '足止めされていて飛べません',
  petals: 'ドールから2マス以内に相手ドールがいません',
  scissors: 'ドールから2マス以内に切れる相手がいません',
  march: 'ドールから3マス以内に相手ドールがいません',
  watering: '出目がありません',
  violin: '休ませられる相手がいません',
  strawberry: '鞄の中や、すでにわだちがあるマスには置けません',
};

/** 相手を一覧から選ぶ固有能力（バイオリン）の選択画面 */
let choiceSkill: SkillId | null = null;
/** 差し出す相手を選ぶ画面 */
let surrenderOpen = false;

const optsOf = (skill: SkillId) => humanSkillOpts.filter((o) => o.skill === skill);

/** 固有能力ボタンを押したとき */
function useSkill(skill: SkillId) {
  const sk = SKILLS[skill];
  if (!state || busy) return;
  const opts = optsOf(skill);
  if (!opts.length) {
    view?.toast(`「${sk.name}」はいま使えません：${SKILL_UNAVAILABLE[skill]}`, 'warn', 2200);
    return;
  }
  play('select');
  if (skill === 'petals' || skill === 'scissors' || skill === 'march') {
    skillPick = { skill, stage: 'target' };
    selected = null;
    render();
  } else if (skill === 'violin') {
    choiceSkill = skill;
    render();
  } else {
    void perform({ type: 'skill', option: opts[0] });
  }
}

/** 自分が使える固有能力のボタン情報（自分の能力と奪った能力） */
function mySkillButtons(s: GameState) {
  if (s.factions[s.human].status !== 'alive' || s.skillUsedThisTurn) return [];
  return availableSkills(s, s.human).map((a) => ({
    id: a.skill,
    label: `✦ ${SKILLS[a.skill].name}（${a.stolen ? '奪った能力・' : ''}残り${a.uses}）`,
    disabled: !optsOf(a.skill).length,
  }));
}

/** 盤上で選んだマスから固有能力を決める */
function pickSkillNode(s: GameState, node: number) {
  if (!skillPick) return;
  if (skillPick.stage === 'target') {
    const o = optsOf(skillPick.skill).find((x) => s.pieces[x.target!].node === node);
    if (!o) return;
    if (o.skill === 'petals') {
      skillPick = { skill: 'petals', stage: 'node', target: o.target };
      play('select');
      render();
    } else {
      skillPick = null;
      void perform({ type: 'skill', option: o });
    }
  } else {
    const o = optsOf(skillPick.skill).find((x) => x.target === skillPick!.target && x.node === node);
    if (!o) return;
    skillPick = null;
    void perform({ type: 'skill', option: o });
  }
}

const name = (d: DollId) => DOLLS[d].name;

const SPEEDS: { id: Prefs['speed']; label: string; factor: number }[] = [
  { id: 'slow', label: 'ゆっくり', factor: 1.6 },
  { id: 'normal', label: 'ふつう', factor: 1 },
  { id: 'fast', label: 'はやい', factor: 0.35 },
];
const speed = () => SPEEDS.find((s) => s.id === prefs.speed) ?? SPEEDS[1];

/** 音量スライダー（動かすたびに試し音を鳴らす） */
function onVolume(ev: Event) {
  const el = ev.target as HTMLInputElement;
  if (!el.matches('[data-volume]')) return;
  prefs.volume = Number(el.value) / 100;
  setVolume(prefs.volume);
  savePrefs(prefs);
  const label = el.parentElement?.querySelector('.volume-val');
  if (label) label.textContent = el.value;
  if (ev.type === 'change') {
    unlockAudio();
    play('select');
  }
}

export function start() {
  root.addEventListener('input', onVolume);
  root.addEventListener('change', onVolume);
  setSoundEnabled(prefs.sound);
  setVolume(prefs.volume);
  root.addEventListener('click', onClick);
  preloadImages().finally(showTitle);
}

/* ---------------- タイトル ---------------- */

function showTitle() {
  screen = 'title';
  clearTimeout(timer);
  const saved = state && state.phase !== 'gameOver' ? state : null;
  root.innerHTML = `
  <main class="screen title-screen">
    <div class="title-art" aria-hidden="true">${roseSvg()}</div>
    <h1>アリスゲーム</h1>
    <p class="sub">ローゼンメイデン × コピット</p>
    <div class="menu">
      ${saved ? `<button class="btn primary" data-act="continue">つづきから<small>第${saved.round}ラウンド・${name(saved.human)}</small></button>` : ''}
      <button class="btn ${saved ? '' : 'primary'}" data-act="new">はじめから</button>
      <button class="btn ghost" data-act="rules">あそびかた</button>
    </div>
    <p class="foot">個人用ファンメイド ver ${__APP_VERSION__}</p>
  </main>`;
}

function roseSvg() {
  const petals = Array.from({ length: 8 }, (_, i) => `<ellipse cx="50" cy="31" rx="10" ry="19" transform="rotate(${i * 45} 50 50)"/>`).join('');
  return `<svg viewBox="0 0 100 100"><g class="petals">${petals}</g><circle cx="50" cy="50" r="9" class="core"/></svg>`;
}

/* ---------------- ドール選択 ---------------- */

function showSelect() {
  screen = 'select';
  const cards = DOLL_IDS.map((d) => {
    const def = DOLLS[d];
    const sp = def.spirit ? SPIRITS[def.spirit] : null;
    const ab = abilityOf(d);
    return `<button class="doll-card ${pickDoll === d ? 'picked' : ''}" data-act="pick" data-doll="${d}" ${def.available ? '' : 'disabled'} style="--c:${def.color}">
      ${dollChip(d, 'portrait')}
      <span class="doll-name">${def.name}</span>
      <span class="doll-spirit">${sp ? `${sp.name}・${ABILITY_TEXT[ab!].name}` : '準備中'}</span>
      ${def.skill ? `<span class="doll-skill">固有能力：${[def.skill, def.extraSkill].filter(Boolean).map((k) => SKILLS[k!].name).join('・')}</span>` : ''}
    </button>`;
  }).join('');
  const counts = [4, 5, 6, 7]
    .map((n) => {
      const ok = (RULES.playerCountOptions as readonly number[]).includes(n);
      return `<button class="seg ${n === 4 ? 'on' : ''}" ${ok ? '' : 'disabled'}>${n}人</button>`;
    })
    .join('');
  const levels = CPU_LEVELS.map(
    (l) => `<button class="seg ${prefs.cpuNoise === l.noise ? 'on' : ''}" data-act="level" data-noise="${l.noise}">${l.label}</button>`,
  ).join('');
  root.innerHTML = `
  <main class="screen select-screen">
    <header class="page-head"><button class="icon-btn" data-act="title" aria-label="戻る">‹</button><h2>ドールを選ぶ</h2></header>
    <div class="doll-grid">${cards}</div>
    <section class="options">
      <div class="opt"><span class="opt-label">人数</span><div class="segs">${counts}</div></div>
      <div class="opt"><span class="opt-label">CPU</span><div class="segs">${levels}</div></div>
      <label class="opt check"><input type="checkbox" data-act="double" ${prefs.lastRoundDouble ? 'checked' : ''}> 第5ラウンドは得点2倍</label>
      <p class="note">参加する残りのドールはランダムで決まります。</p>
    </section>
    <div class="bottom-bar"><button class="btn primary wide" data-act="start" ${pickDoll && DOLLS[pickDoll].available ? '' : 'disabled'}>アリスゲームを始める</button></div>
  </main>`;
}

/* ---------------- あそびかた ---------------- */

function showRules() {
  screen = 'rules';
  const spirits = PLAYABLE_DOLLS.map((d) => {
    const sp = spiritOf(d)!;
    return `<li><b>${sp.name}</b>（${DOLLS[d].name}・${ABILITY_TEXT[sp.ability].name}）：${spiritDesc(sp)}。導き：${guideDesc(sp)}</li>`;
  }).join('');
  const skills = PLAYABLE_DOLLS.flatMap((d) => [DOLLS[d].skill, DOLLS[d].extraSkill].filter(Boolean).map((k) => {
    const sk = SKILLS[k!];
    return `<li><b>${sk.name}</b>（${DOLLS[d].name}・1ラウンド${sk.uses}回）：${sk.desc}</li>`;
  })).join('');
  root.innerHTML = `
  <main class="screen rules-screen">
    <header class="page-head"><button class="icon-btn" data-act="title" aria-label="戻る">‹</button><h2>あそびかた</h2></header>
    <article class="rules">
      <h3>目的</h3>
      <p>全${RULES.rounds}ラウンドを戦い、合計ポイントがいちばん高いドールが「アリス」になります。</p>
      <h3>手番</h3>
      <p>サイコロを1個振り、<b>自分のドールを必ず</b>出た目ぴったりの数だけ進めます。そのあと人工精霊をおまけで${RULES.spiritBonus.min}〜${RULES.spiritBonus.max}マス動かせます（動かさなくてもよい）。ドールが捕まっている・足止めされているなどで動けないときは、人工精霊が出目で動きます。向きは自由で、分岐も選べます（1歩前のマスへは戻れません）。自分の鞄には出目が余っていても入れます（ただし、捕まえたドールを運んでいるときは出目ぴったりのときだけ）。他のドールの鞄には入れません。鞄の中では捕らえられません。</p>
      <h3>捕獲と持ち帰り</h3>
      <p>相手のドールがいるマスにぴったり止まると、かぶせて捕らえます。捕らえたドールは一緒に運ばれ、<b>自分の鞄まで持ち帰ったとき</b>にローザミスティカの扱いを選びます。運んでいるドールにさらに別のドールがかぶせると、スタックごと横取りされます。</p>
      <p>ドールが相手の人工精霊やお供に止まると、それを持ち主の鞄へ送り返します。人工精霊とお供は相手を捕らえられません。</p>
      <h3>ローザミスティカ</h3>
      <ul>
        <li><b>まとわりつく</b>：人工精霊が、自分のドールを運んでいる相手と同じマスに止まると、その相手は次の手番動けません（救出を使い切っていても使えます。1ラウンド${RULES.cling.uses}回まで）。</li>
        <li><b>差し出す</b>：ドールが捕まっているとき、自分の手番に好きな主のお供になれます（差し出すとラウンドが終わってしまうときは不可）。</li>
        <li><b>1対1の決着</b>：残り2体で、捕まった側に救出の手段がなければ、その場で取り込まれて決着します。</li>
        <li><b>取り込む</b>：相手は盤から消え、このラウンド0P。</li>
        <li><b>お供にする</b>：相手は自分の味方コマになります。勝てばお供にもポイントが入ります（お供になった順に${RULES.scoring.followers.join('P・')}P、以降${RULES.scoring.followerRest}P）。主が倒されるとお供も止まります。</li>
        <li><b>拒絶反応</b>：横取りしたローザミスティカを取り込むと、毎手番の最初にサイコロを振り、${RULES.rejectionSkipFace}が出るとその手番は動けません。</li>
      </ul>
      <h3>ドールの固有能力</h3>
      <p>自分の手番に1回まで使えます（回数はラウンドごと）。使うと演出が入ります。</p>
      <ul>${skills}</ul>
      <h3>人工精霊</h3>
      <p>人工精霊は相手を捕らえられません。<b>導き</b>：人工精霊がドールの近くにいれば、ドールを動かすとき出目を±1できます。<b>救出</b>：どの人工精霊も、自分のドールを運んでいる相手と同じマスに止まると、ドールを取り返せます（1ラウンド${RULES.rescue.baseUses}回。救出が得意な人工精霊はもっと多い）。</p>
      <ul>${spirits}</ul>
      <h3>特別なマス</h3>
      <ul>
        <li><b>鏡</b>：止まると、まわりの輪が同じ色の鏡へワープします。ワープ先に相手のドールがいれば、そのまま捕まえられます。</li>
        <li><b>世界樹の根</b>（中央のマス）：自分のドールが止まると、固有能力と人工精霊の能力（守護・足止め・救出）の回数がそれぞれ1回ぶん増えます。1体につき1ラウンド${RULES.centerBlessUses}回まで。中央のないフィールドもあります。</li>
        <li><b>謎の箱</b>：ドールが止まると開いて、ランダムで「固有能力の回数+1」「もう一度手番」「人工精霊が飛んでくる」「茨で次の手番動けない」「からっぽ」のどれかが起きます。開けた箱はそのラウンドの間は消えます。</li>
      </ul>
      <h3>フィールドのギミック</h3>
      <ul>${Object.values(FIELDS)
        .filter((f) => f.gimmick)
        .map((f) => `<li><b>${f.name}「${f.gimmick!.name}」</b>：${f.gimmick!.desc}</li>`)
        .join('')}</ul>
      <h3>ラウンドの勝敗</h3>
      <p>最後に残った陣営の主が勝者で${RULES.scoring.winner}P。手番が上限（${RULES.turnLimitPerPlayer}周）に達したら引き分けで、残っている主に${RULES.scoring.draw.survivor}P、そのお供に${RULES.scoring.draw.follower}P。</p>
      <p>同点のときは、ラウンド勝利数 → 取り込んだローザミスティカの数 で決めます。</p>
    </article>
  </main>`;
}

/* ---------------- ゲーム画面 ---------------- */

function enterGame() {
  if (!state) return;
  screen = 'game';
  selected = null;
  trail = null;
  menuOpen = false;
  busy = false;
  skillPick = null;
  root.innerHTML = `
  <main class="screen game-screen">
    <header class="hud">
      <button class="icon-btn" data-act="menu" aria-label="メニュー">☰</button>
      <div class="hud-round"></div>
      <div class="hud-turn"></div>
      <button class="icon-btn info-btn" data-act="drawer" aria-label="陣営とできごと">陣</button>
      <button class="icon-btn sound-btn" data-act="sound" aria-label="効果音"></button>
    </header>
    <div class="board-wrap"></div>
    <section class="panel">
      <div class="action-bar"><div class="die"></div><div class="prompt"></div></div>
      <aside class="drawer" aria-label="陣営とできごと">
        <div class="drawer-head"><span>陣営とできごと</span><button class="icon-btn" data-act="drawer" aria-label="閉じる">×</button></div>
        <ul class="factions"></ul>
        <details class="log-box" open><summary>できごと</summary><ol class="log"></ol></details>
      </aside>
    </section>
    <div class="drawer-back" data-act="drawer"></div>
    <div class="modal-root"></div>
  </main>`;
  mountBoard(state);
  render();
  if (isHumanTurn(state) && state.phase === 'awaitRoll') play('turn');
  schedule(400);
}

/** いまのラウンドのフィールドで盤面を作り直す（ラウンドが変わるとフィールドも変わる） */
function mountBoard(s: GameState) {
  const wrap = root.querySelector('.board-wrap');
  if (!wrap) return;
  view?.el.remove();
  view = new BoardView(boardOf(s), s.order, FIELDS[fieldOf(s)]);
  wrap.appendChild(view.el);
  trail = null;
  if (s.phase !== 'roundOver' && s.phase !== 'gameOver') showFieldIntro(s.round, FIELDS[fieldOf(s)], Math.max(1400, 2200 * speed().factor));
}

function isHumanTurn(s: GameState) {
  return (s.phase === 'awaitRoll' || s.phase === 'awaitMove' || s.phase === 'awaitSpirit' || s.phase === 'awaitDecision') && s.factions[actorOf(s)].human;
}

function render() {
  const s = state;
  if (!s || screen !== 'game' || !view) return;
  const actor = actorOf(s);
  const human = isHumanTurn(s) && !busy;

  // 盤面
  const movable = new Set<string>();
  let dests: { node: number; label: string }[] = [];
  if (view.board.field !== fieldOf(s)) mountBoard(s);
  humanSkillOpts = human ? skillOptions(boardOf(s), s) : [];
  if (!humanSkillOpts.length) skillPick = null;
  if (human && skillPick) {
    // 固有能力の対象・行き先を盤上で選ぶ
    const picks = optsOf(skillPick.skill);
    const nodes =
      skillPick.stage === 'target'
        ? picks.map((o) => s.pieces[o.target!].node!)
        : picks.filter((o) => o.target === skillPick!.target).map((o) => o.node!);
    dests = [...new Set(nodes)].map((node) => ({ node, label: '' }));
  } else if (human && (s.phase === 'awaitMove' || s.phase === 'awaitSpirit')) {
    for (const m of s.moves) movable.add(m.pieceId);
    if (movable.size === 1) selected = [...movable][0];
    if (selected) {
      dests = s.moves
        .filter((m) => m.pieceId === selected)
        .map((m) => ({
          node: m.dest,
          label:
            s.phase === 'awaitSpirit'
              ? ''
              : s.roll === null
              ? `${m.steps}`
              : m.steps !== undefined && m.steps !== s.roll
                ? m.steps > s.roll ? `+${m.steps - s.roll}` : `−${s.roll - m.steps}`
                : '',
        }));
    }
  }
  view.update(s, {
    selected,
    movable: selected ? new Set() : movable,
    dests,
    trail,
    onPiece: (id) => {
      if (!movable.has(id) || busy) return;
      selected = selected === id ? null : id;
      play('select');
      render();
    },
    onDest: (node) => {
      if (busy) return;
      if (skillPick) return pickSkillNode(s, node);
      if (selected) void perform({ type: 'move', pieceId: selected, dest: node });
    },
  });

  // ヘッダー
  q('.hud-round').innerHTML = `第<b>${s.round}</b>ラウンド <small>/ ${RULES.rounds}</small>`;
  q('.hud-turn').innerHTML =
    s.phase === 'roundOver' || s.phase === 'gameOver' ? '決着' : `${dollChip(actor, 'chip sm')}${name(actor)}${s.factions[actor].human ? '（あなた）' : ''}の番`;
  const sb = q('.sound-btn');
  sb.textContent = prefs.sound ? '♪' : '×';
  sb.classList.toggle('off', !prefs.sound);

  // サイコロと案内
  if (!busy) q('.die').innerHTML = s.lastRoll ? dieFace(s.lastRoll.value, s.lastRoll.kind) : dieFace(0, 'move');
  q('.prompt').innerHTML = promptHtml(s, human, movable.size, dests);

  // 陣営
  q('.factions').innerHTML = s.order.map((d) => factionHtml(s, d, d === actor)).join('');

  // ログ
  q('.log').innerHTML = s.log
    .slice(-16)
    .reverse()
    .map((l) => `<li class="log-${l.kind}">${l.text}</li>`)
    .join('');

  // モーダル
  q('.modal-root').innerHTML = modalHtml(s, human);
}

function q(sel: string) {
  return root.querySelector<HTMLElement>(sel)!;
}

const PIPS: Record<number, number[]> = {
  0: [],
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function dieFace(v: number, kind: string, rolling = false) {
  const cells = Array.from({ length: 9 }, (_, i) => `<i class="${PIPS[v].includes(i) ? 'on' : ''}"></i>`).join('');
  const label = kind === 'rejection' ? '拒絶反応' : kind === 'slowed' ? '足止め' : kind === 'skill' ? '固有能力' : kind === 'spirit' ? '人工精霊' : '';
  return `<div class="die-face ${kind} ${rolling ? 'rolling' : ''}" aria-label="サイコロ ${v || 'なし'}">${cells}</div>${label ? `<span class="die-label">${label}</span>` : ''}`;
}

function promptHtml(s: GameState, human: boolean, movableCount: number, dests: { label: string }[]) {
  const me = s.factions[s.human];
  const speedBtn = `<button class="btn small ghost" data-act="speed">速度：${speed().label}</button>`;
  if (s.phase === 'roundOver' || s.phase === 'gameOver') return '<p>ラウンド終了</p>';
  if (busy) return `<p>${name(actorOf(s))}${s.factions[actorOf(s)].human ? '（あなた）' : ''}の番…</p>${s.factions[actorOf(s)].human ? '' : speedBtn}`;
  if (human && skillPick) {
    const sk = SKILLS[skillPick.skill];
    const what =
      skillPick.stage === 'node' ? '動かす先のマス' : sk.id === 'petals' ? '動かす相手ドール' : sk.id === 'march' ? '行進させる相手ドール' : '切る相手のコマ';
    return `<p>「${sk.name}」：光っている${what}を選んでください</p><button class="btn small ghost" data-act="skill-cancel">やめる</button>`;
  }
  const skillBtn = human ? skillButtons(s) : '';
  if (human && s.phase === 'awaitRoll') {
    const canSurrender = surrenderTargets(s).length > 0;
    const caught = s.pieces[s.human].carriedBy ? '<br><span class="hint">ドールが捕まっています。人工精霊で取り返すか、まとわりついて足止めできます</span>' : '';
    return `<p>あなたの番です${caught}</p><button class="btn primary" data-act="roll">サイコロを振る</button>${
      canSurrender ? '<button class="btn small ghost" data-act="surrender-open">差し出す…</button>' : ''
    }`;
  }
  if (human && s.phase === 'awaitSpirit' && s.bonusKind === 'note') {
    return `<p>音符のメロディ：ドールがもう<b>${s.lastRoll?.value}</b>マス進めます。光っているマスを選んでください</p><button class="btn small ghost" data-act="skip-spirit">進まない</button>`;
  }
  if (human && s.phase === 'awaitSpirit') {
    const sp = spiritOf(s.human);
    return `<p>おまけ：<b>${sp?.name ?? '人工精霊'}</b>が<b>${s.lastRoll?.value}</b>マス動けます。光っているマスを選んでください</p><button class="btn small ghost" data-act="skip-spirit">動かさない</button>`;
  }
  if (human && s.phase === 'awaitMove') {
    const guided = dests.some((d) => d.label);
    const roll = s.roll === null ? '<b>黒い羽根</b>' : `<b>${s.roll}</b>の目`;
    return selected
      ? `<p>${roll}：光っているマスを選んでください${guided ? '<br><span class="hint">導き：出目を変えたマスにも行けます</span>' : ''}</p>${
          movableCount > 1 ? '<button class="btn small ghost" data-act="unselect">コマを選び直す</button>' : ''
        }${skillBtn}`
      : `<p>${roll}：動かすコマを選んでください</p>${skillBtn}`;
  }
  if (human && s.phase === 'awaitDecision') return '<p>ローザミスティカをどうするか選んでください</p>';
  if (me.status !== 'alive') {
    const why = me.status === 'follower' ? `${name(me.master!)}のお供として` : me.status === 'absorbed' ? '取り込まれ、' : '止まったまま';
    return `<p>あなたは${why}ラウンドの決着を見守っています</p>${speedBtn}`;
  }
  return `<p>${name(actorOf(s))}の番</p>${speedBtn}`;
}

/** 案内欄の固有能力ボタン（使えるものだけ） */
function skillButtons(s: GameState) {
  // 使えないときも灰色で出して、押すと理由を表示する
  return mySkillButtons(s)
    .map((b) => `<button class="btn small skill-btn ${b.disabled ? 'off' : ''}" data-act="skill" data-skill="${b.id}">${b.label}</button>`)
    .join('');
}

/** 人工精霊の能力と残り回数（例：ホーリエ（守護 残り2・救出 残り1）） */
function spiritTag(s: GameState, d: DollId): string {
  const sp = spiritOf(d)!;
  const f = s.factions[d];
  const parts: string[] = [];
  const left = (used: number | undefined) => Math.max(0, (sp.uses ?? Infinity) - (used ?? 0));
  if (sp.ability === 'guard') parts.push(`守護 残り${left(f.guardUsed)}`);
  else if (sp.ability === 'slow') parts.push(`足止め 残り${left(f.slowUsed)}`);
  else if (sp.ability === 'hunt') parts.push('狩り');
  // 救出はどの人工精霊も持っている（救出が得意な人工精霊は回数が多い）
  parts.push(`救出 残り${Math.max(0, rescueUsesLeft(s, d))}`);
  if (s.pieces[d].carriedBy) parts.push(`まとわりつき 残り${Math.max(0, RULES.cling.uses - (f.clingUsed ?? 0))}`);
  return `${sp.name}（${parts.join('・')}）`;
}

function factionHtml(s: GameState, d: DollId, isTurn: boolean) {
  const f = s.factions[d];
  const def = DOLLS[d];
  const p = s.pieces[d];
  let status: string;
  if (f.status === 'absorbed') status = '取り込まれた';
  else if (f.status === 'stopped') status = '停止';
  else if (f.status === 'follower') status = `${name(f.master!)}のお供`;
  else if (p.carriedBy) status = `${name(s.pieces[p.carriedBy].faction)}に捕らわれている`;
  else status = '健在';
  const sp = def.spirit ? SPIRITS[def.spirit] : null;
  const tags: string[] = [];
  if (sp && f.status === 'alive') tags.push(spiritTag(s, d));
  if (f.followers.length) tags.push(`お供：${f.followers.map(name).join('・')}`);
  if (f.absorbed.length) tags.push(`取込：${f.absorbed.map(name).join('・')}`);
  if (f.rejection) tags.push(`<span class="warn">拒絶反応×${f.rejection}</span>`);
  if (f.slowed) tags.push('<span class="warn">足止め</span>');
  if (f.status === 'alive') {
    const own = skillOf(d);
    const list = availableSkills(s, d);
    if (own && !list.some((a) => a.skill === own.id)) tags.push(`${own.name} 残り0`);
    for (const a of list) tags.push(`${a.stolen ? '奪った' : ''}${SKILLS[a.skill].name} 残り${a.uses}`);
  }
  if (f.skipNext) tags.push('<span class="warn">次の手番は休み</span>');
  if (p.cargo.length && !p.removed) tags.push(`運搬中：${p.cargo.map((id) => name(s.pieces[id].origin)).join('・')}`);
  return `<li class="fac ${isTurn ? 'turn' : ''} st-${f.status}">
    ${dollChip(d)}
    <div class="fac-main">
      <div class="fac-name">${def.name}${f.human ? '<em>あなた</em>' : ''}<span class="fac-status">${status}</span></div>
      <div class="fac-sub">${tags.join(' / ')}</div>
    </div>
    <div class="fac-pts">${s.totals[d].points}<small>P</small></div>
  </li>`;
}

function modalHtml(s: GameState, human: boolean): string {
  if (menuOpen) {
    return modal(`
      <h3>メニュー</h3>
      <div class="menu">
        <button class="btn primary" data-act="close-menu">ゲームに戻る</button>
        <button class="btn" data-act="speed">CPUの速度：${speed().label}</button>
        <button class="btn" data-act="sound">効果音：${prefs.sound ? 'オン' : 'オフ'}</button>
        <label class="volume-row">音量
          <input type="range" min="0" max="100" step="5" value="${Math.round(prefs.volume * 100)}" data-volume aria-label="効果音の音量">
          <span class="volume-val">${Math.round(prefs.volume * 100)}</span>
        </label>
        ${document.fullscreenEnabled ? `<button class="btn" data-act="fullscreen">${document.fullscreenElement ? '全画面をやめる' : '全画面にする'}</button>` : '<p class="note center">iPhoneは「ホーム画面に追加」すると全画面で遊べます</p>'}
        <button class="btn" data-act="title">タイトルへ（自動セーブ済み）</button>
        <button class="btn danger" data-act="abandon">このゲームをやめる</button>
      </div>
      <p class="note">シード：${s.seed}</p>`);
  }
  if (human && surrenderOpen && surrenderTargets(s).length) {
    return modal(`
      <h3>ローザミスティカを差し出す</h3>
      <p class="center">選んだ主のお供になります。その主が勝てば、お供としてポイントがもらえます</p>
      <div class="menu">
        ${surrenderTargets(s).map((d) => `<button class="btn" data-act="surrender" data-to="${d}">${dollChip(d, 'chip sm')}${name(d)}のお供になる</button>`).join('')}
        <button class="btn ghost" data-act="skill-cancel">やめる</button>
      </div>`);
  }
  if (human && choiceSkill && optsOf(choiceSkill).length) {
    const sk = SKILLS[choiceSkill];
    return modal(`
      <h3>${sk.name}</h3>
      <p class="center">次の手番を休ませる相手を選んでください</p>
      <div class="menu">
        ${optsOf(choiceSkill).map((o, i) => `<button class="btn" data-act="skill-opt" data-i="${i}">${dollChip(o.faction!, 'chip sm')}${name(o.faction!)}</button>`).join('')}
        <button class="btn ghost" data-act="skill-cancel">やめる</button>
      </div>`);
  }
  if (human && s.phase === 'awaitDecision') {
    const d = s.pending[0];
    return modal(`
      <h3>ローザミスティカ</h3>
      <div class="decide-head">${dollChip(d.victim, 'portrait')}<p><b>${name(d.victim)}</b>を鞄に持ち帰った。<br>どうする？</p></div>
      ${d.stolen ? `<p class="warn-box">横取りしたローザミスティカです。取り込むと<b>拒絶反応</b>（毎手番 1/6 で動けない）がつきます。</p>` : ''}
      <div class="menu">
        <button class="btn primary" data-act="decide" data-choice="absorb">取り込む<small>相手は盤から消え、このラウンド0P。${stealText(s, d.victim)}</small></button>
        <button class="btn" data-act="decide" data-choice="follower">お供にする<small>味方コマが増える（お供は自分で動き、相手も捕まえる）。勝てば相手にもポイント</small></button>
      </div>`);
  }
  if (s.phase === 'roundOver' && !busy) return roundModal(s);
  if (s.phase === 'gameOver') return finalModal(s);
  return '';
}

/** 取り込んだときに奪える固有能力の説明 */
function stealText(s: GameState, victim: DollId): string {
  const sk = skillOf(victim);
  if (!sk) return '';
  const uses = Math.max(1, sk.uses - (s.factions[victim].skillUsed ?? 0));
  return `固有能力「${sk.name}」を奪う（${uses}回）`;
}

function modal(inner: string) {
  return `<div class="modal-back"><div class="modal" role="dialog">${inner}</div></div>`;
}

function roundModal(s: GameState) {
  const r = s.results[s.results.length - 1];
  const rows = [...s.order]
    .sort((a, b) => r.points[b] - r.points[a] || s.totals[b].points - s.totals[a].points)
    .map((d) => {
      const f = s.factions[d];
      const role =
        d === r.winner ? '勝利' : f.status === 'follower' ? `お供（${name(f.master!)}）` : f.status === 'absorbed' ? '取り込まれた' : f.status === 'stopped' ? '停止' : r.winner ? '敗北' : '生き残り';
      return `<tr class="${f.human ? 'me' : ''}"><td>${dollChip(d, 'chip sm')}${name(d)}</td><td>${role}</td><td class="num">+${r.points[d]}</td><td class="num">${s.totals[d].points}</td></tr>`;
    })
    .join('');
  const last = s.round >= RULES.rounds;
  return modal(`
    <h3>第${s.round}ラウンド結果</h3>
    <p class="big">${r.winner ? `${dollChip(r.winner, 'chip')} ${name(r.winner)}の勝利` : '引き分け'}</p>
    <table class="result"><thead><tr><th>ドール</th><th>結果</th><th>得点</th><th>合計</th></tr></thead><tbody>${rows}</tbody></table>
    <button class="btn primary wide" data-act="next">${last ? '最終結果へ' : `第${s.round + 1}ラウンドへ`}</button>`);
}

function finalModal(s: GameState) {
  const rank = ranking(s);
  const alice = rank[0];
  const rows = rank
    .map(
      (d, i) =>
        `<tr class="${s.factions[d].human ? 'me' : ''}"><td>${i + 1}</td><td>${dollChip(d, 'chip sm')}${name(d)}</td><td class="num">${s.totals[d].points}</td><td class="num">${s.totals[d].roundWins}</td><td class="num">${s.totals[d].absorbedTotal}</td></tr>`,
    )
    .join('');
  const youWin = alice === s.human;
  return modal(`
    <div class="alice">${dollChip(alice, 'portrait big')}<p class="alice-title">アリス</p><p class="alice-name">${name(alice)}</p>
    <p>${youWin ? 'あなたがアリスになりました。' : `${name(alice)}がアリスに至った。`}</p></div>
    <table class="result"><thead><tr><th>#</th><th>ドール</th><th>合計</th><th>勝</th><th>取込</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="menu">
      <button class="btn primary" data-act="again">同じドールでもう一度</button>
      <button class="btn" data-act="finish">タイトルへ</button>
    </div>`);
}

/* ---------------- 進行（演出つき） ---------------- */

async function rollAnimation(value: number, kind: string, ms: number) {
  const die = q('.die');
  const end = performance.now() + ms;
  let last = 0;
  while (performance.now() < end) {
    let v = 1 + Math.floor(Math.random() * 6);
    if (v === last) v = (v % 6) + 1;
    last = v;
    die.innerHTML = dieFace(v, 'move', true);
    await sleep(70);
  }
  die.innerHTML = dieFace(value, kind);
}

function commit(next: GameState) {
  state = next;
  selected = null;
  saveGame(next);
  render();
}

const TOAST_KINDS = new Set(['capture', 'deliver', 'ability', 'warn', 'round']);

/** 新しいできごとを効果音と字幕で知らせる。待つべき時間(ms)を返す */
function announce(before: GameState, after: GameState): number {
  const since = before.logSeq ?? 0;
  const fresh: LogEntry[] = after.log.filter((l) => (l.seq ?? 0) > since);
  const k = speed().factor;
  let delay = 0;
  // 固有能力・大きなできごとは、起きた順に演出を見せる
  const shows = fresh.filter((l) => l.cutin || l.event);
  if (shows.length) {
    let at = 0;
    for (const l of shows) {
      const start = at;
      if (l.cutin) {
        const sk = SKILLS[l.cutin.skill];
        const ms = Math.max(1100, 1700 * k);
        window.setTimeout(() => {
          showCutin(l.cutin!.doll, sk, ms);
          playSkill(sk.effect);
        }, start);
        at += ms;
      } else if (l.event) {
        const ms = Math.max(1000, 1500 * k);
        const sfx = l.sfx;
        window.setTimeout(() => {
          showEventCutin(l.event!, l.text, ms);
          if (sfx && sfx !== 'move') play(sfx);
        }, start);
        at += ms;
      }
    }
    // 演出のないできごとの効果音
    for (const l of fresh) if (!l.cutin && !l.event && l.sfx && l.sfx !== 'move') play(l.sfx);
    return at;
  }
  for (const l of fresh) {
    if (l.sfx && l.sfx !== 'move') {
      const sfx = l.sfx;
      window.setTimeout(() => play(sfx), delay);
      delay += 260;
    }
  }
  const shown = fresh.filter((l) => TOAST_KINDS.has(l.kind));
  if (shown.length && view) {
    const top = shown.slice(-2);
    view.toast(top.map((l) => l.text).join('\n'), top[top.length - 1].kind, Math.max(1300, 1900 * k));
    return Math.max(700, 1300 * k);
  }
  return 0;
}

async function perform(action: Action) {
  if (!state || busy) return;
  busy = true;
  const before = state;
  const k = speed().factor;
  const cpu = !before.factions[actorOf(before)].human;
  let wait = 0;
  try {
    if (action.type === 'roll') {
      const next = step(before, action);
      render();
      play('dice');
      await rollAnimation(next.lastRoll?.value ?? 0, next.lastRoll?.kind ?? 'move', Math.max(300, 550 * k));
      busy = false;
      commit(next);
      wait = cpu ? 500 * k : 0;
    } else if (action.type === 'move') {
      const mv = before.moves.find((m) => m.pieceId === action.pieceId && m.dest === action.dest)!;
      trail = mv.path;
      if (cpu) {
        // CPUはどのコマをどこへ動かすかを一拍見せてから動かす
        selected = mv.pieceId;
        render();
        await sleep(450 * k);
      }
      selected = null;
      render();
      await view?.animatePath(mv.pieceId, mv.path, Math.max(90, 190 * k), () => play('step'));
      busy = false;
      commit(step(before, action));
    } else {
      if (action.type === 'nextRound') trail = null;
      busy = false;
      skillPick = null;
      commit(step(before, action));
    }
  } catch (e) {
    console.error(e);
    busy = false;
    render();
    return;
  }
  wait += announce(before, state!);
  afterEffects(before, state!);
  schedule(wait);
}

function afterEffects(before: GameState, after: GameState) {
  if (after.phase === 'roundOver' && before.phase !== 'roundOver') {
    const r = after.results[after.results.length - 1];
    window.setTimeout(() => play(r.points[after.human] > 0 ? 'win' : 'lose'), 500);
  } else if (isHumanTurn(after) && after.phase === 'awaitRoll' && !(isHumanTurn(before) && before.phase === 'awaitRoll')) {
    play('turn');
  }
}

function schedule(extra = 0) {
  clearTimeout(timer);
  const s = state;
  if (!s || screen !== 'game' || menuOpen || busy) return;
  if (s.phase === 'roundOver' || s.phase === 'gameOver') return;
  if (s.factions[actorOf(s)].human) return;
  const k = speed().factor;
  const base = s.phase === 'awaitRoll' ? 450 : s.phase === 'awaitDecision' ? 700 : 250;
  timer = window.setTimeout(() => state && void perform(cpuAct(state)), base * k + extra);
}

function startNew(human: DollId) {
  state = newGame({ human, settings: { cpuNoise: prefs.cpuNoise, lastRoundDouble: prefs.lastRoundDouble } });
  saveGame(state);
  enterGame();
}

function onClick(ev: MouseEvent) {
  unlockAudio();
  const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!btn || (btn as HTMLButtonElement).disabled) return;
  switch (btn.dataset.act) {
    case 'continue':
      enterGame();
      break;
    case 'new':
      if (state && state.phase !== 'gameOver' && !confirm('いまのセーブデータは消えます。はじめからにしますか？')) return;
      showSelect();
      break;
    case 'rules':
      showRules();
      break;
    case 'title':
      menuOpen = false;
      showTitle();
      break;
    case 'pick':
      pickDoll = btn.dataset.doll as DollId;
      play('select');
      showSelect();
      break;
    case 'level':
      prefs.cpuNoise = Number(btn.dataset.noise);
      savePrefs(prefs);
      showSelect();
      break;
    case 'double':
      prefs.lastRoundDouble = (btn as HTMLInputElement).checked;
      savePrefs(prefs);
      break;
    case 'start':
      if (!pickDoll) return;
      prefs.lastDoll = pickDoll;
      savePrefs(prefs);
      startNew(pickDoll);
      break;
    case 'roll':
      void perform({ type: 'roll' });
      break;
    case 'skill':
      useSkill(btn.dataset.skill as SkillId);
      break;
    case 'surrender-open':
      surrenderOpen = true;
      render();
      break;
    case 'surrender':
      surrenderOpen = false;
      void perform({ type: 'surrender', to: btn.dataset.to as DollId });
      break;
    case 'drawer':
      root.querySelector('.game-screen')?.classList.toggle('drawer-open');
      break;
    case 'fullscreen':
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      else void document.documentElement.requestFullscreen().catch(() => {});
      menuOpen = false;
      render();
      schedule();
      break;
    case 'skip-spirit':
      void perform({ type: 'skipSpirit' });
      break;
    case 'skill-opt': {
      const o = choiceSkill ? optsOf(choiceSkill)[Number(btn.dataset.i)] : undefined;
      choiceSkill = null;
      if (o) void perform({ type: 'skill', option: o });
      break;
    }
    case 'skill-cancel':
      skillPick = null;
      choiceSkill = null;
      surrenderOpen = false;
      render();
      break;
    case 'unselect':
      selected = null;
      render();
      break;
    case 'decide':
      void perform({ type: 'decide', choice: btn.dataset.choice as 'absorb' | 'follower' });
      break;
    case 'next':
      void perform({ type: 'nextRound' });
      break;
    case 'menu':
      menuOpen = true;
      clearTimeout(timer);
      render();
      break;
    case 'close-menu':
      menuOpen = false;
      render();
      schedule();
      break;
    case 'speed': {
      const i = SPEEDS.findIndex((s) => s.id === prefs.speed);
      prefs.speed = SPEEDS[(i + 1) % SPEEDS.length].id;
      savePrefs(prefs);
      render();
      if (!menuOpen) schedule();
      break;
    }
    case 'sound':
      prefs.sound = !prefs.sound;
      setSoundEnabled(prefs.sound);
  setVolume(prefs.volume);
      savePrefs(prefs);
      play('select');
      render();
      break;
    case 'abandon':
      if (!confirm('このゲームを破棄します。よろしいですか？')) return;
      clearGame();
      state = null;
      menuOpen = false;
      showTitle();
      break;
    case 'again':
      if (state) startNew(state.human);
      break;
    case 'finish':
      clearGame();
      state = null;
      showTitle();
      break;
  }
}
