/* Hex Cascade – canvas rendering, input, animations, sound, haptics, saves, Telegram Mini App.
   The rules live in js/engine.js (window.HexEngine). An action changes the engine state at once
   and returns events; this file plays the events one by one on a copy of the board (V). */
const E = window.HexEngine;
const $ = (s) => document.querySelector(s);
const SQ3 = Math.sqrt(3);
const K = 0.8;                 // vertical squash of the board (we look at it from above at an angle)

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
  try { if (inTG && tgv('6.9')) { tg.setHeaderColor('#9be4ff'); tg.setBackgroundColor('#52b6f4'); } } catch (e) { /* old client */ }
  try { if (inTG && tgv('7.10')) tg.setBottomBarColor('#0f0b2c'); } catch (e) { /* old client */ }
}

// the browser refuses vibrate() before the first tap and logs an error
const canBuzz = () => !!navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive);
const Hap = {
  last: 0,
  impact(style) {
    if (!Save.data.haptics) return;
    const now = performance.now();
    if (style === 'light' && now - this.last < 60) return;
    this.last = now;
    try {
      if (inTG && tgv('6.1')) tg.HapticFeedback.impactOccurred(style);
      else if (canBuzz()) navigator.vibrate(style === 'heavy' ? 30 : style === 'medium' ? 14 : 6);
    } catch (e) { /* no haptics */ }
  },
  notify(type) {
    if (!Save.data.haptics) return;
    try {
      if (inTG && tgv('6.1')) tg.HapticFeedback.notificationOccurred(type);
      else if (canBuzz()) navigator.vibrate(type === 'error' ? [30, 50, 30] : 40);
    } catch (e) { /* no haptics */ }
  }
};

// ---------- language ----------
const UK = {
  title: 'Гекса Каскад',
  level: 'Рівень',
  hard: 'Складний рівень',
  superHard: 'Дуже складний рівень',
  collect: 'Збери {n} плиток',
  win: 'Рівень пройдено!',
  next: 'Далі',
  bestCombo: 'Найкраще комбо: x{n}',
  stuckT: 'Місця немає!',
  stuckP: 'Поле заповнене. Звільни місце, щоб грати далі.',
  cont: 'Звільнити 3 клітинки',
  openCell: 'Відкрити скляну клітинку',
  useHammer: 'Розбити стопку молотом',
  retry: 'Почати знову',
  noCoins: 'Не вистачає монет',
  unlockAt: 'Відкриється на рівні {n}',
  combo: 'КОМБО',
  tutorial: 'Перетягни стопку на поле – поруч із такою ж',
  tutorial2: 'Однакові кольори зʼєднуються. 10 однакових зникають!',
  hammerMode: 'Торкнись стопки, щоб розбити',
  swapMode1: 'Вибери стопку',
  swapMode2: 'Куди її перенести?',
  buyT: 'Скляна клітинка',
  buyP: 'Відкрити її за монети?',
  buy: 'Відкрити · {n}',
  cancel: 'Скасувати',
  menu: 'Пауза',
  sound: 'Звук',
  haptics: 'Вібрація',
  on: 'увімк.',
  off: 'вимк.',
  howTo: 'Як грати',
  restart: 'Почати рівень знову',
  games: 'Усі ігри',
  close: 'Грати далі',
  rules: [
    'Перетягуй стопки знизу на вільні клітинки.',
    'Сусідні стопки з однаковим кольором зверху зʼєднуються. Плитки перелітають у одну стопку.',
    'Коли зверху 10 або більше плиток одного кольору, вони зникають і йдуть у ціль рівня.',
    'Нові три стопки приходять, коли поставиш усі три.',
    'Якщо місця на полі не залишилось, допоможуть монети й підсилювачі.'
  ],
  gotIt: 'Зрозуміло',
  newBooster: 'Новий підсилювач!',
  free2: '+2 безкоштовно',
  newThing: 'Новинка',
  boosters: {
    hammer: ['Молот', 'Розбиває будь-яку стопку на полі.'],
    swap: ['Переставити', 'Переносить стопку на вільну клітинку або міняє дві стопки місцями.'],
    shuffle: ['Нові стопки', 'Замінює стопки внизу на інші.']
  },
  mech: {
    coin: ['Скляна клітинка', 'Торкнись її й відкрий за монети. Так на полі стане більше місця.'],
    gem: ['Кристали', 'Очисти стопку на клітинці з кристалом або поруч – і кристал твій. Збери всі.'],
    ice: ['Лід', 'Очисти стопку поруч з льодом, щоб розбити його. Розбий увесь лід.'],
    color: ['Кольоровий замок', 'Збери вказану кількість плиток цього кольору – і клітинка відкриється.'],
    chest: ['Скриня', 'Очисти стопку поруч зі скринею – і отримаєш монети.'],
    crate: ['Ящик', 'Кожне очищення поруч знімає з ящика один шар. Розбий усі ящики.'],
    stone: ['Грозовий камінь', 'Кожне очищення зменшує число на камені. На нулі блискавка знищує верх високої стопки.'],
    moss: ['Мох', 'Мох зникає, лише коли стопка очищується саме на його клітинці. Прибери весь мох.'],
    total: ['Замок-лічильник', 'Збери стільки плиток будь-якого кольору – і клітинка відкриється.']
  }
};
const EN = {
  title: 'Hex Cascade',
  level: 'Level',
  hard: 'Hard level',
  superHard: 'Super hard level',
  collect: 'Collect {n} tiles',
  win: 'Level complete!',
  next: 'Next',
  bestCombo: 'Best combo: x{n}',
  stuckT: 'Out of space!',
  stuckP: 'The board is full. Free some space to keep playing.',
  cont: 'Free 3 cells',
  openCell: 'Open the glass cell',
  useHammer: 'Smash a stack with the hammer',
  retry: 'Start over',
  noCoins: 'Not enough coins',
  unlockAt: 'Opens at level {n}',
  combo: 'COMBO',
  tutorial: 'Drag the stack onto the board, next to the same colour',
  tutorial2: 'Same colours join. 10 of one colour disappear!',
  hammerMode: 'Tap a stack to smash it',
  swapMode1: 'Pick a stack',
  swapMode2: 'Where should it go?',
  buyT: 'Glass cell',
  buyP: 'Open it with coins?',
  buy: 'Open · {n}',
  cancel: 'Cancel',
  menu: 'Pause',
  sound: 'Sound',
  haptics: 'Vibration',
  on: 'on',
  off: 'off',
  howTo: 'How to play',
  restart: 'Restart level',
  games: 'All games',
  close: 'Resume',
  rules: [
    'Drag stacks from the bottom onto free cells.',
    'Neighbouring stacks with the same top colour join. The tiles fly into one stack.',
    'When 10 or more tiles of one colour are on top, they disappear and count toward the level goal.',
    'Three new stacks come when you have placed all three.',
    'If the board is full, coins and boosters help.'
  ],
  gotIt: 'Got it',
  newBooster: 'New booster!',
  free2: '+2 free',
  newThing: 'New',
  boosters: {
    hammer: ['Hammer', 'Smashes any stack on the board.'],
    swap: ['Move', 'Moves a stack to a free cell, or swaps two stacks.'],
    shuffle: ['New stacks', 'Replaces the stacks at the bottom.']
  },
  mech: {
    coin: ['Glass cell', 'Tap it and open it with coins to get more room on the board.'],
    gem: ['Crystals', 'Clear a stack on a crystal cell or next to it to collect the crystal. Get them all.'],
    ice: ['Ice', 'Clear a stack next to the ice to break it. Break all the ice.'],
    color: ['Colour lock', 'Collect this many tiles of the colour and the cell opens.'],
    chest: ['Chest', 'Clear a stack next to the chest to get coins.'],
    crate: ['Crate', 'Each clear next to a crate removes one layer. Break all crates.'],
    stone: ['Storm stone', 'Every clear lowers the number on the stone. At zero, lightning wipes the top of a tall stack.'],
    moss: ['Moss', 'Moss goes only when a stack clears on its own cell. Remove all the moss.'],
    total: ['Counter lock', 'Collect this many tiles of any colour and the cell opens.']
  }
};
let langCode = '';
try { langCode = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.language_code) || navigator.language || ''; } catch (e) { /* none */ }
const qLang = (location.search.match(/[?&]lang=(\w+)/) || [])[1];
if (qLang) langCode = qLang;
const T = /^en/i.test(langCode) ? EN : UK;
document.documentElement.lang = T === EN ? 'en' : 'uk';
document.title = T.title;
const fmt = (s, n) => s.replace('{n}', n);

// ---------- save (Telegram CloudStorage + localStorage) ----------
const SAVE_KEY = 'hexcascade_v1';
const RUN_KEY = 'hexcascade_v1_run';      // the level in progress; local only (CloudStorage values are small)
const Save = {
  data: { level: 1, coins: 100, attempt: 0, boost: { hammer: 0, swap: 0, shuffle: 0 }, seen: [], sound: true, haptics: true },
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
            if (remote && (remote.level || 1) > this.data.level) Object.assign(this.data, remote);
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
  },
  seen(key) { return this.data.seen.indexOf(key) >= 0; },
  mark(key) { if (!this.seen(key)) this.data.seen.push(key); }
};
function storeRun() {
  try { localStorage.setItem(RUN_KEY, JSON.stringify({ level: S.n, state: E.serialize(S) })); } catch (e) { /* private mode */ }
}
function clearRun() { try { localStorage.removeItem(RUN_KEY); } catch (e) { /* private mode */ } }
function loadRun() { try { return JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); } catch (e) { return null; } }

// ---------- sound (WebAudio, no files) ----------
const Sfx = {
  ctx: null,
  noiseBuf: null,
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const len = Math.floor(this.ctx.sampleRate * 0.4);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  },
  ok() { return Save.data.sound && this.ctx && this.ctx.state === 'running'; },
  tone(freq, dur, type, vol, slideTo, delay) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), gn = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.008);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, freq, vol, q) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), gn = c.createGain();
    src.buffer = this.noiseBuf;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1.2;
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(gn).connect(c.destination);
    src.start(t); src.stop(t + dur + 0.02);
  },
  click() { this.tone(760, 0.04, 'triangle', 0.06); },
  pick() { this.tone(520, 0.07, 'triangle', 0.08, 700); },
  drop() { this.tone(190, 0.12, 'sine', 0.22, 90); this.noise(0.05, 900, 0.06); },
  tick(i) { this.tone(560 + Math.min(i, 16) * 38, 0.05, 'triangle', 0.06); },
  clear(combo) {
    const base = 523 * Math.pow(2, Math.min(combo - 1, 8) * 2 / 12);
    [0, 4, 7, 12].forEach((s, j) => this.tone(base * Math.pow(2, s / 12), 0.18, 'triangle', 0.08, null, j * 0.045));
    this.noise(0.15, 5000, 0.05, 0.7);
  },
  crack() { this.noise(0.2, 3200, 0.2, 0.8); this.tone(1400, 0.08, 'square', 0.03, 700); },
  thud() { this.noise(0.12, 500, 0.22, 0.9); },
  coin() { this.tone(988, 0.07, 'square', 0.045); this.tone(1319, 0.16, 'square', 0.045, null, 0.06); },
  zap() { this.noise(0.35, 1500, 0.22, 0.5); this.tone(110, 0.3, 'sawtooth', 0.07, 40); },
  unlockS() { this.tone(880, 0.12, 'sine', 0.08, 1760); this.noise(0.18, 6000, 0.08, 0.8); },
  smash() { this.noise(0.28, 700, 0.3, 0.7); this.tone(130, 0.22, 'square', 0.07, 55); },
  swap() { this.tone(400, 0.12, 'triangle', 0.08, 800); },
  deal() { this.noise(0.12, 2400, 0.05, 0.8); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.24, 'triangle', 0.12, null, i * 0.08)); },
  lose() { this.tone(330, 0.25, 'triangle', 0.1, 220); this.tone(247, 0.4, 'triangle', 0.1, 140, 0.2); }
};

// ---------- colours and icons ----------
const COL = ['#ff4d6a', '#ff9838', '#ffd43a', '#4fd67a', '#2fc6d9', '#4a7dff', '#a565f5', '#ff6eb4'];
function shade(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const to = t < 0 ? 0 : 255, a = Math.abs(t);
  const ch = (v) => Math.round(v + (to - v) * a);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
// Matte tiles: the top is the colour, a little lighter at the back; the side is darker and
// darkest at the right, away from the light (upper left, front).
const TILE = COL.map((c) => ({
  top: c, hi: shade(c, 0.55), back: shade(c, 0.1), front: shade(c, -0.05),
  sideL: shade(c, -0.1), side: shade(c, -0.17), sideR: shade(c, -0.36), seam: shade(c, -0.5)
}));

const hexSvg = (fill, stroke) => `<polygon points="6,12 9,6.8 15,6.8 18,12 15,17.2 9,17.2" fill="${fill}" stroke="${stroke || 'none'}" stroke-width="1.2"/>`;
const ICON = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="#fff"><rect x="6" y="5" width="4" height="14" rx="1.5"/><rect x="14" y="5" width="4" height="14" rx="1.5"/></svg>',
  coin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#e8a317"/><circle cx="12" cy="11" r="9" fill="#ffcf3f"/><circle cx="12" cy="11" r="6" fill="none" stroke="#e8a317" stroke-width="1.6"/><path d="M12 7.5v7" stroke="#e8a317" stroke-width="2" stroke-linecap="round"/></svg>',
  tiles: '<svg viewBox="0 0 24 24">' +
    '<polygon points="12,12 7,3.4 17,3.4" fill="#ff4d6a"/><polygon points="12,12 17,3.4 22,12" fill="#ffd43a"/>' +
    '<polygon points="12,12 22,12 17,20.6" fill="#4fd67a"/><polygon points="12,12 17,20.6 7,20.6" fill="#2fc6d9"/>' +
    '<polygon points="12,12 7,20.6 2,12" fill="#4a7dff"/><polygon points="12,12 2,12 7,3.4" fill="#a565f5"/>' +
    '<polygon points="12,8 15.5,10 15.5,14 12,16 8.5,14 8.5,10" fill="#fff" opacity="0.9"/></svg>',
  gem: '<svg viewBox="0 0 24 24"><polygon points="12,2 20,9 12,22 4,9" fill="#5ee7ff"/><polygon points="12,2 20,9 12,9" fill="#b98cff"/><polygon points="4,9 12,9 12,22" fill="#2fb4e0"/><polygon points="12,2 8,9 12,9" fill="#e6fbff"/></svg>',
  ice: '<svg viewBox="0 0 24 24"><polygon points="2,12 7,3.4 17,3.4 22,12 17,20.6 7,20.6" fill="#bfefff" stroke="#6cc4ec" stroke-width="1.5"/><path d="M8 8l4 4-2 5M12 12l5-2" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
  crate: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5" fill="#c98a4b" stroke="#7d4b1f" stroke-width="1.6"/><path d="M4 9h16M4 15h16M6 5l12 14" stroke="#7d4b1f" stroke-width="1.6"/></svg>',
  moss: '<svg viewBox="0 0 24 24"><path d="M5 19c0-8 6-14 15-15-1 9-7 15-15 15z" fill="#4fcf6a"/><path d="M5 19c4-5 7-8 11-11" stroke="#1f7a35" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
  hammer: '<svg class="main" viewBox="0 0 24 24"><rect x="10.5" y="9" width="3" height="13" rx="1.4" fill="#e0a86a" transform="rotate(-35 12 12)"/><rect x="5" y="3" width="13" height="7" rx="2" fill="#c7cde0" stroke="#7f88a8" stroke-width="1.2" transform="rotate(-35 12 12)"/></svg>',
  swap: '<svg class="main" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h14l-4-4"/><path d="M20 16H6l4 4"/></svg>',
  shuffle: '<svg class="main" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 21v-5h-5"/></svg>',
  hand: '<svg viewBox="0 0 48 48"><path d="M19 6c2 0 3.5 1.5 3.5 3.5V22l1.5-.3V18c0-2 1.5-3.4 3.4-3.4S31 16 31 18v4.4l1-.1c2 0 3.4 1.5 3.4 3.4v1l.6-.1c1.9 0 3.4 1.5 3.4 3.4V36c0 5-4 9-9 9h-6c-3 0-5.7-1.4-7.4-3.8L9.6 33.6c-1-1.5-.7-3.5.8-4.6 1.4-1 3.3-.8 4.4.5l.7.9V9.5C15.5 7.5 17 6 19 6z" fill="#fff" stroke="#2a1f5c" stroke-width="2.2" stroke-linejoin="round"/></svg>'
};
const PRICE = E.PRICES;

// ---------- state ----------
const cv = $('#scene');
let g = cv.getContext('2d');   // drawing context (tip cards draw into their own canvas)
let S = null;                  // engine state: already final after an action
let LV = null;                 // level description
let V = null;                  // what the board shows while events play
let shown = null;              // goal counters and coins as shown
let busy = false;
let mode = null;               // null | 'hammer' | 'swap'
let swapFrom = -1;
let drag = null;               // { slot, x, y, id }
let snap = -1;
let back = null;               // a stack flying back to the tray
let trayIn = 1;                // slide-in progress of new tray stacks (0..1)
let order = [];                // cell ids, back to front
let stuckOpen = false;
const cellFx = {};
const fx = { parts: [], pops: [], flyers: [], items: [], texts: [], bolts: [] };
const pending = {};
let moveSeq = 0;

function syncView() {
  V = {
    cells: S.cells.map((c) => c && { stack: c.stack.slice(), lock: c.lock && Object.assign({}, c.lock), block: c.block && Object.assign({}, c.block), gem: c.gem, moss: c.moss }),
    tray: S.tray.map((t) => t && t.slice())
  };
  shown = { tiles: S.got.tiles, gem: S.got.gem, ice: S.got.ice, crate: S.got.crate, moss: S.got.moss, byColor: S.got.byColor.slice(), coins: S.coins };
  for (const k in pending) delete pending[k];
}

// ---------- layout ----------
let W = 0, H = 0, DPR = 1, R = 30, TH = 4, ox = 0, oy = 0, trayY = 0;
let slotX = [0, 0, 0];
const TRAY_SC = 0.86;

function resize() {
  const rect = $('#app').getBoundingClientRect();
  W = rect.width; H = rect.height;
  DPR = Math.min(3, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  if (S) layout();
}
function cellY(c) { return (c.r + (c.c & 1) * 0.5) * SQ3 * K; }
function layout() {
  const top = $('#goals').getBoundingClientRect().bottom + 2;
  const bot = $('#boosters').getBoundingClientRect().top - 6;
  let minC = 99, maxC = -1, minY = 1e9, maxY = -1e9;
  S.cells.forEach((c) => {
    if (!c) return;
    minC = Math.min(minC, c.c); maxC = Math.max(maxC, c.c);
    const y = cellY(c);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  });
  const wU = (maxC - minC) * 1.5 + 2.1;
  const hU = (maxY - minY) + 1.1 + 1.3;   // plates + room for tall stacks
  const trayU = 3.1;
  R = Math.max(14, Math.min(W * 0.96 / wU, (bot - top) / (hU + trayU), 48));
  TH = R * 0.15;
  trayY = bot - R * 0.95;
  const sp = Math.min(W * 0.3, R * 3.1);
  slotX = [W / 2 - sp, W / 2, W / 2 + sp];
  const zoneTop = top + R * 1.3, zoneBot = trayY - R * 2.15;
  const bh = (maxY - minY) * R + R * 1.1;
  const extra = Math.max(0, zoneBot - zoneTop - bh);
  oy = zoneTop + extra * 0.45 + R * 0.6 - minY * R;
  ox = W / 2 - ((minC + maxC) / 2) * 1.5 * R;
  order = S.cells.filter(Boolean).map((c) => c.id).sort((a, b) => {
    const A = S.cells[a], B = S.cells[b];
    return cellY(A) - cellY(B) || A.c - B.c;
  });
}
function cellXY(id) {
  const c = S.cells[id];
  return [ox + c.c * 1.5 * R, oy + cellY(c) * R];
}

// ---------- drawing ----------
// Every hexagon has rounded corners. RHEX is the outline of a unit hexagon (flat top) as a
// polyline. It starts at the right-most point and runs through the bottom first, so its
// first LOW points are the front edge of the shape.
const RHEX_M = 6;
const RHEX = (() => {
  const rho = 0.36, d = rho / Math.sin(Math.PI / 3), pts = [];
  for (let i = 0; i < 6; i++) {
    const th = i * Math.PI / 3, cx = (1 - d) * Math.cos(th), cy = (1 - d) * Math.sin(th);
    for (let j = 0; j <= RHEX_M; j++) {
      const a = th - Math.PI / 6 + (Math.PI / 3) * j / RHEX_M;
      pts.push([cx + rho * Math.cos(a), cy + rho * Math.sin(a)]);
    }
  }
  return pts.slice(RHEX_M / 2).concat(pts.slice(0, RHEX_M / 2));
})();
const LOW = 3 * (RHEX_M + 1) + 1;   // points from the right-most to the left-most point, through the bottom

function hexPath(x, y, r, k) {
  if (k === undefined) k = K;
  g.beginPath();
  for (let i = 0; i < RHEX.length; i++) {
    const p = RHEX[i], px = x + p[0] * r, py = y + p[1] * r * k;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath();
}
// the visible side of a rounded hex prism: from the front edge of its top face down by h
function bandPath(x, y, r, h, k) {
  if (k === undefined) k = K;
  g.beginPath();
  for (let i = 0; i < LOW; i++) {
    const p = RHEX[i], px = x + p[0] * r, py = y + p[1] * r * k;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  for (let i = LOW - 1; i >= 0; i--) g.lineTo(x + RHEX[i][0] * r, y + RHEX[i][1] * r * k + h);
  g.closePath();
}
// the front edge of a face as an open line
function frontEdge(x, y, r, k) {
  if (k === undefined) k = K;
  g.beginPath();
  for (let i = 0; i < LOW; i++) {
    const p = RHEX[i], px = x + p[0] * r, py = y + p[1] * r * k;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
}
function prism(x, y, r, h, top, side, rim) {
  bandPath(x, y, r, h); g.fillStyle = side; g.fill();
  hexPath(x, y, r); g.fillStyle = top; g.fill();
  if (rim) { g.strokeStyle = rim; g.lineWidth = Math.max(1, R * 0.03); g.stroke(); }
}
function label(text, x, y, size, color, stroke) {
  g.font = `900 ${Math.round(size)}px Nunito, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2, size * 0.2);
  g.strokeStyle = stroke || 'rgba(20,10,50,0.55)';
  g.strokeText(text, x, y);
  g.fillStyle = color || '#fff';
  g.fillText(text, x, y);
}

// Gradients are made once per colour and size around (0, 0); the drawing code moves the
// canvas to the tile. The top gets lighter to the back, the side darker to the right.
const gradCache = new WeakMap();
function cachedGrad(key, make) {
  let m = gradCache.get(g);
  if (!m) { m = new Map(); gradCache.set(g, m); }
  let gr = m.get(key);
  if (!gr) { if (m.size > 240) m.clear(); gr = make(); m.set(key, gr); }
  return gr;
}
function topFill(k, r) {
  return cachedGrad('t' + k + '|' + r.toFixed(1), () => {
    const t = TILE[k], gr = g.createLinearGradient(0, -r * K, 0, r * K);
    gr.addColorStop(0, t.back); gr.addColorStop(0.55, t.top); gr.addColorStop(1, t.front);
    return gr;
  });
}
function sideFill(k, r) {
  return cachedGrad('s' + k + '|' + r.toFixed(1), () => {
    const t = TILE[k], gr = g.createLinearGradient(-r, 0, r, 0);
    gr.addColorStop(0, t.side); gr.addColorStop(0.22, t.sideL); gr.addColorStop(0.6, t.side); gr.addColorStop(1, t.sideR);
    return gr;
  });
}
function tileTop(x, y, r, k) {
  g.save(); g.translate(x, y); hexPath(0, 0, r); g.fillStyle = topFill(k, r); g.fill(); g.restore();
}
// one tile's side, with a thin seam at its bottom edge
function tileSide(x, ty, r, h, k) {
  g.save(); g.translate(x, 0);
  bandPath(0, ty, r, h); g.fillStyle = sideFill(k, r); g.fill();
  frontEdge(0, ty + h, r); g.strokeStyle = TILE[k].seam; g.globalAlpha *= 0.45; g.lineWidth = Math.max(1, r * 0.025); g.stroke();
  g.restore();
}
// a soft dark spot on the plate around the foot of a stack
function contactShadow(x, y, r) {
  hexPath(x + r * 0.03, y + r * 0.06, r * 1.12); g.fillStyle = 'rgba(16,34,96,0.07)'; g.fill();
  hexPath(x + r * 0.02, y + r * 0.04, r * 1.03); g.fillStyle = 'rgba(16,34,96,0.1)'; g.fill();
}

// a stack whose bottom tile stands on y (the top face of the plate)
// Each tile is a rounded chip: matte top, a side shaded from left to right, thin seams.
function drawStack(x, y, st, sc, withNum, shadow) {
  if (!st || !st.length) return;
  const r = R * 0.86 * sc, h = TH * sc;
  if (shadow) contactShadow(x, y, r);
  for (let i = 0; i < st.length; i++) tileSide(x, y - (i + 1) * h, r, h, st[i]);
  const ty = y - st.length * h;
  tileTop(x, ty, r, st[st.length - 1]);
  if (withNum !== false) label(String(E.topRun(st)), x, ty + r * 0.02, r * 0.6);
}

// a frosted glass pillar; its top face is the cell
function drawPlate(x, y, moss, hl, sel) {
  const r = R * 0.95, ph = R * 0.55;
  const gr = g.createLinearGradient(0, y, 0, y + r * K + ph);
  gr.addColorStop(0, 'rgba(232,246,255,0.5)');
  gr.addColorStop(1, 'rgba(232,246,255,0.04)');
  bandPath(x, y, r, ph); g.fillStyle = gr; g.fill();
  hexPath(x, y, r);
  g.fillStyle = moss ? '#43b866' : 'rgba(244,251,255,0.6)';
  g.fill();
  if (moss) {
    g.fillStyle = '#6fd884';
    [[-0.45, -0.1], [0.4, -0.25], [0.1, 0.35], [-0.15, -0.45], [0.55, 0.2], [-0.5, 0.3]].forEach(([a, b]) => {
      g.beginPath(); g.ellipse(x + a * r, y + b * r * K, r * 0.16, r * 0.09, a * 2, 0, Math.PI * 2); g.fill();
    });
  }
  g.strokeStyle = hl ? '#fff' : 'rgba(255,255,255,0.6)';
  g.lineWidth = hl ? Math.max(2.5, R * 0.08) : Math.max(1.2, R * 0.03);
  hexPath(x, y, r); g.stroke();
  if (hl) { hexPath(x, y, r); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fill(); }
  if (sel) {
    hexPath(x, y, r * 1.02); g.strokeStyle = '#ffb21c'; g.lineWidth = Math.max(3, R * 0.1); g.stroke();
  }
}

function drawCoin(x, y, s) {
  g.beginPath(); g.arc(x, y + s * 0.12, s, 0, Math.PI * 2); g.fillStyle = '#d4920f'; g.fill();
  g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fillStyle = '#ffcf3f'; g.fill();
  g.beginPath(); g.arc(x, y, s * 0.62, 0, Math.PI * 2); g.strokeStyle = '#e8a317'; g.lineWidth = s * 0.18; g.stroke();
}
function drawGem(x, y, s) {
  g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.8, y - s * 0.25); g.lineTo(x, y + s); g.lineTo(x - s * 0.8, y - s * 0.25); g.closePath();
  g.fillStyle = '#5ee7ff'; g.fill();
  g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.8, y - s * 0.25); g.lineTo(x, y - s * 0.25); g.closePath();
  g.fillStyle = '#b98cff'; g.fill();
  g.beginPath(); g.moveTo(x - s * 0.8, y - s * 0.25); g.lineTo(x, y - s * 0.25); g.lineTo(x, y + s); g.closePath();
  g.fillStyle = '#2fb4e0'; g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = Math.max(1, s * 0.12);
  g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.8, y - s * 0.25); g.lineTo(x, y + s); g.lineTo(x - s * 0.8, y - s * 0.25); g.closePath(); g.stroke();
}
function drawBolt(x, y, s, color) {
  g.beginPath();
  g.moveTo(x + s * 0.15, y - s); g.lineTo(x - s * 0.45, y + s * 0.1); g.lineTo(x - s * 0.02, y + s * 0.1);
  g.lineTo(x - s * 0.2, y + s); g.lineTo(x + s * 0.45, y - s * 0.15); g.lineTo(x + s * 0.02, y - s * 0.15); g.closePath();
  g.fillStyle = color || '#ffd23f'; g.fill();
  g.strokeStyle = 'rgba(60,30,0,0.5)'; g.lineWidth = 1; g.stroke();
}
function drawPadlock(x, y, s) {
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = s * 0.22;
  g.beginPath(); g.arc(x, y - s * 0.35, s * 0.45, Math.PI, 0); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.roundRect ? g.roundRect(x - s * 0.7, y - s * 0.4, s * 1.4, s * 1.05, s * 0.2) : g.rect(x - s * 0.7, y - s * 0.4, s * 1.4, s * 1.05); g.fill();
}

function drawBlock(b, x, y, now) {
  const r = R * 0.86;
  if (b.kind === 'ice') {
    const h = R * 0.5;
    prism(x, y - h, r, h, '#cdf3ff', '#7cc6e8', 'rgba(255,255,255,0.8)');
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = Math.max(1.5, R * 0.05); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - r * 0.45, y - h - r * 0.2 * K); g.lineTo(x - r * 0.1, y - h + r * 0.05 * K); g.lineTo(x - r * 0.2, y - h + r * 0.4 * K);
    g.moveTo(x - r * 0.1, y - h + r * 0.05 * K); g.lineTo(x + r * 0.4, y - h - r * 0.1 * K); g.stroke();
  } else if (b.kind === 'crate') {
    const h = R * 0.48;
    prism(x, y - h, r, h, '#d69c5c', '#8d5a2b', '#6b4019');
    g.strokeStyle = '#8d5a2b'; g.lineWidth = Math.max(1.5, R * 0.05);
    for (const f of [-0.33, 0.33]) { g.beginPath(); g.moveTo(x - r * 0.85, y - h + f * r * K * 1.3); g.lineTo(x + r * 0.85, y - h + f * r * K * 1.3); g.stroke(); }
    label(String(b.hp), x, y - h, R * 0.5, '#fff', '#5a3410');
  } else if (b.kind === 'chest') {
    const h = R * 0.45;
    prism(x, y - h, r, h, '#ffcf3f', '#b97a12', '#8a5a0c');
    g.fillStyle = '#8a5a0c'; g.fillRect(x - r * 0.9, y - h - R * 0.05, r * 1.8, R * 0.1);
    drawCoin(x, y - h, R * 0.22);
  } else if (b.kind === 'stone') {
    const h = R * 0.5;
    const glow = b.count <= 1 ? 0.5 + 0.5 * Math.sin(now / 120) : 0;
    prism(x, y - h, r, h, glow ? `rgb(${90 + glow * 60},${96 + glow * 50},${122})` : '#5a6079', '#363a4d', '#252836');
    drawBolt(x - R * 0.22, y - h, R * 0.32);
    label(String(b.count), x + R * 0.28, y - h, R * 0.48, '#ffd23f', '#1e2030');
  }
}

function lockLeft(lock) {
  if (lock.kind === 'color') return Math.max(0, lock.need - shown.byColor[lock.color]);
  if (lock.kind === 'total') return Math.max(0, lock.need - shown.tiles);
  return lock.price;
}
function drawLock(lock, x, y) {
  const r = R * 0.9, h = R * 0.4;
  prism(x, y - h, r, h, 'rgba(150,190,255,0.55)', 'rgba(90,130,220,0.55)', 'rgba(255,255,255,0.85)');
  const cy = y - h;
  const left = lockLeft(lock);
  drawPadlock(x, cy - R * 0.27, R * 0.17);
  if (lock.kind === 'coin') {
    drawCoin(x - R * 0.28, cy + R * 0.17, R * 0.15);
    label(String(left), x + R * 0.12, cy + R * 0.17, R * 0.36);
  } else if (lock.kind === 'color') {
    hexPath(x - R * 0.3, cy + R * 0.17, R * 0.16, 1); g.fillStyle = COL[lock.color]; g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
    label(String(left), x + R * 0.12, cy + R * 0.17, R * 0.36);
  } else {
    const cx = x - R * 0.3, cyy = cy + R * 0.17;
    for (let i = 0; i < 6; i++) {
      g.beginPath(); g.moveTo(cx, cyy); g.arc(cx, cyy, R * 0.16, i * Math.PI / 3, (i + 1) * Math.PI / 3); g.closePath();
      g.fillStyle = COL[[0, 2, 3, 4, 5, 6][i]]; g.fill();
    }
    label(String(left), x + R * 0.12, cy + R * 0.17, R * 0.36);
  }
}

function canTarget(id) {
  const c = S.cells[id];
  if (!E.isOpen(c)) return false;
  if (mode === 'hammer') return c.stack.length > 0;
  if (mode === 'swap') return swapFrom < 0 ? c.stack.length > 0 : id !== swapFrom;
  return false;
}

function drawCell(id, now) {
  const c = V.cells[id];
  let [x, y] = cellXY(id);
  const f = cellFx[id];
  let dy = 0, dx = 0;
  if (f) {
    const p = f.t / f.life;
    if (f.kind === 'drop') dy = -Math.sin(p * Math.PI) * R * 0.14;
    else if (f.kind === 'land') dy = Math.sin(p * Math.PI) * R * 0.05;
    else dx = Math.sin(f.t * 55) * R * 0.06 * (1 - p);
  }
  const hl = (drag && id === snap) || (mode && canTarget(id) && Math.sin(now / 180) > -0.2);
  drawPlate(x, y, c.moss, hl, id === swapFrom);
  if (c.lock) drawLock(c.lock, x, y);
  else if (c.block) drawBlock(c.block, x + dx, y, now);
  else if (c.stack.length) { drawStack(x + dx, y + dy, c.stack, 1, true, true); glowTop(id, c, x + dx, y + dy, now); }
  if (drag && id === snap && V.tray[drag.slot]) {
    g.globalAlpha = 0.38;
    drawStack(x, y - c.stack.length * TH, V.tray[drag.slot], 1, false);
    g.globalAlpha = 1;
  }
}

// A stack that waits to clear pulses gold. While the player holds a stack over a cell, the
// stacks next to it with the same top colour glow: they are the ones that will pour.
function glowTop(id, c, x, y, now) {
  let a = 0, col = '#fff';
  if (E.topRun(c.stack) >= E.CLEAR) { a = 0.6 + 0.4 * Math.sin(now / 100); col = '#fff3a0'; }
  else if (drag && snap >= 0 && id !== snap && V.tray[drag.slot] && S.adj[snap].indexOf(id) >= 0 &&
    E.top(c.stack) === E.top(V.tray[drag.slot])) a = 0.55 + 0.35 * Math.sin(now / 140);
  if (a <= 0) return;
  const a0 = g.globalAlpha;
  g.globalAlpha = a0 * a;
  hexPath(x, y - c.stack.length * TH, R * 0.9); g.strokeStyle = col; g.lineWidth = Math.max(2, R * 0.09); g.stroke();
  g.globalAlpha = a0;
}

// Crystals float above their cell: over the stack, the lock or the block. They rise while
// the stack under them grows, so a stack never hides them.
const gemLift = {};
function drawGems(now) {
  for (const id of order) {
    const c = V.cells[id];
    if (!c.gem) { delete gemLift[id]; continue; }
    const [x, y] = cellXY(id);
    const base = c.lock ? R * 0.42 : c.block ? R * 0.52 : c.stack.length * TH;
    const cur = gemLift[id] === undefined ? base : gemLift[id] + (base - gemLift[id]) * 0.25;
    gemLift[id] = cur;
    const bob = Math.sin(now / 320 + id) * R * 0.06, s = R * 0.24;
    if (!c.stack.length) {
      g.beginPath(); g.ellipse(x, y - cur, s * (0.95 - bob / R), s * 0.5 * K, 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(18,40,110,0.22)'; g.fill();
    }
    drawGem(x, y - cur - gemGap(c) + bob, s);
  }
}
// over a stack the crystal floats above its number
const gemGap = (c) => (c.stack.length ? R * 0.86 : R * 0.46);
function gemY(id) { const [, y] = cellXY(id); return y - (gemLift[id] || 0) - gemGap(V.cells[id]); }

// A tile flies to its new stack in an arc and turns over once: it turns about the line across
// its path, so its face rolls toward the target, like a page. The chip is a real rounded prism
// that is turned in 3D and drawn with the board's own view (x right, z to the viewer, y up).
const HY = Math.sqrt(1 - K * K);              // how tall a unit of height looks
const VIEW = [0, K, HY];                       // toward the viewer
const LIGHT = (() => { const v = [-0.35, 1, 0.55], n = Math.hypot(...v); return v.map((a) => a / n); })();
const SIDE_N = RHEX.map((p, i) => {
  const q = RHEX[(i + 1) % RHEX.length], nx = q[1] - p[1], nz = -(q[0] - p[0]), n = Math.hypot(nx, nz) || 1;
  return [nx / n, nz / n];
});
function drawFlyer(f) {
  const q = Math.min(1, f.t / f.dur);
  const e = q < 0.5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2;
  const lift = Math.sin(q * Math.PI);
  const cx = f.x0 + (f.x1 - f.x0) * e, gy = f.y0 + (f.y1 - f.y0) * e;
  const sc = 1 + 0.12 * lift, r = R * 0.86 * sc, hh = TH / HY / 2 * sc;
  const cy = gy - lift * f.arc + TH / 2;
  // a soft shadow below the flight
  g.beginPath(); g.ellipse(cx, gy + TH, r * (0.7 - 0.3 * lift), r * K * (0.7 - 0.3 * lift), 0, 0, Math.PI * 2);
  g.fillStyle = `rgba(18,40,110,${0.08 * (1 - 0.7 * lift)})`; g.fill();
  let dx = f.x1 - f.x0, dz = (f.y1 - f.y0) / K;
  const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  const ax = dz, az = -dx, phi = Math.PI * e, co = Math.cos(phi), si = Math.sin(phi);
  const rot = (X, Y, Z) => {
    const kp = ax * X + az * Z;
    return [X * co - az * Y * si + ax * kp * (1 - co), Y * co + (az * X - ax * Z) * si, Z * co + ax * Y * si + az * kp * (1 - co)];
  };
  const sx = (p) => cx + p[0], sy = (p) => cy + p[2] * K - p[1] * HY;
  const top = [], bot = [];
  for (const p of RHEX) { top.push(rot(p[0] * r, hh, p[1] * r)); bot.push(rot(p[0] * r, -hh, p[1] * r)); }
  const t = TILE[f.k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // sides that face the viewer, in two shades
  for (const lit of [false, true]) {
    g.beginPath();
    for (let i = 0; i < RHEX.length; i++) {
      const n = rot(SIDE_N[i][0], 0, SIDE_N[i][1]);
      if (dot(n, VIEW) <= 0 || (dot(n, LIGHT) > 0.25) !== lit) continue;
      const j = (i + 1) % RHEX.length;
      g.moveTo(sx(top[i]), sy(top[i])); g.lineTo(sx(top[j]), sy(top[j]));
      g.lineTo(sx(bot[j]), sy(bot[j])); g.lineTo(sx(bot[i]), sy(bot[i])); g.closePath();
    }
    g.fillStyle = lit ? t.sideL : t.sideR; g.fill();
  }
  // the face that looks at the viewer, lit by how it faces the light
  const up = rot(0, 1, 0), face = dot(up, VIEW) > 0 ? top : bot, n = face === top ? up : up.map((a) => -a);
  g.beginPath();
  face.forEach((p, i) => (i ? g.lineTo(sx(p), sy(p)) : g.moveTo(sx(p), sy(p))));
  g.closePath();
  g.fillStyle = t.top; g.fill();
  const l = dot(n, LIGHT), a0 = g.globalAlpha;
  g.fillStyle = l > 0.8 ? '#fff' : '#000';
  g.globalAlpha = a0 * (l > 0.8 ? (l - 0.8) * 0.5 : Math.min(0.3, (0.8 - l) * 0.35));
  g.fill();
  g.globalAlpha = a0;
}

function drawTray() {
  const dim = mode ? 0.35 : 1;
  for (let i = 0; i < 3; i++) {
    const x0 = slotX[i];
    g.globalAlpha = dim;
    g.beginPath(); g.ellipse(x0, trayY + R * 0.12, R * 0.95, R * 0.95 * K * 0.72, 0, 0, Math.PI * 2);
    g.fillStyle = 'rgba(16,60,150,0.22)'; g.fill();
    g.globalAlpha = 1;
    const st = V.tray[i];
    if (!st || (drag && drag.slot === i) || (back && back.slot === i)) continue;
    const p = Math.max(0, Math.min(1, trayIn * 1.6 - i * 0.3));
    const e = 1 - Math.pow(1 - p, 3);
    g.globalAlpha = dim;
    drawStack(x0 + (1 - e) * W * 0.7, trayY, st, TRAY_SC);
    g.globalAlpha = 1;
  }
  if (back) {
    const p = Math.min(1, back.t / 0.16);
    const st = V.tray[back.slot];
    if (st) drawStack(back.x + (slotX[back.slot] - back.x) * p, back.y + (trayY - back.y) * p, st, 1 + (TRAY_SC - 1) * p);
  }
}

function jag(x0, y0, x1, y1) {
  const pts = [[x0, y0]], n = 7;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    pts.push([x0 + (x1 - x0) * t + (Math.random() - 0.5) * R * 0.7, y0 + (y1 - y0) * t + (Math.random() - 0.5) * R * 0.3]);
  }
  pts.push([x1, y1]);
  return pts;
}
function drawFx() {
  // a cleared stack melts from the top: tiles that wait for their pop stay solid
  for (const p of fx.pops) {
    if (p.t >= 0) continue;
    tileSide(p.x, p.y, R * 0.86, TH, p.k);
    tileTop(p.x, p.y, R * 0.86, p.k);
  }
  for (const p of fx.pops) {
    if (p.t < 0) continue;
    const q = p.t / p.life;
    g.globalAlpha = Math.max(0, 1 - q);
    hexPath(p.x, p.y - q * R * 0.3, R * 0.84 * (1 + q * 0.5)); g.fillStyle = TILE[p.k].hi; g.fill();
  }
  g.globalAlpha = 1;
  for (const f of fx.flyers) drawFlyer(f);
  for (const it of fx.items) {
    const q = Math.min(1, it.t / it.dur), e = 1 - Math.pow(1 - q, 2);
    const x = it.x0 + (it.x1 - it.x0) * e, y = it.y0 + (it.y1 - it.y0) * e - Math.sin(q * Math.PI) * R * 1.5;
    if (it.icon === 'gem') drawGem(x, y, R * 0.26);
    else drawCoin(x, y, R * 0.2);
  }
  for (const p of fx.parts) {
    g.globalAlpha = Math.max(0, 1 - p.t / p.life);
    g.fillStyle = p.c;
    if (p.shape === 'hex') { hexPath(p.x, p.y, p.s, 1); g.fill(); }
    else { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.s, -p.s * 0.6, p.s * 2, p.s * 1.2); g.restore(); }
  }
  g.globalAlpha = 1;
  for (const b of fx.bolts) {
    const a = 1 - b.t / b.life;
    if (a <= 0) continue;
    const pts = jag(b.x0, b.y0, b.x1, b.y1);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [w, c] of [[R * 0.35, `rgba(255,220,80,${0.3 * a})`], [R * 0.12, `rgba(255,255,220,${a})`]]) {
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.strokeStyle = c; g.lineWidth = w; g.stroke();
    }
  }
  for (const t of fx.texts) {
    const q = t.t / t.life;
    const s = t.size * (q < 0.15 ? 0.6 + q / 0.15 * 0.4 : 1);
    g.globalAlpha = q > 0.7 ? Math.max(0, 1 - (q - 0.7) / 0.3) : 1;
    label(t.text, t.x, t.y - q * R * 0.9, s, t.c, t.stroke);
  }
  g.globalAlpha = 1;
}

function draw(now) {
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!S || !V) return;
  for (const id of order) drawCell(id, now);
  drawGems(now);
  drawFx();
  drawTray();
  if (drag && V.tray[drag.slot]) drawStack(drag.x, drag.y - R * 1.3, V.tray[drag.slot], 1);
}

// ---------- effects ----------
function burst(x, y, color, n, opts) {
  opts = opts || {};
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = (0.4 + Math.random()) * R * (opts.speed || 5);
    fx.parts.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7 - R * (opts.up || 3), g: R * 14,
      t: 0, life: 0.5 + Math.random() * 0.4, c: Array.isArray(color) ? color[i % color.length] : color,
      s: R * (opts.size || 0.09) * (0.6 + Math.random() * 0.8), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12,
      shape: opts.shape || (Math.random() < 0.5 ? 'hex' : 'sq')
    });
  }
}
function floatText(x, y, text, c, size, stroke, life) {
  fx.texts.push({ x, y, text, c: c || '#fff', size, stroke, t: 0, life: life || 0.9 });
}
function bump(id, kind) { cellFx[id] = { kind: kind || 'drop', t: 0, life: kind === 'shake' ? 0.35 : kind === 'land' ? 0.12 : 0.2 }; }
function domCenter(el) {
  const r = el.getBoundingClientRect(), a = $('#app').getBoundingClientRect();
  return [r.left + r.width / 2 - a.left, r.top + r.height / 2 - a.top];
}
function flyItem(icon, x0, y0, el, land) {
  const [x1, y1] = el ? domCenter(el) : [x0, y0 - R * 2];
  fx.items.push({ icon, x0, y0, x1, y1, t: 0, dur: 0.55, land });
}
function confetti() {
  for (let i = 0; i < 90; i++) {
    fx.parts.push({
      x: Math.random() * W, y: -20 - Math.random() * H * 0.3, vx: (Math.random() - 0.5) * 80, vy: 60 + Math.random() * 120, g: 120,
      t: 0, life: 2.2 + Math.random(), c: COL[i % 8], s: 4 + Math.random() * 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, shape: 'sq'
    });
  }
}

function update(dt) {
  for (const f of fx.flyers) f.t += dt * speed;
  for (let i = fx.flyers.length - 1; i >= 0; i--) {
    const f = fx.flyers[i];
    if (f.t >= f.dur) { fx.flyers.splice(i, 1); f.land(); }
  }
  for (let i = fx.items.length - 1; i >= 0; i--) {
    const it = fx.items[i];
    it.t += dt;
    if (it.t >= it.dur) { fx.items.splice(i, 1); if (it.land) it.land(); }
  }
  fx.pops.forEach((p) => { p.t += dt; });
  fx.pops = fx.pops.filter((p) => p.t < p.life);
  fx.parts.forEach((p) => { p.t += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; });
  fx.parts = fx.parts.filter((p) => p.t < p.life);
  fx.texts.forEach((t) => { t.t += dt; });
  fx.texts = fx.texts.filter((t) => t.t < t.life);
  fx.bolts.forEach((b) => { b.t += dt; });
  fx.bolts = fx.bolts.filter((b) => b.t < b.life);
  for (const id in cellFx) { cellFx[id].t += dt; if (cellFx[id].t >= cellFx[id].life) delete cellFx[id]; }
  if (trayIn < 1) trayIn = Math.min(1, trayIn + dt * 2.6);
  if (back) { back.t += dt; if (back.t >= 0.16) back = null; }
}

let last = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  update(dt);
  draw(now);
  moveHand(now);
  requestAnimationFrame(frame);
}

// ---------- playing engine events ----------
// speed > 1 while more actions wait in the queue, so the board catches up with fast play
let speed = 1;
const wait = (ms) => new Promise((res) => setTimeout(res, ms / speed));

const PLAY = {
  place(e) {
    V.cells[e.cell].stack = e.stack.slice();
    bump(e.cell, 'drop');
    Sfx.drop(); Hap.impact('light');
    return wait(80);
  },
  async move(e) {
    const from = V.cells[e.from], to = V.cells[e.to];
    const [x0, y0] = cellXY(e.from), [x1, y1] = cellXY(e.to);
    const seq = ++moveSeq;
    const dist = Math.hypot(x1 - x0, y1 - y0), dur = 0.2 + Math.min(0.09, dist / R * 0.015);
    for (let i = 0; i < e.n; i++) {
      from.stack.pop();
      const i0 = from.stack.length;
      const i1 = to.stack.length + (pending[e.to] || 0);
      pending[e.to] = (pending[e.to] || 0) + 1;
      const ya = y0 - (i0 + 1) * TH, yb = y1 - (i1 + 1) * TH;
      fx.flyers.push({
        seq, k: e.color, x0, y0: ya, x1, y1: yb, t: 0, dur, arc: R * 0.5 + dist * 0.3 + Math.max(0, ya - yb) * 0.5,
        land: () => { to.stack.push(e.color); pending[e.to]--; bump(e.to, 'land'); Sfx.tick(i1); }
      });
      await wait(e.n > 8 ? 26 : 34);
    }
    await wait(dur * 1000 + 20);
    fx.flyers = fx.flyers.filter((f) => f.seq !== seq);
    pending[e.to] = 0;
    V.cells[e.from].stack = e.a.slice();
    V.cells[e.to].stack = e.b.slice();
    Hap.impact('light');
  },
  async clear(e) {
    const c = V.cells[e.cell];
    const [x, y] = cellXY(e.cell);
    const len = c.stack.length;
    for (let j = e.n - 1; j >= 0; j--) fx.pops.push({ k: e.color, x, y: y - (len - j) * TH, t: -j * 0.018, life: 0.26 });
    c.stack = e.after.slice();
    burst(x, y - len * TH * 0.6, [COL[e.color], TILE[e.color].hi, '#fff'], 22);
    shown.tiles += e.n;
    shown.byColor[e.color] += e.n;
    floatText(x, y - len * TH - R * 0.3, '+' + e.n, '#fff', R * 0.75);
    if (e.combo >= 2) {
      floatText(W / 2, oy + R * 1.5, `${T.combo} x${e.combo}`, '#ffd23f', R * 1.05, '#7a2a00', 1.2);
      Hap.impact('heavy');
    } else Hap.impact('medium');
    Sfx.clear(e.combo);
    updateGoals();
    await wait(e.t === 'strike' ? 170 : 230);
  },
  gem(e) {
    const [x] = cellXY(e.cell), y = gemY(e.cell);
    V.cells[e.cell].gem = false;
    flyItem('gem', x, y, $('#g-gem'), () => { shown.gem = Math.min(S.got.gem, shown.gem + 1); updateGoals(); Sfx.coin(); });
    return wait(60);
  },
  moss(e) {
    V.cells[e.cell].moss = false;
    const [x, y] = cellXY(e.cell);
    burst(x, y, ['#56c46f', '#2f8f4e', '#a6f0a0'], 14, { shape: 'sq', speed: 3, up: 2 });
    shown.moss++; updateGoals();
    return wait(60);
  },
  ice(e) {
    V.cells[e.cell].block = null;
    const [x, y] = cellXY(e.cell);
    burst(x, y - R * 0.4, ['#cdf3ff', '#ffffff', '#7cc6e8'], 20, { shape: 'hex', speed: 5 });
    shown.ice++; updateGoals();
    Sfx.crack(); Hap.impact('medium');
    return wait(90);
  },
  crate(e) {
    const c = V.cells[e.cell];
    const [x, y] = cellXY(e.cell);
    burst(x, y - R * 0.4, ['#d69c5c', '#8d5a2b'], e.hp ? 8 : 18, { shape: 'sq', speed: 4 });
    if (e.hp > 0) { c.block.hp = e.hp; bump(e.cell, 'shake'); } else { c.block = null; shown.crate++; updateGoals(); }
    Sfx.thud(); Hap.impact('medium');
    return wait(90);
  },
  chest(e) {
    V.cells[e.cell].block = null;
    const [x, y] = cellXY(e.cell);
    burst(x, y - R * 0.4, ['#ffcf3f', '#fff3b0'], 16, { shape: 'sq' });
    const n = 5;
    for (let i = 0; i < n; i++) {
      setTimeout(() => flyItem('coin', x + (Math.random() - 0.5) * R, y - R * 0.5, $('#coinIc'), () => {
        shown.coins = Math.min(S.coins, shown.coins + Math.round(e.coins / n)); updateCoins(); Sfx.coin();
      }), i * 70);
    }
    floatText(x, y - R, '+' + e.coins, '#ffcf3f', R * 0.7, '#6b4a00');
    return wait(120);
  },
  stone(e) {
    const c = V.cells[e.cell];
    if (c.block) c.block.count = e.count;
    bump(e.cell, 'shake');
    return wait(40);
  },
  async bolt(e) {
    V.cells[e.from].block = null;
    const [x0, y0] = cellXY(e.from), [x1, y1] = cellXY(e.cell);
    burst(x0, y0 - R * 0.4, ['#5a6079', '#ffd23f'], 14, { shape: 'sq' });
    fx.bolts.push({ x0, y0: y0 - R * 0.5, x1, y1: y1 - V.cells[e.cell].stack.length * TH, t: 0, life: 0.4 });
    Sfx.zap(); Hap.impact('heavy');
    await wait(240);
  },
  unlock(e) {
    V.cells[e.cell].lock = null;
    const [x, y] = cellXY(e.cell);
    burst(x, y - R * 0.3, ['#ffffff', '#c8d6ff', '#9fb4ff'], 18, { shape: 'hex' });
    if (e.paid) { shown.coins -= e.paid; updateCoins(); }
    Sfx.unlockS(); Hap.impact('medium');
    return wait(150);
  },
  deal(e) {
    V.tray = e.tray.map((t) => t && t.slice());
    trayIn = 0;
    Sfx.deal();
    return wait(e.shuffle ? 260 : 160);
  },
  async hammer(e) {
    const c = V.cells[e.cell];
    const [x, y] = cellXY(e.cell);
    const st = c.stack;
    c.stack = [];
    burst(x, y - st.length * TH * 0.5, st.map((k) => COL[k]), Math.min(40, 10 + st.length * 2), { speed: 6 });
    bump(e.cell, 'shake');
    Sfx.smash(); Hap.impact('heavy');
    await wait(260);
  },
  swap(e) {
    V.cells[e.a].stack = e.sa.slice();
    V.cells[e.b].stack = e.sb.slice();
    bump(e.a, 'drop'); bump(e.b, 'drop');
    Sfx.swap(); Hap.impact('light');
    return wait(200);
  }
};
PLAY.strike = PLAY.clear;
PLAY.pause = (e) => wait(e.ms);

// When every pour has played and a stack is ready to clear, the board holds a moment: the
// player can still drop a stack that joins the ready one. A drop during the hold plays first,
// then the board holds again. The hold waits a bit longer while the player drags a stack.
const HOLD_MS = 260, HOLD_DRAG_MS = 450;
function hold() {
  return new Promise((res) => {
    const t0 = performance.now();
    (function tick() {
      const el = performance.now() - t0;
      if (queue.length || el >= HOLD_MS + (drag ? HOLD_DRAG_MS : 0)) res();
      else setTimeout(tick, 30);
    })();
  });
}

// The player may drop the next stack while the board still plays earlier events: the dropped
// stack and a new tray show at once. A drop does not merge yet (E.place in 'step' mode). The
// board asks the engine for one pour at a time (E.step) and plays it, so each pour goes where
// it is best on the board as it is now: a stack dropped meanwhile joins the group and can
// change the target. When no pour is left, E.settle(S, true) clears what is ready; the pours
// after the clears play the same way. A cell takes a drop only when it is free in S and looks
// free on the board.
const queue = [];
function run(ev) {
  if (!ev) return;
  const rest = [];
  for (const e of ev) {
    if (e.t === 'place' || e.t === 'deal') PLAY[e.t](e);
    else rest.push(e);
  }
  if (ev[0] && ev[0].t === 'place') rest.unshift({ t: 'pause', ms: 80 });   // the drop lands first
  queue.push(rest);
  Save.data.coins = S.coins;
  if (!S.won) { Save.store(); storeRun(); }
  if (!busy) pump();
}
async function pump() {
  busy = true;
  for (;;) {
    while (queue.length) {
      const ev = queue.shift();
      for (const e of ev) {
        speed = queue.length ? 2.4 : 1;
        const h = PLAY[e.t];
        if (h) await h(e);
      }
    }
    // the next single pour, chosen on the board as it is now
    const st = E.step(S);
    if (st.length) {
      speed = 1;
      for (const e of st) await PLAY[e.t](e);
      continue;
    }
    // no pour is left, also for drops made during the animation
    if (E.ready(S).length) {
      speed = 1;
      await hold();
      if (queue.length) continue;
    }
    const more = E.settle(S, true);
    if (!more.some((e) => e.t !== 'win' && e.t !== 'stuck')) break;
    queue.push(more);
    Save.data.coins = S.coins;
    if (!S.won) { Save.store(); storeRun(); }
  }
  await wait(60);
  speed = 1;
  syncView();
  busy = false;
  Save.data.coins = S.coins;
  updateHUD();
  if (S.won) { onWin(); return; }
  Save.store();
  storeRun();
  if (S.stuck) onStuck();
}

// ---------- HUD ----------
function updateCoins() {
  const el = $('#coinsN');
  const v = String(Math.max(0, Math.round(shown ? shown.coins : Save.data.coins)));
  if (el.textContent !== v) {
    el.textContent = v;
    const p = $('#coins'); p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump');
  }
}
function buildGoals() {
  const box = $('#goals');
  box.innerHTML = '';
  const keys = ['tiles'].concat(E.GOAL_KEYS.filter((k) => S.goal[k] > 0));
  keys.forEach((k) => {
    const d = document.createElement('div');
    d.className = 'chip' + (k === 'tiles' ? ' main' : '');
    d.id = 'g-' + k;
    d.innerHTML = ICON[k] + '<b></b>' + (k === 'tiles' ? '<i class="bar"><u></u></i>' : '');
    box.appendChild(d);
  });
  updateGoals(true);
}
function updateGoals(silent) {
  ['tiles'].concat(E.GOAL_KEYS).forEach((k) => {
    const el = $('#g-' + k);
    if (!el) return;
    const left = Math.max(0, S.goal[k] - shown[k]);
    const b = el.querySelector('b');
    const txt = left ? String(left) : '✓';
    if (b.textContent !== txt) {
      b.textContent = txt;
      if (!silent) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    }
    el.classList.toggle('done', !left);
    if (k === 'tiles') el.querySelector('u').style.width = Math.min(100, shown.tiles / S.goal.tiles * 100) + '%';
  });
}
function buildBoosters() {
  const box = $('#boosters');
  box.innerHTML = '';
  ['hammer', 'swap', 'shuffle'].forEach((k) => {
    const b = document.createElement('button');
    b.className = 'boost';
    b.id = 'b-' + k;
    b.setAttribute('aria-label', T.boosters[k][0]);
    b.innerHTML = ICON[k] + '<span class="badge"></span><span class="price"></span><span class="lockl"></span>';
    b.addEventListener('click', () => { Sfx.unlock(); useBooster(k); });
    box.appendChild(b);
  });
}
function boosterOpen(k) { return S && S.n >= E.BOOSTER_LEVEL[k]; }
function canPay(k) { return (Save.data.boost[k] || 0) > 0 || S.coins >= PRICE[k]; }
function updateBoosters() {
  ['hammer', 'swap', 'shuffle'].forEach((k) => {
    const b = $('#b-' + k);
    if (!b) return;
    const open = boosterOpen(k), n = Save.data.boost[k] || 0;
    b.classList.toggle('locked', !open);
    b.classList.toggle('active', mode === k);
    b.querySelector('.badge').textContent = open && n > 0 ? String(n) : '';
    b.querySelector('.price').innerHTML = open && n === 0 ? ICON.coin + PRICE[k] : '';
    b.querySelector('.lockl').textContent = open ? '' : `${T.level} ${E.BOOSTER_LEVEL[k]}`;
  });
}
function updateHUD() {
  updateCoins();
  updateGoals(true);
  updateBoosters();
  const lv = $('#lvl');
  $('#lvlT').textContent = `${T.level} ${S.n}`;
  lv.classList.toggle('hard', S.hard === 1);
  lv.classList.toggle('super', S.hard === 2);
}
let toastTimer = 0;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 1600);
}
function banner(title, sub, cls) {
  const el = $('#banner');
  el.className = cls || '';
  el.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`;
  setTimeout(() => el.classList.add('out'), 1300);
  setTimeout(() => el.classList.add('hidden'), 1700);
}

// ---------- cards ----------
function showCard(html, buttons, after) {
  return new Promise((res) => {
    const card = $('#card');
    card.innerHTML = html + '<div class="btns"></div>';
    const box = card.querySelector('.btns');
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.className = 'btn' + (b.cls ? ' ' + b.cls : '');
      el.innerHTML = b.label + (b.coin ? ICON.coin : '');
      if (b.disabled) el.disabled = true;
      el.addEventListener('click', () => {
        Sfx.unlock(); Sfx.click();
        if (!b.keep) hideCard();
        if (b.fn) b.fn();
        if (!b.keep) res(b.value);
      });
      box.appendChild(el);
    });
    if (after) after(card);
    $('#overlay').classList.remove('hidden');
  });
}
function hideCard() { $('#overlay').classList.add('hidden'); }
function cardOpen() { return !$('#overlay').classList.contains('hidden'); }

// A small picture of a mechanic for the intro card, drawn with the board's own code.
function drawTip(cvs, key) {
  const d = Math.min(2.5, window.devicePixelRatio || 1), w = 240, h = 150;
  cvs.width = w * d; cvs.height = h * d;
  cvs.style.width = w + 'px'; cvs.style.height = h + 'px';
  const keep = { g, R, TH, shown };
  g = cvs.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  R = 36; TH = R * 0.15;
  shown = { tiles: 0, byColor: [0, 0, 0, 0, 0, 0, 0, 0] };
  const now = performance.now();
  const A = [w / 2 - R * 0.78, h * 0.5], B = [w / 2 + R * 0.78, h * 0.5 + R * SQ3 * K / 2];
  const stack10 = [3, 3, 3, 3, 3, 3, 3, 3, 3, 3];
  const one = (fn) => { drawPlate(w / 2, h * 0.62, key === 'moss', false, false); fn(w / 2, h * 0.62); };
  const two = (fa, fb) => { drawPlate(A[0], A[1], false, false, false); fa(A[0], A[1]); drawPlate(B[0], B[1], key === 'moss', false, false); fb(B[0], B[1]); };
  const st = (s) => (x, y) => drawStack(x, y, s, 1);
  if (key === 'coin') one((x, y) => drawLock({ kind: 'coin', price: 30 }, x, y));
  else if (key === 'color') one((x, y) => drawLock({ kind: 'color', color: 5, need: 20 }, x, y));
  else if (key === 'total') one((x, y) => drawLock({ kind: 'total', need: 40 }, x, y));
  else if (key === 'gem') two(st(stack10), (x, y) => drawGem(x, y + R * 0.3 * K, R * 0.24));
  else if (key === 'ice') two(st(stack10), (x, y) => drawBlock({ kind: 'ice' }, x, y, now));
  else if (key === 'crate') two(st(stack10), (x, y) => drawBlock({ kind: 'crate', hp: 2 }, x, y, now));
  else if (key === 'chest') two(st(stack10), (x, y) => drawBlock({ kind: 'chest', coins: 20 }, x, y, now));
  else if (key === 'stone') two(st([1, 1, 4, 4, 4, 4, 4, 4]), (x, y) => drawBlock({ kind: 'stone', count: 3 }, x, y, now));
  else if (key === 'moss') two(st([0, 0, 0]), st(stack10));
  g = keep.g; R = keep.R; TH = keep.TH; shown = keep.shown;
}

function introCard(key) {
  const [title, text] = T.mech[key];
  return showCard(`<div class="tag">${T.newThing}</div><h1>${title}</h1><canvas class="tipc"></canvas><p>${text}</p>`,
    [{ label: T.gotIt, cls: 'primary' }], (card) => drawTip(card.querySelector('canvas'), key));
}
function boosterCard(k) {
  const [name, text] = T.boosters[k];
  return showCard(`<div class="tag">${T.newBooster}</div><div class="bicon">${ICON[k]}</div><h1>${name}</h1><p>${text}</p><div class="reward">${T.free2}</div>`,
    [{ label: T.gotIt, cls: 'primary' }]);
}
function rulesCard() {
  return showCard(`<h1>${T.howTo}</h1><ol class="rules">${T.rules.map((r) => `<li>${r}</li>`).join('')}</ol>`,
    [{ label: T.gotIt, cls: 'primary' }]);
}
function openMenu() {
  if (busy || cardOpen()) return;
  const html = `<h1>${T.menu}</h1><div class="stat">${T.level} ${S.n}</div>`;
  const btns = [
    { label: `${T.sound}: ${Save.data.sound ? T.on : T.off}`, cls: 'ghost', keep: true, fn: () => { Save.data.sound = !Save.data.sound; Save.store(); hideCard(); openMenu(); } },
    { label: `${T.haptics}: ${Save.data.haptics ? T.on : T.off}`, cls: 'ghost', keep: true, fn: () => { Save.data.haptics = !Save.data.haptics; Save.store(); hideCard(); openMenu(); } },
    { label: T.howTo, cls: 'ghost', fn: () => rulesCard() },
    { label: T.restart, cls: 'ghost', fn: () => restartLevel() },
    { label: T.games, cls: 'ghost', fn: () => goHub() },
    { label: T.close, cls: 'primary' }
  ];
  showCard(html, btns);
}

// ---------- boosters, locks ----------
function pay(k) {
  if ((Save.data.boost[k] || 0) > 0) Save.data.boost[k]--;
  else { S.coins -= PRICE[k]; shown.coins = S.coins; }
  Save.data.coins = S.coins;
  Save.store();
  updateCoins();
  updateBoosters();
}
function setMode(k) {
  mode = k;
  swapFrom = -1;
  const bar = $('#modeBar');
  if (k) { $('#modeT').textContent = k === 'hammer' ? T.hammerMode : T.swapMode1; bar.classList.remove('hidden'); }
  else bar.classList.add('hidden');
  updateBoosters();
}
function cancelMode() {
  setMode(null);
  if (S.stuck) onStuck();
}
function useBooster(k) {
  if (!S || busy || S.won || cardOpen()) return;
  if (!boosterOpen(k)) { toast(fmt(T.unlockAt, E.BOOSTER_LEVEL[k])); return; }
  if (mode === k) { cancelMode(); return; }
  if (!canPay(k)) {
    toast(T.noCoins);
    const b = $('#b-' + k); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
    Hap.notify('error');
    return;
  }
  Sfx.click();
  if (k === 'shuffle') { setMode(null); pay(k); run(E.shuffleTray(S)); return; }
  setMode(k);
}
function askBuy(id) {
  const lock = S.cells[id].lock;
  showCard(`<h1>${T.buyT}</h1><p>${T.buyP}</p>`, [
    { label: fmt(T.buy, lock.price), coin: true, cls: 'good', disabled: S.coins < lock.price, fn: () => run(E.buyLock(S, id)) },
    { label: T.cancel, cls: 'ghost' }
  ]);
}
function tapCell(id) {
  const c = S.cells[id];
  if (mode === 'hammer') {
    if (E.isOpen(c) && c.stack.length) { pay('hammer'); setMode(null); run(E.hammer(S, id)); }
    return;
  }
  if (mode === 'swap') {
    if (swapFrom < 0) {
      if (E.isOpen(c) && c.stack.length) { swapFrom = id; $('#modeT').textContent = T.swapMode2; Sfx.pick(); }
      return;
    }
    if (id === swapFrom) { swapFrom = -1; $('#modeT').textContent = T.swapMode1; return; }
    if (E.isOpen(c)) { const a = swapFrom; pay('swap'); setMode(null); run(E.swap(S, a, id)); }
    return;
  }
  if (c.lock && c.lock.kind === 'coin') { askBuy(id); return; }
  if (c.lock) { toast(c.lock.kind === 'color' ? T.mech.color[1] : T.mech.total[1]); return; }
}

// ---------- input ----------
function pointAt(e) {
  const r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
function traySlotAt(x, y) {
  for (let i = 0; i < 3; i++) {
    const st = V.tray[i];
    if (!st) continue;
    const h = st.length * TH * TRAY_SC;
    if (Math.abs(x - slotX[i]) < R * 1.25 && y > trayY - h - R * 1.0 && y < trayY + R * 0.9) return i;
  }
  return -1;
}
function cellAt(x, y) {
  for (let j = order.length - 1; j >= 0; j--) {
    const id = order[j], c = V.cells[id];
    const [cx, cy] = cellXY(id);
    const h = c.lock ? R * 0.4 : c.block ? R * 0.5 : c.stack.length * TH;
    if (Math.abs(x - cx) < R * 0.9 && y > cy - h - R * 0.7 && y < cy + R * 0.75) return id;
  }
  return -1;
}
function findSnap() {
  const bx = drag.x, by = drag.y - R * 1.3;
  let best = -1, bd = R * 1.25;
  for (const id of order) {
    const v = V.cells[id];
    if (!E.isFree(S.cells[id]) || v.stack.length || v.lock || v.block) continue;
    const [x, y] = cellXY(id);
    const d = Math.hypot(x - bx, (y - by) * 0.9);
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}
let tapStart = null;
cv.addEventListener('pointerdown', (e) => {
  Sfx.unlock();
  if (!S || cardOpen() || S.won) return;
  const [x, y] = pointAt(e);
  if (!mode && !S.stuck) {
    const slot = traySlotAt(x, y);
    if (slot >= 0) {
      drag = { slot, x, y, id: e.pointerId };
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
      snap = findSnap();
      Sfx.pick(); Hap.impact('light');
      return;
    }
  }
  if (busy) return;   // taps on cells wait for the board; drags from the tray do not
  tapStart = { x, y };
});
cv.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const [x, y] = pointAt(e);
  drag.x = x; drag.y = y;
  const s = findSnap();
  if (s !== snap && s >= 0) Hap.impact('light');
  snap = s;
});
function endDrag(e, cancel) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  const target = cancel ? -1 : snap;
  snap = -1;
  if (target >= 0) {
    const ev = E.place(S, d.slot, target, 'step');   // pours and clears come later, in pump()
    if (ev) { V.tray[d.slot] = null; hideTutorial(); run(ev); return; }
  }
  back = { slot: d.slot, x: d.x, y: d.y - R * 1.3, t: 0 };
}
cv.addEventListener('pointerup', (e) => {
  if (drag) { endDrag(e, false); return; }
  if (!tapStart || busy || cardOpen()) { tapStart = null; return; }
  const [x, y] = pointAt(e);
  const moved = Math.hypot(x - tapStart.x, y - tapStart.y);
  tapStart = null;
  if (moved > 14) return;
  const id = cellAt(x, y);
  if (id >= 0) tapCell(id);
});
cv.addEventListener('pointercancel', (e) => { endDrag(e, true); tapStart = null; });

// ---------- tutorial (level 1) ----------
let handOn = false;
function showTutorial() {
  if (!LV.hint) return;
  handOn = true;
  $('#hand').innerHTML = ICON.hand;
  $('#hand').classList.remove('hidden');
  const tip = $('#tip');
  tip.innerHTML = `${T.tutorial}<br><span style="opacity:.8;font-size:14px">${T.tutorial2}</span>`;
  tip.classList.remove('hidden');
}
function hideTutorial() {
  if (!handOn) return;
  handOn = false;
  $('#hand').classList.add('hidden');
  $('#tip').classList.add('hidden');
}
function moveHand(now) {
  if (!handOn || !LV || !LV.hint) return;
  const q = (now % 1800) / 1800;
  const p = Math.min(1, Math.max(0, (q - 0.15) / 0.6));
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const [cx, cy] = cellXY(LV.hint.cell);
  const x0 = slotX[LV.hint.slot], y0 = trayY - R * 0.4;
  const x = x0 + (cx - x0) * e, y = y0 + (cy + R * 0.2 - y0) * e;
  const el = $('#hand');
  el.style.transform = `translate(${x - 14}px, ${y - 6}px) scale(${q < 0.15 ? 0.9 : 1})`;
  el.style.opacity = q > 0.85 ? String(Math.max(0, 1 - (q - 0.85) / 0.15)) : '1';
}

// ---------- level flow ----------
async function onStuck() {
  if (stuckOpen || S.won) return;
  stuckOpen = true;
  Sfx.lose(); Hap.notify('error');
  await wait(250);
  const btns = [];
  const coinLock = S.cells.find((c) => c && c.lock && c.lock.kind === 'coin');
  if (coinLock) {
    btns.push({ label: `${T.openCell} · ${coinLock.lock.price}`, coin: true, cls: 'good', disabled: S.coins < coinLock.lock.price, fn: () => run(E.buyLock(S, coinLock.id)) });
  }
  btns.push({
    label: `${T.cont} · ${PRICE.revive}`, coin: true, cls: 'primary', disabled: S.coins < PRICE.revive,
    fn: () => { S.coins -= PRICE.revive; shown.coins = S.coins; updateCoins(); run(E.revive(S)); }
  });
  if (boosterOpen('hammer') && canPay('hammer')) btns.push({ label: T.useHammer, fn: () => setMode('hammer') });
  btns.push({ label: T.retry, cls: 'ghost', fn: () => restartLevel() });
  const left = Math.max(0, S.goal.tiles - S.got.tiles);
  await showCard(`<h1>${T.stuckT}</h1><p>${T.stuckP}</p><div class="stat">${ICON.tiles.replace('<svg', '<svg style="width:22px;height:22px;vertical-align:-5px"')} ${left}</div>`, btns);
  stuckOpen = false;
}

async function onWin() {
  const n = S.n, reward = S.reward, combo = S.bestCombo;
  S.coins += reward;
  Save.data.coins = S.coins;
  Save.data.level = n + 1;
  Save.data.attempt = 0;
  Save.store();
  clearRun();
  Sfx.win(); Hap.notify('success');
  confetti();
  await wait(700);
  await showCard(`<div class="tag">${T.level} ${n}</div><h1>${T.win}</h1><div class="reward">+${reward} ${ICON.coin}</div>` +
    (combo >= 2 ? `<div class="stat">${fmt(T.bestCombo, combo)}</div>` : ''),
  [{ label: T.next, cls: 'primary' }]);
  startLevel();
}

function restartLevel() {
  Save.data.attempt = (Save.data.attempt || 0) + 1;
  Save.store();
  clearRun();
  startLevel();
}

async function startLevel() {
  setMode(null);
  hideTutorial();
  drag = null; back = null; snap = -1;
  queue.length = 0; speed = 1;
  fx.flyers = []; fx.items = []; fx.pops = [];
  const n = Save.data.level;
  LV = E.generateLevel(n);
  S = null;
  const saved = loadRun();
  if (saved && saved.level === n) { try { S = E.restore(saved.state); } catch (e) { S = null; } }
  if (!S) S = E.newGame(LV, { attempt: Save.data.attempt || 0, coins: Save.data.coins });
  S.coins = Save.data.coins;
  syncView();
  trayIn = S.moves ? 1 : 0;
  buildGoals();
  updateHUD();
  layout();
  for (const k of ['hammer', 'swap', 'shuffle']) {
    if (n >= E.BOOSTER_LEVEL[k] && !Save.seen('b-' + k)) {
      Save.mark('b-' + k);
      Save.data.boost[k] = (Save.data.boost[k] || 0) + 2;
      Save.store();
      updateBoosters();
      await boosterCard(k);
    }
  }
  if (LV.intro && !Save.seen('m-' + LV.intro)) {
    Save.mark('m-' + LV.intro);
    Save.store();
    await introCard(LV.intro);
  }
  if (!S.moves) {
    if (S.hard === 2) banner(T.superHard, fmt(T.collect, S.goal.tiles), 'super');
    else if (S.hard === 1) banner(T.hard, fmt(T.collect, S.goal.tiles), 'hard');
    else banner(`${T.level} ${n}`, fmt(T.collect, S.goal.tiles));
    if (S.hard) Hap.notify('warning');
  }
  if (n === 1 && !S.moves) showTutorial();
  if (S.moves) run([]);   // a saved run can stop between a drop and its clears; pump() settles it
  else if (S.stuck) onStuck();
}

// ---------- start ----------
$('#homeBtn').innerHTML = ICON.home;
$('#menuBtn').innerHTML = ICON.menu;
$('#coinIc').innerHTML = ICON.coin;
$('#homeBtn').addEventListener('click', goHub);
$('#menuBtn').addEventListener('click', () => { Sfx.unlock(); openMenu(); });
$('#modeX').addEventListener('click', () => { Sfx.click(); cancelMode(); });
window.addEventListener('resize', resize);
setupTelegram();
buildBoosters();
resize();
Save.load(() => {
  window.__hexcascade = true;
  startLevel();
  requestAnimationFrame(frame);
});
