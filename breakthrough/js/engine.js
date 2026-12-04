/* Breakthrough – pure game logic: level generator, ball physics, ring rules.
   No DOM and no three.js here, so Node can run it (see test/engine.test.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BreakEngine = factory();
})(this, function () {
  'use strict';

  var TAU = Math.PI * 2;

  // World units. Ring i has its top surface at y = -i * SPACING.
  var C = {
    SPACING: 0.62,     // vertical distance between rings
    BALL_R: 0.24,      // ball radius
    BALL_DIST: 1.25,   // distance of the ball centre from the tower axis
    G: 24,             // gravity while bouncing
    V_BOUNCE: 6.4,     // upward speed after a bounce (apex about 0.85 above the ring)
    V_HOLD: 8.2,       // downward speed while the player holds
    V_FIRE: 9.6,       // downward speed in fire mode
    FIRE_RINGS: 18,    // rings smashed in a row that fill the fire meter
    FIRE_TIME: 1.1,    // seconds of fire mode (about 17 rings)
    METER_DECAY: 0.45, // meter loss per second while the player does not hold
    // A held ball that lands on black rests there this long before it breaks. A ring passes
    // every 76 ms, but a finger needs more to let go (reaction plus touch lag), so a player
    // who lets go a moment late still bounces.
    GRACE: 0.15
  };

  // ---------- random ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seedFor(n) { return (n * 2654435761 + 0x9E3779B9) >>> 0; }
  function pick(r, arr) { return arr[Math.floor(r() * arr.length) % arr.length]; }
  function range(r, a, b) { return a + (b - a) * r(); }
  function irange(r, a, b) { return a + Math.floor(r() * (b - a + 1)); }
  function mod(a, m) { return ((a % m) + m) % m; }

  // ---------- look ----------
  var SHAPES = ['disc', 'petal', 'square', 'hex', 'gear', 'star'];
  var PALETTES = 8;

  // ---------- spin patterns ----------
  // Base angle of the whole tower at time t. Every pattern keeps turning in one direction,
  // so every segment of every ring passes under the ball sooner or later.
  function spinAngle(def, t) {
    var w = def.spin;
    switch (def.pattern) {
      case 'wave': return w * t + 0.55 * Math.sin(t * 1.4);
      case 'pulse': return w * t + (w / 2.2) * 0.85 * Math.sin(t * 2.2);
      default: return w * t;
    }
  }

  function ringAngle(def, i, t) {
    var ring = def.rings[i];
    if (!ring) return 0;
    return ring.offset + ring.speed * spinAngle(def, t);
  }

  // The ball sits at world angle 0. A segment k covers local angles [k*a, (k+1)*a).
  function segIndexAt(def, i, t) {
    var a = TAU / def.segCount;
    var local = mod(-ringAngle(def, i, t), TAU);
    return Math.min(def.segCount - 1, Math.floor(local / a));
  }

  function isBlackAt(def, i, t) {
    var ring = def.rings[i];
    return !!ring && ring.segs[segIndexAt(def, i, t)] === 1;
  }

  // ---------- level generator ----------
  function difficulty(n) { return Math.min(1, (n - 1) / 24); }

  function ringCount(n) { return Math.min(150, 28 + 5 * (n - 1)); }

  function blackRing(r, segCount, kind, d) {
    var segs = [];
    var k;
    for (k = 0; k < segCount; k++) segs.push(0);
    var start = irange(r, 0, segCount - 1);
    function paint(from, len) { for (var j = 0; j < len; j++) segs[mod(from + j, segCount)] = 1; }
    if (kind === 'one') {
      paint(start, r() < 0.5 + d * 0.3 ? 2 : 1);
    } else if (kind === 'block') {
      paint(start, Math.max(2, Math.round(segCount * range(r, 0.22, 0.32 + 0.18 * d))));
    } else if (kind === 'two') {
      var len = Math.max(1, Math.round(segCount * range(r, 0.12, 0.18 + 0.1 * d)));
      paint(start, len);
      paint(start + Math.floor(segCount / 2), len);
    } else if (kind === 'gate') {
      // All black except one coloured window.
      var win = Math.max(2, Math.round(segCount * range(r, 0.34 - 0.14 * d, 0.46 - 0.16 * d)));
      for (k = 0; k < segCount; k++) segs[k] = 1;
      for (k = 0; k < win; k++) segs[mod(start + k, segCount)] = 0;
    } else if (kind === 'teeth') {
      // Black and coloured pairs: needs exact timing.
      for (k = 0; k < segCount; k++) segs[k] = Math.floor(k / 2) % 2 === 0 ? 0 : 1;
      if (d < 0.5) segs[mod(start, segCount)] = 0;
    }
    return segs;
  }

  // Weights of ring kinds by difficulty d in [0, 1].
  function kindWeights(d) {
    return [
      ['clear', Math.max(0.08, 0.5 - 0.5 * d)],
      ['one', 0.5 - 0.25 * d],
      ['block', 0.25 + 0.2 * d],
      ['two', d < 0.15 ? 0 : 0.12 + 0.18 * d],
      ['gate', d < 0.3 ? 0 : 0.25 * d],
      ['teeth', d < 0.45 ? 0 : 0.16 * d]
    ];
  }
  function pickKind(r, d) {
    var w = kindWeights(d), sum = 0, i;
    for (i = 0; i < w.length; i++) sum += w[i][1];
    var x = r() * sum;
    for (i = 0; i < w.length; i++) { x -= w[i][1]; if (x <= 0) return w[i][0]; }
    return 'one';
  }

  function generateLevel(n) {
    n = Math.max(1, Math.floor(n));
    var r = mulberry32(seedFor(n));
    var d = difficulty(n);
    var count = ringCount(n);
    var segCount = n < 3 ? 8 : pick(r, n < 8 ? [8, 10] : [8, 10, 12, 12]);
    var pattern = n < 4 ? 'steady' : pick(r, ['steady', 'wave', 'pulse', 'wave']);
    var spin = (1.15 + 0.9 * d + range(r, -0.1, 0.15)) * (r() < 0.5 ? 1 : -1);
    var rings = [];
    var i = 0;
    var offset = range(r, 0, TAU);
    while (i < count) {
      // A section: several rings of one kind, twisted into a spiral.
      var len = irange(r, 4, 7 + Math.round(4 * d));
      var kind = i < 3 ? 'clear' : pickKind(r, d);
      var twist = pick(r, [0, 0.16, -0.16, 0.3, -0.3, 0.45]);
      var speed = 1;
      if (n >= 6 && r() < 0.18 + 0.25 * d) speed = -1;          // counter-rotating section
      else if (n >= 10 && r() < 0.2 * d + 0.08) speed = 1.55;   // fast section
      var proto = blackRing(r, segCount, kind, d);
      offset += range(r, 0.4, 2.2);
      for (var j = 0; j < len && i < count; j++, i++) {
        var segs = kind === 'clear' || i < 3 ? proto.map(function () { return 0; }) : proto.slice();
        // Late levels sometimes add a stray black segment to break the pattern.
        if (kind !== 'clear' && kind !== 'gate' && i >= 3 && r() < 0.15 * d) segs[irange(r, 0, segCount - 1)] = 1;
        rings.push({ segs: fixPassable(segs), offset: offset + j * twist, speed: speed });
      }
    }
    return {
      n: n,
      count: count,
      segCount: segCount,
      pattern: pattern,
      spin: spin,
      shape: n < 3 ? 'disc' : SHAPES[(n + irange(r, 0, 1)) % SHAPES.length],
      palette: (n - 1) % PALETTES,
      hueShift: range(r, -12, 12),
      rings: rings
    };
  }

  // Every ring keeps at least 2 neighbouring coloured segments.
  function fixPassable(segs) {
    var m = segs.length, k;
    for (k = 0; k < m; k++) if (segs[k] === 0 && segs[(k + 1) % m] === 0) return segs;
    var at = 0;
    for (k = 0; k < m; k++) if (segs[k] === 0) { at = k; break; }
    segs[at] = 0; segs[(at + 1) % m] = 0;
    return segs;
  }

  // ---------- game state ----------
  function ringTop(i) { return -i * C.SPACING; }

  function createGame(def) {
    return {
      def: def,
      t: 0,
      y: ringTop(0) + C.BALL_R + 0.8,
      vy: 0,
      top: 0,          // index of the first ring that is still whole
      hold: false,
      danger: 0,       // seconds left while the held ball rests on black (see C.GRACE)
      fire: false,
      fireT: 0,
      meter: 0,
      combo: 0,
      score: 0,
      alive: true,
      won: false
    };
  }

  function progress(s) { return s.def.count ? s.top / s.def.count : 0; }

  // Advance the game by dt seconds. Returns a list of events for sound, haptics and effects.
  function step(s, dt, hold) {
    var ev = [];
    if (!s.alive || s.won) return ev;
    var def = s.def;
    s.t += dt;
    if (s.fire) {
      s.fireT -= dt;
      s.meter = Math.max(0, s.fireT / C.FIRE_TIME);
      if (s.fireT <= 0) { s.fire = false; s.meter = 0; ev.push({ type: 'fire-off' }); }
    } else if (!hold) {
      s.meter = Math.max(0, s.meter - C.METER_DECAY * dt);
    }
    if (hold !== s.hold) {
      s.hold = hold;
      if (!hold) s.combo = 0;
    }
    if (s.danger > 0) {
      var under = segIndexAt(def, s.top, s.t);
      var onBlack = def.rings[s.top].segs[under] === 1;
      s.y = ringTop(s.top) + C.BALL_R;
      if (!hold) {
        s.danger = 0; s.vy = C.V_BOUNCE;
        ev.push({ type: 'bounce', ring: s.top, seg: under, black: onBlack, saved: true });
        return ev;
      }
      if (onBlack) {
        s.danger -= dt;
        if (s.danger > 1e-9) return ev;
        s.danger = 0; s.vy = 0; s.alive = false;
        ev.push({ type: 'die', ring: s.top, seg: under });
        return ev;
      }
      s.danger = 0;   // the ring turned a coloured segment under the ball: smash on
    }
    if (hold) s.vy = -(s.fire ? C.V_FIRE : C.V_HOLD);
    else s.vy -= C.G * dt;
    var ny = s.y + s.vy * dt;

    for (var guard = 0; guard < 8; guard++) {
      var top = ringTop(s.top);
      if (!(s.vy < 0 && ny - C.BALL_R <= top)) break;
      if (s.top >= def.count) {
        s.y = top + C.BALL_R; s.vy = 0; s.won = true;
        ev.push({ type: 'win', score: s.score });
        return ev;
      }
      var seg = segIndexAt(def, s.top, s.t);
      var black = def.rings[s.top].segs[seg] === 1;
      if (!hold) {
        s.y = top + C.BALL_R; s.vy = C.V_BOUNCE;
        ev.push({ type: 'bounce', ring: s.top, seg: seg, black: black });
        return ev;
      }
      if (black && !s.fire) {
        s.y = top + C.BALL_R; s.vy = 0;
        if (C.GRACE > 0) {
          s.danger = C.GRACE;
          ev.push({ type: 'danger', ring: s.top, seg: seg });
        } else {
          s.alive = false;
          ev.push({ type: 'die', ring: s.top, seg: seg });
        }
        return ev;
      }
      s.combo++;
      var pts = (1 + Math.floor(s.combo / 8)) * (s.fire ? 2 : 1);
      s.score += pts;
      ev.push({ type: 'smash', ring: s.top, seg: seg, black: black, fire: s.fire, combo: s.combo, pts: pts });
      s.top++;
      if (!s.fire) {
        s.meter = Math.min(1, s.meter + 1 / C.FIRE_RINGS);
        if (s.meter >= 0.999) { s.fire = true; s.fireT = C.FIRE_TIME; ev.push({ type: 'fire-on' }); }
      }
    }
    s.y = ny;
    return ev;
  }

  // ---------- bot (tests and tuning) ----------
  function cloneState(s) { var c = {}; for (var k in s) c[k] = s[k]; return c; }

  // True when holding for `window` seconds (and then letting go) does not touch black.
  // window models a human who cannot let go faster than that after pressing.
  function safeToHold(s, window, dt) {
    var c = cloneState(s);
    var steps = Math.max(1, Math.ceil(window / dt));
    for (var i = 0; i < steps; i++) {
      step(c, dt, true);
      if (!c.alive || c.danger > 0) return false;
      if (c.won) return true;
    }
    return true;
  }

  function simulate(n, opts) {
    opts = opts || {};
    var dt = opts.dt || 1 / 60;
    var limit = opts.limit || 600;
    var s = createGame(opts.def || generateLevel(n));
    var react = opts.react || 0;   // the bot cannot let go sooner than this after pressing
    var late = opts.late || 0;     // the bot lets go this long after it decides to
    var holdUntil = -1, letGoAt = -1, hold = false;
    while (s.t < limit && s.alive && !s.won) {
      var want = s.t < holdUntil || safeToHold(s, react, dt);
      if (want && s.t >= holdUntil) holdUntil = s.t + react;
      if (want) letGoAt = -1;
      else if (hold && letGoAt < 0) letGoAt = s.t + late;
      hold = want || (hold && s.t < letGoAt - 1e-9);
      step(s, dt, hold);
    }
    return { won: s.won, alive: s.alive, time: Math.round(s.t * 10) / 10, score: s.score, top: s.top, count: s.def.count };
  }

  return {
    C: C,
    TAU: TAU,
    SHAPES: SHAPES,
    PALETTES: PALETTES,
    generateLevel: generateLevel,
    ringCount: ringCount,
    ringTop: ringTop,
    ringAngle: ringAngle,
    segIndexAt: segIndexAt,
    isBlackAt: isBlackAt,
    createGame: createGame,
    step: step,
    progress: progress,
    simulate: simulate,
    safeToHold: safeToHold
  };
});
