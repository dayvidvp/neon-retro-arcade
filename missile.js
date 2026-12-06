'use strict';
/*
 * NEON AEGIS — Missile Command Style · Arc Sky Defender
 * Eigen hertolking (geen ROM-emulatie): één verdedigingstoren onderaan het midden
 * waarvan het kanon alleen links/rechts over een cirkelboog draait.
 *  - Pijltjes/A-D draaien de loop over de boog, Space schiet.
 *  - Vallende meteoren en gepantserde raiders worden neergeschoten; een voltreffer
 *    geeft een kleine explosie die alles in de buurt raakt.
 *  - Wat de grond raakt kost een leven; golven worden sneller en drukker.
 *  - Highscore in localStorage 'neonmissile.hi'.
 */

window.NeonMissile = (() => {
  const CW = 800, CH = 600;
  const GROUND_Y = CH - 46;
  const PIVOT_X = CW / 2;
  const PIVOT_Y = GROUND_Y - 14;
  const ARC_MAX = (75 * Math.PI) / 180; // loop draait max. 75° naar links/rechts
  const ROT_SPEED = 0.05;
  const FIRE_COOL = 10;
  const BULLET_SPEED = 13;
  const BLAST_R = 26;
  const STEP = 1000 / 60;

  let canvas, ctx;
  let animId = null;
  let lastT = 0;
  let acc = 0;

  // Audio Context
  let ac = null;
  function getAudio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ac = new AC();
    }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }

  const sfx = {
    shoot() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(900, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.06);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.06);
    },
    hit() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.09);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.09);
    },
    boom() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      for (let i = 0; i < 2; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(170 - i * 60, now);
        osc.frequency.exponentialRampToValueAtTime(40, now + 0.28);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.28);
      }
    },
    wave() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.50].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now + i * 0.07);
        gain.gain.setValueAtTime(0.13, now + i * 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.25);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + i * 0.07); osc.stop(now + i * 0.07 + 0.25);
      });
    },
    over() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      [440, 330, 247, 165].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(f, now + i * 0.16);
        gain.gain.setValueAtTime(0.12, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.2);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + i * 0.16); osc.stop(now + i * 0.16 + 0.2);
      });
    }
  };

  // Spelstaat
  const S = {
    state: 'menu', // 'menu', 'playing', 'paused', 'gameover'
    wave: 1,
    score: 0,
    hiscore: +localStorage.getItem('neonmissile.hi') || 0,
    lives: 3,
    shake: 0,
    banner: null,      // { key, params, timer, color }
    plan: null,        // golfinstellingen (count, gap, speed, armor)
    spawnLeft: 0,
    spawnTimer: 0,
    waveDone: false,
    wavePause: 0,
  };

  const turret = { angle: 0, cool: 0 };
  const keys = { left: false, right: false };

  let rocks = [];
  let bullets = [];
  let blasts = [];
  let particles = [];
  let floaters = [];
  let stars = [];
  let skyline = [];

  // Sterrenhemel
  for (let i = 0; i < 70; i++) {
    stars.push({
      x: Math.random() * CW,
      y: Math.random() * GROUND_Y,
      speed: Math.random() * 0.8 + 0.15,
      size: Math.random() * 2 + 0.6,
      color: Math.random() > 0.5 ? '#00f0ff' : '#ff3df2'
    });
  }

  // Neon skyline onder de horizon (decoratief, geen botsingen)
  (() => {
    let x = -12;
    while (x < CW + 12) {
      const w = 24 + Math.random() * 34;
      skyline.push({ x, w, h: 16 + Math.random() * 38 });
      x += w + 5;
    }
  })();

  function planFor(wave) {
    return {
      count: 4 + wave * 2,
      gap: Math.max(20, 58 - wave * 4),
      speed: Math.min(3.4, 1.0 + wave * 0.18),
      armor: Math.min(0.4, Math.max(0, (wave - 1) * 0.07)),
    };
  }

  function startWave(wave) {
    S.wave = wave;
    S.plan = planFor(wave);
    S.spawnLeft = S.plan.count;
    S.spawnTimer = 45;
    S.waveDone = false;
    S.wavePause = 0;
    rocks = [];
    bullets = [];
    blasts = [];
    S.banner = { key: 'ms.banner.wave', params: { n: wave }, timer: 100, color: '#00f0ff' };
    updateHUD();
  }

  function spawnRock() {
    const armored = Math.random() < S.plan.armor;
    const speed = S.plan.speed * (0.85 + Math.random() * 0.35) * (armored ? 0.8 : 1);
    rocks.push({
      x: 42 + Math.random() * (CW - 84),
      y: -30 - Math.random() * 70,
      vx: (Math.random() - 0.5) * 0.5,
      vy: speed,
      r: armored ? 15 : 11,
      hp: armored ? 2 : 1,
      armored,
      spin: Math.random() * Math.PI * 2,
      wobble: Math.random() * Math.PI * 2,
      trail: [],
    });
  }

  function burst(x, y, color, count = 14, speed = 4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * speed + 1;
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        color,
        size: Math.random() * 3 + 1.5,
        life: 1.0,
        decay: Math.random() * 0.03 + 0.02
      });
    }
  }

  function floater(x, y, text, color = '#ffe94d') {
    floaters.push({ x, y, text, color, life: 1.0 });
  }

  function addBlast(x, y, color) {
    blasts.push({ x, y, r: 6, life: 1.0, color });
  }

  function fire() {
    if (turret.cool > 0 || S.state !== 'playing') return;
    turret.cool = FIRE_COOL;
    sfx.shoot();
    const dx = Math.sin(turret.angle);
    const dy = -Math.cos(turret.angle);
    bullets.push({
      x: PIVOT_X + dx * 34,
      y: PIVOT_Y + dy * 34,
      vx: dx * BULLET_SPEED,
      vy: dy * BULLET_SPEED,
    });
  }

  function saveHi() {
    if (S.score > S.hiscore) {
      S.hiscore = S.score;
      localStorage.setItem('neonmissile.hi', S.hiscore);
      window.NeonArcade?.updateLobbyStats();
    }
  }

  function killRock(i, byPlayer) {
    const r = rocks[i];
    rocks.splice(i, 1);
    if (byPlayer) {
      const pts = r.armored ? 250 : 100;
      S.score += pts;
      floater(r.x, r.y, `+${pts}`, r.armored ? '#b94dff' : '#ffe94d');
    }
    burst(r.x, r.y, r.armored ? '#b94dff' : '#ff8a00', 16, 4);
    burst(r.x, r.y, '#ffe94d', 8, 2);
    addBlast(r.x, r.y, '#ff8a00');
  }

  function damageRock(i) {
    const r = rocks[i];
    r.hp--;
    if (r.hp > 0) {
      sfx.hit();
      burst(r.x, r.y, '#b94dff', 8, 2);
      return;
    }
    sfx.boom();
    killRock(i, true);
    updateHUD();
  }

  function groundHit(r) {
    sfx.boom();
    S.shake = 14;
    burst(r.x, GROUND_Y, '#ff4d6d', 26, 5);
    burst(r.x, GROUND_Y, '#ff8a00', 14, 3);
    addBlast(r.x, GROUND_Y, '#ff4d6d');
    S.lives--;
    updateHUD();
    if (S.lives <= 0) gameOver();
  }

  function gameOver() {
    S.state = 'gameover';
    saveHi();
    document.getElementById('missile-go-stats').innerHTML =
      NeonI18n.t('ms.goStats', {
        score: S.score.toLocaleString(NeonI18n.locale()),
        wave: S.wave,
        hi: S.hiscore.toLocaleString(NeonI18n.locale())
      });
    document.getElementById('missile-gameover-panel').classList.remove('hidden');
    sfx.over();
  }

  function waveCleared() {
    S.waveDone = true;
    S.wavePause = 100;
    const bonus = 200 + S.wave * 150;
    S.score += bonus;
    saveHi();
    updateHUD();
    sfx.wave();
    S.banner = {
      key: 'ms.banner.clear',
      params: { n: S.wave, bonus: bonus.toLocaleString(NeonI18n.locale()) },
      timer: 120,
      color: '#ffe94d'
    };
  }

  function newGame() {
    document.getElementById('missile-menu-panel').classList.add('hidden');
    document.getElementById('missile-gameover-panel').classList.add('hidden');
    document.getElementById('missile-pause-panel').classList.add('hidden');

    S.score = 0;
    S.lives = 3;
    S.shake = 0;
    S.banner = null;
    turret.angle = 0;
    turret.cool = 0;
    keys.left = false;
    keys.right = false;
    particles = [];
    floaters = [];
    blasts = [];
    startWave(1);
    S.state = 'playing';
    updateHUD();
  }

  function togglePause() {
    if (S.state === 'playing') {
      S.state = 'paused';
      keys.left = false;
      keys.right = false;
      document.getElementById('missile-pause-panel').classList.remove('hidden');
    } else if (S.state === 'paused') {
      S.state = 'playing';
      document.getElementById('missile-pause-panel').classList.add('hidden');
    }
  }

  function updateHUD() {
    const scoreEl = document.getElementById('missile-score');
    const waveEl = document.getElementById('missile-wave');
    const livesEl = document.getElementById('missile-lives');
    const hiscoreEl = document.getElementById('missile-hiscore');

    if (scoreEl) scoreEl.textContent = S.score.toLocaleString(NeonI18n.locale());
    if (waveEl) waveEl.textContent = S.wave;
    if (hiscoreEl) hiscoreEl.textContent = S.hiscore.toLocaleString(NeonI18n.locale());
    if (livesEl) livesEl.textContent = '🛡️'.repeat(Math.max(0, S.lives));
  }

  function update() {
    if (S.shake > 0) S.shake *= 0.88;

    // Sterren scrollen langzaam
    for (const st of stars) {
      st.y += st.speed;
      if (st.y > GROUND_Y) { st.y = 0; st.x = Math.random() * CW; }
    }

    if (S.banner && S.banner.timer > 0) S.banner.timer--;

    // Deeltjes & floaters & explosies leven ook buiten 'playing'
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
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i];
      b.r += 1.7;
      b.life -= 0.06;
      if (b.life <= 0) blasts.splice(i, 1);
    }

    if (S.state !== 'playing') return;

    // Kanon draaien (alleen over de boog)
    if (keys.left) turret.angle = Math.max(-ARC_MAX, turret.angle - ROT_SPEED);
    if (keys.right) turret.angle = Math.min(ARC_MAX, turret.angle + ROT_SPEED);
    if (turret.cool > 0) turret.cool--;

    // Golven spawnen
    if (S.spawnLeft > 0) {
      S.spawnTimer--;
      if (S.spawnTimer <= 0) {
        spawnRock();
        S.spawnLeft--;
        S.spawnTimer = S.plan.gap;
      }
    } else if (!S.waveDone && rocks.length === 0) {
      waveCleared();
    }

    if (S.waveDone) {
      S.wavePause--;
      if (S.wavePause <= 0) startWave(S.wave + 1);
    }

    // Kogels
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx;
      b.y += b.vy;

      let hit = false;
      for (let j = rocks.length - 1; j >= 0; j--) {
        const r = rocks[j];
        if (Math.hypot(b.x - r.x, b.y - r.y) < r.r + 4) {
          hit = true;
          // Kleine explosie: alles binnen de blast-straal krijgt schade
          for (let k = rocks.length - 1; k >= 0; k--) {
            const other = rocks[k];
            if (Math.hypot(b.x - other.x, b.y - other.y) < BLAST_R + other.r) {
              damageRock(k);
            }
          }
          addBlast(b.x, b.y, '#00f0ff');
          S.shake = Math.max(S.shake, 5);
          break;
        }
      }
      if (hit) { bullets.splice(i, 1); continue; }

      if (b.y < -20 || b.x < -20 || b.x > CW + 20) bullets.splice(i, 1);
    }

    // Vallende objecten
    for (let i = rocks.length - 1; i >= 0; i--) {
      const r = rocks[i];
      r.wobble += 0.08;
      r.x += r.vx + Math.sin(r.wobble) * 0.35;
      r.y += r.vy;
      r.spin += 0.01;

      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 6) r.trail.shift();

      if (r.y > GROUND_Y) {
        rocks.splice(i, 1);
        groundHit(r);
        if (S.state !== 'playing') return;
      }
    }
  }

  function drawBackground() {
    // Sterren
    for (const st of stars) {
      ctx.fillStyle = st.color;
      ctx.globalAlpha = 0.8;
      ctx.fillRect(st.x, st.y, st.size, st.size);
    }
    ctx.globalAlpha = 1;

    // Skyline
    for (const b of skyline) {
      ctx.fillStyle = '#0b0920';
      ctx.fillRect(b.x, GROUND_Y - b.h, b.w, b.h);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x + 0.5, GROUND_Y - b.h + 0.5, b.w - 1, b.h - 1);
      ctx.fillStyle = 'rgba(255, 61, 242, 0.5)';
      ctx.fillRect(b.x + 4, GROUND_Y - b.h + 5, 3, 3);
      ctx.fillRect(b.x + b.w - 8, GROUND_Y - b.h + 11, 3, 3);
    }

    // Grond met neon horizon
    const grad = ctx.createLinearGradient(0, GROUND_Y, 0, CH);
    grad.addColorStop(0, '#170f36');
    grad.addColorStop(1, '#05040f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, GROUND_Y, CW, CH - GROUND_Y);

    ctx.save();
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(CW, GROUND_Y);
    ctx.stroke();
    ctx.restore();
  }

  function drawAimArc() {
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 10]);
    ctx.beginPath();
    ctx.arc(PIVOT_X, PIVOT_Y, 120, -Math.PI / 2 - ARC_MAX, -Math.PI / 2 + ARC_MAX);
    ctx.stroke();
    ctx.restore();
  }

  function drawTurret() {
    ctx.save();
    ctx.translate(PIVOT_X, PIVOT_Y);

    // Voetstuk
    ctx.fillStyle = '#15123a';
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(-32, 8);
    ctx.lineTo(32, 8);
    ctx.lineTo(22, -4);
    ctx.lineTo(-22, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Loop
    ctx.rotate(turret.angle);
    ctx.fillStyle = '#ff3df2';
    ctx.shadowColor = '#ff3df2';
    ctx.shadowBlur = 14;
    ctx.fillRect(-5, -46, 10, 46);
    ctx.beginPath();
    ctx.arc(0, -46, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.restore();

    // Vizierlijnen vanuit de loop
    const dx = Math.sin(turret.angle);
    const dy = -Math.cos(turret.angle);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 61, 242, 0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 9]);
    ctx.beginPath();
    ctx.moveTo(PIVOT_X + dx * 50, PIVOT_Y + dy * 50);
    ctx.lineTo(PIVOT_X + dx * 420, PIVOT_Y + dy * 420);
    ctx.stroke();
    ctx.restore();
  }

  function drawRock(r) {
    ctx.save();

    // Staart
    if (r.trail.length > 1) {
      ctx.strokeStyle = r.armored ? 'rgba(185, 77, 255, 0.35)' : 'rgba(255, 138, 0, 0.35)';
      ctx.lineWidth = r.armored ? 5 : 4;
      ctx.beginPath();
      ctx.moveTo(r.trail[0].x, r.trail[0].y);
      for (let i = 1; i < r.trail.length; i++) ctx.lineTo(r.trail[i].x, r.trail[i].y);
      ctx.stroke();
    }

    ctx.translate(r.x, r.y);
    ctx.rotate(r.spin);
    const color = r.armored ? '#b94dff' : '#ff8a00';
    ctx.fillStyle = color;
    ctx.strokeStyle = r.armored ? '#e3adff' : '#ffe94d';
    ctx.lineWidth = 2;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;

    if (r.armored) {
      // Gepantserde raider: hexagon met kern
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = Math.cos(a) * r.r;
        const py = Math.sin(a) * r.r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = r.hp > 1 ? '#ffe94d' : '#ff4d6d';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Meteoor: onregelmatige brok
      ctx.beginPath();
      const radii = [1, 0.78, 1.08, 0.7, 1.02, 0.82];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = Math.cos(a) * r.r * radii[i];
        const py = Math.sin(a) * r.r * radii[i];
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  function render() {
    if (!ctx) return;
    ctx.save();
    ctx.clearRect(0, 0, CW, CH);

    if (S.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    }

    drawBackground();
    drawAimArc();

    // Explosiegolven
    for (const b of blasts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, b.life);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 3;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const r of rocks) drawRock(r);

    // Kogels
    for (const b of bullets) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - b.vx * 1.4, b.y - b.vy * 1.4);
      ctx.stroke();
      ctx.restore();
    }

    drawTurret();

    // Deeltjes
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Floaters
    ctx.font = 'bold 13px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    for (const f of floaters) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.fillStyle = f.color;
      ctx.shadowColor = f.color;
      ctx.shadowBlur = 8;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    // Golfbanner (tekst via i18n, dus taalswitch werkt direct)
    if (S.banner && S.banner.timer > 0) {
      const alpha = Math.min(1, S.banner.timer / 30);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.fillStyle = S.banner.color;
      ctx.shadowColor = S.banner.color;
      ctx.shadowBlur = 18;
      ctx.font = 'bold 34px Orbitron, sans-serif';
      ctx.fillText(NeonI18n.t(S.banner.key, S.banner.params), CW / 2, 190);
      ctx.restore();
    }

    ctx.restore();
  }

  function loop(ts) {
    // Vaste 60Hz-logica zodat de spelwereld op elk beeldscherm even snel loopt
    // (de hub-games rekenen per frame; dit nieuwe spel gebruikt een accumulator).
    if (!lastT) lastT = ts;
    let delta = ts - lastT;
    lastT = ts;
    if (delta > 250) delta = 250; // tab stond op de achtergrond
    acc += delta;

    let steps = 0;
    while (acc >= STEP && steps < 5) {
      update();
      acc -= STEP;
      steps++;
    }
    if (steps === 5) acc = 0;

    render();
    animId = requestAnimationFrame(loop);
  }

  function init() {
    canvas = document.getElementById('missile-canvas');
    if (!canvas) return;
    NeonI18n.onChange(updateHUD);
    ctx = canvas.getContext('2d');
    canvas.width = CW;
    canvas.height = CH;

    // Besturing
    window.addEventListener('keydown', (e) => {
      const container = document.getElementById('neon-missile-container');
      if (!container || container.classList.contains('hidden')) return;

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') { keys.left = true; e.preventDefault(); }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { keys.right = true; e.preventDefault(); }
      if (e.code === 'Space') { e.preventDefault(); fire(); }
      if (e.code === 'KeyP') togglePause();
      if (e.code === 'Escape') { window.NeonArcade?.openLobby(); }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
    });

    // Knoppen
    document.getElementById('btn-missile-start')?.addEventListener('click', newGame);
    document.getElementById('btn-missile-restart')?.addEventListener('click', newGame);
    document.getElementById('btn-missile-resume')?.addEventListener('click', togglePause);

    updateHUD();
    animId = requestAnimationFrame(loop);
  }

  return {
    start() {
      if (!canvas) init();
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
