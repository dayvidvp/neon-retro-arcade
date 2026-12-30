'use strict';
/*
 * NEON PHOENIX DX — 1980 Taito/Amstar Arcade Legend remastered in modern neon!
 * Features:
 *  - Wave 1: Swarming Scout Birds swooping in curves
 *  - Wave 2: Giant Phoenix Firebirds hatching from eggs with destructible wings
 *  - Wave 3: The Legendary Mothership Boss with rotating conveyor shields,
 *            destructible hull armor, and the central Alien Commander!
 *  - The iconic Forcefield Energy Shield button (invulnerability barrier)
 */

window.NeonPhoenix = (() => {
  const CW = 800, CH = 600;
  let canvas, ctx;
  let animId = null;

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
    laser() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.08);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.08);
    },
    birdChirp() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(450, now);
      osc.frequency.linearRampToValueAtTime(750, now + 0.06);
      osc.frequency.linearRampToValueAtTime(300, now + 0.12);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.12);
    },
    hit() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.1);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.1);
    },
    shield() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.linearRampToValueAtTime(220, now + 0.2);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.6);
    },
    mothershipHit() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.exponentialRampToValueAtTime(40, now + 0.15);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.15);
    },
    mothershipExplode() {
      if (window.NeonArcade?.muted) return;
      const ctx = getAudio(); if (!ctx) return;
      const now = ctx.currentTime;
      for (let i = 0; i < 5; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(180 - i * 25, now + i * 0.12);
        osc.frequency.exponentialRampToValueAtTime(30, now + i * 0.12 + 0.4);
        gain.gain.setValueAtTime(0.25, now + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.4);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now + i * 0.12); osc.stop(now + i * 0.12 + 0.4);
      }
    }
  };

  // State
  const S = {
    state: 'menu', // 'menu', 'playing', 'paused', 'clear', 'gameover'
    level: 1,
    wave: 1, // 1: Scout Birds, 2: Giant Phoenix Birds, 3: The Mothership Boss!
    score: 0,
    hiscore: +localStorage.getItem('neonphoenix.hi') || 0,
    lives: 3,
    shake: 0,
    shieldActive: false,
    shieldTimer: 0,      // duurt ~130 frames (2.2s)
    shieldCooldown: 0,   // herlaadtijd ~360 frames (6s)
  };

  // Speler
  const player = {
    x: CW / 2,
    y: CH - 45,
    w: 36,
    h: 24,
    speed: 6.8,
    vx: 0,
    cool: 0,
  };

  let stars = [];
  let lasers = [];
  let enemyLasers = [];
  let birds = [];
  let particles = [];
  let floaters = [];
  let mothership = null;

  // Initialiseer sterrenhemel
  for (let i = 0; i < 70; i++) {
    stars.push({
      x: Math.random() * CW,
      y: Math.random() * CH,
      speed: Math.random() * 2.5 + 0.6,
      size: Math.random() * 2 + 1,
      color: Math.random() > 0.5 ? '#00f0ff' : '#ff3df2'
    });
  }

  function spawnWave(wave) {
    birds = [];
    lasers = [];
    enemyLasers = [];
    mothership = null;

    if (wave === 1) {
      // WAVE 1: Scout Birds in formatie
      const rows = 3, cols = 8;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          birds.push({
            type: 'scout',
            x: 160 + c * 60,
            y: 80 + r * 45,
            homeX: 160 + c * 60,
            homeY: 80 + r * 45,
            state: 'formation', // 'formation', 'swooping'
            swoopT: 0,
            wingT: Math.random() * 10,
            cool: Math.floor(Math.random() * 180 + 60),
            pts: 100 + r * 50
          });
        }
      }
    } else if (wave === 2) {
      // WAVE 2: Giant Phoenix Firebirds hatching
      for (let i = 0; i < 6; i++) {
        birds.push({
          type: 'phoenix',
          x: 120 + i * 110,
          y: 60 + (i % 2) * 50,
          homeX: 120 + i * 110,
          homeY: 60 + (i % 2) * 50,
          state: 'formation',
          swoopT: 0,
          wingT: Math.random() * 10,
          wingLeft: true,
          wingRight: true,
          hp: 2,
          cool: Math.floor(Math.random() * 120 + 40),
          pts: 400
        });
      }
    } else if (wave === 3) {
      // WAVE 3: THE MOTHERSHIP BOSS!
      initMothership();
    }
    updateHUD();
  }

  function initMothership() {
    // Mothership constructie
    const shieldWidth = 24; // 24 roterende schildelementen
    const shieldBlocks = [];
    for (let i = 0; i < shieldWidth; i++) {
      shieldBlocks.push({ active: true, hp: 2 });
    }

    // Pantsertegels in het centrum (hull grid)
    const hullRows = 4, hullCols = 16;
    const hullTiles = [];
    for (let r = 0; r < hullRows; r++) {
      for (let c = 0; c < hullCols; c++) {
        hullTiles.push({ r, c, active: true, hp: 1 });
      }
    }

    mothership = {
      x: CW / 2,
      y: 110,
      w: 440,
      h: 160,
      descendSpeed: 0.08,
      conveyorOffset: 0,
      shieldBlocks,
      hullTiles,
      commanderAlive: true,
      turretCool: 60,
      pts: 5000
    };

    // Voeg ook 2 escort vogels toe die rond het moederschip cirkelen
    for (let i = 0; i < 2; i++) {
      birds.push({
        type: 'scout',
        x: CW / 2 + (i === 0 ? -160 : 160),
        y: 140,
        homeX: CW / 2 + (i === 0 ? -160 : 160),
        homeY: 140,
        state: 'formation',
        swoopT: 0,
        wingT: 0,
        cool: 70,
        pts: 200
      });
    }
  }

  function activateShield() {
    if (S.shieldCooldown > 0 || S.shieldActive || S.state !== 'playing') return;
    S.shieldActive = true;
    S.shieldTimer = 130; // ~2.2 seconden
    sfx.shield();
    floater(player.x, player.y - 30, NeonI18n.t('ph.forcefield'), '#00f0ff');
    updateHUD();
  }

  function burst(x, y, color, count = 16, speed = 4) {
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

  function firePlayerLaser() {
    if (player.cool > 0 || S.state !== 'playing') return;
    player.cool = 14;
    sfx.laser();
    lasers.push({ x: player.x - 10, y: player.y - 12, vy: -12 });
    lasers.push({ x: player.x + 10, y: player.y - 12, vy: -12 });
  }

  function killPlayer() {
    if (S.shieldActive) return; // Beschermd door krachtveld!
    sfx.hit();
    S.shake = 16;
    burst(player.x, player.y, '#ff4d6d', 35, 6);
    burst(player.x, player.y, '#ffe94d', 20, 4);
    S.lives--;
    updateHUD();

    if (S.lives <= 0) {
      gameOver();
    } else {
      player.x = CW / 2;
      player.cool = 30;
      // Korte respawn invulnerability
      S.shieldActive = true;
      S.shieldTimer = 90;
    }
  }

  function gameOver() {
    S.state = 'gameover';
    saveHi();
    document.getElementById('phoenix-go-stats').innerHTML =
      NeonI18n.t('go.stats', { score: S.score.toLocaleString(NeonI18n.locale()), level: S.level, hi: S.hiscore.toLocaleString(NeonI18n.locale()) });
    document.getElementById('phoenix-gameover-panel').classList.remove('hidden');
  }

  function saveHi() {
    if (S.score > S.hiscore) {
      S.hiscore = S.score;
      localStorage.setItem('neonphoenix.hi', S.hiscore);
      window.NeonArcade?.updateLobbyStats();
    }
  }

  function levelClear() {
    S.state = 'clear';
    sfx.mothershipExplode();
    const bonus = 3000 * S.level;
    S.score += bonus;
    saveHi();
    updateHUD();
    document.getElementById('phoenix-clear-stats').innerHTML =
      NeonI18n.t('ph.clearStats', { bonus: bonus.toLocaleString(NeonI18n.locale()) });
    document.getElementById('phoenix-clear-panel').classList.remove('hidden');
  }

  function nextLevel() {
    document.getElementById('phoenix-clear-panel').classList.add('hidden');
    S.level++;
    S.wave = 1;
    spawnWave(1);
    S.state = 'playing';
    updateHUD();
  }

  function newGame() {
    document.getElementById('phoenix-menu-panel').classList.add('hidden');
    document.getElementById('phoenix-gameover-panel').classList.add('hidden');
    document.getElementById('phoenix-clear-panel').classList.add('hidden');
    document.getElementById('phoenix-pause-panel').classList.add('hidden');

    S.score = 0;
    S.level = 1;
    S.wave = 1;
    S.lives = 3;
    S.shieldActive = false;
    S.shieldTimer = 0;
    S.shieldCooldown = 0;

    spawnWave(1);
    S.state = 'playing';
    updateHUD();
  }

  let fireTouchId = null; // identifier van de vinger die stuurt en vuurt

  function togglePause() {
    if (S.state === 'playing') {
      S.state = 'paused';
      document.getElementById('phoenix-pause-panel').classList.remove('hidden');
    } else if (S.state === 'paused') {
      S.state = 'playing';
      document.getElementById('phoenix-pause-panel').classList.add('hidden');
    }
  }

  function updateHUD() {
    const scoreEl = document.getElementById('phoenix-score');
    const waveEl = document.getElementById('phoenix-wave');
    const livesEl = document.getElementById('phoenix-lives');
    const shieldEl = document.getElementById('phoenix-shield');
    const hiscoreEl = document.getElementById('phoenix-hiscore');

    if (scoreEl) scoreEl.textContent = S.score.toLocaleString(NeonI18n.locale());
    if (waveEl) waveEl.textContent = `L${S.level} · W${S.wave === 3 ? 'BOSS' : S.wave}`;
    if (hiscoreEl) hiscoreEl.textContent = S.hiscore.toLocaleString(NeonI18n.locale());
    if (livesEl) livesEl.textContent = '🚀'.repeat(Math.max(0, S.lives));
    if (shieldEl) {
      if (S.shieldActive) {
        shieldEl.textContent = NeonI18n.t('ph.active');
        shieldEl.style.color = '#00f0ff';
      } else if (S.shieldCooldown > 0) {
        shieldEl.textContent = `${Math.ceil(S.shieldCooldown / 60)}s`;
        shieldEl.style.color = '#ff8a00';
      } else {
        shieldEl.textContent = NeonI18n.t('ph.ready');
        shieldEl.style.color = '#3dff6b';
      }
    }
  }

  // Update
  function update() {
    if (S.shake > 0) S.shake *= 0.88;

    // Sterren scroll
    for (const st of stars) {
      st.y += st.speed;
      if (st.y > CH) { st.y = 0; st.x = Math.random() * CW; }
    }

    if (S.state !== 'playing') return;

    // Shield cooldown & timer
    if (S.shieldActive) {
      S.shieldTimer--;
      if (S.shieldTimer <= 0) {
        S.shieldActive = false;
        S.shieldCooldown = 360; // 6 seconden
      }
      updateHUD();
    } else if (S.shieldCooldown > 0) {
      S.shieldCooldown--;
      if (S.shieldCooldown % 60 === 0) updateHUD();
    }

    if (player.cool > 0) player.cool--;
    if (fireTouchId !== null) firePlayerLaser();

    // Speler positie
    player.x += player.vx;
    player.x = Math.max(25, Math.min(CW - 25, player.x));

    // Update Speler Lasers
    for (let i = lasers.length - 1; i >= 0; i--) {
      const l = lasers[i];
      l.y += l.vy;

      // Botsing met vogels
      let hit = false;
      for (let j = birds.length - 1; j >= 0; j--) {
        const b = birds[j];
        const rad = b.type === 'phoenix' ? 24 : 14;
        if (Math.hypot(l.x - b.x, l.y - b.y) < rad) {
          hit = true;
          sfx.hit();
          burst(b.x, b.y, b.type === 'phoenix' ? '#ff8a00' : '#ffe94d', 12, 3);

          if (b.type === 'phoenix') {
            // Vleugels afschieten
            if (l.x < b.x - 8 && b.wingLeft) {
              b.wingLeft = false;
              floater(b.x - 14, b.y, '+200', '#ff8a00');
              S.score += 200;
            } else if (l.x > b.x + 8 && b.wingRight) {
              b.wingRight = false;
              floater(b.x + 14, b.y, '+200', '#ff8a00');
              S.score += 200;
            } else {
              b.hp--;
              if (b.hp <= 0) {
                S.score += b.pts;
                floater(b.x, b.y, `+${b.pts}`, '#ffe94d');
                birds.splice(j, 1);
              }
            }
          } else {
            S.score += b.pts;
            floater(b.x, b.y, `+${b.pts}`, '#ffe94d');
            birds.splice(j, 1);
          }
          lasers.splice(i, 1);
          updateHUD();
          break;
        }
      }

      if (hit) continue;

      // Botsing met Mothership
      if (mothership && mothership.commanderAlive) {
        const ms = mothership;
        const topY = ms.y - ms.h / 2;
        const botY = ms.y + ms.h / 2;

        if (l.x >= ms.x - ms.w / 2 && l.x <= ms.x + ms.w / 2 && l.y >= topY && l.y <= botY) {
          lasers.splice(i, 1);

          // 1. Check Conveyor Shield laag (onderste roterende belt)
          const shieldY = botY - 14;
          if (Math.abs(l.y - shieldY) < 14) {
            const relX = l.x - (ms.x - ms.w / 2);
            const blockIndex = Math.floor(((relX + ms.conveyorOffset) % ms.w) / (ms.w / ms.shieldBlocks.length));
            const block = ms.shieldBlocks[blockIndex];
            if (block && block.active) {
              block.hp--;
              sfx.mothershipHit();
              burst(l.x, l.y, '#00f0ff', 8, 2);
              if (block.hp <= 0) {
                block.active = false;
                S.score += 150;
                floater(l.x, l.y, '+150', '#00f0ff');
              }
              updateHUD();
              continue;
            }
          }

          // 2. Check Hull Tiles (middenste pantser)
          const hullStartX = ms.x - 120, hullEndX = ms.x + 120;
          const hullStartY = ms.y - 30, hullEndY = ms.y + 35;
          if (l.x >= hullStartX && l.x <= hullEndX && l.y >= hullStartY && l.y <= hullEndY) {
            const col = Math.floor((l.x - hullStartX) / 15);
            const row = Math.floor((l.y - hullStartY) / 16);
            const tile = ms.hullTiles.find((t) => t.r === row && t.c === col);
            if (tile && tile.active) {
              tile.active = false;
              sfx.mothershipHit();
              burst(l.x, l.y, '#ff3df2', 10, 2);
              S.score += 100;
              updateHUD();
              continue;
            }
          }

          // 3. Check Alien Commander in the cockpit (centraal)
          const cmdDist = Math.hypot(l.x - ms.x, l.y - ms.y);
          if (cmdDist < 18 && ms.commanderAlive) {
            // RAAK! ALIEN COMMANDER UITGESCHAKELD!
            ms.commanderAlive = false;
            S.shake = 25;
            burst(ms.x, ms.y, '#ff4d6d', 60, 8);
            burst(ms.x, ms.y, '#ffe94d', 50, 7);
            floater(ms.x, ms.y - 20, NeonI18n.t('ph.commander'), '#ffe94d');
            S.score += ms.pts;
            updateHUD();
            setTimeout(() => levelClear(), 1200);
            continue;
          }
        }
      }

      if (l.y < 0) lasers.splice(i, 1);
    }

    // Update Vijandige Lasers
    for (let i = enemyLasers.length - 1; i >= 0; i--) {
      const el = enemyLasers[i];
      el.y += el.vy;
      el.x += (el.vx || 0);

      // Botsing met Speler
      if (Math.hypot(el.x - player.x, el.y - player.y) < (S.shieldActive ? 30 : 16)) {
        enemyLasers.splice(i, 1);
        if (S.shieldActive) {
          sfx.hit();
          burst(el.x, el.y, '#00f0ff', 10, 3);
          floater(el.x, el.y, NeonI18n.t('ph.blocked'), '#00f0ff');
        } else {
          killPlayer();
        }
        continue;
      }

      if (el.y > CH) enemyLasers.splice(i, 1);
    }

    // Update Vogels
    for (let i = birds.length - 1; i >= 0; i--) {
      const b = birds[i];
      b.wingT += 0.2;

      if (b.state === 'formation') {
        b.x = b.homeX + Math.sin(Date.now() * 0.002 + b.homeY) * 20;
        b.y = b.homeY + Math.cos(Date.now() * 0.002 + b.homeX) * 8;

        // Willekeurig duikvlucht starten
        if (Math.random() < 0.003 + S.level * 0.001) {
          b.state = 'swooping';
          b.swoopT = 0;
          b.startX = b.x;
          b.startY = b.y;
          sfx.birdChirp();
        }
      } else if (b.state === 'swooping') {
        b.swoopT += 0.018;
        // Lusvormige aanvalsduik (parabool / boog naar speler)
        b.x = b.startX + Math.sin(b.swoopT * Math.PI * 2) * 90 + (player.x - b.startX) * b.swoopT;
        b.y = b.startY + b.swoopT * (CH - b.startY + 40);

        if (b.y > CH + 20) {
          // Kom terug van boven
          b.y = -20;
          b.state = 'formation';
        }
      }

      // Vijandvuur
      b.cool--;
      if (b.cool <= 0) {
        b.cool = Math.floor(Math.random() * 180 + 100);
        enemyLasers.push({ x: b.x, y: b.y + 10, vy: 4.5 });
      }

      // Botsing met speler tijdens duik
      if (Math.hypot(b.x - player.x, b.y - player.y) < (S.shieldActive ? 32 : 18)) {
        if (S.shieldActive) {
          burst(b.x, b.y, '#00f0ff', 18, 4);
          floater(b.x, b.y, NeonI18n.t('ph.smash'), '#00f0ff');
          S.score += 200;
          birds.splice(i, 1);
          updateHUD();
        } else {
          killPlayer();
        }
      }
    }

    // Check of Wave klaar is
    if (S.wave < 3 && birds.length === 0) {
      S.wave++;
      spawnWave(S.wave);
    }

    // Update Mothership
    if (mothership && mothership.commanderAlive) {
      const ms = mothership;
      // Conveyor rotatie
      ms.conveyorOffset = (ms.conveyorOffset + 1.2) % ms.w;

      // Moederschip daalt langzaam af
      if (ms.y < CH - 220) ms.y += ms.descendSpeed;

      // Turret beams
      ms.turretCool--;
      if (ms.turretCool <= 0) {
        ms.turretCool = Math.max(40, 75 - S.level * 5);
        enemyLasers.push({ x: ms.x - 140, y: ms.y + ms.h / 2, vy: 4, vx: -0.8 });
        enemyLasers.push({ x: ms.x + 140, y: ms.y + ms.h / 2, vy: 4, vx: 0.8 });
        enemyLasers.push({ x: ms.x, y: ms.y + 40, vy: 4.8 });
      }

      // Game over als het moederschip de speler verplettert
      if (ms.y + ms.h / 2 >= player.y - 10) {
        killPlayer();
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

  // Render
  function render() {
    if (!ctx) return;
    ctx.save();
    ctx.clearRect(0, 0, CW, CH);

    if (S.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    }

    // Sterren
    for (const st of stars) {
      ctx.fillStyle = st.color;
      ctx.fillRect(st.x, st.y, st.size, st.size);
    }

    // Teken Mothership
    if (mothership) {
      drawMothership(mothership);
    }

    // Teken Vogels
    for (const b of birds) {
      drawBird(b);
    }

    // Teken Lasers
    for (const l of lasers) {
      ctx.save();
      ctx.fillStyle = '#00f0ff';
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 10;
      ctx.fillRect(l.x - 1.5, l.y, 3, 14);
      ctx.restore();
    }

    // Teken Vijandige Lasers
    for (const el of enemyLasers) {
      ctx.save();
      ctx.fillStyle = '#ff2050';
      ctx.shadowColor = '#ff2050';
      ctx.shadowBlur = 12;
      ctx.fillRect(el.x - 2, el.y, 4, 12);
      ctx.restore();
    }

    // Teken Speler
    drawPlayer();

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
      ctx.shadowColor = f.color; ctx.shadowBlur = 8;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;

    ctx.restore();
  }

  function drawPlayer() {
    ctx.save();
    const px = player.x, py = player.y;

    // Forcefield Barrier
    if (S.shieldActive) {
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 20;
      ctx.fillStyle = 'rgba(0, 240, 255, 0.2)';
      ctx.beginPath();
      ctx.arc(px, py, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Roterende vonken op schild
      const a = Date.now() * 0.01;
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 4; i++) {
        const sa = a + (i * Math.PI) / 2;
        ctx.fillRect(px + Math.cos(sa) * 32 - 2, py + Math.sin(sa) * 32 - 2, 4, 4);
      }
    }

    // Schip Romp
    ctx.fillStyle = '#00f0ff';
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(px, py - 18);
    ctx.lineTo(px + 18, py + 12);
    ctx.lineTo(px + 6, py + 8);
    ctx.lineTo(px - 6, py + 8);
    ctx.lineTo(px - 18, py + 12);
    ctx.closePath();
    ctx.fill();

    // Vleugeltips & Cockpit
    ctx.fillStyle = '#ff3df2';
    ctx.shadowColor = '#ff3df2';
    ctx.fillRect(px - 18, py + 6, 4, 8);
    ctx.fillRect(px + 14, py + 6, 4, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 2, py - 4, 4, 6);

    ctx.restore();
  }

  function drawBird(b) {
    ctx.save();
    const flap = Math.sin(b.wingT) * 12;

    if (b.type === 'phoenix') {
      // GIANT PHOENIX FIREBIRD
      ctx.fillStyle = '#ff8a00';
      ctx.shadowColor = '#ff8a00';
      ctx.shadowBlur = 14;

      // Lichaam
      ctx.beginPath();
      ctx.arc(b.x, b.y, 10, 0, Math.PI * 2);
      ctx.fill();

      // Oog
      ctx.fillStyle = '#ffe94d';
      ctx.fillRect(b.x - 2, b.y - 2, 4, 4);

      // Linkervleugel
      if (b.wingLeft) {
        ctx.fillStyle = '#ff3df2';
        ctx.beginPath();
        ctx.moveTo(b.x - 8, b.y);
        ctx.lineTo(b.x - 26, b.y - 6 + flap);
        ctx.lineTo(b.x - 22, b.y + 10 + flap);
        ctx.closePath();
        ctx.fill();
      }
      // Rechtervleugel
      if (b.wingRight) {
        ctx.fillStyle = '#ff3df2';
        ctx.beginPath();
        ctx.moveTo(b.x + 8, b.y);
        ctx.lineTo(b.x + 26, b.y - 6 + flap);
        ctx.lineTo(b.x + 22, b.y + 10 + flap);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // SCOUT BIRD
      ctx.fillStyle = '#ffe94d';
      ctx.shadowColor = '#ffe94d';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y + 8);
      ctx.lineTo(b.x - 14, b.y - 4 + flap);
      ctx.lineTo(b.x, b.y - 8);
      ctx.lineTo(b.x + 14, b.y - 4 + flap);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMothership(ms) {
    ctx.save();
    const left = ms.x - ms.w / 2;
    const top = ms.y - ms.h / 2;

    // Moederschip hoofdromp (Alien metal frame)
    ctx.fillStyle = '#100c30';
    ctx.strokeStyle = '#b94dff';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#b94dff';
    ctx.shadowBlur = 15;
    ctx.beginPath();
    ctx.roundRect(left, top, ms.w, ms.h, 16);
    ctx.fill();
    ctx.stroke();

    // Turrets op de zijkanten
    ctx.fillStyle = '#ff2050';
    ctx.fillRect(left + 20, top + ms.h - 10, 16, 14);
    ctx.fillRect(left + ms.w - 36, top + ms.h - 10, 16, 14);

    // Pantsertegels (destructible hull)
    const hullStartX = ms.x - 120;
    const hullStartY = ms.y - 30;
    for (const t of ms.hullTiles) {
      if (t.active) {
        ctx.fillStyle = (t.r % 2 === 0) ? '#ff3df2' : '#3dff6b';
        ctx.fillRect(hullStartX + t.c * 15 + 1, hullStartY + t.r * 16 + 1, 13, 14);
      }
    }

    // Rotating Conveyor Shield Layer (onderste roterende belt)
    const blockW = ms.w / ms.shieldBlocks.length;
    const shieldY = top + ms.h - 18;
    for (let i = 0; i < ms.shieldBlocks.length; i++) {
      const b = ms.shieldBlocks[i];
      if (b.active) {
        const bx = left + ((i * blockW + ms.conveyorOffset) % ms.w);
        ctx.fillStyle = b.hp === 2 ? '#00f0ff' : '#ffe94d';
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = 8;
        ctx.fillRect(bx, shieldY, blockW - 2, 12);
      }
    }

    // Alien Commander in Cockpit Dome (centraal)
    if (ms.commanderAlive) {
      ctx.fillStyle = 'rgba(0, 240, 255, 0.3)';
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ms.x, ms.y, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // De alien piloot zelf
      ctx.fillStyle = '#ff2050';
      ctx.shadowColor = '#ff2050';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(ms.x, ms.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ms.x - 4, ms.y - 3, 3, 3);
      ctx.fillRect(ms.x + 2, ms.y - 3, 3, 3);
    } else {
      // Vernietigd cockpit gat
      ctx.fillStyle = '#ff8a00';
      ctx.beginPath();
      ctx.arc(ms.x, ms.y, 26, 0, Math.PI * 2);
      ctx.fill();
    }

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
    canvas = document.getElementById('phoenix-canvas');
    if (!canvas) return;
    NeonI18n.onChange(updateHUD);
    ctx = canvas.getContext('2d');
    canvas.width = CW;
    canvas.height = CH;

    // Besturing
    window.addEventListener('keydown', (e) => {
      if (document.getElementById('neon-phoenix-container').classList.contains('hidden')) return;

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') player.vx = -player.speed;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') player.vx = player.speed;
      if (e.code === 'Space') {
        e.preventDefault();
        firePlayerLaser();
      }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyS' || e.code === 'KeyX') {
        e.preventDefault();
        activateShield();
      }
      if (e.code === 'KeyP') togglePause();
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        if (player.vx < 0) player.vx = 0;
      }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        if (player.vx > 0) player.vx = 0;
      }
    });

    // Muis & Touch
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = CW / rect.width;
      player.x = (e.clientX - rect.left) * scaleX;
    });

    canvas.addEventListener('click', () => {
      firePlayerLaser();
    });

    // Touch: eerste vinger op het canvas stuurt en vuurt continu (tot touchend/touchcancel)
    const touchX = (t) => { const r = canvas.getBoundingClientRect(); return (t.clientX - r.left) * (CW / r.width); };
    const findTouch = (list) => Array.from(list).find((t) => t.identifier === fireTouchId);
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (fireTouchId !== null) return;
      const t = e.changedTouches[0];
      fireTouchId = t.identifier;
      player.x = touchX(t);
      firePlayerLaser();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const t = findTouch(e.touches);
      if (t) player.x = touchX(t);
    }, { passive: false });
    const endTouch = (e) => {
      e.preventDefault();
      if (findTouch(e.changedTouches)) fireTouchId = null;
    };
    canvas.addEventListener('touchend', endTouch, { passive: false });
    canvas.addEventListener('touchcancel', endTouch, { passive: false });

    // Knoppen
    document.getElementById('btn-phoenix-start')?.addEventListener('click', newGame);
    document.getElementById('btn-phoenix-restart')?.addEventListener('click', newGame);
    document.getElementById('btn-phoenix-next')?.addEventListener('click', nextLevel);
    document.getElementById('btn-phoenix-resume')?.addEventListener('click', togglePause);
    document.getElementById('btn-phoenix-shield-touch')?.addEventListener('pointerdown', (e) => { e.preventDefault(); activateShield(); });
    document.getElementById('btn-phoenix-pause')?.addEventListener('click', togglePause);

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
