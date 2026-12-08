const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../hexcascade/js/engine.js');

// A hand-made level on a full 5 x 5 board. `start` maps "c,r" to a stack.
function level(opts) {
  opts = opts || {};
  const cols = 5, rows = 5, id = (key) => { const [c, r] = key.split(',').map(Number); return r * cols + c; };
  const conv = (obj) => { const o = {}; for (const k in obj || {}) o[id(k)] = obj[k]; return o; };
  return {
    n: 99, seed: 1234, hard: 0, intro: null, cols, rows, shape: 'full',
    mask: Array(cols * rows).fill(1), palette: [0, 1, 2, 3, 4], seg: 1, mixP: 0, tmin: 2, tmax: 4,
    goal: opts.goal || 500, reward: 20,
    start: conv(opts.start), locks: conv(opts.locks), blocks: conv(opts.blocks),
    gems: (opts.gems || []).map(id), moss: (opts.moss || []).map(id)
  };
}
const at = (c, r) => r * 5 + c;
function game(opts) {
  const s = E.newGame(level(opts), { coins: opts && opts.coins });
  if (opts && opts.tray) s.tray = opts.tray.map((t) => t && t.slice());
  return s;
}

test('neighbours: symmetric, at most six, odd columns sit lower', () => {
  const adj = E.buildAdj(5, 7, Array(35).fill(1));
  adj.forEach((list, a) => {
    assert.ok(list.length <= 6);
    list.forEach((b) => assert.ok(adj[b].includes(a), `${a} <-> ${b}`));
  });
  // (2,2) even column: touches (1,1),(1,2),(3,1),(3,2),(2,1),(2,3)
  assert.deepEqual(adj[at(2, 2)].slice().sort((x, y) => x - y), [at(2, 1), at(1, 1), at(3, 1), at(1, 2), at(3, 2), at(2, 3)].sort((x, y) => x - y));
  // (1,2) odd column: touches (0,2),(0,3),(2,2),(2,3),(1,1),(1,3)
  assert.deepEqual(adj[at(1, 2)].slice().sort((x, y) => x - y), [at(1, 1), at(0, 2), at(2, 2), at(0, 3), at(2, 3), at(1, 3)].sort((x, y) => x - y));
});

test('stack helpers', () => {
  assert.equal(E.top([1, 2, 2]), 2);
  assert.equal(E.topRun([1, 2, 2]), 2);
  assert.equal(E.topRun([]), 0);
  assert.equal(E.runs([1, 1, 2, 1]), 3);
});

test('levels are deterministic and differ from each other', () => {
  assert.deepEqual(E.generateLevel(37), E.generateLevel(37));
  assert.notDeepEqual(E.generateLevel(37).start, E.generateLevel(38).start);
  const a = E.newGame(20, { attempt: 1 }), b = E.newGame(20, { attempt: 1 }), c = E.newGame(20, { attempt: 2 });
  assert.deepEqual(a.tray, b.tray);
  assert.notDeepEqual(a.tray, c.tray);
});

test('level 1: the hinted drop makes a stack of 10 and clears it', () => {
  const L = E.generateLevel(1);
  const s = E.newGame(1);
  const ev = E.place(s, L.hint.slot, L.hint.cell);
  const clear = ev.find((e) => e.t === 'clear');
  assert.ok(clear, 'first drop clears');
  assert.equal(clear.n, 10);
  assert.equal(s.got.tiles, 10);
});

test('same top colour pours into the one-colour stack', () => {
  const s = game({ start: { '1,1': [1, 1, 1], '3,1': [0, 1] }, tray: [[1, 1], null, [2, 2]] });
  const ev = E.place(s, 0, at(2, 1));
  assert.deepEqual(s.cells[at(1, 1)].stack, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(s.cells[at(2, 1)].stack, []);
  assert.deepEqual(s.cells[at(3, 1)].stack, [0]);
  assert.ok(ev.filter((e) => e.t === 'move').length >= 2);
});

test('a revealed colour merges again (chain)', () => {
  // dropping a 2 pulls the 2 off (1,2); its revealed 1 then joins (0,2)
  const s = game({ start: { '1,2': [1, 1, 2], '0,2': [1, 1, 1, 1] }, tray: [[2, 2, 2], null, [3]] });
  E.place(s, 0, at(2, 2));
  assert.deepEqual(s.cells[at(2, 2)].stack, [2, 2, 2, 2]);
  assert.deepEqual(s.cells[at(0, 2)].stack, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(s.cells[at(1, 2)].stack, []);
});

test('ten of one colour clear; nine do not', () => {
  const s = game({ start: { '1,1': [0, 2, 2, 2, 2, 2] }, tray: [[2, 2, 2, 2, 2], [3, 3, 3, 3], null] });
  const ev = E.place(s, 0, at(2, 1));
  const clear = ev.find((e) => e.t === 'clear');
  assert.equal(clear.n, 10);
  assert.equal(s.got.tiles, 10);
  assert.equal(s.got.byColor[2], 10);
  assert.deepEqual(s.cells[at(1, 1)].stack, [0]);

  const t = game({ start: { '1,1': [2, 2, 2, 2, 2] }, tray: [[2, 2, 2, 2], [3], null] });
  E.place(t, 0, at(2, 1));
  assert.equal(t.got.tiles, 0);
  assert.equal(t.cells[at(1, 1)].stack.length, 9);
});

test('two clears in one move count as a combo', () => {
  // the drop of 4 makes 10 x colour 2; that reveals colour 1 runs that also make 10
  const s = game({
    start: { '1,1': [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2], '1,2': [1, 1, 1, 1, 1] },
    tray: [[2, 2, 2, 2], [3], null]
  });
  E.place(s, 0, at(2, 1));
  assert.equal(s.got.tiles, 20);
  assert.equal(s.bestCombo, 2);
});

test('no stack clears while a merge can still happen', () => {
  // the drop pours four 2s into (1,1) (ten now); its revealed 1 must still join (3,1) first
  const s = game({ start: { '1,1': [2, 2, 2, 2, 2, 2], '3,1': [1, 1, 1] }, tray: [[1, 2, 2, 2, 2], [3], null] });
  const ev = E.place(s, 0, at(2, 1));
  assert.deepEqual(ev.filter((e) => e.t === 'move' || e.t === 'clear').map((e) => e.t), ['move', 'move', 'clear']);
  assert.deepEqual(s.cells[at(3, 1)].stack, [1, 1, 1, 1]);
  assert.equal(s.got.tiles, 10);
});

test('a deferred drop only merges; settle clears after later drops merged too', () => {
  const s = game({ start: { '1,1': [2, 2, 2, 2, 2, 2], '3,3': [4, 4, 4] }, tray: [[2, 2, 2, 2], [4, 4], [3]] });
  const a = E.place(s, 0, at(2, 1), true);
  assert.ok(a.some((e) => e.t === 'move'));
  assert.ok(!a.some((e) => e.t === 'clear'));
  assert.equal(s.cells[at(1, 1)].stack.length, 10, 'ten wait on the board');
  // a second drop while the first one still plays
  const b = E.place(s, 1, at(3, 2), true);
  assert.ok(b.some((e) => e.t === 'move'));
  assert.ok(!b.some((e) => e.t === 'clear'));
  assert.deepEqual(s.cells[at(3, 3)].stack, [4, 4, 4, 4, 4]);
  const c = E.settle(s);
  assert.equal(c.filter((e) => e.t === 'clear').length, 1);
  assert.equal(s.got.tiles, 10);
  assert.deepEqual(s.cells[at(1, 1)].stack, []);
  assert.equal(E.settle(s).filter((e) => e.t === 'clear').length, 0, 'nothing left to clear');
});

test('tiles pour where the clear does the most good', () => {
  // equal one-colour runs: the old rule kept them on the dropped cell (2,1),
  // but only (1,1) touches the two ice blocks
  const s = game({
    start: { '1,1': [2, 2, 2, 2, 2] },
    blocks: { '0,1': { kind: 'ice' }, '0,2': { kind: 'ice' } },
    tray: [[2, 2, 2, 2, 2], [3], null]
  });
  E.place(s, 0, at(2, 1));
  assert.equal(s.got.ice, 2);
  assert.deepEqual(s.cells[at(2, 1)].stack, []);
});

test('ready lists the stacks that wait to clear after a deferred drop', () => {
  const s = game({ start: { '1,1': [2, 2, 2, 2, 2, 2] }, tray: [[2, 2, 2, 2], [3], null] });
  assert.deepEqual(E.ready(s), []);
  E.place(s, 0, at(2, 1), true);
  assert.deepEqual(E.ready(s), [at(1, 1)]);
  E.settle(s);
  assert.deepEqual(E.ready(s), []);
});

test('step mode: a drop made while moves still play changes where the group goes', () => {
  // (2,1) is the only cell next to the ice. P alone would pour into the bigger stack A;
  // with Q dropped before the first move, the group makes 10 and gathers on P instead.
  const s = game({ start: { '1,1': [2, 2, 2, 2, 2] }, blocks: { '2,0': { kind: 'ice' } }, tray: [[2, 2, 2], [2, 2], [3]] });
  const a = E.place(s, 0, at(2, 1), 'step');
  assert.deepEqual(a.map((e) => e.t), ['place']);
  assert.deepEqual(s.cells[at(2, 1)].stack, [2, 2, 2], 'nothing moves before step()');
  E.place(s, 1, at(3, 1), 'step');
  const moves = [];
  for (let ev = E.step(s); ev.length; ev = E.step(s)) { assert.equal(ev.length, 1); moves.push(ev[0]); }
  assert.ok(moves.length === 2 && moves.every((e) => e.t === 'move' && e.to === at(2, 1)));
  assert.equal(s.cells[at(2, 1)].stack.length, 10);
  E.settle(s);
  assert.equal(s.got.ice, 1);
});

test('step mode without new drops ends on the same board as merging at once, chains too', () => {
  for (let n = 1; n <= 30; n++) {
    const a = E.newGame(n, { attempt: 2 }), b = E.restore(E.serialize(a));
    for (let k = 0; k < 12 && !a.won && !a.stuck; k++) {
      const m = E.botMove(a); if (!m) break;
      E.place(a, m.slot, m.cell, true); E.settle(a);
      E.place(b, m.slot, m.cell, 'step');
      // the play loop: single moves, then one round of clears, until settle reports rest
      for (let g = 0; g < 500; g++) {
        const ev = E.step(b);
        if (ev.length) { assert.equal(ev.length, 1); continue; }
        const more = E.settle(b, true);
        assert.ok(more.every((e) => e.t !== 'move'), 'no move is left for settle');
        if (!more.some((e) => e.t !== 'win' && e.t !== 'stuck')) break;
      }
      assert.equal(E.serialize(b).replace(/,"flow":\{[^}]*\}/, ''), E.serialize(a).replace(/,"flow":\{[^}]*\}/, ''), `level ${n} move ${k}`);
    }
  }
});

test('a deferred drop that fills the board is not stuck before settle', () => {
  // (c + 3r) % 7 gives touching cells different colours, so nothing merges by itself
  const start = {};
  for (let c = 0; c < 5; c++) for (let r = 0; r < 5; r++) start[`${c},${r}`] = [(c + 3 * r) % 7];
  delete start['2,1'];
  start['1,1'] = [2, 2, 2, 2, 2, 2];
  start['2,0'] = [5];
  const s = game({ start, tray: [[4, 2, 2, 2, 2], [3], null] });
  E.place(s, 0, at(2, 1), true);
  assert.equal(E.freeCells(s).length, 0);
  assert.equal(s.stuck, false);
  E.settle(s);
  assert.deepEqual(E.freeCells(s), [at(1, 1)]);
  assert.equal(s.stuck, false);
});

test('a clear breaks ice next to it, hits crates, opens chests, collects crystals', () => {
  const s = game({
    start: { '1,1': [2, 2, 2, 2, 2, 2] },
    blocks: { '1,0': { kind: 'ice' }, '0,1': { kind: 'crate', hp: 2 }, '0,2': { kind: 'chest', coins: 20 } },
    gems: ['1,2', '4,4'], moss: ['3,3'],
    tray: [[2, 2, 2, 2], [3], null], coins: 5
  });
  assert.deepEqual([s.goal.ice, s.goal.crate, s.goal.gem, s.goal.moss], [1, 1, 2, 1]);
  const ev = E.place(s, 0, at(2, 1)); // pours into (1,1): its neighbours are (1,0),(0,1),(0,2),(1,2),(2,1),(2,2)
  assert.equal(s.cells[at(1, 0)].block, null);
  assert.equal(s.got.ice, 1);
  assert.equal(s.cells[at(0, 1)].block.hp, 1);
  assert.equal(s.got.crate, 0);
  assert.equal(s.coins, 25);
  assert.equal(s.got.gem, 1);
  assert.equal(s.cells[at(4, 4)].gem, true);
  assert.equal(s.got.moss, 0, 'moss needs a clear on its own cell');
  assert.ok(['ice', 'crate', 'chest', 'gem'].every((t) => ev.some((e) => e.t === t)));
});

test('moss goes only with a clear on its cell', () => {
  // the longer run is the target, so the clear happens on (1,1)
  const s = game({ start: { '1,1': [2, 2, 2, 2, 2, 2] }, moss: ['1,1'], tray: [[2, 2, 2, 2], [3], null] });
  E.place(s, 0, at(2, 1));
  assert.equal(s.got.moss, 1);
  assert.equal(s.cells[at(1, 1)].moss, false);
});

test('colour and total locks open on their own; coin locks are bought', () => {
  const s = game({
    start: { '1,1': [2, 2, 2, 2, 2] },
    locks: { '4,4': { kind: 'color', color: 2, need: 10 }, '4,3': { kind: 'total', need: 20 }, '0,4': { kind: 'coin', price: 30 } },
    tray: [[2, 2, 2, 2, 2], [3], null], coins: 20
  });
  assert.equal(E.place(s, 0, at(4, 4)), null, 'cannot drop on a locked cell');
  E.place(s, 0, at(2, 1));
  assert.equal(s.cells[at(4, 4)].lock, null);
  assert.ok(s.cells[at(4, 3)].lock);
  assert.equal(E.lockLeft(s, s.cells[at(4, 3)].lock), 10);
  assert.equal(E.buyLock(s, at(0, 4)), null, 'not enough coins');
  s.coins = 40;
  assert.ok(E.buyLock(s, at(0, 4)));
  assert.equal(s.coins, 10);
  assert.equal(s.cells[at(0, 4)].lock, null);
});

test('storm stone counts clears down, then lightning clears a stack top', () => {
  const s = game({
    start: { '1,1': [2, 2, 2, 2, 2], '4,4': [0, 3, 3, 3, 3, 3, 3] },
    blocks: { '3,0': { kind: 'stone', count: 1 } },
    tray: [[2, 2, 2, 2, 2], [4], null]
  });
  const ev = E.place(s, 0, at(2, 1));
  assert.ok(ev.some((e) => e.t === 'bolt' && e.cell === at(4, 4)), 'strikes the tallest stack');
  assert.equal(s.cells[at(3, 0)].block, null);
  assert.deepEqual(s.cells[at(4, 4)].stack, [0]);
  assert.equal(s.got.tiles, 16);
});

test('win needs the tile goal and every item', () => {
  const s = game({ goal: 10, start: { '1,1': [2, 2, 2, 2, 2] }, blocks: { '4,4': { kind: 'ice' } }, tray: [[2, 2, 2, 2, 2], [3], null] });
  let ev = E.place(s, 0, at(2, 1));
  assert.equal(s.won, false, 'ice is still there');
  const t = game({ goal: 10, start: { '1,1': [2, 2, 2, 2, 2] }, tray: [[2, 2, 2, 2, 2], [3], null] });
  ev = E.place(t, 0, at(2, 1));
  assert.equal(t.won, true);
  assert.ok(ev.some((e) => e.t === 'win'));
  assert.equal(E.place(t, 1, at(4, 4)), null, 'no moves after a win');
});

test('a new set of three comes only after all three are placed', () => {
  const s = game({ tray: [[0, 0], [1, 1], [3, 3]] });
  E.place(s, 0, at(0, 0));
  E.place(s, 1, at(4, 0));
  assert.equal(s.tray.filter(Boolean).length, 1);
  const ev = E.place(s, 2, at(0, 4));
  assert.ok(ev.some((e) => e.t === 'deal'));
  assert.equal(s.tray.filter(Boolean).length, 3);
  s.tray.forEach((t) => assert.ok(t.length >= 2 && t.length <= 4));
});

test('full board is stuck; revive empties the three most mixed stacks', () => {
  const start = {};
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (!(c === 4 && r === 4)) start[c + ',' + r] = (c + r) % 2 ? [0, 1, 0] : [1, 0, 1, 2];
  start['0,0'] = [0, 1, 2, 3, 4];
  const s = game({ start, tray: [[3, 3], [4], null] });
  const ev = E.place(s, 1, at(4, 4));
  assert.ok(s.stuck);
  assert.ok(ev.some((e) => e.t === 'stuck'));
  assert.equal(E.place(s, 0, at(4, 4)), null);
  E.revive(s);
  assert.equal(s.stuck, false);
  assert.equal(E.freeCells(s).length, 3);
  assert.deepEqual(s.cells[at(0, 0)].stack, [], 'the most mixed stack goes first');
});

test('boosters: hammer, swap/move, shuffle', () => {
  const s = game({ start: { '1,1': [1, 1, 1], '4,4': [0, 1, 1] }, tray: [[2, 2], null, [3, 3]] });
  assert.ok(E.hammer(s, at(1, 1)));
  assert.deepEqual(s.cells[at(1, 1)].stack, []);
  assert.equal(s.got.tiles, 0, 'hammer gives no goal');
  assert.equal(E.hammer(s, at(1, 1)), null, 'nothing to hit');

  const t = game({ start: { '1,1': [1, 1, 1], '4,4': [0, 1, 1] } });
  E.swap(t, at(4, 4), at(2, 1));      // move the stack next to (1,1): the 1s merge
  assert.deepEqual(t.cells[at(1, 1)].stack, [1, 1, 1, 1, 1]);
  assert.deepEqual(t.cells[at(2, 1)].stack, [0]);
  assert.deepEqual(t.cells[at(4, 4)].stack, []);

  const u = game({ tray: [[2, 2], null, [3, 3]] });
  E.shuffleTray(u);
  assert.equal(u.tray[1], null, 'an empty slot stays empty');
  assert.ok(u.tray[0] && u.tray[2]);
});

test('every new set has a stack that merges at once and three different-looking tops', () => {
  for (let n = 1; n <= 40; n++) {
    const s = E.newGame(n, { attempt: 1 });
    for (let k = 0; k < 6 && !s.won && !s.stuck; k++) {
      // empty the tray with greedy moves, then look at the fresh set
      while (s.tray.some(Boolean) && !s.won && !s.stuck) { const m = E.botMove(s); if (!m) break; E.place(s, m.slot, m.cell); }
      if (s.won || s.stuck || !s.tray.every(Boolean)) break;
      const tops = s.tray.map(E.top);
      assert.ok(!(tops[0] === tops[1] && tops[1] === tops[2]), `level ${n}: three equal tops`);
      const near = new Set();
      E.freeCells(s).forEach((id) => s.adj[id].forEach((x) => { const c = s.cells[x]; if (E.isOpen(c) && c.stack.length) near.add(E.top(c.stack)); }));
      if (near.size) assert.ok(tops.some((t) => near.has(t)), `level ${n}: no stack merges at once`);
    }
  }
});

test('save and restore keep the game and its random stream', () => {
  const s = E.newGame(30, { attempt: 0, coins: 100 });
  for (let i = 0; i < 6; i++) { const m = E.botMove(s); if (m) E.place(s, m.slot, m.cell); }
  const r = E.restore(E.serialize(s));
  const a = E.cloneState(s);
  for (let i = 0; i < 6; i++) {
    const m = E.botMove(a);
    if (!m) break;
    assert.deepEqual(E.place(r, m.slot, m.cell), E.place(a, m.slot, m.cell));
  }
  assert.deepEqual(r.tray, a.tray);
});

test('each mechanic first comes on its intro level and never before it', () => {
  E.MECH.forEach((m) => {
    const L = E.generateLevel(m.from);
    assert.equal(L.intro, m.key);
    assert.ok(L.mechs.includes(m.key));
  });
  for (let n = 1; n <= 80; n++) {
    E.generateLevel(n).mechs.forEach((k) => {
      assert.ok(E.MECH.find((m) => m.key === k).from <= n, `L${n} has ${k} too early`);
    });
  }
});

test('generated boards leave room to play and keep blockers reachable', () => {
  for (let n = 1; n <= 200; n++) {
    const L = E.generateLevel(n);
    const s = E.newGame(L);
    const cells = s.cells.filter(Boolean).length;
    assert.ok(E.freeCells(s).length >= Math.min(9, cells - 5), `L${n} free cells`);
    Object.values(L.start).forEach((st) => assert.ok(E.topRun(st) < E.CLEAR));
    s.cells.forEach((c) => {
      if (!c || !c.block) return;
      const open = s.adj[c.id].filter((x) => E.isOpen(s.cells[x])).length;
      assert.ok(open >= 2, `L${n} blocker ${c.id} has ${open} open neighbours`);
    });
    assert.ok(L.colors >= 3 && L.colors <= 8);
    assert.ok(E.hardness(n) === L.hard);
  }
});

test('a simple greedy player wins most of the first 60 levels', () => {
  let wins = 0, games = 0;
  for (let n = 1; n <= 60; n++) {
    for (let a = 0; a < 2; a++) {
      const s = E.newGame(n, { attempt: a, coins: 100 });
      let revived = false;
      for (let g = 0; g < 500 && !s.won; g++) {
        if (s.stuck) {
          const lock = s.cells.find((c) => c && c.lock && c.lock.kind === 'coin' && c.lock.price <= s.coins);
          if (lock) { E.buyLock(s, lock.id); continue; }
          if (revived) break;
          E.revive(s); revived = true; continue;
        }
        const m = E.botMove(s);
        if (!m) break;
        E.place(s, m.slot, m.cell);
      }
      games++;
      if (s.won) wins++;
    }
  }
  assert.ok(wins / games >= 0.88, `win rate ${(wins / games).toFixed(2)}`);
});
