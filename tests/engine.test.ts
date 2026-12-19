import { describe, expect, it } from 'vitest';
import { generateBoard, getBoard } from '../src/engine/board';
import { FIELDS, type FieldId } from '../src/data/fields';
import { chooseDecision, cpuAct } from '../src/engine/cpu';
import { applyMove, applySkill, availableSkills, newGame, ranking, skillOptions, step, surrenderTargets } from '../src/engine/game';
import { bagOf, destinations, legalMoves, spiritId } from '../src/engine/moves';
import { spiritOf } from '../src/data/dolls';
import type { DollId, GameState } from '../src/engine/types';

const ORDER: DollId[] = ['shinku', 'suigintou', 'souseiseki', 'suiseiseki'];

function fixedGame(): GameState {
  const s = newGame({ human: 'shinku', opponents: ['suigintou', 'souseiseki', 'suiseiseki'], seed: 1 });
  s.order = [...ORDER];
  s.fields = ['classic', 'classic', 'classic', 'classic', 'classic'];
  // 席順を固定したので鞄の位置を合わせ直す
  const board = getBoard(4);
  for (const d of ORDER) {
    s.pieces[d].node = bagOf(board, s, d);
    s.pieces[spiritId(d)].node = bagOf(board, s, d);
  }
  s.current = 0;
  return s;
}

function playAll(s: GameState, limit = 100000): GameState {
  let n = 0;
  while (s.phase !== 'gameOver') {
    s = step(s, cpuAct(s));
    if (++n > limit) throw new Error('終わらない');
  }
  return s;
}

describe('盤面生成', () => {
  it('人数から外周・道・鞄を作る', () => {
    for (const n of [4, 7, 8]) {
      const b = generateBoard(n);
      expect(b.ringSize).toBe(n * 8);
      expect(b.bag).toHaveLength(n);
      expect(b.nodes.filter((x) => x.kind === 'road')).toHaveLength(n * 3);
      for (const bag of b.bag) expect(b.nodes[bag].neighbors).toHaveLength(1);
      expect(b.dist[b.bag[0]][b.center]).toBeLessThan(Infinity);
    }
  });
});

describe('フィールド', () => {
  it('どのフィールドも全マスがつながっていて、鞄は外周の外に1マス', () => {
    for (const id of Object.keys(FIELDS) as FieldId[]) {
      for (const n of [4, 7]) {
        const b = getBoard(n, id);
        for (const d of b.dist[0]) expect(d).toBeLessThan(Infinity);
        for (const bag of b.bag) expect(b.nodes[bag].neighbors).toHaveLength(1);
      }
    }
  });

  it('ラウンド1〜4は参加ドールのフィールド、ラウンド5は最終舞台', () => {
    const s = newGame({ human: 'shinku', seed: 9 });
    expect(s.fields).toHaveLength(5);
    expect(s.fields![4]).toBe('final');
    expect([...s.fields!.slice(0, 4)].sort()).toEqual([...s.order].sort());
  });
});

describe('移動', () => {
  it('ちょうどの歩数で止まり、他人の鞄には入らない', () => {
    const s = fixedGame();
    const board = getBoard(4);
    const doll = s.pieces.shinku;
    const dests = destinations(board, s, doll, 1);
    expect([...dests.keys()]).toEqual([board.entrance[0]]);
    for (const roll of [1, 2, 3, 4, 5, 6]) {
      for (const d of destinations(board, s, doll, roll).keys()) {
        expect(board.nodes[d].kind === 'bag' && d !== bagOf(board, s, 'shinku')).toBe(false);
      }
    }
  });

  it('ドールを運んでいるときは、出目ぴったりでないと鞄に入れない', () => {
    const s = fixedGame();
    const board = getBoard(4);
    const bag = bagOf(board, s, 'shinku');
    s.pieces.shinku.node = board.entrance[0] + 2;
    s.pieces.suigintou.node = 20;
    s.pieces.shinku.cargo = ['suigintou'];
    s.pieces.suigintou.node = null;
    s.pieces.suigintou.carriedBy = 'shinku';
    expect(destinations(board, s, s.pieces.shinku, 5).has(bag)).toBe(false);
    expect(destinations(board, s, s.pieces.shinku, 3).has(bag)).toBe(true);
  });

  it('自分の鞄には出目が余っていても入れる', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = board.entrance[0] + 1;
    const dests = destinations(board, s, s.pieces.shinku, 5);
    expect(dests.has(bagOf(board, s, 'shinku'))).toBe(true);
  });

});

describe('捕獲と持ち帰り', () => {
  it('捕らえただけでは得点にならず、鞄に持ち帰ると選択になる', () => {
    let s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 3;
    s.pieces.suigintou.node = 5;
    applyMove(board, s, { pieceId: 'shinku', dest: 5, path: [] });
    expect(s.pieces.suigintou.carriedBy).toBe('shinku');
    expect(s.pieces.shinku.cargo).toEqual(['suigintou']);
    expect(s.pending).toHaveLength(0);

    applyMove(board, s, { pieceId: 'shinku', dest: bagOf(board, s, 'shinku'), path: [] });
    expect(s.pending).toEqual([{ capturer: 'shinku', team: 'shinku', victim: 'suigintou', stolen: false }]);
    s.phase = 'awaitDecision';
    s = step(s, { type: 'decide', choice: 'follower' });
    expect(s.factions.suigintou.status).toBe('follower');
    expect(s.pieces.suigintou.faction).toBe('shinku');
    expect(s.pieces[spiritId('suigintou')].removed).toBe(true);
    expect(s.factions.shinku.followers).toEqual(['suigintou']);
  });

  it('横取りしたローザミスティカを取り込むと拒絶反応がつく', () => {
    let s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 5;
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    s.pieces.souseiseki.node = 8;
    applyMove(board, s, { pieceId: 'souseiseki', dest: 5, path: [] });
    expect(s.pieces.souseiseki.cargo).toEqual(['suigintou', 'shinku']);
    applyMove(board, s, { pieceId: 'souseiseki', dest: bagOf(board, s, 'souseiseki'), path: [] });
    expect(s.pending.map((p) => [p.victim, p.stolen])).toEqual([
      ['suigintou', false],
      ['shinku', true],
    ]);
    s.phase = 'awaitDecision';
    s.current = 2;
    s = step(s, { type: 'decide', choice: 'absorb' });
    s = step(s, { type: 'decide', choice: 'absorb' });
    expect(s.factions.souseiseki.rejection).toBe(1);
    expect(s.factions.souseiseki.absorbed).toEqual(['suigintou', 'shinku']);
  });

  it('守護の人工精霊と同じマスのドールは捕らえられない', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 5;
    s.pieces[spiritId('shinku')].node = 5; // ホーリエ（守護）
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    expect(s.pieces.shinku.carriedBy).toBeNull();
    expect(s.pieces[spiritId('shinku')].node).toBe(bagOf(board, s, 'shinku'));
  });

  it('救出の人工精霊が運び手に止まると味方ドールを解放する', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.suiseiseki.node = 5;
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    expect(s.pieces.suiseiseki.carriedBy).toBe('suigintou');
    s.pieces[spiritId('suiseiseki')].node = 2; // スィドリーム（救出）
    applyMove(board, s, { pieceId: spiritId('suiseiseki'), dest: 5, path: [] });
    expect(s.pieces.suiseiseki.carriedBy).toBeNull();
    expect(s.pieces.suiseiseki.node).toBe(bagOf(board, s, 'suiseiseki'));
    expect(s.pieces.suigintou.cargo).toEqual([]);
  });

  it('主が倒されるとお供も止まる', () => {
    let s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 3;
    s.pieces.suigintou.node = 5;
    applyMove(board, s, { pieceId: 'shinku', dest: 5, path: [] });
    applyMove(board, s, { pieceId: 'shinku', dest: bagOf(board, s, 'shinku'), path: [] });
    s.phase = 'awaitDecision';
    s = step(s, { type: 'decide', choice: 'follower' });
    s.pieces.shinku.node = 10;
    s.pieces.souseiseki.node = 8;
    applyMove(board, s, { pieceId: 'souseiseki', dest: 10, path: [] });
    applyMove(board, s, { pieceId: 'souseiseki', dest: bagOf(board, s, 'souseiseki'), path: [] });
    s.phase = 'awaitDecision';
    s.current = 2;
    s = step(s, { type: 'decide', choice: 'absorb' });
    expect(s.factions.suigintou.status).toBe('stopped');
    expect(s.pieces.suigintou.removed).toBe(true);
  });
});

describe('人工精霊（強化版）', () => {

  it('導き：人工精霊が近いとドールは出目±1を選べる', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 10;
    s.pieces[spiritId('shinku')].node = 11;
    const dests = legalMoves(board, s, 'shinku', 3).filter((m) => m.pieceId === 'shinku').map((m) => m.dest);
    expect(dests).toEqual(expect.arrayContaining([12, 13, 14]));
    s.pieces[spiritId('shinku')].node = 20;
    const far = legalMoves(board, s, 'shinku', 3).filter((m) => m.pieceId === 'shinku').map((m) => m.dest);
    expect(far).not.toContain(12);
  });

  it('守護は隣のマスからでも守り、身代わりに鞄へ戻る', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 5;
    s.pieces[spiritId('shinku')].node = 6;
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    expect(s.pieces.shinku.carriedBy).toBeNull();
    expect(s.pieces[spiritId('shinku')].node).toBe(bagOf(board, s, 'shinku'));
    // 次はもう守れない
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    expect(s.pieces.shinku.carriedBy).toBe('suigintou');
  });

  it('救出は効果範囲内なら成功し、回数制限を超えると使えない', () => {
    let s = fixedGame();
    const board = getBoard(4);
    const sp = spiritOf('suiseiseki')!;
    const capture = () => {
      s.pieces.suiseiseki.node = 5;
      s.pieces.suigintou.node = 3;
      applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
      s.pieces[spiritId('suiseiseki')].node = 2;
      applyMove(board, s, { pieceId: spiritId('suiseiseki'), dest: 5 + sp.range, path: [] });
    };
    capture();
    expect(s.pieces.suiseiseki.carriedBy).toBeNull();
    for (let i = 1; i < (sp.uses ?? 1); i++) capture();
    if (sp.uses !== undefined) {
      capture();
      expect(s.pieces.suiseiseki.carriedBy).toBe('suigintou');
    }
  });

  it('救出が得意でない人工精霊も、同じマスなら1回だけ救出できる', () => {
    const s = fixedGame();
    const board = getBoard(4);
    const capture = () => {
      s.pieces[spiritId('shinku')].node = 20; // ホーリエの守護が届かない所
      s.pieces.shinku.node = 5;
      s.pieces.suigintou.node = 3;
      applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
      s.pieces[spiritId('shinku')].node = 2;
      applyMove(board, s, { pieceId: spiritId('shinku'), dest: 5, path: [] });
    };
    capture();
    expect(s.pieces.shinku.carriedBy).toBeNull();
    capture();
    expect(s.pieces.shinku.carriedBy).toBe('suigintou');
  });

  it('足止めされるとその手番はドール本体を動かせない', () => {
    let s = fixedGame();
    s.factions.shinku.slowed = true;
    s = step(s, { type: 'roll' });
    expect(s.factions.shinku.slowed).toBe(false);
    expect(s.moves.some((m) => m.pieceId === 'shinku')).toBe(false);
  });
});

describe('メイメイの狩り', () => {
  it('メイメイが近くにいれば、水銀燈は隣のマスの相手も捕らえられる', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 12;
    s.pieces[spiritId('suigintou')].node = 14;
    s.pieces.suigintou.node = 8;
    applyMove(board, s, { pieceId: 'suigintou', dest: 13, path: [] });
    expect(s.pieces.shinku.carriedBy).toBe('suigintou');
  });

  it('メイメイが近くにいる水銀燈に止まると返り討ちにあう', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.suigintou.node = 12;
    s.pieces[spiritId('suigintou')].node = 14;
    s.pieces.shinku.node = 9;
    applyMove(board, s, { pieceId: 'shinku', dest: 12, path: [] });
    expect(s.pieces.shinku.carriedBy).toBe('suigintou');
    expect(s.pieces.suigintou.carriedBy).toBeNull();
  });

  it('メイメイが遠いと隣のマスの相手は捕らえられない', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 12;
    s.pieces[spiritId('suigintou')].node = 25;
    s.pieces.suigintou.node = 8;
    applyMove(board, s, { pieceId: 'suigintou', dest: 13, path: [] });
    expect(s.pieces.shinku.carriedBy).toBeNull();
  });
});

describe('ドールの固有能力', () => {
  it('黒い羽根：出た目の代わりに1〜6マスの好きな距離へ動ける', () => {
    const s0 = fixedGame();
    s0.order = ['suigintou', 'shinku', 'souseiseki', 'suiseiseki'];
    const board = getBoard(4);
    for (const d of s0.order) {
      s0.pieces[d].node = bagOf(board, s0, d);
      s0.pieces[spiritId(d)].node = bagOf(board, s0, d);
    }
    s0.current = 0;
    const rolled = step(s0, { type: 'roll' });
    const s = step(rolled, { type: 'skill', option: { skill: 'feather' } });
    expect(s.phase).toBe('awaitMove');
    const steps = new Set(s.moves.map((m) => m.steps));
    expect([...steps].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    // 同じ手番に2回は使えない
    expect(skillOptions(board, s)).toEqual([]);
  });

  it('薔薇の花びら：2マス以内の相手ドールを隣のマスへ動かす', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 10;
    s.pieces.suigintou.node = 12;
    s.phase = 'awaitMove';
    s.roll = 3;
    const opts = skillOptions(board, s);
    expect(opts.some((o) => o.target === 'suigintou' && o.node === 13)).toBe(true);
    applySkill(board, s, { skill: 'petals', target: 'suigintou', node: 13 });
    expect(s.pieces.suigintou.node).toBe(13);
  });

  it('庭師の鋏：運ばれているドールを切り離して鞄へ戻す', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces.suiseiseki.node = 5;
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    s.current = 2; // 蒼星石の番
    s.phase = 'awaitMove';
    s.roll = 3;
    s.pieces.souseiseki.node = 6;
    expect(skillOptions(board, s).some((o) => o.target === 'suigintou')).toBe(true);
    applySkill(board, s, { skill: 'scissors', target: 'suigintou' });
    expect(s.pieces.suiseiseki.carriedBy).toBeNull();
    expect(s.pieces.suiseiseki.node).toBe(bagOf(board, s, 'suiseiseki'));
  });

  it('バイオリン：選んだ相手は次の手番を休む', () => {
    const s0 = newGame({ human: 'kanaria', opponents: ['shinku', 'souseiseki', 'suiseiseki'], seed: 3 });
    s0.current = s0.order.indexOf('kanaria');
    const victim = s0.order[(s0.current + 1) % 4];
    let s = step(s0, { type: 'roll' });
    s = step(s, { type: 'skill', option: { skill: 'violin', faction: victim } });
    expect(s.factions[victim].skipNext).toBe(true);
    if (s.phase === 'awaitMove') s = step(s, { type: 'move', pieceId: s.moves[0].pieceId, dest: s.moves[0].dest });
    if (s.phase === 'awaitSpirit') s = step(s, { type: 'skipSpirit' });
    // 次の相手を飛ばして、その次の番になる
    expect(s.order[s.current]).toBe(s.order[(s.order.indexOf('kanaria') + 2) % 4]);
    expect(s.factions[victim].skipNext).toBe(false);
  });

  it('おもちゃの行進：3マス以内の相手を1マス引き寄せ、隣なら次の手番動けなくする', () => {
    const s = newGame({ human: 'hinaichigo', opponents: ['shinku', 'souseiseki', 'suiseiseki'], seed: 5 });
    s.fields = ['classic', 'classic', 'classic', 'classic', 'classic'];
    const board = getBoard(4);
    s.current = s.order.indexOf('hinaichigo');
    s.phase = 'awaitMove';
    s.roll = 3;
    s.pieces.hinaichigo.node = 10;
    s.pieces.shinku.node = 13;
    expect(skillOptions(board, s).some((o) => o.skill === 'march' && o.target === 'shinku')).toBe(true);
    applySkill(board, s, { skill: 'march', target: 'shinku' });
    expect(s.pieces.shinku.node).toBe(12);
    expect(s.factions.hinaichigo.skillUsed2).toBe(1);
    s.skillUsedThisTurn = false;
    s.pieces.shinku.node = 11;
    applySkill(board, s, { skill: 'march', target: 'shinku' });
    expect(s.pieces.shinku.node).toBe(11);
    expect(s.factions.shinku.slowed).toBe(true);
  });

  it('苺わだち：作った本人は、お供になっていても引っかからない', () => {
    const s = newGame({ human: 'hinaichigo', opponents: ['shinku', 'souseiseki', 'suiseiseki'], seed: 5 });
    const board = getBoard(4);
    s.traps = [{ node: 10, by: 'hinaichigo' }];
    // 雛苺が真紅のお供になっている
    s.factions.hinaichigo.status = 'follower';
    s.factions.hinaichigo.master = 'shinku';
    s.pieces.hinaichigo.faction = 'shinku';
    s.pieces.hinaichigo.node = 8;
    applyMove(board, s, { pieceId: 'hinaichigo', dest: 10, path: [] });
    expect(s.factions.hinaichigo.slowed).toBe(false);
    expect(s.traps).toHaveLength(1);
  });

  it('苺わだち：わだちに止まった相手は次の手番ドールを動かせない', () => {
    const s = fixedGame();
    const board = getBoard(4);
    s.traps = [{ node: 10, by: 'hinaichigo' }];
    s.pieces.shinku.node = 8;
    applyMove(board, s, { pieceId: 'shinku', dest: 10, path: [] });
    expect(s.factions.shinku.slowed).toBe(true);
    expect(s.traps).toEqual([]);
  });
});

describe('人工精霊のおまけ移動', () => {
  it('ドールを動かしたあと、人工精霊が1〜2マス動ける（動かさなくてもよい）', () => {
    let s = fixedGame();
    s = step(s, { type: 'roll' });
    const dollMove = s.moves.find((m) => m.pieceId === 'shinku')!;
    s = step(s, { type: 'move', pieceId: 'shinku', dest: dollMove.dest });
    expect(s.phase).toBe('awaitSpirit');
    expect(s.moves.every((m) => m.pieceId === spiritId('shinku'))).toBe(true);
    expect([1, 2]).toContain(s.lastRoll!.value);
    s = step(s, { type: 'move', pieceId: s.moves[0].pieceId, dest: s.moves[0].dest });
    expect(s.order[s.current]).not.toBe('shinku');
  });

  it('動けるならドールを必ず動かす。ドールが捕まっていると人工精霊が出目で動き、おまけ移動はない', () => {
    let s = fixedGame();
    s = step(s, { type: 'roll' });
    expect(s.moves.every((m) => m.pieceId === 'shinku')).toBe(true);

    let c = fixedGame();
    const board = getBoard(4);
    c.pieces[spiritId('shinku')].node = 20;
    c.pieces.shinku.node = 5;
    c.pieces.suigintou.node = 3;
    applyMove(board, c, { pieceId: 'suigintou', dest: 5, path: [] });
    c = step(c, { type: 'roll' });
    expect(c.moves.every((m) => m.pieceId === spiritId('shinku'))).toBe(true);
    c = step(c, { type: 'move', pieceId: c.moves[0].pieceId, dest: c.moves[0].dest });
    expect(c.phase).not.toBe('awaitSpirit');
  });
});

describe('お供', () => {
  function withFollower() {
    let s = fixedGame();
    const board = getBoard(4);
    // 真紅が水銀燈を捕らえて持ち帰り、お供にする
    s.pieces.shinku.node = 3;
    s.pieces.suigintou.node = 5;
    applyMove(board, s, { pieceId: 'shinku', dest: 5, path: [] });
    applyMove(board, s, { pieceId: 'shinku', dest: bagOf(board, s, 'shinku'), path: [] });
    s.phase = 'awaitDecision';
    s = step(s, { type: 'decide', choice: 'follower' });
    return s;
  }

  it('お供は自分の手番に自分のドールを動かす（主は動かせない）', () => {
    const s = withFollower();
    const board = getBoard(4);
    expect(legalMoves(board, s, 'suigintou', 3).every((m) => m.pieceId === 'suigintou')).toBe(true);
    expect(legalMoves(board, s, 'shinku', 3).some((m) => m.pieceId === 'suigintou')).toBe(false);
  });

  it('お供は相手ドールを捕らえ、持ち帰ると主のチームのお供が増える', () => {
    let s = withFollower();
    const board = getBoard(4);
    s.pieces.suigintou.node = 10;
    s.pieces.souseiseki.node = 12;
    applyMove(board, s, { pieceId: 'suigintou', dest: 12, path: [] });
    expect(s.pieces.souseiseki.carriedBy).toBe('suigintou');
    applyMove(board, s, { pieceId: 'suigintou', dest: bagOf(board, s, 'shinku'), path: [] });
    expect(s.pending[0]).toMatchObject({ capturer: 'suigintou', team: 'shinku', victim: 'souseiseki' });
    s.phase = 'awaitDecision';
    s = step(s, { type: 'decide', choice: 'follower' });
    expect(s.factions.souseiseki.master).toBe('shinku');
    expect(s.factions.shinku.followers).toEqual(['suigintou', 'souseiseki']);
  });

  it('お供は主を捕らえない', () => {
    const s = withFollower();
    const board = getBoard(4);
    s.pieces.suigintou.node = 10;
    s.pieces.shinku.node = 12;
    applyMove(board, s, { pieceId: 'suigintou', dest: 12, path: [] });
    expect(s.pieces.shinku.carriedBy).toBeNull();
  });
});

describe('取り込み', () => {
  it('取り込むと相手の固有能力を奪う', () => {
    let s = fixedGame();
    const board = getBoard(4);
    s.pieces.shinku.node = 3;
    s.pieces.suigintou.node = 5;
    applyMove(board, s, { pieceId: 'shinku', dest: 5, path: [] });
    applyMove(board, s, { pieceId: 'shinku', dest: bagOf(board, s, 'shinku'), path: [] });
    s.phase = 'awaitDecision';
    s = step(s, { type: 'decide', choice: 'absorb' });
    expect(availableSkills(s, 'shinku').map((a) => a.skill)).toEqual(['petals', 'feather']);
  });

  it('とどめの持ち帰りは選ばずに自動で取り込む', () => {
    let s = fixedGame();
    const board = getBoard(4);
    // 蒼星石と翠星石はもう取り込まれている
    for (const d of ['souseiseki', 'suiseiseki'] as DollId[]) {
      s.factions[d].status = 'absorbed';
      s.pieces[d].removed = true;
      s.pieces[spiritId(d)].removed = true;
    }
    s.pieces.suigintou.node = 5;
    s.pieces.shinku.node = board.entrance[0] + 1;
    s.pieces.shinku.cargo = ['suigintou'];
    s.pieces.suigintou.node = null;
    s.pieces.suigintou.carriedBy = 'shinku';
    s.phase = 'awaitMove';
    s.moves = [{ pieceId: 'shinku', dest: bagOf(board, s, 'shinku'), path: [], steps: 2 }];
    s = step(s, { type: 'move', pieceId: 'shinku', dest: bagOf(board, s, 'shinku') });
    expect(s.factions.suigintou.status).toBe('absorbed');
    expect(s.phase).toBe('roundOver');
  });
});

describe('捕まったあと', () => {
  function caughtShinku() {
    const s = fixedGame();
    const board = getBoard(4);
    s.pieces[spiritId('shinku')].node = 20;
    s.pieces.shinku.node = 5;
    s.pieces.suigintou.node = 3;
    applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
    s.factions.shinku.abilityUsed = 1; // 救出を使い切った
    return s;
  }

  it('まとわりつく：救出を使い切っていても、運び手は次の手番動けなくなる', () => {
    const s = caughtShinku();
    const board = getBoard(4);
    s.pieces[spiritId('shinku')].node = 3;
    applyMove(board, s, { pieceId: spiritId('shinku'), dest: 5, path: [] });
    expect(s.pieces.shinku.carriedBy).toBe('suigintou');
    expect(s.factions.suigintou.slowed).toBe(true);
  });

  it('差し出す：捕まっているドールが、選んだ主のお供になる', () => {
    let s = caughtShinku();
    s.current = 0; // 真紅の番
    expect(surrenderTargets(s).sort()).toEqual(['souseiseki', 'suigintou', 'suiseiseki']);
    s = step(s, { type: 'surrender', to: 'souseiseki' });
    expect(s.factions.shinku.status).toBe('follower');
    expect(s.factions.shinku.master).toBe('souseiseki');
    expect(s.pieces.suigintou.cargo).toEqual([]);
  });

  it('1対1で救出の手段がなければ、その場で決着する', () => {
    let s = caughtShinku();
    for (const d of ['souseiseki', 'suiseiseki'] as DollId[]) {
      s.factions[d].status = 'absorbed';
      s.pieces[d].removed = true;
      s.pieces[spiritId(d)].removed = true;
    }
    s.current = 1; // 水銀燈の番：適当に動かして手番を終える
    s.phase = 'awaitRoll';
    expect(surrenderTargets({ ...s, current: 0 })).toEqual([]);
    s = step(s, { type: 'roll' });
    if (s.phase === 'awaitMove') s = step(s, { type: 'move', pieceId: s.moves[0].pieceId, dest: s.moves[0].dest });
    if (s.phase === 'awaitSpirit') s = step(s, { type: 'skipSpirit' });
    expect(s.phase).toBe('roundOver');
    expect(s.results.at(-1)!.winner).toBe('suigintou');
  });
});

describe('守護の回数', () => {
  it('身代わりは1ラウンド3回まで', () => {
    const s = fixedGame();
    const board = getBoard(4);
    for (let i = 0; i < 4; i++) {
      s.pieces.shinku.node = 5;
      s.pieces[spiritId('shinku')].node = 6;
      s.pieces.suigintou.node = 3;
      s.pieces.suigintou.cargo = [];
      s.pieces.shinku.carriedBy = null;
      applyMove(board, s, { pieceId: 'suigintou', dest: 5, path: [] });
      expect(s.pieces.shinku.carriedBy).toBe(i < 3 ? null : 'suigintou');
    }
  });
});

describe('鏡と謎の箱', () => {
  function onField(field: FieldId) {
    const s = fixedGame();
    s.fields = [field, field, field, field, 'final'];
    const board = getBoard(4, field);
    for (const d of ORDER) {
      s.pieces[d].node = bagOf(board, s, d);
      s.pieces[spiritId(d)].node = bagOf(board, s, d);
    }
    return { s, board };
  }

  it('鏡に止まると対の鏡へ抜け、抜けた先の相手を捕らえられる', () => {
    const { s, board } = onField('suigintou');
    const [a, b] = Object.entries(board.mirrors)[0].map(Number);
    s.pieces.suigintou.node = b;
    s.pieces.shinku.node = a - 1;
    applyMove(board, s, { pieceId: 'shinku', dest: a, path: [] });
    expect(s.pieces.shinku.node).toBe(b);
    expect(s.pieces.suigintou.carriedBy).toBe('shinku');
  });

  it('謎の箱はドールが止まると開いて、そのラウンドは消える', () => {
    const { s, board } = onField('suigintou');
    const box = board.boxes[0];
    s.pieces.shinku.node = box - 1;
    const before = s.logSeq ?? 0;
    applyMove(board, s, { pieceId: 'shinku', dest: box, path: [] });
    expect(s.openedBoxes).toEqual([box]);
    expect(s.log.some((l) => (l.seq ?? 0) > before && l.text.includes('謎の箱'))).toBe(true);
    // 2回目は何も起きない
    s.pieces.shinku.node = box - 1;
    const seq = s.logSeq ?? 0;
    applyMove(board, s, { pieceId: 'shinku', dest: box, path: [] });
    expect(s.log.some((l) => (l.seq ?? 0) > seq && l.text.includes('謎の箱'))).toBe(false);
  });

  it('世界樹の根：止まると能力の回数が増え、1ラウンド2回まで', () => {
    const { s, board } = onField('suigintou');
    const visit = () => {
      s.pieces.shinku.node = board.nodes[board.center].neighbors[0];
      applyMove(board, s, { pieceId: 'shinku', dest: board.center, path: [] });
    };
    visit();
    expect(s.factions.shinku.skillUsed).toBe(-1);
    expect(s.factions.shinku.guardUsed).toBe(-1);
    expect(s.factions.shinku.abilityUsed).toBe(-1);
    visit();
    visit();
    expect(s.factions.shinku.skillUsed).toBe(-2);
  });

  it('どのフィールドにも鏡が2組と、箱が人数ぶん（おもちゃ箱は2倍）ある（基本形を除く）', () => {
    for (const id of Object.keys(FIELDS) as FieldId[]) {
      if (id === 'classic') continue;
      const b = getBoard(4, id);
      expect(Object.keys(b.mirrors)).toHaveLength(4);
      expect(b.boxes).toHaveLength(id === 'hinaichigo' ? 8 : 4);
      for (const m of Object.keys(b.mirrors).map(Number)) expect(b.boxes).not.toContain(m);
    }
  });
});

describe('フィールドのギミック', () => {
  function onField(field: FieldId) {
    const s = fixedGame();
    s.fields = [field, field, field, field, 'final'];
    const board = getBoard(4, field);
    for (const d of ORDER) {
      s.pieces[d].node = bagOf(board, s, d);
      s.pieces[spiritId(d)].node = bagOf(board, s, d);
    }
    return { s, board };
  }

  it('崩れる床：ドールが2回通ると崩れ、上にいたコマは鞄へ落ちる', () => {
    const { s, board } = onField('suigintou');
    const crack = Number(Object.keys(board.specials)[0]);
    s.pieces.suigintou.node = crack;
    s.pieces.shinku.node = crack - 1;
    applyMove(board, s, { pieceId: 'shinku', dest: crack + 1, path: [crack - 1, crack, crack + 1] });
    expect(s.collapsed).toEqual([]);
    s.pieces.shinku.node = crack + 1;
    applyMove(board, s, { pieceId: 'shinku', dest: crack - 1, path: [crack + 1, crack, crack - 1] });
    expect(s.collapsed).toEqual([crack]);
    expect(s.pieces.suigintou.node).toBe(bagOf(board, s, 'suigintou'));
    // 崩れたマスは通れない
    s.pieces.shinku.node = crack - 2;
    expect(destinations(board, s, s.pieces.shinku, 3).has(crack + 1)).toBe(false);
  });

  it('薔薇の花びら：止まったドールは次の自分の手番まで捕まらない', () => {
    const { s, board } = onField('shinku');
    const petal = Number(Object.keys(board.specials)[0]);
    s.pieces.suigintou.node = petal - 1;
    applyMove(board, s, { pieceId: 'suigintou', dest: petal, path: [] });
    expect(s.factions.suigintou.petalShield).toBe(true);
    s.pieces.shinku.node = petal - 2;
    applyMove(board, s, { pieceId: 'shinku', dest: petal, path: [] });
    expect(s.pieces.suigintou.carriedBy).toBeNull();
  });

  it('時計の針：針の道は通れず、針が進むと上のコマも運ばれる', () => {
    const { s, board } = onField('souseiseki');
    const hand = board.roads[0];
    s.pieces.suigintou.node = hand[1];
    // 針の道には止まれない
    s.pieces.shinku.node = board.nodes[hand[0]].neighbors.find((n) => board.nodes[n].kind === 'ring')!;
    expect([...destinations(board, s, s.pieces.shinku, 2).keys()].some((n) => hand.includes(n))).toBe(false);
    // 3手番たつと針が次の道へ
    let st: GameState = { ...s, phase: 'awaitRoll' };
    for (let i = 0; i < 3; i++) {
      st = step(st, { type: 'roll' });
      while (st.phase === 'awaitMove' || st.phase === 'awaitSpirit') {
        st = st.phase === 'awaitSpirit' ? step(st, { type: 'skipSpirit' }) : step(st, { type: 'move', pieceId: st.moves[0].pieceId, dest: st.moves[0].dest });
      }
      if (st.phase === 'awaitDecision') break;
    }
    expect(st.clockRoad).toBe(1);
    expect(st.pieces.suigintou.node).toBe(board.roads[1][1]);
  });

  it('音符：止まったドールはもう1〜2マス進める', () => {
    const { s, board } = onField('kanaria');
    const note = Number(Object.keys(board.specials)[0]);
    s.pieces.shinku.node = note - 1;
    s.phase = 'awaitMove';
    s.roll = 1;
    s.moves = [{ pieceId: 'shinku', dest: note, path: [note - 1, note], steps: 1 }];
    const after = step(s, { type: 'move', pieceId: 'shinku', dest: note });
    expect(after.phase).toBe('awaitSpirit');
    expect(after.bonusKind).toBe('note');
    expect(after.moves.every((m) => m.pieceId === 'shinku')).toBe(true);
  });
});

describe('ラウンドと得点', () => {
  it('最後に残った陣営が勝ち、お供にも順番に得点が入る', () => {
    let s = fixedGame();
    const board = getBoard(4);
    const bag = bagOf(board, s, 'shinku');
    for (const v of ['suigintou', 'souseiseki', 'suiseiseki'] as DollId[]) {
      s.pieces.shinku.node = 3;
      s.pieces[v].node = 5;
      applyMove(board, s, { pieceId: 'shinku', dest: 5, path: [] });
      applyMove(board, s, { pieceId: 'shinku', dest: bag, path: [] });
      s.phase = 'awaitDecision';
      s = step(s, { type: 'decide', choice: v === 'suiseiseki' ? 'absorb' : 'follower' });
    }
    expect(s.phase).toBe('roundOver');
    expect(s.results[0].points).toEqual({ shinku: 10, suigintou: 5, souseiseki: 3, suiseiseki: 0 });
    expect(s.totals.shinku.absorbedTotal).toBe(1);
  });
});

describe('CPUの取り込み／お供の判断', () => {
  it('水銀燈は取り込みが多いが、約2割はお供にする', () => {
    const s = fixedGame();
    s.pending = [{ capturer: 'suigintou', victim: 'shinku', stolen: false }];
    let absorb = 0;
    for (let i = 0; i < 2000; i++) {
      s.rng = i * 7919;
      if (chooseDecision(s) === 'absorb') absorb++;
    }
    expect(absorb / 2000).toBeGreaterThan(0.72);
    expect(absorb / 2000).toBeLessThan(0.86);
  });

  it('双子相手でも必ずお供にするわけではない', () => {
    const s = fixedGame();
    s.pending = [{ capturer: 'souseiseki', victim: 'suiseiseki', stolen: false }];
    let absorb = 0;
    for (let i = 0; i < 2000; i++) {
      s.rng = i * 7919;
      if (chooseDecision(s) === 'absorb') absorb++;
    }
    expect(absorb / 2000).toBeGreaterThan(0.14);
    expect(absorb / 2000).toBeLessThan(0.27);
  });
});

describe('CPU同士の対戦', () => {
  it('5ラウンド最後まで進み、同じシードなら同じ結果になる', () => {
    const a = playAll(newGame({ human: 'shinku', seed: 42 }));
    const b = playAll(newGame({ human: 'shinku', seed: 42 }));
    expect(a.results).toHaveLength(5);
    expect(a.results).toEqual(b.results);
    expect(ranking(a)).toEqual(ranking(b));
  }, 30000);

  it('いろいろなシードで破綻しない', () => {
    let decided = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const s = playAll(newGame({ human: 'hinaichigo', seed }));
      decided += s.results.filter((r) => r.winner).length;
      const sum = Object.values(s.totals).reduce((a, t) => a + t.points, 0);
      expect(sum).toBeGreaterThan(0);
    }
    // 引き分けばかりにならないこと（ギミックで長引くので少しゆるめ。数値は最後のバランス調整で見直す）
    expect(decided).toBeGreaterThan(30);
  }, 60000);
});
