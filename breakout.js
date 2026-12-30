'use strict';
/*
 * NEON BREAKOUT DX — Retro Arkanoid / Brick Breaker in a modern neon jacket!
 * Features: Dual laser cannons, Multi-Ball, Floor Shields, Bomb Balls,
 * particle explosions, dynamic combo musical pitch, multiple level layouts.
 */

window.NeonBreakout = (() => {
  const CW = 800, CH = 600;
  let canvas, ctx;
  let animId = null;

  // Audio Context voor dynamische synth
  let ac = null;
  function getAudio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ac = new AC();
    }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }

  // Pentatonic scale frequenties voor combo-arpeggio's
  const PENTATONIC = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25, 783.99, 880.00, 1046.50];

  const sfx = {
    hit(combo) {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freq = PENTATONIC[Math.min(combo, PENTATONIC.length - 1)];
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.12);
    },
    paddle() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.08);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.08);
    },
    laser() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(950, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.1);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.1);
    },
    powerup() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.50].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + i * 0.05);
        gain.gain.setValueAtTime(0.12, now + i * 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.15);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + i * 0.05); osc.stop(now + i * 0.05 + 0.15);
      });
    },
    loseBall() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(70, now + 0.35);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.35);
    },
    clear() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      [440, 554, 659, 880, 1108].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now + i * 0.07);
        gain.gain.setValueAtTime(0.15, now + i * 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.25);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + i * 0.07); osc.stop(now + i * 0.07 + 0.25);
      });
    }
  };

  // Spelstaat
  const S = {
    state: 'menu', // 'menu', 'playing', 'paused', 'clear', 'gameover'
    level: 1,
    score: 0,
    hiscore: +localStorage.getItem('neonbreakout.hi') || 0,
    lives: 3,
    combo: 0,
    comboTimer: 0,
    shake: 0,
    lasersRemaining: 0,
    wideTimer: 0,
    slowTimer: 0,
    floorShield: false,
    bombBall: 0,
  };

  // Paddle
  const paddle = {
    x: CW / 2 - 50,
    y: CH - 40,
    w: 100,
    baseW: 100,
    h: 14,
    speed: 9,
    vx: 0,
    targetX: CW / 2 - 50,
  };

  // Ballen & Projectielen & Deeltjes
  let balls = [];
  let lasers = [];
  let powerups = [];
  let particles = [];
  let floaters = [];
  let bricks = [];

  const BRICK_COLORS = {
    1: { color: '#ff3df2', border: '#ff85f5', pts: 100 }, // Roze
    2: { color: '#00f0ff', border: '#7dffff', pts: 150 }, // Cyaan
    3: { color: '#3dff6b', border: '#9effb7', pts: 200 }, // Limoengroen
    4: { color: '#ffb02e', border: '#ffe494', pts: 250, hp: 2 }, // Oranje (2 hits)
    5: { color: '#b94dff', border: '#e3adff', pts: 350, hp: 2 }, // Paars kristal (2 hits)
    6: { color: '#e0e5ff', border: '#ffffff', pts: 500, hp: 3 }, // Zilver pantser (3 hits)
    9: { color: '#ffd700', border: '#ffffff', pts: 1000, solid: true } // Onverwoestbaar / Goud
  };

  const POWERUP_DEFS = [
    { type: 'laser', color: '#ff3d71', icon: '⚡' },
    { type: 'multi', color: '#00f0ff', icon: '🔮' },
    { type: 'wide', color: '#3dff6b', icon: '📏' },
    { type: 'shield', color: '#ffe94d', icon: '🛡️' },
    { type: 'bomb', color: '#ff8a00', icon: '💣' },
    { type: 'slow', color: '#b94dff', icon: '🐌' },
    { type: 'life', color: '#ff3df2', icon: '❤️' },
  ];

  // Level layouts
  function generateLevel(lvl) {
    bricks = [];
    const rows = 6 + Math.min(lvl, 4);
    const cols = 12;
    const bW = 56, bH = 22;
    const startX = (CW - (cols * (bW + 6))) / 2 + 3;
    const startY = 65;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let type = 0;
        if (lvl === 1) {
          type = ((r % 4) + 1);
        } else if (lvl === 2) {
          // Invader motief
          const isEye = (r === 2 && (c === 3 || c === 8));
          const isAntenna = (r === 0 && (c === 2 || c === 9));
          if (!isEye) type = isAntenna ? 4 : ((r % 3) + 2);
        } else if (lvl === 3) {
          // Diamant structuur
          const mid = (cols / 2) - 0.5;
          const dist = Math.abs(c - mid) + Math.abs(r - 3);
          if (dist <= 5) type = dist === 0 ? 6 : ((dist % 4) + 1);
        } else {
          // Fort / Citadel
          if (r === 0 || r === rows - 1) type = 6;
          else if (c === 0 || c === cols - 1) type = 4;
          else type = ((r + c) % 5) + 1;
        }

        if (type > 0) {
          const def = BRICK_COLORS[type];
          bricks.push({
            x: startX + c * (bW + 6),
            y: startY + r * (bH + 6),
            w: bW,
            h: bH,
            type,
            hp: def.hp || 1,
            maxHp: def.hp || 1,
            color: def.color,
            border: def.border,
            pts: def.pts,
            solid: def.solid || false
          });
        }
      }
    }
  }

  function spawnBall(x, y, vx, vy) {
    balls.push({
      x: x !== undefined ? x : paddle.x + paddle.w / 2,
      y: y !== undefined ? y : paddle.y - 10,
      vx: vx !== undefined ? vx : (Math.random() - 0.5) * 3,
      vy: vy !== undefined ? vy : -6.5,
      r: 6.5,
      stuck: y === undefined, // blijft aan paddle plakken bij start
    });
  }

  function burst(x, y, color, count = 15, speed = 4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * speed + 1;
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        color,
        size: Math.random() * 3.5 + 1.5,
        life: 1.0,
        decay: Math.random() * 0.03 + 0.02
      });
    }
  }

  function floater(x, y, text, color = '#00f0ff') {
    floaters.push({ x, y, text, color, life: 1.0 });
  }

  function fireLaser() {
    if (S.lasersRemaining <= 0 || S.state !== 'playing') return;
    S.lasersRemaining--;
    sfx.laser();
    lasers.push({ x: paddle.x + 8, y: paddle.y - 4, vy: -12 });
    lasers.push({ x: paddle.x + paddle.w - 12, y: paddle.y - 4, vy: -12 });
    burst(paddle.x + 8, paddle.y, '#ff3d71', 6, 2);
    burst(paddle.x + paddle.w - 12, paddle.y, '#ff3d71', 6, 2);
    updateHUD();
  }

  function activatePowerUp(p) {
    sfx.powerup();
    floater(p.x, p.y - 10, NeonI18n.t('bo.pu.' + p.def.type), p.def.color);
    burst(p.x, p.y, p.def.color, 20, 4);

    switch (p.def.type) {
      case 'laser':
        S.lasersRemaining += 14;
        break;
      case 'multi':
        const currentBalls = [...balls];
        currentBalls.forEach((b) => {
          spawnBall(b.x, b.y, b.vx * 0.8 + 2, b.vy * 0.9);
          spawnBall(b.x, b.y, b.vx * 0.8 - 2, b.vy * 0.9);
        });
        break;
      case 'wide':
        S.wideTimer = 600; // 10 seconden
        break;
      case 'shield':
        S.floorShield = true;
        break;
      case 'bomb':
        S.bombBall = 4;
        break;
      case 'slow':
        S.slowTimer = 480; // 8 seconden
        balls.forEach((b) => { b.vx *= 0.65; b.vy *= 0.65; });
        break;
      case 'life':
        S.lives++;
        break;
    }
    updateHUD();
  }

  function hitBrick(b, fromBomb = false) {
    if (b.solid && !fromBomb) {
      sfx.paddle();
      return;
    }

    b.hp--;
    S.combo++;
    S.comboTimer = 120; // 2 seconden om combo vast te houden
    const comboMult = Math.min(5, 1 + Math.floor(S.combo / 4));
    const earned = b.pts * comboMult;
    S.score += earned;
    sfx.hit(S.combo);
    burst(b.x + b.w / 2, b.y + b.h / 2, b.color, 12, 3);

    if (b.hp <= 0) {
      floater(b.x + b.w / 2, b.y + b.h / 2, `+${earned}`, b.color);
      // Kans op power-up drop (18%)
      if (Math.random() < 0.20) {
        const def = POWERUP_DEFS[Math.floor(Math.random() * POWERUP_DEFS.length)];
        powerups.push({
          x: b.x + b.w / 2,
          y: b.y + b.h / 2,
          vy: 2.2,
          def
        });
      }

      // Bomb shockwave
      if (S.bombBall > 0 && !fromBomb) {
        S.bombBall--;
        S.shake = 8;
        burst(b.x + b.w / 2, b.y + b.h / 2, '#ff8a00', 30, 6);
        bricks.forEach((other) => {
          if (other !== b && other.hp > 0) {
            const dist = Math.hypot((other.x + other.w / 2) - (b.x + b.w / 2), (other.y + other.h / 2) - (b.y + b.h / 2));
            if (dist < 70) hitBrick(other, true);
          }
        });
      }
    }

    updateHUD();

    // Check of level uitgespeeld is
    const remaining = bricks.filter((k) => !k.solid && k.hp > 0).length;
    if (remaining === 0) {
      levelClear();
    }
  }

  function levelClear() {
    S.state = 'clear';
    sfx.clear();
    const bonus = 2000 * S.level;
    S.score += bonus;
    saveHi();
    updateHUD();
    document.getElementById('breakout-clear-stats').innerHTML =
      NeonI18n.t('bo.clearStats', { level: S.level, bonus: bonus.toLocaleString(NeonI18n.locale()) });
    document.getElementById('breakout-clear-panel').classList.remove('hidden');
  }

  function nextLevel() {
    document.getElementById('breakout-clear-panel').classList.add('hidden');
    S.level++;
    S.lasersRemaining = 0;
    S.wideTimer = 0;
    S.slowTimer = 0;
    S.bombBall = 0;
    generateLevel(S.level);
    balls = [];
    powerups = [];
    lasers = [];
    spawnBall();
    S.state = 'playing';
    updateHUD();
  }

  function gameOver() {
    S.state = 'gameover';
    saveHi();
    document.getElementById('breakout-go-stats').innerHTML =
      NeonI18n.t('go.stats', { score: S.score.toLocaleString(NeonI18n.locale()), level: S.level, hi: S.hiscore.toLocaleString(NeonI18n.locale()) });
    document.getElementById('breakout-gameover-panel').classList.remove('hidden');
  }

  function saveHi() {
    if (S.score > S.hiscore) {
      S.hiscore = S.score;
      localStorage.setItem('neonbreakout.hi', S.hiscore);
      window.NeonArcade?.updateLobbyStats();
    }
  }

  function newGame() {
    document.getElementById('breakout-menu-panel').classList.add('hidden');
    document.getElementById('breakout-gameover-panel').classList.add('hidden');
    document.getElementById('breakout-clear-panel').classList.add('hidden');
    document.getElementById('breakout-pause-panel').classList.add('hidden');

    S.score = 0;
    S.level = 1;
    S.lives = 3;
    S.combo = 0;
    S.lasersRemaining = 0;
    S.wideTimer = 0;
    S.slowTimer = 0;
    S.floorShield = false;
    S.bombBall = 0;

    generateLevel(1);
    balls = [];
    powerups = [];
    lasers = [];
    particles = [];
    floaters = [];
    spawnBall();
    S.state = 'playing';
    updateHUD();
  }

  function togglePause() {
    if (S.state === 'playing') {
      S.state = 'paused';
      document.getElementById('breakout-pause-panel').classList.remove('hidden');
    } else if (S.state === 'paused') {
      S.state = 'playing';
      document.getElementById('breakout-pause-panel').classList.add('hidden');
    }
  }

  function updateHUD() {
    const scoreEl = document.getElementById('breakout-score');
    const levelEl = document.getElementById('breakout-level');
    const livesEl = document.getElementById('breakout-lives');
    const comboEl = document.getElementById('breakout-combo');
    const hiscoreEl = document.getElementById('breakout-hiscore');

    if (scoreEl) scoreEl.textContent = S.score.toLocaleString(NeonI18n.locale());
    if (levelEl) levelEl.textContent = S.level;
    if (hiscoreEl) hiscoreEl.textContent = S.hiscore.toLocaleString(NeonI18n.locale());
    if (livesEl) livesEl.textContent = '❤️'.repeat(Math.max(0, S.lives));
    if (comboEl) {
      comboEl.textContent = S.combo > 1 ? `x${Math.min(5, 1 + Math.floor(S.combo / 4))} (${S.combo})` : 'x1';
      comboEl.classList.toggle('boost', S.combo >= 4);
    }
  }

  // Update loop
  function update() {
    if (S.shake > 0) S.shake *= 0.88;

    if (S.state !== 'playing') return;

    // Timers
    if (S.comboTimer > 0) {
      S.comboTimer--;
      if (S.comboTimer <= 0) S.combo = 0;
    }
    if (S.wideTimer > 0) S.wideTimer--;
    if (S.slowTimer > 0) S.slowTimer--;

    paddle.w = S.wideTimer > 0 ? paddle.baseW * 1.5 : paddle.baseW;

    // Vloeiende beweging van de paddle
    paddle.x += (paddle.targetX - paddle.x) * 0.28;
    paddle.x = Math.max(10, Math.min(CW - paddle.w - 10, paddle.x));

    // Update Lasers
    for (let i = lasers.length - 1; i >= 0; i--) {
      const l = lasers[i];
      l.y += l.vy;
      // Laser botsing met stenen
      for (const b of bricks) {
        if (b.hp > 0 && l.x >= b.x && l.x <= b.x + b.w && l.y >= b.y && l.y <= b.y + b.h) {
          hitBrick(b);
          lasers.splice(i, 1);
          break;
        }
      }
      if (l.y < 0) lasers.splice(i, 1);
    }

    // Update Powerups
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      p.y += p.vy;
      // Vangen met de paddle
      if (p.y + 12 >= paddle.y && p.y <= paddle.y + paddle.h && p.x >= paddle.x && p.x <= paddle.x + paddle.w) {
        activatePowerUp(p);
        powerups.splice(i, 1);
        continue;
      }
      if (p.y > CH) powerups.splice(i, 1);
    }

    // Update Ballen
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      if (b.stuck) {
        b.x = paddle.x + paddle.w / 2;
        b.y = paddle.y - b.r - 2;
        continue;
      }

      b.x += b.vx;
      b.y += b.vy;

      // Zijwanden
      if (b.x - b.r <= 10) { b.x = 10 + b.r; b.vx = Math.abs(b.vx); sfx.paddle(); }
      if (b.x + b.r >= CW - 10) { b.x = CW - 10 - b.r; b.vx = -Math.abs(b.vx); sfx.paddle(); }
      // Bovenwand
      if (b.y - b.r <= 40) { b.y = 40 + b.r; b.vy = Math.abs(b.vy); sfx.paddle(); }

      // Botsing met Paddle
      if (b.y + b.r >= paddle.y && b.y - b.r <= paddle.y + paddle.h &&
          b.x + b.r >= paddle.x && b.x - b.r <= paddle.x + paddle.w && b.vy > 0) {
        sfx.paddle();
        burst(b.x, paddle.y, '#00f0ff', 8, 2);
        // Angled deflection afhankelijk van raakpunt
        const hitOffset = (b.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
        const speed = Math.hypot(b.vx, b.vy);
        const maxAngle = Math.PI * 0.40; // max 72 graden
        const angle = hitOffset * maxAngle - Math.PI / 2;
        b.vx = Math.cos(angle) * speed;
        b.vy = Math.sin(angle) * speed;
        b.y = paddle.y - b.r - 1;
      }

      // Botsing met Stenen
      for (const br of bricks) {
        if (br.hp <= 0) continue;
        if (b.x + b.r >= br.x && b.x - b.r <= br.x + br.w &&
            b.y + b.r >= br.y && b.y - b.r <= br.y + br.h) {

          // Bepaal botsingszijde
          const prevX = b.x - b.vx;
          const prevY = b.y - b.vy;
          if (prevX + b.r <= br.x || prevX - b.r >= br.x + br.w) {
            b.vx = -b.vx;
          } else {
            b.vy = -b.vy;
          }
          hitBrick(br);
          break;
        }
      }

      // Bodem geraakt
      if (b.y > CH) {
        if (S.floorShield) {
          S.floorShield = false;
          b.vy = -Math.abs(b.vy);
          b.y = CH - 20;
          sfx.paddle();
          burst(b.x, CH - 10, '#ffe94d', 25, 4);
          floater(b.x, CH - 30, NeonI18n.t('bo.shieldSaved'), '#ffe94d');
        } else {
          balls.splice(i, 1);
        }
      }
    }

    // Leven verloren als alle ballen weg zijn
    if (balls.length === 0) {
      sfx.loseBall();
      S.lives--;
      S.combo = 0;
      S.lasersRemaining = 0;
      S.wideTimer = 0;
      updateHUD();
      if (S.lives <= 0) {
        gameOver();
      } else {
        spawnBall();
      }
    }

    // Deeltjes & Floaters
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx; p.y += p.vy;
      p.life -= p.decay;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.y -= 0.8;
      f.life -= 0.02;
      if (f.life <= 0) floaters.splice(i, 1);
    }
  }

  // Render loop
  function render() {
    if (!ctx) return;

    ctx.save();
    ctx.clearRect(0, 0, CW, CH);

    if (S.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    }

    // Bovenste neon rand
    ctx.strokeStyle = '#2a2566';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, 40); ctx.lineTo(CW - 10, 40);
    ctx.stroke();

    // Vloerschild laserlijn
    if (S.floorShield) {
      ctx.save();
      ctx.strokeStyle = '#ffe94d';
      ctx.lineWidth = 4;
      ctx.shadowColor = '#ffe94d';
      ctx.shadowBlur = 15;
      ctx.beginPath();
      ctx.moveTo(0, CH - 8); ctx.lineTo(CW, CH - 8);
      ctx.stroke();
      ctx.restore();
    }

    // Teken Stenen
    for (const b of bricks) {
      if (b.hp <= 0) continue;
      ctx.save();
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 10;
      ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);

      // Neon rand & scheurlijnen als steen beschadigd is
      ctx.strokeStyle = b.border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);

      if (b.maxHp > 1 && b.hp < b.maxHp) {
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.moveTo(b.x + b.w * 0.3, b.y + 2);
        ctx.lineTo(b.x + b.w * 0.7, b.y + b.h - 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Teken Lasers
    for (const l of lasers) {
      ctx.save();
      ctx.fillStyle = '#ff3d71';
      ctx.shadowColor = '#ff3d71';
      ctx.shadowBlur = 12;
      ctx.fillRect(l.x - 2, l.y, 4, 14);
      ctx.restore();
    }

    // Teken Power-Ups
    for (const p of powerups) {
      ctx.save();
      ctx.fillStyle = p.def.color;
      ctx.shadowColor = p.def.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.roundRect(p.x - 14, p.y - 8, 28, 16, 8);
      ctx.fill();
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#08061a';
      ctx.fillText(p.def.icon, p.x, p.y + 4);
      ctx.restore();
    }

    // Teken Paddle
    ctx.save();
    const paddleColor = S.lasersRemaining > 0 ? '#ff3d71' : (S.wideTimer > 0 ? '#3dff6b' : '#00f0ff');
    ctx.fillStyle = paddleColor;
    ctx.shadowColor = paddleColor;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.roundRect(paddle.x, paddle.y, paddle.w, paddle.h, 7);
    ctx.fill();

    // Dual laser kanonnen weergave
    if (S.lasersRemaining > 0) {
      ctx.fillStyle = '#ff85f5';
      ctx.fillRect(paddle.x + 6, paddle.y - 6, 6, 8);
      ctx.fillRect(paddle.x + paddle.w - 12, paddle.y - 6, 6, 8);
    }
    ctx.restore();

    // Teken Ballen
    for (const b of balls) {
      ctx.save();
      const ballCol = S.bombBall > 0 ? '#ff8a00' : '#ffffff';
      ctx.fillStyle = ballCol;
      ctx.shadowColor = ballCol;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Teken Deeltjes
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Teken Floaters
    ctx.font = 'bold 14px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    for (const f of floaters) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.fillStyle = f.color;
      ctx.shadowColor = f.color;
      ctx.shadowBlur = 8;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;

    ctx.restore();
  }

  // Vaste timestep: 60 updates/s, los van de verversingsfrequentie van het scherm.
  const STEP = 1 / 60;
  let last = 0, acc = 0;
  function loop(now) {
    if (now === undefined) now = performance.now();
    if (!last) last = now;
    // Begrensd op 0,1 s zodat er na tab-wissel of hapering geen inhaalsprong is.
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= STEP) { update(); acc -= STEP; }
    render();
    animId = requestAnimationFrame(loop);
  }

  function init() {
    canvas = document.getElementById('breakout-canvas');
    if (!canvas) return;
    NeonI18n.onChange(updateHUD);
    ctx = canvas.getContext('2d');
    canvas.width = CW;
    canvas.height = CH;

    // Besturing
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = CW / rect.width;
      const mouseX = (e.clientX - rect.left) * scaleX;
      paddle.targetX = mouseX - paddle.w / 2;
    });

    canvas.addEventListener('click', () => {
      // Lanceer bal als deze vast zit
      balls.forEach((b) => { if (b.stuck) b.stuck = false; });
      fireLaser();
    });

    window.addEventListener('keydown', (e) => {
      if (document.getElementById('neon-breakout-container').classList.contains('hidden')) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        paddle.targetX = Math.max(0, paddle.x - 30);
      }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        paddle.targetX = Math.min(CW - paddle.w, paddle.x + 30);
      }
      if (e.code === 'Space') {
        e.preventDefault();
        balls.forEach((b) => { if (b.stuck) b.stuck = false; });
        fireLaser();
      }
      if (e.code === 'KeyP') togglePause();
    });

    // Touch controls
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const touch = e.touches[0];
      const rect = canvas.getBoundingClientRect();
      const scaleX = CW / rect.width;
      paddle.targetX = Math.max(0, Math.min(CW - paddle.w, (touch.clientX - rect.left) * scaleX - paddle.w / 2));
    }, { passive: false });

    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      // Paddle direct naar de vinger, zodat een vastzittende bal vanaf de juiste plek vertrekt
      paddle.targetX = Math.max(0, Math.min(CW - paddle.w, (e.touches[0].clientX - rect.left) * (CW / rect.width) - paddle.w / 2));
      paddle.x = paddle.targetX;
      balls.forEach((b) => { if (b.stuck) b.stuck = false; });
      fireLaser();
    }, { passive: false });

    // Knoppen
    document.getElementById('btn-breakout-start')?.addEventListener('click', newGame);
    document.getElementById('btn-breakout-restart')?.addEventListener('click', newGame);
    document.getElementById('btn-breakout-pause')?.addEventListener('click', togglePause);
    document.getElementById('btn-breakout-next')?.addEventListener('click', nextLevel);
    document.getElementById('btn-breakout-resume')?.addEventListener('click', togglePause);

    updateHUD();
    loop();
  }

  return {
    start() {
      if (!canvas) init();
      if (S.state === 'paused') return; // hervat via pauzepaneel i.p.v. sessie wissen
      newGame();
    },
    pause() {
      if (S.state === 'playing') togglePause();
    },
    resume() {
      if (S.state === 'paused') togglePause();
    }
  };
})();
