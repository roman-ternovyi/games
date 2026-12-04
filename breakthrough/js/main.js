/* Breakthrough – rendering (three.js), input, sound, haptics, saves, Telegram Mini App. */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const E = window.BreakEngine;
const C = E.C;
const TAU = E.TAU;
const $ = (s) => document.querySelector(s);

// ---------- Telegram ----------
const tg = window.Telegram && window.Telegram.WebApp;
const tgv = (v) => { try { return !!(tg && tg.isVersionAtLeast && tg.isVersionAtLeast(v)); } catch (e) { return false; } };
const inTG = !!(tg && tg.initData);
const HUB_URL = '../';

function goHub() { location.href = HUB_URL; }

function setupTelegram() {
  if (!tg) return;
  try { tg.ready(); } catch (e) { /* not in Telegram */ }
  try { tg.expand(); } catch (e) { /* old client */ }
  try { if (tgv('7.7')) tg.disableVerticalSwipes(); } catch (e) { /* old client */ }
  try { tg.onEvent('viewportChanged', resize); } catch (e) { /* old client */ }
  try {
    if (inTG && tgv('6.1')) {
      tg.BackButton.onClick(goHub);
      tg.BackButton.show();
      $('#homeBtn').classList.add('gone');
    }
  } catch (e) { /* old client */ }
}
function tgColors(pal) {
  try { if (inTG && tgv('6.9')) { tg.setHeaderColor(pal.bg[0]); tg.setBackgroundColor(pal.bg[1]); } } catch (e) { /* old client */ }
  try { if (inTG && tgv('7.10')) tg.setBottomBarColor(pal.bg[1]); } catch (e) { /* old client */ }
}

const Hap = {
  last: 0,
  impact(style) {
    if (!Save.data.haptics) return;
    const now = performance.now();
    if (style === 'light' && now - this.last < 70) return;
    this.last = now;
    try {
      if (inTG && tgv('6.1')) tg.HapticFeedback.impactOccurred(style);
      else if (navigator.vibrate) navigator.vibrate(style === 'heavy' ? 30 : 6);
    } catch (e) { /* no haptics */ }
  },
  notify(type) {
    if (!Save.data.haptics) return;
    try {
      if (inTG && tgv('6.1')) tg.HapticFeedback.notificationOccurred(type);
      else if (navigator.vibrate) navigator.vibrate(type === 'error' ? [30, 50, 30] : 40);
    } catch (e) { /* no haptics */ }
  }
};

// ---------- language ----------
const UK = {
  title: 'Прорив',
  tagline: 'Пробий вежу до самого низу',
  rules: 'Тримай палець на екрані – кулька пробиває кольорові диски. <b>Чорні не чіпай!</b> Довгий прорив запалює кульку: вогняна кулька пробиває навіть чорне.',
  play: 'Грати',
  level: 'Рівень',
  best: 'Рекорд',
  hint: 'Тримай, щоб пробивати',
  dead: 'Ой! Чорний диск',
  retry: 'Ще раз',
  win: 'Рівень пройдено!',
  next: 'Далі',
  newBest: 'Новий рекорд!',
  score: 'Очки',
  games: 'Усі ігри'
};
const EN = {
  title: 'Breakthrough',
  tagline: 'Smash the tower to the bottom',
  rules: 'Hold your finger on the screen and the ball smashes coloured discs. <b>Avoid the black ones!</b> A long smash sets the ball on fire: a fireball breaks even black discs.',
  play: 'Play',
  level: 'Level',
  best: 'Best',
  hint: 'Hold to smash',
  dead: 'Oops! A black disc',
  retry: 'Try again',
  win: 'Level complete!',
  next: 'Next',
  newBest: 'New best!',
  score: 'Score',
  games: 'All games'
};
let langCode = '';
try { langCode = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.language_code) || navigator.language || ''; } catch (e) { /* none */ }
const qLang = (location.search.match(/[?&]lang=(\w+)/) || [])[1];
if (qLang) langCode = qLang;
const T = /^en/i.test(langCode) ? EN : UK;
document.documentElement.lang = T === EN ? 'en' : 'uk';
document.title = T.title;

// ---------- save (Telegram CloudStorage + localStorage) ----------
const SAVE_KEY = 'breakthrough_v1';
const Save = {
  data: { level: 1, best: 0, sound: true, haptics: true },
  load(done) {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { /* private mode */ }
    if (local) Object.assign(this.data, local);
    if (inTG && tgv('6.9') && tg.CloudStorage) {
      let finished = false;
      const finish = () => { if (!finished) { finished = true; done(); } };
      setTimeout(finish, 1500);
      try {
        tg.CloudStorage.getItem(SAVE_KEY, (err, val) => {
          try {
            const remote = !err && val ? JSON.parse(val) : null;
            if (remote && (remote.level || 1) >= this.data.level) Object.assign(this.data, remote);
          } catch (e) { /* bad data */ }
          finish();
        });
      } catch (e) { finish(); }
    } else done();
  },
  store() {
    const s = JSON.stringify(this.data);
    try { localStorage.setItem(SAVE_KEY, s); } catch (e) { /* private mode */ }
    if (inTG && tgv('6.9') && tg.CloudStorage) {
      try { tg.CloudStorage.setItem(SAVE_KEY, s); } catch (e) { /* offline */ }
    }
  }
};

// ---------- sound (WebAudio, no files) ----------
const Sfx = {
  ctx: null,
  noiseBuf: null,
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  },
  ok() { return Save.data.sound && this.ctx && this.ctx.state === 'running'; },
  tone(freq, dur, type, vol, slideTo, delay) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, freq, vol, q) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1.2;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t); src.stop(t + dur + 0.02);
  },
  bounce() { this.tone(150, 0.12, 'sine', 0.22, 70); },
  smash(combo, fire) {
    const semi = Math.min(combo, 26);
    const f = 330 * Math.pow(2, semi / 12);
    this.noise(0.09, fire ? 900 : 2200, 0.28, 0.9);
    this.tone(f, 0.08, 'triangle', 0.13, f * 1.06);
  },
  fireOn() { this.tone(200, 0.45, 'sawtooth', 0.09, 900); this.noise(0.4, 700, 0.18, 0.6); },
  die() { this.noise(0.3, 400, 0.4, 0.7); this.tone(320, 0.5, 'square', 0.1, 60); },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.16, null, i * 0.09)); }
};

// ---------- palettes ----------
const PALETTES = [
  { bg: ['#9be7ff', '#5b8cff'], ring: '#ff7a59', pole: '#f4f7ff', ball: '#ff3d6e', black: '#25222e' },
  { bg: ['#ffd1e8', '#b57bff'], ring: '#2ec4b6', pole: '#fff4fb', ball: '#ff9f1c', black: '#251f2e' },
  { bg: ['#e6ffb8', '#4fc38a'], ring: '#7a5cff', pole: '#ffffff', ball: '#ff4f5a', black: '#1f2a26' },
  { bg: ['#ffe0a3', '#ff6f61'], ring: '#1fa2ff', pole: '#fff8ec', ball: '#7b3cff', black: '#2b2122' },
  { bg: ['#4b3c9a', '#120d2e'], ring: '#ffd23f', pole: '#d9d3ff', ball: '#00e5ff', black: '#0c0a18' },
  { bg: ['#b5fffc', '#0f8ea8'], ring: '#ff9f1c', pole: '#f0ffff', ball: '#ff4f8b', black: '#1b2730' },
  { bg: ['#ffc2d1', '#c2185b'], ring: '#3ddc97', pole: '#fff0f5', ball: '#ffe14d', black: '#2a1620' },
  { bg: ['#f0f6ff', '#a8c0ff'], ring: '#ff4f9a', pole: '#ffffff', ball: '#3d5afe', black: '#23243a' }
];

// ---------- three.js scene ----------
const canvas = $('#scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (e) {
  const el = $('#loadErr');
  el.textContent = T === EN ? 'This device cannot show 3D graphics (WebGL is off).' : 'Цей пристрій не показує 3D-графіку (WebGL вимкнено).';
  el.classList.remove('hidden');
  window.__breakthrough = { failed: true };
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 120);
scene.add(new THREE.AmbientLight(0xffffff, 1.35));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 7, 6);
scene.add(sun);
const rim = new THREE.DirectionalLight(0xffffff, 0.6);
rim.position.set(-5, 2, -3);
scene.add(rim);

const R_IN = 0.44;
const R_OUT = 2.05;
const POLE_R = 0.4;
const THICK = 0.14;
const BEVEL = 0.045;

let camDist = 9;
function resize() {
  const w = window.innerWidth;
  const h = (tg && tg.viewportStableHeight) || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Keep the whole ring width on narrow phone screens.
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camDist = Math.max(8.2, 2.75 / (half * camera.aspect));
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// Outer edge of a ring at local angle phi, for each shape.
function outerRadius(shape, phi, segCount) {
  const segA = TAU / segCount;
  switch (shape) {
    case 'petal': {
      const f = ((phi % segA) + segA) % segA / segA;
      return R_OUT * (0.84 + 0.16 * Math.sin(Math.PI * f));
    }
    case 'square': return polygon(4, phi, R_OUT * 0.92);
    case 'hex': return polygon(6, phi, R_OUT);
    case 'gear': return R_OUT * (0.93 + 0.07 * Math.tanh(4 * Math.cos(phi * 18)));
    case 'star': return R_OUT * (0.78 + 0.22 * Math.pow(Math.abs(Math.cos(phi * 2.5)), 1.6));
    default: return R_OUT;
  }
}
function polygon(n, phi, R) {
  const a = TAU / n;
  const x = (((phi + a / 2) % a) + a) % a - a / 2;
  return R * Math.cos(Math.PI / n) / Math.cos(x);
}

// One geometry per segment index, shared by all rings of a level.
function buildSegmentGeometries(def) {
  const n = def.segCount;
  const segA = TAU / n;
  const gap = def.shape === 'petal' ? 0.05 : 0.022;
  const geos = [];
  for (let k = 0; k < n; k++) {
    const a0 = k * segA + gap / 2;
    const a1 = (k + 1) * segA - gap / 2;
    const steps = 14;
    const shape = new THREE.Shape();
    for (let s = 0; s <= steps; s++) {
      const phi = a0 + (a1 - a0) * (s / steps);
      const r = outerRadius(def.shape, phi, n);
      const x = r * Math.sin(phi), y = r * Math.cos(phi);
      if (s === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    for (let s = steps; s >= 0; s--) {
      const phi = a0 + (a1 - a0) * (s / steps);
      shape.lineTo(R_IN * Math.sin(phi), R_IN * Math.cos(phi));
    }
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: THICK, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL * 0.8, bevelSegments: 2, curveSegments: 4
    });
    g.rotateX(Math.PI / 2);          // shape (x, y) -> world (x, z), extrusion goes down
    g.translate(0, -BEVEL, 0);       // top surface at y = 0
    g.computeVertexNormals();
    geos.push(g);
  }
  return geos;
}

const ballMat = new THREE.MeshPhongMaterial({ color: 0xff3d6e, shininess: 90, specular: 0x777777 });
const ball = new THREE.Mesh(new THREE.SphereGeometry(C.BALL_R, 32, 20), ballMat);
scene.add(ball);

const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false });
const blob = new THREE.Mesh(new THREE.CircleGeometry(C.BALL_R * 1.05, 24), shadowMat);
blob.rotation.x = -Math.PI / 2;
scene.add(blob);

const splatGeo = new THREE.CircleGeometry(0.2, 18);
splatGeo.rotateX(-Math.PI / 2);
const trailGeo = new THREE.SphereGeometry(C.BALL_R * 0.8, 10, 8);
const bitGeo = new THREE.IcosahedronGeometry(0.07, 0);
const confettiGeo = new THREE.PlaneGeometry(0.16, 0.1);

// Level objects, rebuilt for each level.
let level = null;   // { def, pal, geos, rings[], ringMats[], blackMat, splatMat, pole, base }

function disposeLevel() {
  if (!level) return;
  level.rings.forEach((g) => { if (g) scene.remove(g); });
  level.geos.forEach((g) => g.dispose());
  level.ringMats.forEach((m) => m.dispose());
  level.blackMat.dispose();
  level.splatMat.dispose();
  scene.remove(level.pole); level.pole.geometry.dispose(); level.pole.material.dispose();
  scene.remove(level.base); level.base.geometry.dispose(); level.base.material.dispose();
  level = null;
}

function ringColor(pal, def, i) {
  const c = new THREE.Color(pal.ring);
  const hsl = {};
  c.getHSL(hsl);
  const h = hsl.h + (def.hueShift + 18 * Math.sin(i * 0.16)) / 360;
  const l = Math.min(0.72, Math.max(0.38, hsl.l + 0.06 * Math.sin(i * 0.37)));
  c.setHSL(((h % 1) + 1) % 1, hsl.s, l);
  return c;
}

function buildLevel(def) {
  disposeLevel();
  const pal = PALETTES[def.palette % PALETTES.length];
  const geos = buildSegmentGeometries(def);
  const blackMat = new THREE.MeshPhongMaterial({ color: pal.black, shininess: 110, specular: 0x8888aa });
  const ringMats = [];
  const rings = [];
  for (let i = 0; i < def.count; i++) {
    const mat = new THREE.MeshPhongMaterial({ color: ringColor(pal, def, i), shininess: 55, specular: 0x444444 });
    ringMats.push(mat);
    const g = new THREE.Group();
    g.position.y = E.ringTop(i);
    def.rings[i].segs.forEach((b, k) => {
      const m = new THREE.Mesh(geos[k], b ? blackMat : mat);
      m.userData.k = k;
      g.add(m);
    });
    g.userData.splats = 0;
    g.visible = false;
    scene.add(g);
    rings.push(g);
  }
  const bottom = E.ringTop(def.count);
  const poleTop = 8;
  const poleLen = poleTop - (bottom - 0.34);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(POLE_R, POLE_R, poleLen, 32),
    new THREE.MeshPhongMaterial({ color: pal.pole, shininess: 40, specular: 0x333333 })
  );
  pole.position.y = poleTop - poleLen / 2;
  scene.add(pole);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(R_OUT + 0.1, R_OUT + 0.1, 0.34, 48),
    new THREE.MeshPhongMaterial({ color: 0xffd34d, emissive: 0x3a2a00, shininess: 120, specular: 0xffffff })
  );
  base.position.y = bottom - 0.17;
  scene.add(base);
  const splatMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(pal.ball).multiplyScalar(0.8), transparent: true, opacity: 0.9, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2
  });
  ballMat.color.set(pal.ball);
  ballMat.emissive.set(0x000000);
  document.documentElement.style.setProperty('--bg1', pal.bg[0]);
  document.documentElement.style.setProperty('--bg2', pal.bg[1]);
  document.documentElement.style.setProperty('--accent', pal.ball);
  tgColors(pal);
  level = { def, pal, geos, rings, ringMats, blackMat, splatMat, pole, base };
}

// ---------- effects ----------
const flying = [];   // shards, bits, trail, confetti: { obj, v, w, life, max, g, fade, mat }

function addFlying(obj, o) {
  scene.add(obj);
  flying.push(Object.assign({ obj, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0, max: 0.7, g: 16, fade: true, shrink: false }, o));
}

function breakRing(i, onFire) {
  const g = level && level.rings[i];
  if (!g) return;
  level.rings[i] = null;
  const kids = g.children.slice();
  g.updateMatrixWorld(true);
  kids.forEach((m) => {
    if (m.userData.k === undefined) { g.remove(m); return; }   // splat
    const mat = m.material.clone();
    mat.transparent = true;
    if (onFire) mat.emissive = new THREE.Color(0xff5a00);
    m.material = mat;
    scene.attach(m);
    const mid = (m.userData.k + 0.5) * TAU / level.def.segCount + g.rotation.y;
    const dir = new THREE.Vector3(Math.sin(mid), 0, Math.cos(mid));
    const v = dir.multiplyScalar(2.6 + Math.random() * 2.2);
    v.y = 1.2 + Math.random() * 2.4;
    const w = new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 9);
    addFlying(m, { v, w, max: 0.6 + Math.random() * 0.2, g: 14, mat });
  });
  scene.remove(g);
}

function addSplat(i) {
  const g = level && level.rings[i];
  if (!g || g.userData.splats >= 5) return;
  g.userData.splats++;
  const s = new THREE.Mesh(splatGeo, level.splatMat);
  const phi = -g.rotation.y;
  s.position.set(C.BALL_DIST * Math.sin(phi), 0.008, C.BALL_DIST * Math.cos(phi));
  const k = 0.75 + Math.random() * 0.6;
  s.scale.set(k, 1, k * (0.8 + Math.random() * 0.4));
  s.rotation.y = Math.random() * TAU;
  g.add(s);
}

function burstBall() {
  for (let i = 0; i < 14; i++) {
    const mat = new THREE.MeshPhongMaterial({ color: ballMat.color, transparent: true });
    const m = new THREE.Mesh(bitGeo, mat);
    m.position.copy(ball.position);
    const a = Math.random() * TAU;
    const v = new THREE.Vector3(Math.cos(a) * (1.5 + Math.random() * 2.5), 2 + Math.random() * 3, Math.sin(a) * (1.5 + Math.random() * 2.5));
    addFlying(m, { v, w: new THREE.Vector3(5, 7, 3), max: 0.9, g: 12, mat });
  }
}

function trailPuff() {
  const mat = new THREE.MeshBasicMaterial({ color: Math.random() < 0.5 ? 0xff7a00 : 0xffc400, transparent: true, opacity: 0.85, depthWrite: false });
  const m = new THREE.Mesh(trailGeo, mat);
  m.position.copy(ball.position);
  m.position.x += (Math.random() - 0.5) * 0.12;
  addFlying(m, { v: new THREE.Vector3(0, 1.4, 0), max: 0.28, g: 0, mat, shrink: true });
}

function confetti() {
  const colors = [0xff3d6e, 0xffd23f, 0x2ec4b6, 0x7a5cff, 0xff9f1c, 0x3ddc97, 0xffffff];
  for (let i = 0; i < 70; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true });
    const m = new THREE.Mesh(confettiGeo, mat);
    m.position.set((Math.random() - 0.5) * 2, ball.position.y + 0.4, C.BALL_DIST * 0.6 + (Math.random() - 0.5));
    const v = new THREE.Vector3((Math.random() - 0.5) * 7, 5 + Math.random() * 5, (Math.random() - 0.2) * 4);
    const w = new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10);
    addFlying(m, { v, w, max: 1.6 + Math.random() * 0.6, g: 9, mat });
  }
}

function updateFlying(dt) {
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i];
    f.life += dt;
    f.v.y -= f.g * dt;
    f.obj.position.addScaledVector(f.v, dt);
    f.obj.rotation.x += f.w.x * dt;
    f.obj.rotation.y += f.w.y * dt;
    f.obj.rotation.z += f.w.z * dt;
    const k = Math.min(1, f.life / f.max);
    if (f.fade && f.mat) f.mat.opacity = (f.shrink ? 0.85 : 1) * (1 - k * k);
    if (f.shrink) f.obj.scale.setScalar(1 - 0.7 * k);
    if (f.life >= f.max) {
      scene.remove(f.obj);
      if (f.mat) f.mat.dispose();
      flying.splice(i, 1);
    }
  }
}

// ---------- HUD ----------
const scoreEl = $('#score');
const barEl = $('#bar');
const meterEl = $('#meter');
const meterFill = $('#meterFill');
const hintEl = $('#hint');
let shownScore = -1;

function hud() {
  if (!game) return;
  if (game.score !== shownScore) {
    shownScore = game.score;
    scoreEl.textContent = game.score;
    scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump');
  }
  barEl.style.width = (E.progress(game) * 100).toFixed(1) + '%';
  meterFill.style.height = (game.meter * 100).toFixed(1) + '%';
  const fire = game.fire && mode === 'play';
  meterEl.classList.toggle('fire', fire);
  $('#flash').classList.toggle('on', fire);
}

const ICON_HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
const ICON_SOUND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 010 7"/><path d="M19 6a8.5 8.5 0 010 12"/></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';

function soundIcon() {
  const b = $('#soundBtn');
  b.innerHTML = Save.data.sound ? ICON_SOUND : ICON_MUTE;
  b.classList.toggle('off', !Save.data.sound);
}

// ---------- screens ----------
const overlay = $('#overlay');
const card = $('#card');
let overlayReadyAt = 0;

function showOverlay(html, delayMs) {
  card.innerHTML = html;
  overlay.classList.remove('hidden');
  overlayReadyAt = performance.now() + (delayMs || 0);
  card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
}
function hideOverlay() { overlay.classList.add('hidden'); }

const LOGO = '<svg class="logo" viewBox="0 0 120 120" aria-hidden="true">' +
  '<defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffb3c7"/><stop offset="1" stop-color="#ff3d6e"/></linearGradient></defs>' +
  '<rect x="54" y="8" width="12" height="108" rx="6" fill="#e3e1f0"/>' +
  '<ellipse cx="60" cy="44" rx="46" ry="11" fill="#ff7a59"/><ellipse cx="60" cy="41" rx="46" ry="11" fill="#ffa07f"/>' +
  '<path d="M60 41 L104 37 A46 11 0 0 1 96 47 Z" fill="#25222e"/>' +
  '<ellipse cx="60" cy="74" rx="46" ry="11" fill="#1fa2ff"/><ellipse cx="60" cy="71" rx="46" ry="11" fill="#6cc4ff"/>' +
  '<ellipse cx="60" cy="104" rx="46" ry="11" fill="#7a5cff"/><ellipse cx="60" cy="101" rx="46" ry="11" fill="#a38cff"/>' +
  '<path d="M18 66 l10 -6 l4 8 l9 -3" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>' +
  '<circle cx="60" cy="22" r="12" fill="url(#lg)"/><circle cx="56" cy="18" r="3.5" fill="#fff" opacity=".8"/></svg>';

function showStart() {
  mode = 'menu';
  showOverlay(LOGO + '<h1>' + T.title + '</h1>' +
    '<div class="sub">' + T.level + ' ' + Save.data.level + (Save.data.best ? ' · ' + T.best + ' ' + Save.data.best : '') + '</div>' +
    '<p>' + T.rules + '</p>' +
    '<button class="btn" data-act="play">' + T.play + '</button>' +
    (inTG ? '' : '<button class="btn plain" data-act="hub">' + T.games + '</button>'));
}

function pctRing(p) {
  const r = 46, len = 2 * Math.PI * r;
  return '<div class="ring-pct"><svg viewBox="0 0 110 110"><circle cx="55" cy="55" r="' + r + '" stroke="#ecebf3" stroke-width="12" fill="none"/>' +
    '<circle cx="55" cy="55" r="' + r + '" stroke="var(--accent)" stroke-width="12" fill="none" stroke-linecap="round" stroke-dasharray="' +
    (len * p).toFixed(1) + ' ' + len.toFixed(1) + '"/></svg><b>' + Math.round(p * 100) + '%</b></div>';
}

function showDead(p, score, isBest) {
  showOverlay('<h2>' + T.dead + '</h2>' + pctRing(p) +
    '<div class="sub">' + T.level + ' ' + level.def.n + '</div>' +
    '<div class="sub">' + T.score + ' ' + score + (isBest ? ' · ' + T.newBest : ' · ' + T.best + ' ' + Save.data.best) + '</div>' +
    '<button class="btn" data-act="retry">' + T.retry + '</button>', 450);
}

function showWin(n, score, isBest) {
  showOverlay('<h2>' + T.win + '</h2>' +
    '<div class="big">' + score + '</div>' +
    '<div class="sub">' + T.level + ' ' + n + (isBest ? ' · ' + T.newBest : ' · ' + T.best + ' ' + Save.data.best) + '</div>' +
    '<button class="btn" data-act="next">' + T.next + '</button>', 350);
}

overlay.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || performance.now() < overlayReadyAt) return;
  Sfx.unlock();
  Hap.impact('light');
  const act = b.dataset.act;
  if (act === 'play') { hideOverlay(); mode = 'play'; showHint(); }
  else if (act === 'retry') { startLevel(Save.data.level, 0); mode = 'play'; hideOverlay(); showHint(); }
  else if (act === 'next') { startLevel(Save.data.level, runScore); mode = 'play'; hideOverlay(); showHint(); }
  else if (act === 'hub') goHub();
});

$('#homeBtn').innerHTML = ICON_HOME;
$('#homeBtn').setAttribute('aria-label', T.games);
$('#homeBtn').addEventListener('click', goHub);
$('#soundBtn').addEventListener('click', () => {
  Save.data.sound = !Save.data.sound;
  Save.store();
  soundIcon();
  Sfx.unlock();
});

function showHint() {
  if (level.def.n <= 2 && game.top === 0) { hintEl.textContent = T.hint; hintEl.classList.remove('hidden'); }
}

// ---------- game flow ----------
let game = null;
let mode = 'menu';        // menu | play | dead | win
let holding = false;
let runScore = 0;
let camY = 0;
let shake = 0;
let squash = 0;
let trailTimer = 0;

function startLevel(n, score) {
  const def = E.generateLevel(n);
  buildLevel(def);
  for (let i = flying.length - 1; i >= 0; i--) { scene.remove(flying[i].obj); if (flying[i].mat) flying[i].mat.dispose(); }
  flying.length = 0;
  game = E.createGame(def);
  game.score = score || 0;
  shownScore = -1;
  ball.visible = true;
  ball.scale.set(1, 1, 1);
  camY = E.ringTop(0);
  holding = false;
  $('#lvA').textContent = n;
  $('#lvB').textContent = n + 1;
  $('#lvB').classList.remove('done');
  hintEl.classList.add('hidden');
  hud();
}

function handle(events) {
  for (const ev of events) {
    if (ev.type === 'bounce') {
      squash = 1;
      addSplat(ev.ring);
      Sfx.bounce();
    } else if (ev.type === 'smash') {
      breakRing(ev.ring, ev.fire);
      Sfx.smash(ev.combo, ev.fire);
      Hap.impact(ev.fire ? 'medium' : 'light');
      hintEl.classList.add('hidden');
    } else if (ev.type === 'fire-on') {
      Sfx.fireOn();
      Hap.impact('heavy');
    } else if (ev.type === 'fire-off') {
      ballMat.emissive.set(0x000000);
    } else if (ev.type === 'die') {
      mode = 'dead';
      ballMat.emissive.set(0x000000);
      holding = false;
      ball.visible = false;
      burstBall();
      shake = 0.35;
      Sfx.die();
      Hap.notify('error');
      const isBest = game.score > Save.data.best;
      if (isBest) Save.data.best = game.score;
      Save.store();
      const p = E.progress(game), sc = game.score;
      setTimeout(() => showDead(p, sc, isBest), 650);
    } else if (ev.type === 'win') {
      mode = 'win';
      ballMat.emissive.set(0x000000);
      holding = false;
      squash = 1;
      confetti();
      Sfx.win();
      Hap.notify('success');
      const n = level.def.n;
      runScore = game.score;
      const isBest = game.score > Save.data.best;
      if (isBest) Save.data.best = game.score;
      Save.data.level = n + 1;
      Save.store();
      $('#lvB').classList.add('done');
      setTimeout(() => showWin(n, runScore, isBest), 900);
    }
  }
}

// ---------- input ----------
function press(e) {
  if (e && e.cancelable) e.preventDefault();
  Sfx.unlock();
  if (mode === 'play') holding = true;
}
function release() { holding = false; }
canvas.addEventListener('pointerdown', press);
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
window.addEventListener('blur', release);
document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'ArrowDown') {
    e.preventDefault();
    if (!overlay.classList.contains('hidden')) {
      const b = card.querySelector('[data-act]');
      if (b && !e.repeat) b.click();
      return;
    }
    press();
  }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'ArrowDown') release(); });

// ---------- loop ----------
let last = performance.now();
const SUB = 1 / 120;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!game || !level) return;

  if (mode === 'play' || mode === 'menu') {
    const steps = Math.max(1, Math.ceil(dt / SUB));
    const h = mode === 'play' && holding;
    for (let i = 0; i < steps && (mode === 'play' || mode === 'menu'); i++) handle(E.step(game, dt / steps, h));
  }

  // Rings near the camera turn and show; the rest stay hidden.
  const def = level.def;
  const from = Math.max(0, game.top - 1), to = Math.min(def.count - 1, game.top + 24);
  for (let i = Math.max(0, game.top - 3); i < def.count; i++) {
    const g = level.rings[i];
    if (!g) continue;
    const vis = i >= from && i <= to;
    g.visible = vis;
    if (vis) g.rotation.y = E.ringAngle(def, i, game.t);
    else if (i > to) break;
  }

  // Ball, squash on bounce, blob shadow on the ring below.
  ball.position.set(0, game.y, C.BALL_DIST);
  squash = Math.max(0, squash - dt * 7);
  const sq = Math.sin(squash * Math.PI) * 0.28;
  ball.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
  const topY = E.ringTop(Math.min(game.top, def.count));
  const hgt = Math.max(0, game.y - C.BALL_R - topY);
  blob.visible = ball.visible;
  blob.position.set(0, topY + 0.012, C.BALL_DIST);
  blob.scale.setScalar(Math.max(0.35, 1 - hgt * 0.5));
  shadowMat.opacity = 0.24 * Math.max(0.3, 1 - hgt * 0.6);

  if (game.fire && mode === 'play') {
    ballMat.emissive.setRGB(0.9, 0.3 + 0.1 * Math.sin(now / 40), 0);
    trailTimer -= dt;
    if (trailTimer <= 0) { trailTimer = 0.018; trailPuff(); }
  }

  updateFlying(dt);
  hud();

  // Camera follows the top whole ring.
  camY += (topY - camY) * Math.min(1, dt * 7);
  shake = Math.max(0, shake - dt);
  const sx = shake ? (Math.random() - 0.5) * shake * 0.6 : 0;
  const sy = shake ? (Math.random() - 0.5) * shake * 0.6 : 0;
  camera.position.set(sx, camY + 0.5 + camDist * 0.44 + sy, camDist * 0.9);
  camera.lookAt(0, camY - 1.9, 0);
  renderer.render(scene, camera);
}

// ---------- start ----------
function boot() {
  setupTelegram();
  resize();
  soundIcon();
  Save.load(() => {
    startLevel(Save.data.level, 0);
    showStart();
    requestAnimationFrame((t) => { last = t; frame(t); });
  });
}

window.__breakthrough = { get game() { return game; }, get mode() { return mode; }, startLevel, setHold: (v) => { holding = v; } };
boot();
