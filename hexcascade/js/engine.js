/* Hex Cascade – pure game logic: hex board, stacks, merges, clears, level generator.
   No DOM here, so Node can run it (see test/hexcascade.test.js).

   Board: flat-top hexagons in columns ("odd-q": odd columns sit half a cell lower).
   A cell id is r * cols + c. A stack is an array of colour indices, bottom -> top.
   Every action returns a list of events; the renderer plays them in order. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HexEngine = factory();
})(this, function () {
  'use strict';

  var CLEAR = 10;          // a top run of this many tiles of one colour disappears
  var TRAY = 3;            // stacks offered at once; a new set comes when all three are placed
  var NCOLORS = 8;
  var PRICES = { hammer: 60, swap: 45, shuffle: 30, revive: 90 };
  var BOOSTER_LEVEL = { hammer: 5, swap: 9, shuffle: 12 };   // level that unlocks it (2 free)
  // Board mechanics and the level that introduces each one.
  var MECH = [
    { key: 'coin', from: 4 },     // glass cell, opens for coins
    { key: 'gem', from: 6 },      // crystal: a clear on or next to its cell collects it
    { key: 'ice', from: 8 },      // ice block on a cell: a clear next to it breaks it
    { key: 'color', from: 11 },   // glass cell, opens after N tiles of one colour
    { key: 'chest', from: 13 },   // chest: a clear next to it opens it and gives coins
    { key: 'crate', from: 16 },   // crate with 2-3 layers: each clear next to it takes one
    { key: 'stone', from: 19 },   // storm stone: every clear lowers its counter; at 0 lightning strikes a stack
    { key: 'moss', from: 22 },    // moss under a cell: only a clear on that cell removes it
    { key: 'total', from: 25 }    // glass cell, opens after N tiles of any colour
  ];
  var GOAL_KEYS = ['gem', 'ice', 'crate', 'moss'];

  // ---------- random ----------
  // The generator keeps its state in obj.rs, so a game state can be copied and saved.
  function rnd(o) {
    o.rs = (o.rs + 0x6D2B79F5) | 0;
    var t = o.rs;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function irnd(o, a, b) { return a + Math.floor(rnd(o) * (b - a + 1)); }
  function pick(o, arr) { return arr[Math.floor(rnd(o) * arr.length) % arr.length]; }
  function shuffled(o, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd(o) * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function seedFor(n) { return ((n * 2654435761) ^ 0x5bd1e995) | 0; }

  // ---------- grid ----------
  function nbrs(c, r) {
    return (c & 1)
      ? [[c, r - 1], [c + 1, r], [c + 1, r + 1], [c, r + 1], [c - 1, r + 1], [c - 1, r]]
      : [[c, r - 1], [c + 1, r - 1], [c + 1, r], [c, r + 1], [c - 1, r], [c - 1, r - 1]];
  }
  function buildAdj(cols, rows, mask) {
    var adj = [];
    for (var id = 0; id < cols * rows; id++) {
      if (!mask[id]) { adj.push(null); continue; }
      var c = id % cols, r = (id - c) / cols, list = [];
      nbrs(c, r).forEach(function (p) {
        if (p[0] >= 0 && p[0] < cols && p[1] >= 0 && p[1] < rows && mask[p[1] * cols + p[0]]) list.push(p[1] * cols + p[0]);
      });
      adj.push(list);
    }
    return adj;
  }

  // Board outlines for 5 columns. dc = distance from the centre column, R = rows.
  var SHAPES = {
    full: function () { return true; },
    hex: function (dc, r, R) { return dc === 0 || (dc === 1 ? r <= R - 2 : r >= 1 && r <= R - 2); },
    diamond: function (dc, r, R) { return dc === 0 || (dc === 1 ? r >= 1 && r <= R - 3 : r >= 2 && r <= R - 3); },
    ring: function (dc, r, R) {
      var m = (R - 1) >> 1;
      if (dc === 0) return r !== m;
      return dc === 1 ? r <= R - 2 : r >= 1 && r <= R - 2;
    },
    bridge: function (dc, r, R) { return dc !== 1 || r === 0 || r === ((R - 1) >> 1) || r === R - 2; },
    cup: function (dc, r, R) { return dc === 0 ? r >= 2 : dc === 1 ? r <= R - 2 : true; },
    cross: function (dc, r, R) {
      var m = (R - 1) >> 1;
      return dc === 0 || (dc === 1 ? r <= R - 2 : r >= m - 1 && r <= m + 1);
    },
    twin: function (dc, r, R) { return dc === 0 ? r === 0 || r === R - 1 : dc === 1 ? r <= R - 2 : r >= 1 && r <= R - 2; }
  };
  function makeMask(shape, cols, rows) {
    var m = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) m.push(SHAPES[shape](Math.abs(c - ((cols - 1) >> 1)), r, rows) ? 1 : 0);
    }
    return m;
  }

  // ---------- stacks ----------
  function top(st) { return st.length ? st[st.length - 1] : -1; }
  function topRun(st) {
    var n = st.length;
    if (!n) return 0;
    var k = st[n - 1], i = n - 1;
    while (i > 0 && st[i - 1] === k) i--;
    return n - i;
  }
  function runs(st) {
    var n = 0;
    for (var i = 0; i < st.length; i++) if (i === 0 || st[i] !== st[i - 1]) n++;
    return n;
  }
  function isOpen(cell) { return !!cell && !cell.lock && !cell.block; }
  function isFree(cell) { return isOpen(cell) && cell.stack.length === 0; }

  // A random stack: `size` tiles in `segs` one-colour parts; neighbouring parts differ.
  function randomStack(o, palette, size, segs, topColor) {
    segs = Math.max(1, Math.min(segs, size, palette.length));
    var cuts = [], parts = [], i;
    while (cuts.length < segs - 1) {
      var x = irnd(o, 1, size - 1);
      if (cuts.indexOf(x) < 0) cuts.push(x);
    }
    cuts.sort(function (a, b) { return a - b; });
    var prev = 0;
    for (i = 0; i < cuts.length; i++) { parts.push(cuts[i] - prev); prev = cuts[i]; }
    parts.push(size - prev);
    var colorsTopDown = [];
    for (i = 0; i < segs; i++) {
      var k;
      if (i === 0 && topColor !== undefined && topColor >= 0) k = topColor;
      else {
        var tries = 0;
        do { k = pick(o, palette); tries++; } while (tries < 20 && i > 0 && k === colorsTopDown[i - 1]);
      }
      colorsTopDown.push(k);
    }
    var st = [];
    for (i = segs - 1; i >= 0; i--) for (var j = 0; j < parts[segs - 1 - i]; j++) st.push(colorsTopDown[i]);
    return st;
  }

  // ---------- level generator ----------
  function hardness(n) {
    if (n >= 10 && n % 5 === 0) return n >= 20 && n % 10 === 0 ? 2 : 1;
    return 0;
  }

  function generateLevel(n) {
    n = Math.max(1, n | 0);
    var g = { rs: seedFor(n) };
    var hard = hardness(n);
    var cols = 5;
    var colors = n <= 2 ? 3 : n <= 7 ? 4 : n <= 20 ? 5 : n <= 45 ? 6 : 7;
    if (hard === 2 && n > 60) colors = Math.min(NCOLORS, colors + 1);
    var palette = n <= 2 ? [0, 3, 5] : shuffled(g, [0, 1, 2, 3, 4, 5, 6, 7]).slice(0, colors).sort(function (a, b) { return a - b; });
    var rows = n === 1 ? 4 : n <= 3 ? 5 : n <= 9 ? (rnd(g) < 0.5 ? 5 : 6) : n <= 24 ? 6 : (rnd(g) < 0.35 ? 6 : 7);
    var names = n <= 3 ? ['hex'] : Object.keys(SHAPES);
    var shape = 'hex', mask = null, minCells = rows === 7 ? 24 : rows === 6 ? (n > 24 ? 22 : 20) : rows === 5 ? 16 : 12;
    for (var t = 0; t < 30; t++) {
      shape = pick(g, names);
      mask = makeMask(shape, cols, rows);
      var cnt = mask.reduce(function (a, b) { return a + b; }, 0);
      if (cnt >= minCells && cnt <= 32) break;
    }
    // narrow boards (few links between their parts) get one colour less
    if ((shape === 'bridge' || shape === 'twin') && colors > 4) {
      colors--;
      if (n > 2) palette = palette.slice(0, colors);
    }
    var adj = buildAdj(cols, rows, mask);
    var ids = [];
    mask.forEach(function (v, id) { if (v) ids.push(id); });

    // which mechanics appear
    var mechs = [], intro = null;
    MECH.forEach(function (m) { if (m.from === n) intro = m.key; });
    if (intro) mechs.push(intro);
    var cap = n < 15 ? 1 : n < 30 ? 2 : 3;
    shuffled(g, MECH.filter(function (m) { return m.from < n; })).forEach(function (m) {
      if (mechs.length < cap && rnd(g) < 0.45) mechs.push(m.key);
    });
    var has = function (k) { return mechs.indexOf(k) >= 0; };

    var goal = Math.min(240, 30 + (n - 1) * 5);
    if (hard === 1) goal *= 1.2;
    if (hard === 2) goal *= 1.4;
    if (GOAL_KEYS.some(has)) goal *= 0.85;
    goal = Math.round(goal / 5) * 5;

    var L = {
      n: n, seed: seedFor(n * 7 + 3), hard: hard, intro: intro, mechs: mechs,
      cols: cols, rows: rows, shape: shape, mask: mask,
      colors: colors, palette: palette,
      seg: n < 3 ? 1 : n < 15 ? 2 : 3,
      mixP: n < 3 ? 0 : Math.min(0.45, 0.2 + n * 0.006),
      tmin: 2, tmax: n < 3 ? 4 : n < 10 ? 5 : 6,
      goal: goal, reward: hard === 2 ? 60 : hard === 1 ? 40 : 20,
      start: {}, locks: {}, blocks: {}, gems: [], moss: []
    };

    if (n === 1) return tutorial(L);

    // cells that keep a feature; the rest stay free for play
    var pool = shuffled(g, ids);
    var used = {};
    var minFree = Math.max(9, Math.round(ids.length * 0.45));
    var featureCap = Math.max(3, Math.round(ids.length * 0.22));
    var features = 0;
    function freeLeft() {
      var f = 0;
      ids.forEach(function (id) { if (!used[id]) f++; });
      return f;
    }
    function hasOpenNbr(id) {
      return adj[id].some(function (x) { return !L.blocks[x] && !L.locks[x]; });
    }
    function take(filter) {
      for (var i = 0; i < pool.length; i++) {
        var id = pool[i];
        if (!used[id] && (!filter || filter(id))) { used[id] = 1; return id; }
      }
      return -1;
    }

    // locks and blockers first: they take whole cells
    function addBlock(kind, make) {
      if (features >= featureCap || freeLeft() <= minFree + 3) return;
      var id = take(function (x) { return hasOpenNbr(x); });
      if (id >= 0) { L.blocks[id] = make(); features++; }
    }
    function addLock(make) {
      if (features >= featureCap || freeLeft() <= minFree + 3) return;
      var id = take();
      if (id >= 0) { L.locks[id] = make(); features++; }
    }
    var i;
    if (has('coin')) for (i = irnd(g, 1, 2); i > 0; i--) addLock(function () { return { kind: 'coin', price: pick(g, [25, 30, 40]) }; });
    if (has('color')) {
      var per = goal / colors;
      for (i = irnd(g, 1, 2); i > 0; i--) addLock(function () {
        return { kind: 'color', color: pick(g, palette), need: Math.max(10, Math.round(per * (0.45 + rnd(g) * 0.3) / 5) * 5) };
      });
    }
    if (has('total')) for (i = irnd(g, 1, 2); i > 0; i--) addLock(function () {
      return { kind: 'total', need: Math.max(20, Math.round(goal * (0.25 + rnd(g) * 0.35) / 5) * 5) };
    });
    if (has('ice')) for (i = irnd(g, 2, 4); i > 0; i--) addBlock('ice', function () { return { kind: 'ice' }; });
    if (has('crate')) for (i = irnd(g, 2, 3); i > 0; i--) addBlock('crate', function () { return { kind: 'crate', hp: irnd(g, 2, 3) }; });
    if (has('chest')) for (i = irnd(g, 1, 2); i > 0; i--) addBlock('chest', function () { return { kind: 'chest', coins: pick(g, [15, 20, 25]) }; });
    if (has('stone')) for (i = irnd(g, 2, 3); i > 0; i--) addBlock('stone', function () { return { kind: 'stone', count: irnd(g, 2, 4) }; });

    // stacks already on the board
    var preFrac = n <= 3 ? 0.22 : Math.min(0.42, 0.24 + n * 0.004) + hard * 0.05;
    var pre = Math.round(ids.length * preFrac);
    var maxSize = Math.min(8, 4 + Math.floor(n / 8));
    for (i = 0; i < pre && freeLeft() > minFree; i++) {
      var id = take();
      if (id < 0) break;
      var st = null;
      for (var tries = 0; tries < 8; tries++) {
        st = randomStack(g, palette, irnd(g, 2, maxSize), n < 3 ? 1 : irnd(g, 1, L.seg), -1);
        var k = top(st);
        var clash = adj[id].some(function (x) { return L.start[x] && top(L.start[x]) === k; });
        if (!clash && topRun(st) < CLEAR) break;
      }
      L.start[id] = st;
    }

    // a blocker must have at least two open neighbours, or a clear can hardly reach it
    Object.keys(L.blocks).forEach(function (id) {
      var openN = adj[id].filter(function (x) { return !L.blocks[x] && !L.locks[x]; }).length;
      if (openN < 2) delete L.blocks[id];
    });

    // crystals and moss lie under cells and do not take them
    var open = ids.filter(function (x) { return !L.blocks[x] && !L.locks[x]; });
    if (has('gem')) L.gems = shuffled(g, open).slice(0, Math.min(8, 3 + Math.floor(n / 12)));
    if (has('moss')) L.moss = shuffled(g, open).slice(0, Math.min(6, irnd(g, 2, 4) + Math.floor(n / 40)));
    return L;
  }

  // Level 1: small board where the first drop already clears a stack of 10.
  function tutorial(L) {
    // 5 x 4 "hex": centre column 4 cells, columns 1 and 3 have 3, columns 0 and 4 have 2.
    var G = 3, B = 5, Rd = 0;
    var id = function (c, r) { return r * L.cols + c; };
    L.start[id(1, 1)] = [G, G, G, G];
    L.start[id(3, 1)] = [B, G, G, G];
    L.start[id(2, 3)] = [Rd, Rd, B, B];
    L.start[id(0, 2)] = [Rd, Rd, Rd];
    L.firstTray = [[G, G, G], [B, B], [Rd, Rd, Rd]];
    L.hint = { slot: 0, cell: id(2, 1) };
    L.goal = 30;
    return L;
  }

  // ---------- game state ----------
  function newGame(level, opts) {
    opts = opts || {};
    var L = typeof level === 'number' ? generateLevel(level) : level;
    var cells = [], id;
    for (id = 0; id < L.cols * L.rows; id++) {
      if (!L.mask[id]) { cells.push(null); continue; }
      var c = id % L.cols;
      cells.push({
        id: id, c: c, r: (id - c) / L.cols,
        stack: L.start[id] ? L.start[id].slice() : [],
        lock: L.locks[id] ? Object.assign({}, L.locks[id]) : null,
        block: L.blocks[id] ? Object.assign({}, L.blocks[id]) : null,
        gem: L.gems.indexOf(id) >= 0,
        moss: L.moss.indexOf(id) >= 0
      });
    }
    var goal = { tiles: L.goal };
    GOAL_KEYS.forEach(function (k) { goal[k] = 0; });
    cells.forEach(function (cell) {
      if (!cell) return;
      if (cell.gem) goal.gem++;
      if (cell.moss) goal.moss++;
      if (cell.block && cell.block.kind === 'ice') goal.ice++;
      if (cell.block && cell.block.kind === 'crate') goal.crate++;
    });
    var byColor = [];
    for (var k = 0; k < NCOLORS; k++) byColor.push(0);
    var s = {
      n: L.n, hard: L.hard, intro: L.intro, cols: L.cols, rows: L.rows, shape: L.shape,
      cells: cells, adj: buildAdj(L.cols, L.rows, L.mask),
      palette: L.palette.slice(), seg: L.seg, mixP: L.mixP, tmin: L.tmin, tmax: L.tmax,
      reward: L.reward, hint: L.hint || null,
      rs: (L.seed ^ Math.imul((opts.attempt || 0) + 1, 0x9E3779B1)) | 0,
      tray: [null, null, null],
      goal: goal,
      got: { tiles: 0, gem: 0, ice: 0, crate: 0, moss: 0, byColor: byColor },
      coins: opts.coins || 0,
      moves: 0, clears: 0, combo: 0, bestCombo: 0, won: false, stuck: false
    };
    if (L.firstTray && !opts.attempt) s.tray = L.firstTray.map(function (t) { return t.slice(); });
    else deal(s);
    return s;
  }

  function cloneState(s) {
    var o = {};
    for (var key in s) o[key] = s[key];
    o.cells = s.cells.map(function (c) {
      return c && {
        id: c.id, c: c.c, r: c.r, stack: c.stack.slice(),
        lock: c.lock && Object.assign({}, c.lock), block: c.block && Object.assign({}, c.block),
        gem: c.gem, moss: c.moss
      };
    });
    o.tray = s.tray.map(function (t) { return t && t.slice(); });
    if (s.flow) o.flow = JSON.parse(JSON.stringify(s.flow));
    o.got = Object.assign({}, s.got, { byColor: s.got.byColor.slice() });
    o.palette = s.palette.slice();
    return o;
  }

  // Save a game in progress (adjacency is rebuilt on restore).
  function serialize(s) {
    var o = cloneState(s);
    delete o.adj;
    return JSON.stringify(o);
  }
  function restore(text) {
    var o = JSON.parse(text);
    var mask = o.cells.map(function (c) { return c ? 1 : 0; });
    o.adj = buildAdj(o.cols, o.rows, mask);
    return o;
  }

  function freeCells(s) {
    var out = [];
    s.cells.forEach(function (c) { if (isFree(c)) out.push(c.id); });
    return out;
  }

  // A new stack for the tray. Colours on top of the board come more often; when the
  // board is almost full, the top often matches a stack next to a free cell.
  function makeStack(s) {
    var size = irnd(s, s.tmin, s.tmax);
    var segs = 1;
    if (s.seg >= 2 && rnd(s) < s.mixP) {
      segs = 2;
      if (s.seg >= 3 && rnd(s) < 0.2) segs = 3;
    }
    var free = freeCells(s);
    var topColor = -1;
    if (free.length <= 4 && free.length > 0 && rnd(s) < 0.7) {
      var near = [];
      free.forEach(function (id) {
        s.adj[id].forEach(function (x) { var c = s.cells[x]; if (isOpen(c) && c.stack.length) near.push(top(c.stack)); });
      });
      if (near.length) { topColor = pick(s, near); segs = rnd(s) < 0.6 ? 1 : segs; }
    }
    if (topColor < 0) {
      var w = s.palette.map(function () { return 1; });
      s.cells.forEach(function (c) {
        if (isOpen(c) && c.stack.length) {
          var i = s.palette.indexOf(top(c.stack));
          if (i >= 0) w[i] += 1;
        }
      });
      var sum = w.reduce(function (a, b) { return a + b; }, 0), x = rnd(s) * sum;
      for (var i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) { topColor = s.palette[i]; break; } }
      if (topColor < 0) topColor = s.palette[s.palette.length - 1];
    }
    return randomStack(s, s.palette, size, segs, topColor);
  }
  // top colours of open stacks that touch a free cell: a stack with such a top merges at once
  function nearTops(s) {
    var out = [];
    freeCells(s).forEach(function (id) {
      s.adj[id].forEach(function (x) {
        var c = s.cells[x];
        if (isOpen(c) && c.stack.length && out.indexOf(top(c.stack)) < 0) out.push(top(c.stack));
      });
    });
    return out;
  }
  // A new set of three. Its three tops are never all the same, and if the board allows it,
  // at least one stack of the set can merge as soon as it is placed.
  function deal(s) {
    for (var i = 0; i < TRAY; i++) s.tray[i] = makeStack(s);
    var tops = s.tray.map(top);
    if (tops[0] === tops[1] && tops[1] === tops[2] && s.palette.length > 1) {
      var other = s.palette.filter(function (k) { return k !== tops[0]; });
      s.tray[2] = randomStack(s, s.palette, irnd(s, s.tmin, s.tmax), 1, pick(s, other));
    }
    var near = nearTops(s);
    if (near.length && !s.tray.some(function (t) { return near.indexOf(top(t)) >= 0; })) {
      var j = irnd(s, 0, TRAY - 1);
      s.tray[j] = randomStack(s, s.palette, irnd(s, s.tmin, s.tmax), 1, pick(s, near));
    }
    return { t: 'deal', tray: s.tray.map(function (t) { return t.slice(); }) };
  }

  // ---------- rules ----------
  function cluster(s, id) {
    var k = top(s.cells[id].stack), seen = {}, list = [id];
    seen[id] = 1;
    for (var i = 0; i < list.length; i++) {
      s.adj[list[i]].forEach(function (x) {
        if (seen[x]) return;
        var c = s.cells[x];
        if (isOpen(c) && c.stack.length && top(c.stack) === k) { seen[x] = 1; list.push(x); }
      });
    }
    return list;
  }

  function moveRun(s, from, to, ev) {
    var a = s.cells[from].stack, b = s.cells[to].stack, n = topRun(a), k = top(a);
    for (var i = 0; i < n; i++) b.push(a.pop());
    ev.push({ t: 'move', from: from, to: to, color: k, n: n, a: a.slice(), b: b.slice() });
  }

  // What a clear on this cell would do: items on it, blocks and free crystals next to it.
  function usefulness(s, id) {
    var c = s.cells[id], n = (c.moss ? 1 : 0) + (c.gem ? 1 : 0);
    s.adj[id].forEach(function (x) {
      var o = s.cells[x];
      if (o.gem && !o.lock) n++;
      if (o.block && o.block.kind !== 'stone') n++;
    });
    return n;
  }

  // All connected stacks with the same top colour pour into one. If together they make a
  // clear, the target is the cell where that clear does the most good. Then: a one-colour
  // stack, the longest run, the cell that started it. Far stacks pour through near ones.
  function gatherPlan(s, list, origin) {
    var target = list[0], best = -1, total = 0;
    list.forEach(function (id) { total += topRun(s.cells[id].stack); });
    var clears = total >= CLEAR;
    list.forEach(function (id) {
      var st = s.cells[id].stack, run = topRun(st);
      var sc = (clears ? usefulness(s, id) * 1e6 : 0) +
        (run === st.length ? 100000 : 0) + run * 100 + (id === origin ? 50 : 0) - id * 0.01;
      if (sc > best) { best = sc; target = id; }
    });
    var inList = {}, parent = {}, order = [target], seen = {};
    list.forEach(function (id) { inList[id] = 1; });
    seen[target] = 1;
    for (var i = 0; i < order.length; i++) {
      s.adj[order[i]].forEach(function (x) {
        if (inList[x] && !seen[x]) { seen[x] = 1; parent[x] = order[i]; order.push(x); }
      });
    }
    var moves = [];
    for (var j = order.length - 1; j > 0; j--) moves.push({ from: order[j], to: parent[order[j]] });
    return { moves: moves, order: order };
  }
  function gather(s, list, origin, ev) {
    var p = gatherPlan(s, list, origin);
    p.moves.forEach(function (m) { moveRun(s, m.from, m.to, ev); });
    return p.order;
  }

  function hitBlock(s, id, ev, push) {
    var c = s.cells[id], b = c.block;
    if (!b) return;
    if (b.kind === 'ice') {
      c.block = null; s.got.ice++;
      ev.push({ t: 'ice', cell: id });
    } else if (b.kind === 'crate') {
      b.hp--;
      if (b.hp <= 0) { c.block = null; s.got.crate++; }
      ev.push({ t: 'crate', cell: id, hp: Math.max(0, b.hp) });
    } else if (b.kind === 'chest') {
      c.block = null; s.coins += b.coins;
      ev.push({ t: 'chest', cell: id, coins: b.coins });
    }
    if (!c.block && c.stack.length) push(id);
  }

  function unlockCheck(s, ev) {
    s.cells.forEach(function (c) {
      if (!c || !c.lock) return;
      var L = c.lock;
      var done = L.kind === 'color' ? s.got.byColor[L.color] >= L.need : L.kind === 'total' ? s.got.tiles >= L.need : false;
      if (done) { c.lock = null; ev.push({ t: 'unlock', cell: c.id }); }
    });
  }

  function clearAt(s, id, ev, push, strike) {
    var cell = s.cells[id], st = cell.stack, k = top(st), n = topRun(st);
    if (!n) return;
    st.length -= n;
    s.got.tiles += n;
    s.got.byColor[k] += n;
    s.clears++;
    s.combo++;
    if (s.combo > s.bestCombo) s.bestCombo = s.combo;
    ev.push({ t: strike ? 'strike' : 'clear', cell: id, color: k, n: n, after: st.slice(), combo: s.combo });
    if (cell.moss) { cell.moss = false; s.got.moss++; ev.push({ t: 'moss', cell: id }); }
    if (cell.gem) { cell.gem = false; s.got.gem++; ev.push({ t: 'gem', cell: id }); }
    s.adj[id].forEach(function (x) {
      var c = s.cells[x];
      if (c.gem && !c.lock) { c.gem = false; s.got.gem++; ev.push({ t: 'gem', cell: x }); }
      if (c.block) hitBlock(s, x, ev, push);
    });
    if (!strike) stonesTick(s, ev, push);
    unlockCheck(s, ev);
    push(id);
  }

  function stonesTick(s, ev, push) {
    var stones = s.cells.filter(function (c) { return c && c.block && c.block.kind === 'stone'; });
    stones.forEach(function (c) {
      c.block.count--;
      ev.push({ t: 'stone', cell: c.id, count: Math.max(0, c.block.count) });
      if (c.block.count <= 0) {
        c.block = null;
        var targets = s.cells.filter(function (x) { return isOpen(x) && x.stack.length; });
        if (targets.length) {
          // lightning prefers tall stacks
          targets.sort(function (a, b) { return b.stack.length - a.stack.length; });
          var t = targets[Math.floor(rnd(s) * Math.min(4, targets.length))];
          ev.push({ t: 'bolt', from: c.id, cell: t.id });
          clearAt(s, t.id, ev, push, true);
        }
      }
    });
  }

  // Merge until no two touching open stacks share a top colour. Nothing clears here.
  function mergeAll(s, start, ev) {
    var queue = [], inQ = {};
    function push(id) { if (!inQ[id]) { inQ[id] = 1; queue.push(id); } }
    start.forEach(push);
    var guard = 0;
    while (queue.length && guard++ < 10000) {
      var id = queue.shift();
      delete inQ[id];
      var cell = s.cells[id];
      if (!isOpen(cell) || !cell.stack.length) continue;
      var list = cluster(s, id);
      if (list.length > 1) gather(s, list, id, ev).forEach(push);
    }
  }

  // A stack with CLEAR or more of one colour on top goes only when no merge is left on the
  // board. Its clears can reveal colours and free blocked cells; the merges that follow
  // finish before the next clears.
  function settleBoard(s, ev) {
    for (var guard = 0; guard < 1000; guard++) {
      var ready = s.cells.filter(function (c) { return isOpen(c) && topRun(c.stack) >= CLEAR; });
      if (!ready.length) return;
      var touched = [], seen = {};
      var push = function (id) { if (!seen[id]) { seen[id] = 1; touched.push(id); } };
      ready.forEach(function (c) {
        // a lightning strike from an earlier clear may have taken this top already
        if (isOpen(c) && topRun(c.stack) >= CLEAR) clearAt(s, c.id, ev, push, false);
      });
      mergeAll(s, touched, ev);
    }
  }

  // ---------- merges one move at a time ----------
  // In step mode a drop only puts the stack on the board. step() makes the next single move
  // on the board as it is now. A drop drops the plan of the group being gathered, so a stack
  // placed while earlier moves still play joins the group and its target is chosen again.
  // Without new drops, the steps give the same board as mergeAll.
  function flowOf(s) { if (!s.flow) s.flow = { todo: [], plan: null }; return s.flow; }
  function todoPush(f, id) { if (f.todo.indexOf(id) < 0) f.todo.push(id); }
  function replan(f) {
    if (f.plan) f.plan.order.forEach(function (id) { todoPush(f, id); });
    f.plan = null;
  }
  function canMove(s, m) {
    var a = s.cells[m.from], b = s.cells[m.to];
    return isOpen(a) && isOpen(b) && a.stack.length > 0 && b.stack.length > 0 && top(a.stack) === top(b.stack);
  }
  function step(s) {
    var f = flowOf(s), ev = [];
    for (var guard = 0; guard < 10000; guard++) {
      var p = f.plan;
      if (p && p.moves.length) {
        var m = p.moves.shift();
        if (!canMove(s, m)) { p.moves.unshift(m); replan(f); continue; }   // the board changed under the plan
        moveRun(s, m.from, m.to, ev);
        if (!p.moves.length) replan(f);
        return ev;
      }
      f.plan = null;
      if (!f.todo.length) return ev;
      var id = f.todo.shift(), cell = s.cells[id];
      if (!isOpen(cell) || !cell.stack.length) continue;
      var list = cluster(s, id);
      if (list.length > 1) f.plan = gatherPlan(s, list, id);
    }
    return ev;
  }
  function flush(s, ev) {
    for (var e = step(s); e.length; e = step(s)) e.forEach(function (x) { ev.push(x); });
  }

  function resolve(s, start, ev, defer) {
    mergeAll(s, start, ev);
    if (!defer) settleBoard(s, ev);
  }

  function isWon(s) {
    if (s.got.tiles < s.goal.tiles) return false;
    return GOAL_KEYS.every(function (k) { return s.got[k] >= s.goal[k]; });
  }
  function finish(s, ev) {
    if (!s.won && isWon(s)) { s.won = true; ev.push({ t: 'win' }); }
    s.stuck = !s.won && freeCells(s).length === 0;
    if (s.stuck) ev.push({ t: 'stuck' });
    return ev;
  }

  // ---------- actions (each returns events, or null if not allowed) ----------
  // defer: nothing clears now; the caller runs settle() when the board has caught up, so
  // drops made during the animation also merge before anything clears.
  //   true   – merge now
  //   'step' – do not merge either: the caller plays step() by step(), see above
  function place(s, slot, id, defer) {
    if (s.won || s.stuck) return null;
    var st = s.tray[slot], cell = s.cells[id];
    if (!st || !isFree(cell)) return null;
    var ev = [{ t: 'place', slot: slot, cell: id, stack: st.slice() }];
    cell.stack = st.slice();
    s.tray[slot] = null;
    s.moves++;
    s.combo = 0;
    if (defer) {
      var f = flowOf(s);
      replan(f);
      f.todo = [id].concat(f.todo.filter(function (x) { return x !== id; }));
      if (defer !== 'step') flush(s, ev);
    } else resolve(s, [id], ev, false);
    if (s.tray.every(function (t) { return !t; })) {
      if (defer === 'step') {
        // deal for the board as it will be after the merges, as the other modes do
        var view = cloneState(s);
        flush(view, []);
        ev.push(deal(view));
        s.tray = view.tray;
        s.rs = view.rs;
      } else ev.push(deal(s));
    }
    return defer ? ev : finish(s, ev);
  }

  // stacks that wait to clear (after deferred drops)
  function ready(s) {
    var out = [];
    s.cells.forEach(function (c) { if (isOpen(c) && topRun(c.stack) >= CLEAR) out.push(c.id); });
    return out;
  }

  // Clear what waits after deferred drops; then check win and stuck.
  // one: step mode. Clear only the stacks ready now; the merges after the clears wait for
  // step(). Win and stuck are checked only when no move and no clear is left.
  function settle(s, one) {
    var ev = [];
    if (one) {
      var e = step(s);
      if (e.length) return e;
      var list = s.won ? [] : ready(s), f = flowOf(s);
      list.forEach(function (id) {
        // a lightning strike from an earlier clear may have taken this top already
        var c = s.cells[id];
        if (isOpen(c) && topRun(c.stack) >= CLEAR) clearAt(s, id, ev, function (x) { todoPush(f, x); }, false);
      });
      return list.length ? ev : finish(s, ev);
    }
    flush(s, ev);
    if (!s.won) settleBoard(s, ev);
    return finish(s, ev);
  }

  function hammer(s, id) {
    var c = s.cells[id];
    if (s.won || !isOpen(c) || !c.stack.length) return null;
    var ev = [{ t: 'hammer', cell: id, stack: c.stack.slice() }];
    c.stack = [];
    return finish(s, ev);
  }

  // Move a stack to a free cell, or swap two stacks.
  function swap(s, a, b) {
    var ca = s.cells[a], cb = s.cells[b];
    if (s.won || a === b || !isOpen(ca) || !isOpen(cb) || !ca.stack.length) return null;
    var ev = [{ t: 'swap', a: a, b: b, sa: cb.stack.slice(), sb: ca.stack.slice() }];
    var t = ca.stack; ca.stack = cb.stack; cb.stack = t;
    s.combo = 0;
    resolve(s, ca.stack.length ? [b, a] : [b], ev);
    return finish(s, ev);
  }

  function shuffleTray(s) {
    if (s.won) return null;
    var ev = [];
    for (var i = 0; i < TRAY; i++) if (s.tray[i]) s.tray[i] = makeStack(s);
    ev.push({ t: 'deal', tray: s.tray.map(function (t) { return t && t.slice(); }), shuffle: true });
    return finish(s, ev);
  }

  function buyLock(s, id) {
    var c = s.cells[id];
    if (s.won || !c || !c.lock || c.lock.kind !== 'coin' || s.coins < c.lock.price) return null;
    s.coins -= c.lock.price;
    var ev = [{ t: 'unlock', cell: id, paid: c.lock.price }];
    c.lock = null;
    return finish(s, ev);
  }

  // Continue after the board is full: remove the three most mixed stacks.
  function revive(s, count) {
    count = count || 3;
    var list = s.cells.filter(function (c) { return isOpen(c) && c.stack.length; });
    list.sort(function (a, b) { return runs(b.stack) - runs(a.stack) || b.stack.length - a.stack.length; });
    var ev = [];
    list.slice(0, count).forEach(function (c) {
      ev.push({ t: 'hammer', cell: c.id, stack: c.stack.slice() });
      c.stack = [];
    });
    return finish(s, ev);
  }

  function remaining(s) {
    var out = { tiles: Math.max(0, s.goal.tiles - s.got.tiles) };
    GOAL_KEYS.forEach(function (k) { if (s.goal[k]) out[k] = Math.max(0, s.goal[k] - s.got[k]); });
    return out;
  }
  function lockLeft(s, lock) {
    if (lock.kind === 'color') return Math.max(0, lock.need - s.got.byColor[lock.color]);
    if (lock.kind === 'total') return Math.max(0, lock.need - s.got.tiles);
    return lock.price;
  }

  // ---------- simple bot (tests and balance) ----------
  function evaluate(before, after) {
    var sc = (after.got.tiles - before.got.tiles) * 10;
    GOAL_KEYS.forEach(function (k) { sc += (after.got[k] - before.got[k]) * 40; });
    sc += (after.coins - before.coins);
    var hp = function (st) {
      var t = 0;
      st.cells.forEach(function (c) { if (c && c.block && c.block.kind === 'crate') t += c.block.hp; });
      return t;
    };
    sc += (hp(before) - hp(after)) * 15;
    var free = 0, pairs = 0, mixed = 0;
    after.cells.forEach(function (c) {
      if (!c) return;
      if (isFree(c)) { free++; return; }
      if (!isOpen(c) || !c.stack.length) return;
      mixed += runs(c.stack) - 1;
      var k = top(c.stack);
      after.adj[c.id].forEach(function (x) {
        var o = after.cells[x];
        if (isFree(o)) after.adj[x].forEach(function (y) { if (y !== c.id && isOpen(after.cells[y]) && top(after.cells[y].stack) === k) pairs++; });
      });
    });
    sc += free * 6 + pairs * 0.5 - mixed * 2;
    // build long runs where they hit goals: next to ice, crates and crystals, on moss
    after.cells.forEach(function (c) {
      if (!c) return;
      var want = c.moss || c.gem || (c.block && (c.block.kind === 'ice' || c.block.kind === 'crate' || c.block.kind === 'chest'));
      if (!want) return;
      var near = c.moss ? [c.id] : after.adj[c.id];
      near.forEach(function (x) {
        var o = after.cells[x];
        if (isOpen(o) && o.stack.length) sc += Math.min(CLEAR, topRun(o.stack)) * 1.5;
      });
    });
    if (after.won) sc += 1e6;
    if (after.stuck) sc -= 1e6;
    return sc;
  }
  function botMove(s) {
    var best = null, free = freeCells(s);
    for (var slot = 0; slot < TRAY; slot++) {
      if (!s.tray[slot]) continue;
      for (var i = 0; i < free.length; i++) {
        var c = cloneState(s);
        place(c, slot, free[i]);
        var sc = evaluate(s, c);
        if (!best || sc > best.score) best = { slot: slot, cell: free[i], score: sc };
      }
    }
    return best;
  }

  return {
    CLEAR: CLEAR, TRAY: TRAY, NCOLORS: NCOLORS, PRICES: PRICES, BOOSTER_LEVEL: BOOSTER_LEVEL,
    MECH: MECH, GOAL_KEYS: GOAL_KEYS, SHAPES: SHAPES,
    generateLevel: generateLevel, newGame: newGame, cloneState: cloneState,
    serialize: serialize, restore: restore,
    place: place, settle: settle, ready: ready, step: step, hammer: hammer, swap: swap, shuffleTray: shuffleTray, buyLock: buyLock, revive: revive,
    freeCells: freeCells, remaining: remaining, lockLeft: lockLeft, isOpen: isOpen, isFree: isFree,
    top: top, topRun: topRun, runs: runs, nbrs: nbrs, buildAdj: buildAdj, makeMask: makeMask,
    botMove: botMove, hardness: hardness
  };
});
