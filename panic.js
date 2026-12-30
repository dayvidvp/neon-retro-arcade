'use strict';
/*
 * NEON PANIC — een moderne browserversie van de klassieke "Qix / Gals Panic"-arcadegame.
 *
 * Speelveld: een raster van GW x GH cellen.
 *   EMPTY   = nog niet geclaimd (de foto is bedekt)
 *   CLAIMED = geclaimd (de foto is zichtbaar); de rand hiervan is waar je veilig beweegt
 *   TRAIL   = de lijn die je op dit moment tekent (kwetsbaar!)
 */
(() => {
  // ---------------------------------------------------------------- constants
  const CELL = 4, GW = 200, GH = 150, W = GW * CELL, H = GH * CELL;
  const EMPTY = 0, CLAIMED = 1, TRAIL = 2;
  const TARGET = 0.75;               // fractie die onthuld moet worden
  const EDGE_SPEED = 0.8;            // cellen per tick langs de rand
  const DRAW_SPEED = 0.6;            // cellen per tick tijdens het tekenen
  const RETRACE_SPEED = 3;           // cellen per tick bij terugschieten
  const BORDER = 2 * GW + 2 * (GH - 2);
  const INTERIOR = GW * GH - BORDER;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = W;
  canvas.height = H;

  const grid = new Uint8Array(GW * GH);
  const I = (x, y) => y * GW + x;
  const inB = (x, y) => x >= 0 && y >= 0 && x < GW && y < GH;

  // Offscreen layers (raster resolution) for the cover mask and the glowing edges.
  const maskCv = document.createElement('canvas'); maskCv.width = GW; maskCv.height = GH;
  const mctx = maskCv.getContext('2d'); const maskImg = mctx.createImageData(GW, GH);
  const edgeCv = document.createElement('canvas'); edgeCv.width = GW; edgeCv.height = GH;
  const ectx = edgeCv.getContext('2d'); const edgeImg = ectx.createImageData(GW, GH);
  const glowCv = document.createElement('canvas'); glowCv.width = W; glowCv.height = H;
  const gctx = glowCv.getContext('2d');

  // ---------------------------------------------------------------- state
  const S = {
    state: 'menu', level: 1, score: 0, lives: 3, percent: 0,
    multiplier: 1, freezeTimer: 0, speedTimer: 0,
    crt: localStorage.getItem('neonpanic.crt') === '1',
    skin: localStorage.getItem('neonpanic.skin') || 'cyan',
    timeLeft: 60, maxTime: 60, emergency: false, emergencySpawned: false, lastAlertSec: 0,
    img: null, cover: null, credit: null, nextImage: null,
    maskAlpha: 1, shake: 0, flash: 0, tick: 0, clearShown: false,
    source: 'picsum', theme: 'nature',
    hiscore: +localStorage.getItem('neonpanic.hi') || 0,
    muted: localStorage.getItem('neonpanic.muted') === '1',
  };
  const SKINS = {
    cyan:   { name: 'Cyan Neon',      body: '#00f0ff', trail: '#ff3df2', glow: '#00f0ff', spark: '#00f0ff' },
    solar:  { name: 'Solar Flare',   body: '#ffb02e', trail: '#ff4500', glow: '#ff8a00', spark: '#ffe94d' },
    vapor:  { name: 'Vaporwave Pink', body: '#ff3df2', trail: '#9b4dff', glow: '#ff3df2', spark: '#ff85f5' },
    matrix: { name: 'Matrix Green',   body: '#3dff6b', trail: '#00e676', glow: '#3dff6b', spark: '#7dff6b' },
  };
  const player = { x: 0, y: 0, mode: 'edge', trail: [], startX: 0, startY: 0, acc: 0, invuln: 0, still: 0, fuse: -1, hasShield: false, nearMissCooldown: 0 };
  let boss = null, minions = [], sparks = [], bullets = [], particles = [], floaters = [], pctVisuals = [], powerups = [];
  const used = new Set();

  // ---------------------------------------------------------------- input
  const keys = { draw: false };
  const dirStack = [];
  const DIRS = {
    ArrowUp: [0, -1], KeyW: [0, -1], T_UP: [0, -1],
    ArrowDown: [0, 1], KeyS: [0, 1], T_DOWN: [0, 1],
    ArrowLeft: [-1, 0], KeyA: [-1, 0], T_LEFT: [-1, 0],
    ArrowRight: [1, 0], KeyD: [1, 0], T_RIGHT: [1, 0],
  };
  const DRAW_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight', 'KeyX', 'KeyJ']);
  const pushDir = (k) => { if (!dirStack.includes(k)) dirStack.push(k); };
  const popDir = (k) => { const i = dirStack.indexOf(k); if (i >= 0) dirStack.splice(i, 1); };
  const currentDir = () => (dirStack.length ? DIRS[dirStack[dirStack.length - 1]] : null);

  window.addEventListener('keydown', (e) => {
    if (document.getElementById('neon-panic-container')?.classList.contains('hidden')) return;
    if (e.target.tagName === 'INPUT' && e.code !== 'Enter') return;
    if (DIRS[e.code]) { pushDir(e.code); e.preventDefault(); }
    if (DRAW_KEYS.has(e.code)) { keys.draw = true; e.preventDefault(); }
    if (e.repeat) return;
    if (e.code === 'Enter') {
      if (S.state === 'menu') newGame();
      else if (S.state === 'clear' && S.clearShown) nextLevel();
      else if (S.state === 'gameover') newGame();
    }
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if (e.code === 'KeyM') { S.muted = !S.muted; localStorage.setItem('neonpanic.muted', S.muted ? '1' : '0'); }
    if (e.code === 'KeyC') toggleCRT();
  });
  window.addEventListener('keyup', (e) => {
    if (DIRS[e.code]) popDir(e.code);
    if (DRAW_KEYS.has(e.code)) keys.draw = false;
  });
  window.addEventListener('blur', () => {
    dirStack.length = 0; keys.draw = false;
    if (S.state === 'playing') togglePause();
  });

  // Touch controls
  document.querySelectorAll('.dpad button').forEach((b) => {
    const k = b.dataset.k;
    const down = (e) => { e.preventDefault(); pushDir(k); b.classList.add('active'); };
    const up = (e) => { e.preventDefault(); popDir(k); b.classList.remove('active'); };
    b.addEventListener('pointerdown', down);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, up));
  });
  const tDraw = document.getElementById('t-draw');
  tDraw.addEventListener('pointerdown', (e) => { e.preventDefault(); keys.draw = true; tDraw.classList.add('active'); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
    tDraw.addEventListener(ev, (e) => { e.preventDefault(); keys.draw = false; tDraw.classList.remove('active'); }));

  // ---------------------------------------------------------------- audio
  let ac = null;
  function audio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ } }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(f, d, type = 'square', v = 0.04, f2 = null, delay = 0) {
    if (S.muted) return;
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(a.destination);
    o.start(t); o.stop(t + d + 0.02);
  }
  const sfx = {
    start: () => tone(440, 0.08, 'square', 0.03, 660),
    tick: () => tone(900, 0.025, 'square', 0.012),
    retrace: () => tone(700, 0.25, 'sawtooth', 0.03, 140),
    claim: (big) => {
      tone(523, 0.12, 'triangle', 0.07); tone(784, 0.15, 'triangle', 0.07, null, 0.08);
      if (big) tone(1046, 0.3, 'triangle', 0.07, null, 0.18);
    },
    die: () => { tone(320, 0.7, 'sawtooth', 0.08, 40); tone(160, 0.7, 'square', 0.04, 30); },
    kill: () => tone(1300, 0.18, 'square', 0.04, 300),
    win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.25, 'triangle', 0.07, null, i * 0.1)),
    emergency: () => { tone(880, 0.06, 'sawtooth', 0.05, 440); },
    timeup: () => { tone(220, 0.7, 'sawtooth', 0.08, 40); tone(110, 0.8, 'square', 0.06, 20); },
    powerup: () => { tone(600, 0.1, 'triangle', 0.06, 1200); tone(900, 0.15, 'sine', 0.07, 1800, 0.08); },
    shieldBreak: () => { tone(240, 0.35, 'sawtooth', 0.08, 90); tone(480, 0.25, 'square', 0.06, 180); },
    nearmiss: () => { tone(880, 0.08, 'triangle', 0.06, 1320); tone(1100, 0.1, 'sine', 0.06, 1650, 0.04); },
    freeze: () => { tone(900, 0.25, 'sine', 0.06, 300); },
  };

  // ---------------------------------------------------------------- images (open licensed)
  function fetchT(url, ms = 9000) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    return fetch(url, { signal: c.signal }).finally(() => clearTimeout(t));
  }
  function loadImg(url, ms = 12000) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      const t = setTimeout(() => { img.src = ''; rej(new Error('timeout')); }, ms);
      img.onload = () => { clearTimeout(t); img.naturalWidth >= 300 ? res(img) : rej(new Error('too small')); };
      img.onerror = () => { clearTimeout(t); rej(new Error('load error')); };
      img.src = url;
    });
  }
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Lorem Picsum — random photos from Unsplash (Unsplash License).
  async function fetchPicsum() {
    for (let attempt = 0; attempt < 3; attempt++) {
      const page = 1 + ((Math.random() * 20) | 0);
      const res = await fetchT(`https://picsum.photos/v2/list?page=${page}&limit=50`);
      if (!res.ok) continue;
      const list = (await res.json()).filter((p) => p.width >= p.height && !used.has('p' + p.id));
      if (!list.length) continue;
      const p = list[(Math.random() * list.length) | 0];
      used.add('p' + p.id);
      try {
        const img = await loadImg(`https://picsum.photos/id/${p.id}/1200/900`);
        return { img, credit: { author: p.author, license: 'Unsplash License', licenseUrl: 'https://unsplash.com/license', url: p.url, source: 'Lorem Picsum' } };
      } catch (e) { /* try another */ }
    }
    throw new Error('Picsum unavailable');
  }

  // Openverse — Creative Commons / public domain images searchable by theme.
  async function fetchOpenverse(q) {
    const base = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20&aspect_ratio=wide`;
    let res = await fetchT(`${base}&page=${1 + ((Math.random() * 3) | 0)}`, 12000);
    if (!res.ok) res = await fetchT(`${base}&page=1`, 12000);
    if (!res.ok) throw new Error('Openverse unavailable');
    const data = await res.json();
    const results = shuffle((data.results || []).filter((r) => !r.mature && !used.has('o' + r.id)));
    for (const r of results.slice(0, 8)) {
      try {
        const img = await loadImg(r.url, 9000);
        used.add('o' + r.id);
        const lic = (r.license || '').toLowerCase();
        const license = lic === 'cc0' ? 'CC0' : lic === 'pdm' ? 'Public Domain' : `CC ${lic.toUpperCase()} ${r.license_version || ''}`.trim();
        return { img, credit: { title: r.title, author: r.creator || NeonI18n.t('pn.credit.unknown'), license, licenseUrl: r.license_url, url: r.foreign_landing_url, source: 'Openverse' } };
      } catch (e) { /* try next */ }
    }
    throw new Error('No usable Openverse results');
  }

  // Offline fallback: a procedurally generated synthwave landscape.
  function proceduralImage() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const hue = Math.random() * 360;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, `hsl(${hue},70%,25%)`); sky.addColorStop(0.6, `hsl(${hue + 50},85%,60%)`); sky.addColorStop(1, `hsl(${hue + 80},90%,70%)`);
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = `hsl(${hue + 60},100%,80%)`; g.beginPath(); g.arc(W * (0.3 + Math.random() * 0.4), H * 0.45, 80, 0, Math.PI * 2); g.fill();
    for (let l = 0; l < 4; l++) {
      g.fillStyle = `hsl(${hue + 200},40%,${30 - l * 7}%)`;
      g.beginPath(); g.moveTo(0, H);
      let y = H * (0.5 + l * 0.1);
      for (let x = 0; x <= W; x += 10) { y += (Math.random() - 0.5) * 24; g.lineTo(x, y); }
      g.lineTo(W, H); g.fill();
    }
    return { img: c, credit: { author: 'Neon Panic', license: 'gegenereerd (offline)', source: 'fallback' } };
  }

  // ---------------------------------------------------------------- local wallpaper support
  let localFiles = [];
  let localIndex = 0;

  function loadLocalImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({
        img,
        credit: {
          title: file.name,
          author: NeonI18n.t('pn.credit.own'),
          license: NeonI18n.t('pn.credit.localFile'),
          licenseUrl: null,
          url: null,
          source: NeonI18n.t('pn.credit.folder')
        }
      });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not load local file: ' + file.name));
      };
      img.src = url;
    });
  }

  async function fetchLocalWallpaper() {
    if (!localFiles.length) throw new Error('No local images selected');
    if (localIndex >= localFiles.length) {
      localIndex = 0;
      shuffle(localFiles);
    }
    const file = localFiles[localIndex++];
    return await loadLocalImage(file);
  }

  async function fetchImage() {
    try {
      if (S.source === 'local') {
        if (localFiles.length > 0) {
          try { return await fetchLocalWallpaper(); } catch (e) { console.warn(e); }
        } else {
          // Geen bestanden geselecteerd, meld dit vriendelijk en val terug op Picsum
          console.warn('No local wallpapers selected; falling back to a random photo.');
        }
      }
      if (S.source === 'openverse' && S.theme.trim()) {
        try { return await fetchOpenverse(S.theme.trim()); } catch (e) { console.warn(e); }
      }
      return await fetchPicsum();
    } catch (e) {
      console.warn(e);
      return proceduralImage();
    }
  }

  function computeCover() {
    const iw = S.img.naturalWidth || S.img.width, ih = S.img.naturalHeight || S.img.height;
    const s = Math.max(W / iw, H / ih);
    S.cover = { w: iw * s, h: ih * s, x: (W - iw * s) / 2, y: (H - ih * s) / 2 };
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function creditHTML(full) {
    const c = S.credit; if (!c) return '';
    const title = full && c.title ? `“${esc(c.title)}” — ` : '';
    const who = c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.author)}</a>` : esc(c.author);
    const lic = c.licenseUrl ? `<a href="${esc(c.licenseUrl)}" target="_blank" rel="noopener">${esc(c.license)}</a>` : esc(c.license);
    return `📷 ${title}${who} · ${lic} · ${esc(c.source)}`;
  }

  // ---------------------------------------------------------------- grid helpers
  function isEdge(x, y) {
    if (grid[I(x, y)] !== CLAIMED) return false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (inB(nx, ny) && grid[I(nx, ny)] !== CLAIMED) return true;
      }
    }
    return false;
  }

  function nearestEdge(x, y) {
    const seen = new Uint8Array(GW * GH);
    const q = [I(x, y)]; seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], cx = c % GW, cy = (c / GW) | 0;
      if (isEdge(cx, cy)) return [cx, cy];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (inB(nx, ny) && !seen[I(nx, ny)]) { seen[I(nx, ny)] = 1; q.push(I(nx, ny)); }
      }
    }
    return [x, y];
  }

  function rebuildOverlay() {
    const m = maskImg.data, e = edgeImg.data;
    let claimed = 0;
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const i = I(x, y), p = i * 4;
        if (grid[i] === CLAIMED) {
          claimed++;
          m[p + 3] = 0;
          if (isEdge(x, y)) { e[p] = 0; e[p + 1] = 240; e[p + 2] = 255; e[p + 3] = 255; } else e[p + 3] = 0;
        } else {
          const pat = (x + y) % 6 === 0 || (x - y + 600) % 6 === 0;
          m[p] = pat ? 30 : 10; m[p + 1] = pat ? 22 : 8; m[p + 2] = pat ? 64 : 26; m[p + 3] = 244;
          e[p + 3] = 0;
        }
      }
    }
    mctx.putImageData(maskImg, 0, 0);
    ectx.putImageData(edgeImg, 0, 0);
    gctx.clearRect(0, 0, W, H);
    gctx.imageSmoothingEnabled = false;
    gctx.filter = 'blur(5px)';
    gctx.drawImage(edgeCv, 0, 0, W, H);
    gctx.filter = 'none';
    gctx.drawImage(edgeCv, 0, 0, W, H);
    return claimed;
  }

  // ---------------------------------------------------------------- entities
  function makeBouncer(x, y, r, speed, kind) {
    const a = Math.random() * Math.PI * 2;
    return { x, y, r, speed, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, kind, t: Math.random() * 100 };
  }
  function solidAt(x, y) {
    const cx = Math.floor(x), cy = Math.floor(y);
    return !inB(cx, cy) || grid[I(cx, cy)] === CLAIMED;
  }
  function setHeading(e, a, spd = e.speed) { e.vx = Math.cos(a) * spd; e.vy = Math.sin(a) * spd; }
  function rotateVel(e, a) {
    const c = Math.cos(a), s = Math.sin(a), vx = e.vx * c - e.vy * s;
    e.vy = e.vx * s + e.vy * c; e.vx = vx;
  }
  const angleToPlayer = (e) => Math.atan2(player.y + 0.5 - e.y, player.x + 0.5 - e.x);

  // Generic movement: drift with random wander and bounce off claimed territory.
  function moveBouncer(e, wander = 0.02) {
    e.t++;
    if (Math.random() < wander) setHeading(e, Math.atan2(e.vy, e.vx) + (Math.random() - 0.5) * 1.6, Math.hypot(e.vx, e.vy));
    const r = e.r, k = r * 0.7;
    const mult = S.emergency ? 1.25 : 1.0;
    const nx = e.x + e.vx * mult, sx = Math.sign(e.vx) * r;
    if (solidAt(nx + sx, e.y) || solidAt(nx + sx, e.y - k) || solidAt(nx + sx, e.y + k)) e.vx = -e.vx; else e.x = nx;
    const ny = e.y + e.vy * mult, sy = Math.sign(e.vy) * r;
    if (solidAt(e.x, ny + sy) || solidAt(e.x - k, ny + sy) || solidAt(e.x + k, ny + sy)) e.vy = -e.vy; else e.y = ny;
  }

  // ---- Minion catalogue: new types are introduced as the levels progress.
  const MINIONS = {
    spider: { from: 1, r: 2.5, speed: 0.40, pts: 500,  color: '#7dff6b' },
    bat:    { from: 2, r: 2.2, speed: 0.62, pts: 700,  color: '#b48cff' },
    slime:  { from: 3, r: 3.0, speed: 0.22, pts: 600,  color: '#3dffb8' },
    snake:  { from: 4, r: 2.0, speed: 0.45, pts: 1200, color: '#ffb02e' },
    wasp:   { from: 5, r: 2.0, speed: 0.42, pts: 1000, color: '#ffe94d' },
    ghost:  { from: 6, r: 3.0, speed: 0.16, pts: 0,    color: '#d8f6ff' },
  };
  // ---- Bosses rotate per level, each with its own trick.
  const BOSSES = [
    { kind: 'queen',  r: 6,   speed: 0.30 }, // lunges at you
    { kind: 'eye',    r: 5.5, speed: 0.26 }, // shoots at your line
    { kind: 'kraken', r: 5.5, speed: 0.22 }, // tentacles grow & shrink
  ];

  function makeMinion(kind, x, y) {
    const d = MINIONS[kind];
    const e = makeBouncer(x, y, d.r, Math.min(d.speed * (1 + S.level * 0.05), d.speed * 1.7), kind);
    e.baseR = d.r;
    if (kind === 'snake') { e.hist = []; e.body = Array.from({ length: 14 }, () => ({ x, y })); e.turn = 0; }
    if (kind === 'wasp') { e.phase = 'patrol'; e.timer = 90 + Math.random() * 120; }
    if (kind === 'ghost') { e.vis = 0; e.phaseT = Math.random() * 420; }
    return e;
  }

  function moveMinion(e) {
    switch (e.kind) {
      case 'spider':
        moveBouncer(e, 0.03);
        break;
      case 'bat': // zig-zag flight
        rotateVel(e, Math.sin(e.t * 0.15) * 0.13);
        moveBouncer(e, 0.01);
        break;
      case 'slime': // pulses in size
        e.r = e.baseR + Math.sin(e.t * 0.05) * 1.4;
        moveBouncer(e, 0.01);
        break;
      case 'snake': { // smooth curves, long deadly body
        e.turn = Math.max(-0.06, Math.min(0.06, e.turn + (Math.random() - 0.5) * 0.02));
        rotateVel(e, e.turn);
        moveBouncer(e, 0);
        e.hist.push({ x: e.x, y: e.y });
        if (e.hist.length > 60) e.hist.shift();
        for (let i = 0; i < e.body.length; i++) e.body[i] = e.hist[Math.max(0, e.hist.length - 1 - i * 3)];
        break;
      }
      case 'wasp': // patrols, then telegraphs and dashes at you while you draw
        e.timer--;
        if (e.phase === 'patrol') {
          moveBouncer(e, 0.03);
          if (e.timer <= 0 && player.mode === 'draw') { e.phase = 'warn'; e.timer = 35; e.t++; }
        } else if (e.phase === 'warn') {
          e.t++;
          setHeading(e, angleToPlayer(e), 0.001);
          if (e.timer <= 0) { e.phase = 'dash'; e.timer = 45; setHeading(e, angleToPlayer(e), 1.15); }
        } else {
          moveBouncer(e, 0);
          if (e.timer <= 0) { e.phase = 'patrol'; e.timer = 150 + Math.random() * 120; setHeading(e, Math.random() * 7); }
        }
        break;
      case 'ghost': { // drifts through walls, fades in and out, homes in on you
        e.t++; e.phaseT++;
        e.vis = Math.max(0, Math.min(1, Math.sin((e.phaseT / 420) * Math.PI * 2) * 1.6));
        const a = angleToPlayer(e) + Math.sin(e.t * 0.03) * 0.8;
        e.vx += (Math.cos(a) * e.speed - e.vx) * 0.03;
        e.vy += (Math.sin(a) * e.speed - e.vy) * 0.03;
        e.x = Math.max(2, Math.min(GW - 2, e.x + e.vx));
        e.y = Math.max(2, Math.min(GH - 2, e.y + e.vy));
        break;
      }
    }
  }

  function updateBoss() {
    const b = boss;
    if (b.kind === 'kraken') b.r = b.baseR + Math.sin(b.t * 0.04) * 2.5;
    if (b.kind === 'queen' && player.mode !== 'edge' && Math.random() < 0.006 + S.level * 0.002) setHeading(b, angleToPlayer(b));
    moveBouncer(b, 0.012);
    if (b.kind === 'eye') {
      if (b.blink > 0) b.blink--; else if (Math.random() < 0.005) b.blink = 10;

      // Vloeiende pupil-beweging naar de speler
      const targetAngle = angleToPlayer(b);
      b.look += (targetAngle - b.look) * 0.08;

      if (player.mode !== 'edge') {
        b.cool--;
        // Waarschuwing / telegraph 35 ticks voor het schot
        if (b.cool === 35) {
          // Vergrendel mikrichting met een kleine imperfecte spreiding (zodat ontwijken mogelijk is)
          b.aimAngle = targetAngle + (Math.random() - 0.5) * 0.25;
          tone(320, 0.2, 'sine', 0.03, 640);
        }

        if (b.cool <= 0) {
          // Vuur een tragere, zichtbare kogel af (0.42 i.p.v. 0.80)
          const bulletSpeed = Math.min(0.40 + S.level * 0.02, 0.50);
          const a = b.aimAngle !== undefined ? b.aimAngle : targetAngle;
          bullets.push({
            x: b.x + Math.cos(a) * b.r,
            y: b.y + Math.sin(a) * b.r,
            vx: Math.cos(a) * bulletSpeed,
            vy: Math.sin(a) * bulletSpeed,
            life: 380
          });
          burst(b.x * CELL, b.y * CELL, '#ff4d6d', 10, 2);
          tone(220, 0.12, 'sawtooth', 0.04, 550);
          // Veel ruimere herlaadtijd (ongeveer 3.5 tot 4.5 seconden)
          b.cool = Math.max(180, 250 - S.level * 8);
          b.aimAngle = undefined;
        }
      } else {
        // Op de veilige rand telt de timer veel trager af
        if (b.cool > 60) b.cool--;
      }
    }
    if (lineHit(b.x, b.y, b.r)) killPlayer();
  }

  function updateBullets() {
    for (const b of bullets) {
      b.x += b.vx; b.y += b.vy; b.life--;
      if (solidAt(b.x, b.y)) { b.life = 0; burst(b.x * CELL, b.y * CELL, '#ff4d6d', 6, 1.5); }
      else if (lineHit(b.x, b.y, 1.2)) { b.life = 0; killPlayer(); }
    }
    bullets = bullets.filter((b) => b.life > 0);
  }

  // Does a circle at (x, y) with radius r touch the line being drawn (or the player while drawing)?
  function lineHit(x, y, r) {
    if (player.mode !== 'edge') {
      const dx = player.x + 0.5 - x, dy = player.y + 0.5 - y;
      if (dx * dx + dy * dy <= (r + 1) * (r + 1)) return true;
    }
    if (!player.trail.length) return false;
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(GW - 1, Math.floor(x + r));
    const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(GH - 1, Math.floor(y + r));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (grid[I(cx, cy)] !== TRAIL) continue;
        const dx = cx + 0.5 - x, dy = cy + 0.5 - y;
        if (dx * dx + dy * dy <= r * r) return true;
      }
    }
    return false;
  }

  function minionHits(e) {
    if (e.kind === 'ghost' && e.vis < 0.6) return false;
    if (e.kind === 'wasp' && e.phase === 'warn') return lineHit(e.x, e.y, e.r);
    if (e.kind === 'snake') {
      for (let i = 0; i < e.body.length; i += 2) if (lineHit(e.body[i].x, e.body[i].y, i === 0 ? e.r : 1.6)) return true;
      return false;
    }
    return lineHit(e.x, e.y, e.r);
  }

  function makeSpark(x, y, dir) { return { x, y, dir, acc: 0, t: 0, hand: Math.random() < 0.5 ? 1 : -1 }; }
  function moveSpark(s) {
    s.t++;
    s.acc += Math.min(0.45 + S.level * 0.03, 0.75);
    while (s.acc >= 1) {
      s.acc -= 1;
      const d = s.dir;
      const right = [-d[1], d[0]], left = [d[1], -d[0]], back = [-d[0], -d[1]];
      if (Math.random() < 0.02) s.hand = -s.hand;
      const opts = s.hand > 0 ? [d, right, left, back] : [d, left, right, back];
      for (const o of opts) {
        const nx = s.x + o[0], ny = s.y + o[1];
        if (inB(nx, ny) && isEdge(nx, ny)) { s.x = nx; s.y = ny; s.dir = o; break; }
      }
    }
  }

  // ---------------------------------------------------------------- effects
  function burst(x, y, color, n = 30, sp = 3) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = Math.random() * sp + 0.5;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: 0.015 + Math.random() * 0.02, color, size: 1.5 + Math.random() * 2.5 });
    }
  }
  function floater(x, y, text, color = '#ffe94d') { floaters.push({ x, y, text, color, life: 1 }); }
  function addPctVisual(x, y, pct, big, pts, bbox) {
    pctVisuals.push({
      x, y, pct, pts, bbox,
      text: `+${pct.toFixed(1)}%`,
      sub: big ? NeonI18n.t('pn.mega') : NeonI18n.t('pn.pts', { n: pts.toLocaleString(NeonI18n.locale()) }),
      color: big ? '#ff3df2' : pct >= 5 ? '#00f0ff' : '#ffe94d',
      life: 1.0,
      age: 0,
      big,
    });
    // Extra ring met neonvonken rond het geclaimde percentage
    const sparkCount = big ? 28 : 16;
    for (let i = 0; i < sparkCount; i++) {
      const a = (i / sparkCount) * Math.PI * 2;
      particles.push({
        x, y,
        vx: Math.cos(a) * (1.8 + Math.random() * 2.6),
        vy: Math.sin(a) * (1.8 + Math.random() * 2.6),
        life: 0.85,
        decay: 0.02,
        color: big ? '#ff3df2' : '#00f0ff',
        size: 2.5
      });
    }
  }

  // ---------------------------------------------------------------- power-ups & near-miss
  const POWERUP_TYPES = [
    { type: 'freeze', icon: '❄️', color: '#6beaff' },
    { type: 'speed',  icon: '⚡', color: '#ffe94d' },
    { type: 'shield', icon: '🛡️', color: '#ffb02e' },
    { type: 'time',   icon: '⏳', color: '#7dff6b' },
    { type: 'bomb',   icon: '💣', color: '#ff4d6d' },
  ];

  function makePowerUp() {
    let x = 20, y = 20, tries = 0;
    do {
      x = 18 + Math.floor(Math.random() * (GW - 36));
      y = 18 + Math.floor(Math.random() * (GH - 36));
      tries++;
    } while (tries < 50 && (grid[I(x, y)] !== EMPTY || Math.hypot(x - player.x, y - player.y) < 35));

    const pDef = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
    return {
      x, y,
      type: pDef.type,
      icon: pDef.icon,
      color: pDef.color,
      r: 3.5,
      t: Math.random() * 50
    };
  }

  function activatePowerUp(pu) {
    sfx.powerup();
    burst(pu.x * CELL, pu.y * CELL, pu.color, 45, 4);
    floater(pu.x * CELL, pu.y * CELL - 14, `${pu.icon} ${NeonI18n.t('pn.pu.' + pu.type)}`, pu.color);

    switch (pu.type) {
      case 'freeze':
        S.freezeTimer = 240; // 4s bevroren
        sfx.freeze();
        break;
      case 'speed':
        S.speedTimer = 360; // 6s super snelheid
        break;
      case 'shield':
        player.hasShield = true;
        break;
      case 'time':
        S.timeLeft += 15;
        S.maxTime += 15;
        updateHUD();
        break;
      case 'bomb': {
        const br = 14;
        let bCount = 0;
        for (let dy = -br; dy <= br; dy++) {
          for (let dx = -br; dx <= br; dx++) {
            if (dx * dx + dy * dy <= br * br) {
              const nx = pu.x + dx, ny = pu.y + dy;
              if (inB(nx, ny) && grid[I(nx, ny)] === EMPTY) {
                grid[I(nx, ny)] = CLAIMED;
                bCount++;
              }
            }
          }
        }
        if (bCount > 0) {
          const claimed = rebuildOverlay();
          S.percent = (claimed - BORDER) / INTERIOR;
          const bPts = bCount * 30 * S.level * S.multiplier;
          S.score += bPts;
          floater(pu.x * CELL, pu.y * CELL + 12, NeonI18n.t('pn.bomb', { n: bPts }), '#ff4d6d');
          burst(pu.x * CELL, pu.y * CELL, '#ff4d6d', 60, 5);
          updateHUD();
          if (S.percent >= TARGET) levelClear();
        }
        break;
      }
    }
  }

  function checkNearMiss() {
    if (player.nearMissCooldown > 0 || player.mode !== 'draw') return;
    const px = player.x + 0.5, py = player.y + 0.5;
    const targets = [boss, ...minions, ...bullets];
    for (const e of targets) {
      if (!e) continue;
      const r = e.r || 1.2;
      const d = Math.hypot(e.x - px, e.y - py);
      // Rakelings langs de lijn/speler (tussen r + 0.4 en r + 2.6 cellen)
      if (d > r + 0.4 && d < r + 2.6) {
        player.nearMissCooldown = 50;
        const pts = 1000 * S.multiplier;
        S.score += pts;
        sfx.nearmiss();
        floater(player.x * CELL, player.y * CELL - 18, NeonI18n.t('pn.nearMiss', { n: pts }), '#ffe94d');
        burst(player.x * CELL, player.y * CELL, '#ffe94d', 22, 3);
        S.shake = Math.max(S.shake, 6);
        updateHUD();
        break;
      }
    }
  }

  function drawPowerUps() {
    for (const pu of powerups) {
      pu.t += 0.08;
      const x = pu.x * CELL + 2, y = pu.y * CELL + 2;
      const pulse = Math.sin(pu.t) * 1.5;
      const r = (pu.r * CELL) + pulse;

      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = pu.color;
      ctx.shadowBlur = 18;

      // Gloeiende capsule orb
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, pu.color);
      g.addColorStop(1, 'rgba(8, 6, 26, 0.4)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Buitenring
      ctx.strokeStyle = pu.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2 + Math.sin(pu.t * 1.5) * 1.5, 0, Math.PI * 2);
      ctx.stroke();

      // Icoontje in het centrum
      ctx.shadowBlur = 0;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pu.icon, 0, 1);

      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- player logic
  function updatePlayer() {
    if (player.invuln > 0) player.invuln--;
    if (player.mode === 'draw' && !keys.draw) { player.mode = 'retrace'; sfx.retrace(); }

    if (player.mode === 'retrace') {
      player.fuse = -1; player.still = 0;
      for (let k = 0; k < RETRACE_SPEED; k++) {
        const c = player.trail.pop();
        if (c !== undefined) grid[c] = EMPTY;
        if (player.trail.length) {
          const t = player.trail[player.trail.length - 1];
          player.x = t % GW; player.y = (t / GW) | 0;
        } else {
          player.x = player.startX; player.y = player.startY; player.mode = 'edge';
          break;
        }
      }
      return;
    }

    const ox = player.x, oy = player.y;
    if (S.speedTimer > 0) {
      S.speedTimer--;
      if (Math.random() < 0.4) {
        particles.push({
          x: player.x * CELL + 2,
          y: player.y * CELL + 2,
          vx: (Math.random() - 0.5) * 2,
          vy: (Math.random() - 0.5) * 2,
          life: 0.35,
          decay: 0.06,
          color: '#ffe94d',
          size: 2.5
        });
      }
    }
    const spdMult = S.speedTimer > 0 ? 1.45 : 1.0;
    player.acc += (player.mode === 'draw' ? DRAW_SPEED : EDGE_SPEED) * spdMult;
    while (player.acc >= 1) {
      player.acc -= 1;
      stepPlayer();
      if (S.state !== 'playing') break;
    }

    if (player.nearMissCooldown > 0) player.nearMissCooldown--;
    if (player.mode === 'draw') checkNearMiss();

    // The fuse: stand still while drawing and a flame starts burning along your line.
    if (player.mode === 'draw') {
      const moved = ox !== player.x || oy !== player.y;
      player.still = moved ? 0 : player.still + 1;
      if (player.still > 40) {
        if (player.fuse < 0) { player.fuse = 0; tone(180, 0.3, 'sawtooth', 0.03, 90); }
        player.fuse += 0.45;
        if (player.fuse >= player.trail.length - 1) killPlayer();
      } else if (player.fuse >= 0) {
        player.fuse -= 1.5;
        if (player.fuse < 0) player.fuse = -1;
      }
    }
  }

  function stepPlayer() {
    const d = currentDir();
    if (!d) return;
    const nx = player.x + d[0], ny = player.y + d[1];
    if (!inB(nx, ny)) return;
    const i = I(nx, ny), c = grid[i];

    if (player.mode === 'edge') {
      if (c === EMPTY && keys.draw) {
        player.mode = 'draw';
        player.still = 0; player.fuse = -1;
        player.startX = player.x; player.startY = player.y;
        player.trail = [i]; grid[i] = TRAIL;
        player.x = nx; player.y = ny;
        sfx.start();
      } else if (c === CLAIMED && isEdge(nx, ny)) {
        player.x = nx; player.y = ny;
      }
    } else if (player.mode === 'draw') {
      if (c === EMPTY) {
        grid[i] = TRAIL; player.trail.push(i);
        player.x = nx; player.y = ny;
        if (player.trail.length % 5 === 0) sfx.tick();
      } else if (c === CLAIMED) {
        player.x = nx; player.y = ny;
        closeShape();
      }
      // TRAIL: you cannot cross your own line
    }
  }

  function closeShape() {
    const trailLen = player.trail.length;
    player.fuse = -1; player.still = 0;

    let sumX = 0, sumY = 0, count = 0;
    let minX = GW, maxX = 0, minY = GH, maxY = 0;

    for (const c of player.trail) {
      grid[c] = CLAIMED;
      const x = c % GW, y = (c / GW) | 0;
      sumX += x; sumY += y; count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    player.trail = [];
    player.mode = 'edge';

    // Label connected EMPTY regions.
    const N = GW * GH;
    const label = new Int32Array(N).fill(-1);
    const stack = new Int32Array(N);
    const sizes = [];
    let comp = 0;
    for (let s = 0; s < N; s++) {
      if (grid[s] !== EMPTY || label[s] !== -1) continue;
      let sp = 0, size = 0;
      stack[sp++] = s; label[s] = comp;
      while (sp) {
        const c = stack[--sp]; size++;
        const x = c % GW, y = (c / GW) | 0;
        if (x > 0 && grid[c - 1] === EMPTY && label[c - 1] === -1) { label[c - 1] = comp; stack[sp++] = c - 1; }
        if (x < GW - 1 && grid[c + 1] === EMPTY && label[c + 1] === -1) { label[c + 1] = comp; stack[sp++] = c + 1; }
        if (y > 0 && grid[c - GW] === EMPTY && label[c - GW] === -1) { label[c - GW] = comp; stack[sp++] = c - GW; }
        if (y < GH - 1 && grid[c + GW] === EMPTY && label[c + GW] === -1) { label[c + GW] = comp; stack[sp++] = c + GW; }
      }
      sizes.push(size); comp++;
    }

    // The region containing the boss stays open; everything else is claimed.
    let keep = -1;
    const bx = Math.floor(boss.x), by = Math.floor(boss.y);
    search: for (let r = 0; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = bx + dx, y = by + dy;
          if (inB(x, y) && label[I(x, y)] >= 0) { keep = label[I(x, y)]; break search; }
        }
      }
    }
    if (keep < 0 && sizes.length) keep = sizes.indexOf(Math.max(...sizes));

    let filled = 0;
    for (let s = 0; s < N; s++) {
      if (grid[s] === EMPTY && label[s] !== keep) {
        grid[s] = CLAIMED; filled++;
        const x = s % GW, y = (s / GW) | 0;
        sumX += x; sumY += y; count++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }

    // Minions caught inside the claimed area are destroyed (ghosts float free).
    let killed = 0, killPts = 0;
    minions = minions.filter((m) => {
      if (m.kind !== 'ghost' && solidAt(m.x, m.y)) {
        const d = MINIONS[m.kind], p = d.pts * S.level;
        killed++; killPts += p;
        burst(m.x * CELL, m.y * CELL, d.color, 40, 4);
        floater(m.x * CELL, m.y * CELL, `${NeonI18n.t('pn.minion.' + m.kind)} +${p}`, d.color);
        return false;
      }
      return true;
    });
    bullets = bullets.filter((b) => !solidAt(b.x, b.y));
    if (killed) sfx.kill();

    // Check of er power-up orbs zijn ingesloten in het voltooide vak
    powerups = powerups.filter((pu) => {
      if (grid[I(pu.x, pu.y)] === CLAIMED) {
        activatePowerUp(pu);
        return false;
      }
      return true;
    });

    const claimed = rebuildOverlay();
    S.percent = (claimed - BORDER) / INTERIOR;

    const gained = trailLen + filled;
    const pctGained = (gained / INTERIOR) * 100;
    const big = gained / INTERIOR > 0.08;

    // Multiplier streak logica: beloon grote vakken, reset bij te kleine knipjes
    if (big) {
      S.multiplier = Math.min(5, S.multiplier + 1);
      const multEl = document.getElementById('mult');
      if (multEl) {
        multEl.classList.add('boost');
        setTimeout(() => multEl.classList.remove('boost'), 500);
      }
      floater(player.x * CELL, player.y * CELL - 26, NeonI18n.t('pn.streak', { n: S.multiplier }), '#ff8a00');
    } else if (pctGained < 2.0 && S.multiplier > 1) {
      S.multiplier = 1;
    }

    const pts = Math.round(gained * (1 + S.level * 0.5) * (big ? 2 : 1) * S.multiplier) + killPts;
    S.score += pts;

    // Bereken het visuele centrum van het zojuist voltooide vak
    let cx = count > 0 ? (sumX / count) * CELL : player.x * CELL;
    let cy = count > 0 ? (sumY / count) * CELL : player.y * CELL;
    // Blijf binnen het speelveld zodat de badge niet buiten beeld valt
    cx = Math.max(90, Math.min(W - 90, cx));
    cy = Math.max(40, Math.min(H - 40, cy));

    const bbox = count > 0 ? {
      x: minX * CELL,
      y: minY * CELL,
      w: (maxX - minX + 1) * CELL,
      h: (maxY - minY + 1) * CELL,
    } : null;

    // Toon de procent visual in het voltooide vak
    addPctVisual(cx, cy, pctGained, big, pts, bbox);

    burst(player.x * CELL, player.y * CELL, '#00f0ff', big ? 60 : 25, big ? 5 : 3);
    sfx.claim(big);

    // Keep everybody on valid territory.
    if (!isEdge(player.x, player.y)) [player.x, player.y] = nearestEdge(player.x, player.y);
    for (const s of sparks) if (!isEdge(s.x, s.y)) [s.x, s.y] = nearestEdge(s.x, s.y);

    updateHUD();
    if (S.percent >= TARGET) levelClear();
  }

  function killPlayer() {
    if (player.invuln > 0 || S.state !== 'playing') return;
    if (player.hasShield) {
      player.hasShield = false;
      sfx.shieldBreak();
      burst(player.x * CELL, player.y * CELL, '#ffb02e', 50, 4);
      floater(player.x * CELL, player.y * CELL - 16, NeonI18n.t('pn.shieldSaved'), '#ffb02e');
      S.shake = 12;
      player.invuln = 100;
      return;
    }
    S.multiplier = 1;
    burst(player.x * CELL, player.y * CELL, '#ff3df2', 70, 5);
    sfx.die();
    S.shake = 18; S.flash = 1;
    for (const c of player.trail) grid[c] = EMPTY;
    player.trail = [];
    if (player.mode !== 'edge') { player.x = player.startX; player.y = player.startY; }
    player.mode = 'edge';
    player.invuln = 120;
    player.fuse = -1; player.still = 0;
    bullets = [];
    S.lives--;
    updateHUD();
    if (S.lives <= 0) gameOver();
  }

  // ---------------------------------------------------------------- game flow
  const panels = ['menu', 'loading', 'pause', 'clear', 'gameover', 'gallery'];
  function showPanel(id) {
    panels.forEach((p) => document.getElementById(p).classList.toggle('hidden', p !== id));
  }

  function updateHUD() {
    document.getElementById('score').textContent = S.score.toLocaleString(NeonI18n.locale());
    document.getElementById('level').textContent = S.level;
    const mEl = document.getElementById('mult');
    if (mEl) mEl.textContent = 'x' + S.multiplier;
    const tEl = document.getElementById('time');
    const stEl = document.getElementById('stat-time');
    if (tEl && stEl) {
      tEl.textContent = S.state === 'playing' || S.state === 'paused'
        ? (S.timeLeft < 10 && S.timeLeft > 0 ? S.timeLeft.toFixed(1) : Math.ceil(S.timeLeft))
        : Math.ceil(S.maxTime);
      stEl.classList.toggle('emergency', S.emergency && S.state === 'playing');
    }
    document.getElementById('lives').textContent = '♥'.repeat(Math.max(0, S.lives));
    const pct = Math.max(0, Math.min(100, S.percent * 100));
    document.getElementById('pct').textContent = pct.toFixed(1) + '%';
    document.getElementById('bar-fill').style.width = pct + '%';
    document.getElementById('hiscore').textContent = Math.max(S.hiscore, S.score).toLocaleString(NeonI18n.locale());
    document.getElementById('credit').innerHTML = S.state === 'menu' ? '' : creditHTML(false);
    updateGalleryCount();
  }

  function setupLevel() {
    grid.fill(EMPTY);
    for (let x = 0; x < GW; x++) { grid[I(x, 0)] = CLAIMED; grid[I(x, GH - 1)] = CLAIMED; }
    for (let y = 0; y < GH; y++) { grid[I(0, y)] = CLAIMED; grid[I(GW - 1, y)] = CLAIMED; }

    Object.assign(player, { x: GW >> 1, y: GH - 1, mode: 'edge', trail: [], acc: 0, invuln: 90, still: 0, fuse: -1 });
    player.hasShield = false;
    S.freezeTimer = 0;
    S.speedTimer = 0;

    const L = S.level;
    S.maxTime = Math.max(65, 115 - (L - 1) * 5);
    S.timeLeft = S.maxTime;
    S.emergency = false; S.emergencySpawned = false; S.lastAlertSec = 0;
    const bt = BOSSES[(L - 1) % BOSSES.length];
    boss = makeBouncer(GW / 2, GH / 2 - 15, bt.r, Math.min(bt.speed + L * 0.025, 0.6), bt.kind);
    Object.assign(boss, { baseR: bt.r, cool: 200, look: 0, blink: 0 });

    // Mix van minions
    const pool = Object.keys(MINIONS).filter((k) => MINIONS[k].from <= L);
    const fresh = Object.keys(MINIONS).filter((k) => MINIONS[k].from === L);
    const count = Math.min(2 + Math.floor(L * 0.8), 9);
    minions = [];
    let ghosts = 0;
    for (let n = 0; n < count; n++) {
      let kind = n < fresh.length ? fresh[n] : pool[(Math.random() * pool.length) | 0];
      if (kind === 'ghost' && ghosts >= 2) kind = 'spider';
      if (kind === 'ghost') ghosts++;
      let x, y;
      do { x = 15 + Math.random() * (GW - 30); y = 12 + Math.random() * (GH - 45); }
      while (Math.hypot(x - player.x, y - player.y) < 50 || Math.hypot(x - boss.x, y - boss.y) < 14);
      minions.push(makeMinion(kind, x, y));
    }
    bullets = [];
    sparks = [];
    powerups = [makePowerUp(), makePowerUp()];
    const nk = L >= 2 ? Math.min(L - 1, 4) : 0;
    for (let n = 0; n < nk; n++) {
      sparks.push(makeSpark(Math.floor(((n + 1) * GW) / (nk + 1)), 0, n % 2 ? [1, 0] : [-1, 0]));
    }
    const intro = [NeonI18n.t('pn.intro.boss', { name: NeonI18n.t('pn.boss.' + bt.kind) })];
    if (fresh.length) intro.push(NeonI18n.t('pn.intro.new', { names: fresh.map((k) => NeonI18n.t('pn.minion.' + k)).join(', ') }));
    if (L === 2) intro.push(NeonI18n.t('pn.intro.sparks'));
    if (L === 1) intro.push(NeonI18n.t('pn.intro.tip'));
    S.banner = { title: NeonI18n.t('pn.banner.level', { n: L }), sub: intro.join('  ·  '), life: 1 };
    particles = []; floaters = []; pctVisuals = [];
    S.maskAlpha = 1; S.percent = 0; S.clearShown = false;
    rebuildOverlay();
    updateHUD();
  }

  async function startLevel() {
    S.state = 'loading';
    showPanel('loading');
    const data = await (S.nextImage || fetchImage());
    S.nextImage = null;
    S.img = data.img; S.credit = data.credit;
    computeCover();
    setupLevel();
    S.nextImage = fetchImage(); // preload the next level's photo
    showPanel(null);
    S.state = 'playing';
    updateHUD();
  }

  function newGame() {
    audio();
    S.source = document.querySelector('input[name="src"]:checked').value;
    if (S.source === 'local' && localFiles.length === 0) {
      if (localDirInput) localDirInput.click();
      return;
    }
    const themeSelect = document.getElementById('theme-select');
    const themeInput = document.getElementById('theme');
    let themeVal = themeSelect ? themeSelect.value : 'nature';
    if (themeVal === 'custom') {
      themeVal = (themeInput && themeInput.value.trim()) ? themeInput.value.trim() : 'nature';
    }
    S.theme = themeVal || 'nature';
    S.level = 1; S.score = 0; S.lives = 3; S.nextImage = null;
    startLevel();
  }

  function nextLevel() {
    S.level++;
    startLevel();
  }

  function levelClear() {
    S.state = 'clear';
    const over = Math.max(0, Math.round((S.percent - TARGET) * 100));
    const timeBonus = Math.floor(S.timeLeft) * 100;
    const bonus = over * 500 + S.lives * 1000 + timeBonus;
    S.score += bonus;
    let extra = '';
    if (S.level % 2 === 0) { S.lives++; extra = NeonI18n.t('pn.extraLife'); }
    saveHi();
    sfx.win();
    for (let i = 0; i < 6; i++) burst(Math.random() * W, Math.random() * H, i % 2 ? '#00f0ff' : '#ff3df2', 40, 4);
    document.getElementById('clear-stats').innerHTML =
      NeonI18n.t('pn.clearStats', {
        pct: (S.percent * 100).toFixed(1), secs: Math.ceil(S.timeLeft),
        timeBonus: timeBonus.toLocaleString(NeonI18n.locale()), bonus: bonus.toLocaleString(NeonI18n.locale()), extra,
      });
    document.getElementById('clear-credit').innerHTML = creditHTML(true);
    saveToGallery();
    updateHUD();
  }

  // ---------------------------------------------------------------- gallery & wallpaper showcase
  function updateGalleryCount() {
    try {
      const gal = JSON.parse(localStorage.getItem('neonpanic.gallery') || '[]');
      const el = document.getElementById('gal-count');
      if (el) el.textContent = gal.length;
      window.NeonArcade?.updateLobbyStats();
    } catch (e) {}
  }

  function saveToGallery() {
    try {
      if (!S.img) return;
      let gal = JSON.parse(localStorage.getItem('neonpanic.gallery') || '[]');
      const c = document.createElement('canvas'); c.width = 280; c.height = 210;
      const g = c.getContext('2d');
      g.drawImage(S.img, S.cover.x * (280 / W), S.cover.y * (210 / H), S.cover.w * (280 / W), S.cover.h * (210 / H));
      const thumb = c.toDataURL('image/jpeg', 0.8);
      const title = (S.credit && (S.credit.title || S.credit.author)) || NeonI18n.t('pn.credit.wallpaperLevel', { n: S.level });
      if (!gal.some((item) => item.title === title && item.author === (S.credit && S.credit.author))) {
        gal.unshift({
          id: Date.now(),
          thumb,
          title,
          author: (S.credit && S.credit.author) || NeonI18n.t('pn.credit.unknown'),
          source: (S.credit && S.credit.source) || NeonI18n.t('pn.credit.wallpaper'),
          level: S.level,
          pct: (S.percent * 100).toFixed(1),
          date: new Date().toLocaleDateString(NeonI18n.locale())
        });
        if (gal.length > 30) gal.pop();
        localStorage.setItem('neonpanic.gallery', JSON.stringify(gal));
      }
      updateGalleryCount();
    } catch (e) {
      console.warn('Gallery save error:', e);
    }
  }

  function renderGallery() {
    const gridEl = document.getElementById('gallery-grid');
    if (!gridEl) return;
    let gal = [];
    try { gal = JSON.parse(localStorage.getItem('neonpanic.gallery') || '[]'); } catch (e) {}
    if (!gal.length) {
      gridEl.innerHTML = `<p class="empty-msg">${NeonI18n.t('pn.gallery.empty')}</p>`;
      return;
    }
    gridEl.innerHTML = gal.map((item) => `
      <div class="gallery-card" data-thumb="${item.thumb}" data-title="${esc(item.title)}" data-meta="${esc(item.author)} (${esc(item.source)})">
        <img class="gallery-thumb" src="${item.thumb}" alt="${esc(item.title)}" />
        <div class="gallery-meta">
          <div class="gallery-title">${esc(item.title)}</div>
          <div>Level ${item.level} · ${item.pct}%</div>
        </div>
      </div>
    `).join('');

    gridEl.querySelectorAll('.gallery-card').forEach((card) => {
      card.addEventListener('click', () => {
        const thumb = card.dataset.thumb;
        const title = card.dataset.title;
        const meta = card.dataset.meta;
        const win = window.open('');
        if (win) {
          win.document.write(`<title>${esc(title)}</title><body style="margin:0;background:#05040f;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;color:#fff;font-family:sans-serif;"><img src="${thumb}" style="max-width:90%;max-height:80vh;border-radius:10px;box-shadow:0 0 35px rgba(0,240,255,0.4);" /><p style="margin-top:14px;color:#8b86c9;font-size:14px;">${esc(title)} — ${esc(meta)}</p><a href="${thumb}" download="wallpaper.jpg" style="color:#00f0ff;text-decoration:none;border:1px solid #00f0ff;padding:6px 14px;border-radius:6px;">${NeonI18n.t('pn.download')}</a></body>`);
        }
      });
    });
  }

  function downloadCurrentWallpaper() {
    if (!S.img) return;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.drawImage(S.img, S.cover.x, S.cover.y, S.cover.w, S.cover.h);
    const a = document.createElement('a');
    a.download = `neonpanic_level${S.level}_wallpaper.png`;
    a.href = c.toDataURL('image/png');
    a.click();
  }

  function toggleCRT(force) {
    S.crt = force !== undefined ? force : !S.crt;
    localStorage.setItem('neonpanic.crt', S.crt ? '1' : '0');
    const overlay = document.getElementById('crt-overlay');
    const chk = document.getElementById('chk-crt');
    const btn = document.getElementById('btn-toggle-crt');
    if (overlay) overlay.classList.toggle('hidden', !S.crt);
    if (chk) chk.checked = S.crt;
    if (btn) btn.classList.toggle('active', S.crt);
  }

  function gameOver() {
    S.state = 'gameover';
    saveHi();
    document.getElementById('go-stats').innerHTML =
      NeonI18n.t('go.stats', { score: S.score.toLocaleString(NeonI18n.locale()), level: S.level, hi: S.hiscore.toLocaleString(NeonI18n.locale()) });
    setTimeout(() => { if (S.state === 'gameover') showPanel('gameover'); }, 1200);
  }

  function saveHi() {
    if (S.score > S.hiscore) {
      S.hiscore = S.score;
      localStorage.setItem('neonpanic.hi', S.hiscore);
      window.NeonArcade?.updateLobbyStats();
    }
  }

  function togglePause() {
    if (S.state === 'playing') { S.state = 'paused'; showPanel('pause'); }
    else if (S.state === 'paused') { S.state = 'playing'; showPanel(null); }
  }

  document.getElementById('btn-resume')?.addEventListener('click', togglePause);
  document.getElementById('btn-pause')?.addEventListener('click', togglePause);
  document.getElementById('btn-start').addEventListener('click', newGame);
  document.getElementById('btn-next').addEventListener('click', nextLevel);
  document.getElementById('btn-restart').addEventListener('click', newGame);
  document.getElementById('btn-menu').addEventListener('click', () => { S.state = 'menu'; showPanel('menu'); updateHUD(); });

  let prevPanel = 'menu';
  function openGallery() {
    if (S.state === 'playing') {
      S.state = 'paused';
      prevPanel = 'pause';
    } else {
      prevPanel = S.state || 'menu';
    }
    renderGallery();
    showPanel('gallery');
  }

  function closeGallery() {
    if (prevPanel === 'pause') {
      showPanel('pause');
    } else if (prevPanel === 'clear') {
      showPanel('clear');
    } else if (prevPanel === 'gameover') {
      showPanel('gameover');
    } else {
      showPanel('menu');
    }
  }

  const btnOpenGal = document.getElementById('btn-open-gallery');
  const btnGalMenu = document.getElementById('btn-gallery-menu');
  const btnCloseGal = document.getElementById('btn-close-gallery');
  const btnSaveWp = document.getElementById('btn-save-wp');
  const btnToggleCrt = document.getElementById('btn-toggle-crt');
  const chkCrt = document.getElementById('chk-crt');
  const skinSelect = document.getElementById('skin-select');

  if (btnOpenGal) btnOpenGal.addEventListener('click', openGallery);
  if (btnGalMenu) btnGalMenu.addEventListener('click', openGallery);
  if (btnCloseGal) btnCloseGal.addEventListener('click', closeGallery);
  if (btnSaveWp) btnSaveWp.addEventListener('click', downloadCurrentWallpaper);
  if (btnToggleCrt) btnToggleCrt.addEventListener('click', () => toggleCRT());
  if (chkCrt) chkCrt.addEventListener('change', (e) => toggleCRT(e.target.checked));
  if (skinSelect) {
    skinSelect.value = S.skin;
    skinSelect.addEventListener('change', (e) => {
      S.skin = e.target.value;
      localStorage.setItem('neonpanic.skin', S.skin);
    });
  }

  const themeSelect = document.getElementById('theme-select');
  const themeInput = document.getElementById('theme');
  const radioOpenverse = document.getElementById('radio-openverse');

  if (themeSelect) {
    themeSelect.addEventListener('change', () => {
      if (radioOpenverse) radioOpenverse.checked = true;
      if (themeSelect.value === 'custom') {
        themeInput.classList.remove('hidden');
        themeInput.focus();
      } else {
        themeInput.classList.add('hidden');
      }
    });
  }
  if (themeInput) {
    themeInput.addEventListener('focus', () => {
      if (radioOpenverse) radioOpenverse.checked = true;
    });
  }

  // Lokale wallpaper-map ondersteuning
  const btnPickDir = document.getElementById('btn-pick-dir');
  const btnPickFiles = document.getElementById('btn-pick-files');
  const localDirInput = document.getElementById('local-dir-input');
  const localFilesInput = document.getElementById('local-files-input');
  const radioLocal = document.getElementById('radio-local');
  const localStatus = document.getElementById('local-status');
  const localPicker = document.getElementById('local-picker');

  // Status van de lokale picker wordt bewaard zodat hij bij taalwissel opnieuw vertaald wordt
  let localStatusState = null; // null = standaardhint, 'none' of aantal bestanden
  function renderLocalStatus() {
    if (!localStatus) return;
    if (localStatusState === null) localStatus.textContent = NeonI18n.t('pn.src.localHint');
    else if (localStatusState === 'none') localStatus.textContent = NeonI18n.t('pn.local.none');
    else localStatus.textContent = NeonI18n.t(localStatusState === 1 ? 'pn.local.one' : 'pn.local.many', { n: localStatusState });
  }

  function handleFilesSelected(files) {
    const list = Array.from(files).filter((f) =>
      f.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|bmp|gif)$/i.test(f.name)
    );
    if (!list.length) {
      if (localStatus) {
        localStatusState = 'none';
        renderLocalStatus();
        localStatus.classList.remove('ready');
      }
      return;
    }
    localFiles = shuffle(list);
    localIndex = 0;
    if (localStatus) {
      localStatusState = localFiles.length;
      renderLocalStatus();
      localStatus.classList.add('ready');
    }
    if (radioLocal) radioLocal.checked = true;
    sfx.start();
  }

  if (btnPickDir && localDirInput) {
    btnPickDir.addEventListener('click', () => localDirInput.click());
    localDirInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length) handleFilesSelected(e.target.files);
    });
  }
  if (btnPickFiles && localFilesInput) {
    btnPickFiles.addEventListener('click', () => localFilesInput.click());
    localFilesInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length) handleFilesSelected(e.target.files);
    });
  }

  // Drag & drop ondersteuning voor mappen en losse foto's
  ['dragenter', 'dragover'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      e.preventDefault();
      if (localPicker) localPicker.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      e.preventDefault();
      if (localPicker) localPicker.classList.remove('dragover');
    });
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      handleFilesSelected(e.dataTransfer.files);
    }
  });

  // ---------------------------------------------------------------- update
  function update() {
    S.tick++;
    if (S.shake > 0) S.shake *= 0.88;
    if (S.flash > 0) S.flash = Math.max(0, S.flash - 0.05);

    if (S.state === 'playing') {
      S.timeLeft = Math.max(0, S.timeLeft - STEP);
      const sec = Math.ceil(S.timeLeft);

      // State of emergency als er minder dan 15 seconden over zijn
      if (S.timeLeft <= 15 && S.timeLeft > 0) {
        S.emergency = true;
        if (sec !== S.lastAlertSec) {
          S.lastAlertSec = sec;
          sfx.emergency();
          S.shake = Math.max(S.shake, 4);
        }
        // Extra snelle nood-vonk op de rand bij < 10 seconden
        if (S.timeLeft <= 10 && !S.emergencySpawned) {
          S.emergencySpawned = true;
          sparks.push(makeSpark(0, 0, [1, 0]));
          floater(W / 2, H / 2 - 20, NeonI18n.t('pn.emergency'), '#ff2050');
        }
      } else {
        S.emergency = false;
      }

      // Time Over: speler verliest een leven door tijdgebrek
      if (S.timeLeft <= 0) {
        sfx.timeup();
        floater(W / 2, H / 2, NeonI18n.t('pn.timeUp'), '#ff2050');
        S.shake = 22; S.flash = 1;
        killPlayer();
        if (S.lives > 0) {
          S.timeLeft = 35; // 35s extra kans na verlies van leven
          S.emergencySpawned = false;
          S.lastAlertSec = 0;
        }
      }

      if (S.tick % 6 === 0) updateHUD();

      updatePlayer();
      if (S.state === 'playing') {
        if (S.freezeTimer > 0) {
          S.freezeTimer--;
          // Vijanden zijn bevroren; controleer alleen botsingen met stilstaande vijanden
          if (boss && lineHit(boss.x, boss.y, boss.r)) killPlayer();
          for (const m of minions) { if (minionHits(m)) killPlayer(); }
        } else {
          updateBoss();
          for (const m of minions) { moveMinion(m); if (minionHits(m)) killPlayer(); }
          updateBullets();
        }
        for (const s of sparks) {
          moveSpark(s);
          if (Math.abs(s.x - player.x) + Math.abs(s.y - player.y) <= 1) killPlayer();
        }
      }
    } else if (S.state === 'clear') {
      S.maskAlpha = Math.max(0, S.maskAlpha - 0.012);
      if (S.maskAlpha === 0 && !S.clearShown) { S.clearShown = true; showPanel('clear'); }
    }

    for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vx *= 0.97; p.vy *= 0.97; p.life -= p.decay; }
    particles = particles.filter((p) => p.life > 0);
    for (const f of floaters) { f.y -= 0.6; f.life -= 0.012; }
    floaters = floaters.filter((f) => f.life > 0);
    for (const v of pctVisuals) { v.age++; v.y -= 0.35; v.life -= 0.012; }
    pctVisuals = pctVisuals.filter((v) => v.life > 0);
    if (S.banner && S.state === 'playing') { S.banner.life -= 0.005; if (S.banner.life <= 0) S.banner = null; }
  }

  // ---------------------------------------------------------------- render
  function drawSpider(e, body, glow, scale, crown = false) {
    const R = e.r * CELL * scale, t = e.t * 0.3;
    ctx.save();
    ctx.translate(e.x * CELL, e.y * CELL);
    ctx.rotate(Math.atan2(e.vy, e.vx) + Math.PI / 2);
    ctx.shadowColor = glow; ctx.shadowBlur = 12;
    ctx.strokeStyle = body; ctx.lineWidth = Math.max(1.5, R * 0.12); ctx.lineCap = 'round';
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 4; k++) {
        const a = -0.9 + k * 0.6 + Math.sin(t + k * 1.3 + (side > 0 ? Math.PI : 0)) * 0.22;
        const ang = side > 0 ? a : Math.PI - a;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(ang) * R * 0.95, Math.sin(ang) * R * 0.95 - R * 0.25);
        ctx.lineTo(Math.cos(ang) * R * 1.5, Math.sin(ang) * R * 1.5 + R * 0.3);
        ctx.stroke();
      }
    }
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, R * 0.3, R * 0.55, R * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -R * 0.45, R * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 6; ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(-R * 0.14, -R * 0.55, R * 0.09 + 0.8, 0, Math.PI * 2); ctx.arc(R * 0.14, -R * 0.55, R * 0.09 + 0.8, 0, Math.PI * 2); ctx.fill();
    if (crown) {
      ctx.fillStyle = '#ffd84d'; ctx.shadowColor = '#ffd84d'; ctx.shadowBlur = 10;
      const cy = -R * 0.8, cw = R * 0.32;
      ctx.beginPath();
      ctx.moveTo(-cw, cy); ctx.lineTo(-cw, cy - R * 0.3); ctx.lineTo(-cw / 2, cy - R * 0.12); ctx.lineTo(0, cy - R * 0.36);
      ctx.lineTo(cw / 2, cy - R * 0.12); ctx.lineTo(cw, cy - R * 0.3); ctx.lineTo(cw, cy); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function drawBat(e) {
    const R = e.r * CELL, flap = Math.sin(e.t * 0.5);
    ctx.save();
    ctx.translate(e.x * CELL, e.y * CELL);
    ctx.shadowColor = '#b48cff'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#2a1450';
    for (const s of [-1, 1]) {
      const wy = -R * 0.9 * flap;
      ctx.beginPath(); ctx.moveTo(0, -R * 0.1);
      ctx.quadraticCurveTo(s * R * 1.2, wy - R * 0.8, s * R * 2.4, wy);
      ctx.quadraticCurveTo(s * R * 1.9, wy + R * 0.3, s * R * 1.6, wy + R * 0.55);
      ctx.quadraticCurveTo(s * R * 1.25, wy + R * 0.2, s * R * 0.95, R * 0.55);
      ctx.quadraticCurveTo(s * R * 0.5, R * 0.3, 0, R * 0.4);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#4a2580';
    ctx.beginPath(); ctx.ellipse(0, 0, R * 0.5, R * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-R * 0.4, -R * 0.4); ctx.lineTo(-R * 0.3, -R * 1.05); ctx.lineTo(-R * 0.05, -R * 0.6);
    ctx.moveTo(R * 0.4, -R * 0.4); ctx.lineTo(R * 0.3, -R * 1.05); ctx.lineTo(R * 0.05, -R * 0.6); ctx.fill();
    ctx.fillStyle = '#ff3355'; ctx.shadowColor = '#ff3355';
    ctx.beginPath(); ctx.arc(-R * 0.2, -R * 0.25, R * 0.12 + 0.5, 0, 7); ctx.arc(R * 0.2, -R * 0.25, R * 0.12 + 0.5, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawSlime(e) {
    const R = e.r * CELL;
    ctx.save();
    ctx.translate(e.x * CELL, e.y * CELL);
    ctx.shadowColor = '#3dffb8'; ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(61,255,184,0.5)';
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2, rr = R * (1 + 0.1 * Math.sin(a * 3 + e.t * 0.2));
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr * 0.9;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#3dffb8'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.ellipse(-R * 0.4, -R * 0.4, R * 0.25, R * 0.14, -0.6, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-R * 0.28, -R * 0.05, R * 0.2, 0, 7); ctx.arc(R * 0.28, -R * 0.05, R * 0.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#062';
    ctx.beginPath(); ctx.arc(-R * 0.24, 0, R * 0.1, 0, 7); ctx.arc(R * 0.32, 0, R * 0.1, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawSnake(e) {
    ctx.save();
    ctx.shadowColor = '#ffb02e'; ctx.shadowBlur = 10;
    for (let i = e.body.length - 1; i >= 0; i--) {
      const s = e.body[i];
      const rr = Math.max(2.5, (i === 0 ? e.r * 1.15 : 1.8 - i * 0.06) * CELL);
      ctx.fillStyle = i === 0 ? '#ffb02e' : i % 2 ? '#1a1206' : '#ff8a00';
      ctx.beginPath(); ctx.arc(s.x * CELL, s.y * CELL, rr, 0, 7); ctx.fill();
    }
    const a = Math.atan2(e.vy, e.vx), hx = e.x * CELL, hy = e.y * CELL, R = e.r * CELL;
    ctx.translate(hx, hy); ctx.rotate(a);
    if (e.t % 40 < 10) {
      ctx.strokeStyle = '#ff2050'; ctx.lineWidth = 1.2; ctx.shadowColor = '#ff2050';
      ctx.beginPath(); ctx.moveTo(R, 0); ctx.lineTo(R * 1.8, 0); ctx.lineTo(R * 2.1, -R * 0.3);
      ctx.moveTo(R * 1.8, 0); ctx.lineTo(R * 2.1, R * 0.3); ctx.stroke();
    }
    ctx.shadowBlur = 0; ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(R * 0.4, -R * 0.45, R * 0.18 + 0.5, 0, 7); ctx.arc(R * 0.4, R * 0.45, R * 0.18 + 0.5, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawWasp(e) {
    const R = e.r * CELL, warn = e.phase === 'warn', dash = e.phase === 'dash';
    let x = e.x * CELL, y = e.y * CELL;
    ctx.save();
    if (warn) {
      ctx.setLineDash([4, 5]); ctx.strokeStyle = 'rgba(255,60,60,0.7)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(player.x * CELL + 2, player.y * CELL + 2); ctx.stroke();
      ctx.setLineDash([]);
      x += (Math.random() - 0.5) * 3; y += (Math.random() - 0.5) * 3;
    }
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(e.vy, e.vx) + Math.PI / 2);
    const body = warn || dash ? '#ff5040' : '#ffe94d';
    ctx.shadowColor = body; ctx.shadowBlur = dash ? 20 : 10;
    const ws = e.t % 2 ? 1 : 0.6;
    ctx.fillStyle = 'rgba(220,240,255,0.55)';
    ctx.beginPath(); ctx.ellipse(-R * 0.6, -R * 0.2, R * 0.75 * ws, R * 0.35, -0.5, 0, 7);
    ctx.ellipse(R * 0.6, -R * 0.2, R * 0.75 * ws, R * 0.35, 0.5, 0, 7); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, R * 0.25, R * 0.45, R * 0.85, 0, 0, 7);
    ctx.fillStyle = body; ctx.fill(); ctx.clip();
    ctx.fillStyle = '#111';
    for (let k = 0; k < 3; k++) ctx.fillRect(-R, R * (0.0 + k * 0.38), R * 2, R * 0.16);
    ctx.restore();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(0, -R * 0.75, R * 0.35, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-R * 0.12, R * 1.05); ctx.lineTo(0, R * 1.45); ctx.lineTo(R * 0.12, R * 1.05); ctx.fill();
    ctx.restore();
  }

  function drawGhost(e) {
    const R = e.r * CELL;
    ctx.save();
    ctx.globalAlpha = 0.1 + e.vis * 0.85;
    ctx.translate(e.x * CELL, e.y * CELL + Math.sin(e.t * 0.06) * 2);
    ctx.shadowColor = '#bff3ff'; ctx.shadowBlur = 22 * e.vis;
    ctx.fillStyle = '#e8fbff';
    ctx.beginPath();
    ctx.arc(0, -R * 0.2, R, Math.PI, 0);
    ctx.lineTo(R, R * 0.9);
    for (let i = 1; i <= 6; i++) {
      ctx.lineTo(R - (i * 2 * R) / 6, R * 0.9 + (i % 2 ? -R * 0.28 : 0) + Math.sin(e.t * 0.2 + i) * R * 0.08);
    }
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = '#0a0820';
    ctx.beginPath(); ctx.ellipse(-R * 0.35, -R * 0.25, R * 0.17, R * 0.27, 0, 0, 7);
    ctx.ellipse(R * 0.35, -R * 0.25, R * 0.17, R * 0.27, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, R * 0.25, R * 0.14, R * 0.2, 0, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawEye(b) {
    const R = b.r * CELL;
    ctx.save();

    // Rood waarschuwingsvizier / mikstraal als het oog oplaadt
    const charging = b.cool < 35 && player.mode !== 'edge';
    if (charging) {
      const aim = b.aimAngle !== undefined ? b.aimAngle : b.look;
      const lx = Math.cos(aim), ly = Math.sin(aim);
      ctx.save();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = (S.tick >> 2) % 2 ? 'rgba(255, 40, 70, 0.75)' : 'rgba(255, 120, 150, 0.4)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(b.x * CELL, b.y * CELL);
      ctx.lineTo(b.x * CELL + lx * 160, b.y * CELL + ly * 160);
      ctx.stroke();
      ctx.restore();
    }

    ctx.translate(b.x * CELL, b.y * CELL);
    ctx.shadowColor = '#ff4d6d'; ctx.shadowBlur = charging ? 35 : 22;
    const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.75, '#f3d6dc'); g.addColorStop(1, '#a8304c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(200,0,40,0.55)'; ctx.lineWidth = 1;
    for (let k = 0; k < 7; k++) {
      const a = k * 0.9 + 0.3;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.quadraticCurveTo(Math.cos(a + 0.2) * R * 0.75, Math.sin(a + 0.2) * R * 0.75, Math.cos(a - 0.1) * R * 0.55, Math.sin(a - 0.1) * R * 0.55);
      ctx.stroke();
    }
    const ix = Math.cos(b.look) * R * 0.35, iy = Math.sin(b.look) * R * 0.35;
    ctx.fillStyle = charging && (S.tick >> 2) % 2 ? '#ff2050' : '#8a2be2';
    ctx.beginPath(); ctx.arc(ix, iy, R * 0.45, 0, 7); ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(ix, iy, R * (charging ? 0.28 : 0.2), 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(ix - R * 0.12, iy - R * 0.12, R * 0.08, 0, 7); ctx.fill();
    if (b.blink > 0) {
      ctx.fillStyle = '#3a0a2e';
      ctx.beginPath(); ctx.arc(0, 0, R + 1, 0, 7); ctx.fill();
      ctx.strokeStyle = '#ff4d6d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-R, 0); ctx.quadraticCurveTo(0, R * 0.4, R, 0); ctx.stroke();
    }
    ctx.restore();
  }

  function drawKraken(b) {
    const R = b.r * CELL, t = b.t;
    ctx.save();
    ctx.translate(b.x * CELL, b.y * CELL);
    ctx.shadowColor = '#c04dff'; ctx.shadowBlur = 18;
    ctx.strokeStyle = '#7a2bb8'; ctx.lineCap = 'round';
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + t * 0.01;
      ctx.lineWidth = Math.max(2, R * 0.2);
      ctx.beginPath(); ctx.moveTo(0, 0);
      for (let s = 1; s <= 6; s++) {
        const d = (R * 1.05 * s) / 6, w = (Math.sin(t * 0.1 + s * 0.9 + k) * R * 0.2 * s) / 6;
        ctx.lineTo(Math.cos(a) * d - Math.sin(a) * w, Math.sin(a) * d + Math.cos(a) * w);
      }
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(-R * 0.15, -R * 0.2, 2, 0, 0, R * 0.6);
    g.addColorStop(0, '#d38cff'); g.addColorStop(1, '#4a0f78');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.58, 0, 7); ctx.fill();
    ctx.shadowColor = '#ffe94d'; ctx.fillStyle = '#ffe94d';
    ctx.beginPath(); ctx.ellipse(-R * 0.22, -R * 0.05, R * 0.12, R * 0.07, 0.3, 0, 7);
    ctx.ellipse(R * 0.22, -R * 0.05, R * 0.12, R * 0.07, -0.3, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawBoss(b) {
    if (b.kind === 'eye') drawEye(b);
    else if (b.kind === 'kraken') drawKraken(b);
    else drawSpider(b, '#3a0a2e', '#ff4d6d', 0.8, true);
  }

  function drawMinion(m) {
    switch (m.kind) {
      case 'spider': drawSpider(m, '#1b3d12', '#7dff6b', 1); break;
      case 'bat': drawBat(m); break;
      case 'slime': drawSlime(m); break;
      case 'snake': drawSnake(m); break;
      case 'wasp': drawWasp(m); break;
      case 'ghost': drawGhost(m); break;
    }
  }

  function drawBullets() {
    ctx.save();
    ctx.fillStyle = '#ff4d6d'; ctx.shadowColor = '#ff4d6d'; ctx.shadowBlur = 12;
    for (const b of bullets) { ctx.beginPath(); ctx.arc(b.x * CELL, b.y * CELL, 3.5, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  function drawBanner() {
    const b = S.banner;
    if (!b || S.state !== 'playing') return;
    const a = Math.min(1, b.life * 3);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(5,4,15,0.6)';
    ctx.fillRect(0, H * 0.36, W, 80);
    ctx.textAlign = 'center';
    ctx.font = '900 38px Orbitron, sans-serif';
    ctx.fillStyle = '#00f0ff'; ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 16;
    ctx.fillText(b.title, W / 2, H * 0.36 + 42);
    ctx.font = '600 15px Inter, sans-serif';
    ctx.fillStyle = '#fff'; ctx.shadowBlur = 0;
    ctx.fillText(b.sub, W / 2, H * 0.36 + 66);
    ctx.restore();
  }

  function drawSpark(s) {
    const x = s.x * CELL + 2, y = s.y * CELL + 2;
    ctx.save();
    ctx.shadowColor = '#ffe94d'; ctx.shadowBlur = 14;
    ctx.strokeStyle = '#fff6a8'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 6;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * r * 0.5 + (Math.random() - 0.5) * 3, y + Math.sin(a) * r * 0.5 + (Math.random() - 0.5) * 3);
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffe94d';
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawPlayer() {
    if (player.invuln > 0 && (S.tick >> 3) % 2) return;
    const x = player.x * CELL + 2, y = player.y * CELL + 2;
    const drawing = player.mode !== 'edge';
    const skin = SKINS[S.skin] || SKINS.cyan;
    const col = drawing ? skin.trail : skin.body;
    const r = 6 + Math.sin(S.tick * 0.2) * 1;

    ctx.save();
    ctx.shadowColor = skin.glow; ctx.shadowBlur = 20;
    const g = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, col); g.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.arc(x, y, r + 4 + Math.sin(S.tick * 0.15) * 2, 0, Math.PI * 2); ctx.stroke();

    // 🛡️ Actief Schild effect (gouden roterende ring)
    if (player.hasShield) {
      ctx.globalAlpha = 0.85;
      ctx.shadowColor = '#ffb02e'; ctx.shadowBlur = 18;
      ctx.strokeStyle = '#ffe94d'; ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(x, y, r + 8, S.tick * 0.08, S.tick * 0.08 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // ⚡ Hyper Speed effect (pulserende aura)
    if (S.speedTimer > 0) {
      ctx.globalAlpha = 0.45 + Math.sin(S.tick * 0.3) * 0.25;
      ctx.strokeStyle = '#ffe94d'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, r + 13, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.restore();
  }

  function drawTrail() {
    if (!player.trail.length) return;
    const skin = SKINS[S.skin] || SKINS.cyan;
    const pts = [[player.startX * CELL + 2, player.startY * CELL + 2]];
    for (const c of player.trail) pts.push([(c % GW) * CELL + 2, ((c / GW) | 0) * CELL + 2]);
    const f = player.fuse >= 0 ? Math.min(pts.length - 1, Math.floor(player.fuse) + 1) : 0;
    const stroke = (from, to) => {
      ctx.beginPath(); ctx.moveTo(pts[from][0], pts[from][1]);
      for (let i = from + 1; i <= to; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    };
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (f > 0) { ctx.strokeStyle = '#4a2410'; ctx.lineWidth = 2; stroke(0, f); }
    ctx.strokeStyle = skin.trail; ctx.lineWidth = 3;
    ctx.shadowColor = skin.trail; ctx.shadowBlur = 14;
    if (f < pts.length - 1) stroke(f, pts.length - 1);
    if (f > 0) { // burning fuse flame
      const [fx, fy] = pts[f];
      ctx.shadowColor = '#ff8a00'; ctx.shadowBlur = 20;
      ctx.fillStyle = '#ffb02e';
      ctx.beginPath(); ctx.arc(fx, fy, 4 + Math.random() * 3, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(fx, fy, 2, 0, 7); ctx.fill();
      if (Math.random() < 0.6) particles.push({ x: fx, y: fy, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 2, life: 0.6, decay: 0.04, color: '#ffb02e', size: 2 });
    }
    ctx.restore();
  }

  function drawPctVisuals() {
    for (const v of pctVisuals) {
      const alpha = Math.max(0, Math.min(1, v.life * 1.5));
      ctx.save();

      // 1. Oplichtende neon overlay op het net geclaimde vak
      if (v.bbox && v.life > 0.25) {
        const boxAlpha = Math.max(0, (v.life - 0.25) * 0.7);
        ctx.save();
        ctx.globalAlpha = boxAlpha * 0.28;
        ctx.fillStyle = v.color;
        ctx.fillRect(v.bbox.x, v.bbox.y, v.bbox.w, v.bbox.h);
        ctx.globalAlpha = boxAlpha * 0.85;
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 2.5;
        ctx.shadowColor = v.color;
        ctx.shadowBlur = 12;
        ctx.strokeRect(v.bbox.x, v.bbox.y, v.bbox.w, v.bbox.h);
        ctx.restore();
      }

      ctx.globalAlpha = alpha;

      // 2. Elastische pop-in animatie (schaaleffect)
      const t = Math.min(1, v.age / 10);
      const bounce = t < 1 ? Math.sin(t * Math.PI * 0.75) * 1.25 : 1.0;
      const scale = bounce * (v.big ? 1.15 : 1.0);

      ctx.translate(v.x, v.y);
      ctx.scale(scale, scale);

      // Badge achtergrond (afgeronde pil met glow)
      const bw = v.big ? 180 : 150;
      const bh = v.big ? 54 : 46;
      const rx = -bw / 2, ry = -bh / 2;

      ctx.shadowColor = v.color;
      ctx.shadowBlur = v.big ? 24 : 16;
      ctx.fillStyle = 'rgba(8, 6, 26, 0.9)';
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(rx, ry, bw, bh, 10);
      } else {
        ctx.rect(rx, ry, bw, bh);
      }
      ctx.fill();

      // Neon rand
      ctx.strokeStyle = v.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glans highlight
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(rx + 2, ry + 2, bw - 4, bh * 0.38);

      // Grote percentage tekst (bv. +14.8%)
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${v.big ? 24 : 20}px Orbitron, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = v.color;
      ctx.shadowBlur = 12;
      ctx.fillText(v.text, 0, ry + bh * 0.38);

      // Subtekst (punten / claim badge)
      ctx.font = '800 10px Orbitron, sans-serif';
      ctx.fillStyle = v.color;
      ctx.shadowBlur = 6;
      ctx.fillText(v.sub, 0, ry + bh * 0.76);

      ctx.restore();
    }
  }

  function render() {
    ctx.save();
    if (S.shake > 0.5) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);

    // Photo (or animated backdrop in the menu)
    if (S.img && S.cover && S.state !== 'menu') {
      ctx.drawImage(S.img, S.cover.x, S.cover.y, S.cover.w, S.cover.h);
    } else {
      const t = S.tick * 0.005;
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, `hsl(${(t * 60) % 360},70%,12%)`); g.addColorStop(1, `hsl(${(t * 60 + 120) % 360},70%,8%)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    if (S.state !== 'menu' && S.img) {
      // Cover mask + glowing edge
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = S.maskAlpha;
      ctx.drawImage(maskCv, 0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glowCv, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;

      if (S.state !== 'clear') {
        drawPowerUps();
        drawTrail();
        for (const s of sparks) drawSpark(s);
        for (const m of minions) drawMinion(m);
        if (boss) drawBoss(boss);
        drawBullets();
        if (S.state !== 'gameover') drawPlayer();
        drawBanner();
      }
    }

    // Particles & floating texts
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    drawPctVisuals();
    ctx.font = 'bold 16px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    for (const f of floaters) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.fillStyle = f.color; ctx.shadowColor = f.color; ctx.shadowBlur = 10;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;

    if (S.flash > 0) { ctx.fillStyle = `rgba(255,40,90,${S.flash * 0.35})`; ctx.fillRect(-20, -20, W + 40, H + 40); }

    // Pulserende noodverlichting en waarschuwing bij State of Emergency
    if (S.emergency && S.state === 'playing') {
      const pulse = Math.sin(S.tick * 0.2);
      const emAlpha = 0.22 + 0.16 * pulse;
      const g = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.65);
      g.addColorStop(0, 'rgba(255, 0, 50, 0)');
      g.addColorStop(1, `rgba(255, 20, 60, ${emAlpha})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Knipperende arcade alarmstrook bovenin het speelveld
      if ((S.tick >> 4) % 2 === 0) {
        ctx.save();
        ctx.font = '900 13px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ff2050';
        ctx.shadowColor = '#ff2050';
        ctx.shadowBlur = 14;
        ctx.fillText(NeonI18n.t('pn.hudEmergency'), W / 2, 24);
        ctx.restore();
      }
    }

    // ❄️ IJs-effect bij actieve Freeze
    if (S.freezeTimer > 0 && S.state === 'playing') {
      ctx.save();
      ctx.fillStyle = 'rgba(107, 234, 255, 0.15)';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#6beaff'; ctx.lineWidth = 2.5; ctx.shadowColor = '#6beaff'; ctx.shadowBlur = 12;
      ctx.strokeRect(3, 3, W - 6, H - 6);
      ctx.font = '800 12px Orbitron, sans-serif';
      ctx.fillStyle = '#6beaff'; ctx.textAlign = 'right';
      ctx.fillText(NeonI18n.t('pn.frozen', { s: (S.freezeTimer / 60).toFixed(1) }), W - 14, 24);
      ctx.restore();
    }

    // ⚡ Speed aura indicator
    if (S.speedTimer > 0 && S.state === 'playing') {
      ctx.save();
      ctx.font = '800 12px Orbitron, sans-serif';
      ctx.fillStyle = '#ffe94d'; ctx.shadowColor = '#ffe94d'; ctx.shadowBlur = 10;
      ctx.textAlign = 'left';
      ctx.fillText(NeonI18n.t('pn.speedHud', { s: (S.speedTimer / 60).toFixed(1) }), 14, 24);
      ctx.restore();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- main loop
  let last = performance.now(), acc = 0;
  const STEP = 1 / 60;
  function frame(now) {
    const container = document.getElementById('neon-panic-container');
    if (container && container.classList.contains('hidden')) {
      last = now;
      requestAnimationFrame(frame);
      return;
    }
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= STEP) { update(); acc -= STEP; }
    render();
    requestAnimationFrame(frame);
  }

  window.NeonPanic = {
    pause() {
      if (S.state === 'playing') togglePause();
    },
    resume() {
      if (S.state === 'paused') togglePause();
    },
    focus() {}
  };

  document.getElementById('target').textContent = Math.round(TARGET * 100) + '%';
  document.querySelector('.bar-target').style.left = TARGET * 100 + '%';
  toggleCRT(S.crt);
  updateGalleryCount();
  updateHUD();
  NeonI18n.onChange(() => { renderLocalStatus(); renderGallery(); updateHUD(); });
  showPanel('menu');
  requestAnimationFrame(frame);
})();
