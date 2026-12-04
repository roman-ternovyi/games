// Run: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../breakthrough/js/engine.js');

// A level with one ring kind, so a test controls what lies under the ball.
function fixedLevel(segsList, spin) {
  return {
    n: 1, count: segsList.length, segCount: segsList[0].length, pattern: 'steady',
    spin: spin === undefined ? 0 : spin, shape: 'disc', palette: 0, hueShift: 0,
    rings: segsList.map((segs) => ({ segs, offset: 0, speed: 1 }))
  };
}
function run(s, seconds, hold) {
  const events = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    events.push(...E.step(s, 1 / 60, hold));
    if (!s.alive || s.won) break;
  }
  return events;
}

test('a level number always gives the same level', () => {
  assert.deepEqual(E.generateLevel(17), E.generateLevel(17));
  assert.notDeepEqual(E.generateLevel(17), E.generateLevel(18));
});

test('levels grow longer up to a cap', () => {
  assert.equal(E.generateLevel(1).count, 28);
  assert.ok(E.generateLevel(10).count > E.generateLevel(5).count);
  assert.equal(E.generateLevel(500).count, 150);
});

test('every ring has two neighbouring coloured segments; the first three are clear', () => {
  for (let n = 1; n <= 80; n++) {
    const d = E.generateLevel(n);
    assert.equal(d.rings.length, d.count);
    d.rings.forEach((ring, i) => {
      const m = ring.segs.length;
      const ok = ring.segs.some((v, k) => v === 0 && ring.segs[(k + 1) % m] === 0);
      assert.ok(ok, `level ${n} ring ${i} has no passable window`);
      if (i < 3) assert.ok(ring.segs.every((v) => v === 0), `level ${n} ring ${i} is not clear`);
    });
  }
});

test('later levels have more black segments', () => {
  const share = (n) => {
    const d = E.generateLevel(n);
    let black = 0, all = 0;
    d.rings.forEach((r) => { r.segs.forEach((v) => { black += v; all++; }); });
    return black / all;
  };
  const early = (share(1) + share(2) + share(3)) / 3;
  const late = (share(30) + share(31) + share(32)) / 3;
  assert.ok(late > early + 0.1, `early ${early.toFixed(2)} late ${late.toFixed(2)}`);
});

test('the segment under the ball follows the ring rotation', () => {
  const d = fixedLevel([[0, 0, 0, 0, 0, 0, 0, 0]], 0);
  const a = E.TAU / 8;
  d.rings[0].offset = 0;
  assert.equal(E.segIndexAt(d, 0, 0), 0);
  d.rings[0].offset = -a * 2.5;   // ring turned back by 2.5 segments: segment 2 is under the ball
  assert.equal(E.segIndexAt(d, 0, 0), 2);
  d.rings[0].offset = a * 0.5;    // turned forward: the last segment is under the ball
  assert.equal(E.segIndexAt(d, 0, 0), 7);
});

test('the ball bounces on any ring while the player does not hold', () => {
  const s = E.createGame(fixedLevel([[1, 1, 1, 1, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]]));
  const ev = run(s, 3, false);
  assert.ok(ev.filter((e) => e.type === 'bounce').length >= 2);
  assert.ok(s.alive);
  assert.equal(s.top, 0);
});

test('holding smashes coloured rings and wins at the base', () => {
  const s = E.createGame(fixedLevel([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]));
  const ev = run(s, 3, true);
  assert.equal(ev.filter((e) => e.type === 'smash').length, 3);
  assert.ok(s.won);
  assert.equal(s.score, 3);
});

test('holding into a black segment ends the run', () => {
  const s = E.createGame(fixedLevel([[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0]]));
  const ev = run(s, 3, true);
  assert.equal(s.alive, false);
  assert.equal(s.top, 1);
  assert.equal(ev[ev.length - 1].type, 'die');
});

test('a long hold turns on fire mode, and fire smashes black rings', () => {
  const clear = Array.from({ length: E.C.FIRE_RINGS }, () => [0, 0, 0, 0]);
  const s = E.createGame(fixedLevel([...clear, [1, 1, 1, 1], [1, 1, 1, 1], [0, 0, 0, 0]]));
  const ev = run(s, 5, true);
  assert.ok(ev.some((e) => e.type === 'fire-on'));
  assert.ok(ev.some((e) => e.type === 'smash' && e.black));
  assert.ok(s.won, 'the fireball should reach the base');
});

test('fire mode ends after its time', () => {
  const s = E.createGame(fixedLevel([[0, 0, 0, 0]]));
  s.fire = true; s.fireT = 0.5;
  const ev = run(s, 0.6, false);
  assert.ok(ev.some((e) => e.type === 'fire-off'));
  assert.equal(s.fire, false);
});

test('a bot that looks at the next ring wins levels 1-60', () => {
  for (let n = 1; n <= 60; n++) {
    const res = E.simulate(n, { limit: 400 });
    assert.ok(res.won, `level ${n}: ${JSON.stringify(res)}`);
  }
});

test('a bot with human reaction time (0.12 s) still wins most levels', () => {
  let wins = 0;
  for (let n = 1; n <= 40; n++) if (E.simulate(n, { limit: 400, react: 0.12 }).won) wins++;
  assert.ok(wins >= 30, `wins ${wins}/40`);
});

// ---------- grace: time to let go after the ball touches black ----------

// Hold until the ball touches black, keep holding for `late` seconds, then let go.
function lateRelease(late, dt) {
  const s = E.createGame(fixedLevel([[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0]]));
  const events = [];
  let touchedAt = -1;
  for (let i = 0; i < 600 && s.alive && !s.won; i++) {
    const hold = touchedAt < 0 || s.t - touchedAt < late - 1e-9;
    const ev = E.step(s, dt, hold);
    events.push(...ev);
    if (touchedAt < 0 && ev.some((e) => e.type === 'danger')) touchedAt = s.t;
    if (touchedAt >= 0 && s.t - touchedAt > 0.5) break;
  }
  return { s, events, touchedAt };
}

test('the held ball stops on black and waits for the player to let go', () => {
  for (const dt of [1 / 60, 1 / 120, 1 / 30]) {
    const { s, events } = lateRelease(0.1, dt);
    assert.ok(events.some((e) => e.type === 'danger'), `dt ${dt}: no danger event`);
    assert.ok(s.alive, `dt ${dt}: letting go 0.1 s late killed the ball`);
    assert.ok(events.some((e) => e.type === 'bounce' && e.saved), `dt ${dt}: no saved bounce`);
    assert.equal(s.top, 1, 'the black ring stays whole');
  }
});

test('holding on black longer than the grace ends the run', () => {
  const s = E.createGame(fixedLevel([[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0]]));
  let touchedAt = -1, diedAt = -1;
  for (let i = 0; i < 600 && s.alive; i++) {
    const ev = E.step(s, 1 / 120, true);
    if (ev.some((e) => e.type === 'danger')) touchedAt = s.t;
    if (ev.some((e) => e.type === 'die')) diedAt = s.t;
  }
  assert.ok(touchedAt > 0 && diedAt > 0);
  const waited = diedAt - touchedAt;
  assert.ok(Math.abs(waited - E.C.GRACE) < 0.02, `died ${waited.toFixed(3)} s after touching black`);
});

test('a coloured segment that turns under the resting ball lets it smash on', () => {
  // Half black: the ball lands on black, then the turning ring brings colour under it.
  const d = fixedLevel([[0, 0, 0, 0], [1, 0, 0, 0], [0, 0, 0, 0]], 1);
  const a = E.TAU / 4;
  d.rings[1].offset = -0.02 + a * 0;   // segment 0 under the ball at t = 0
  const s = E.createGame(d);
  s.y = E.ringTop(1) + E.C.BALL_R + 0.01;
  s.top = 1;
  s.t = 0;
  // Spin 1 rad/s: the black segment leaves the ball after about 0.02 s, well inside the grace.
  const ev = run(s, 0.5, true);
  assert.ok(ev.some((e) => e.type === 'danger'));
  assert.ok(ev.some((e) => e.type === 'smash' && e.ring === 1), 'the ball should break the ring');
  assert.ok(s.alive);
});

test('a bot that lets go 0.1 s late survives with the grace and dies without it', () => {
  let withGrace = 0, without = 0;
  for (let n = 1; n <= 40; n++) if (E.simulate(n, { limit: 400, late: 0.1 }).won) withGrace++;
  const keep = E.C.GRACE;
  E.C.GRACE = 0;
  try {
    for (let n = 1; n <= 40; n++) if (E.simulate(n, { limit: 400, late: 0.1 }).won) without++;
  } finally { E.C.GRACE = keep; }
  assert.ok(withGrace >= 38, `with grace: ${withGrace}/40`);
  assert.ok(without <= 10, `without grace: ${without}/40`);
});
