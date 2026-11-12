'use strict';
/*
 * NEON RETRO ARCADE — Master Hub & Cabinet Controller
 * Beheert de virtuele arcadehal, cabinet-selectie, CRT-effecten en audio.
 */

window.NeonArcade = (() => {
  let audioCtx = null;
  const S = {
    activeGame: null,
    crt: localStorage.getItem('neonarcade.crt') !== '0', // standaard aan voor echte arcade vibe
    muted: localStorage.getItem('neonarcade.muted') === '1',
    credits: 99,
  };

  function getAudioContext() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  // Retro Arcade Sound Synthesizer
  const sfx = {
    coin() {
      if (S.muted) return;
      const ac = getAudioContext();
      if (!ac) return;
      const now = ac.currentTime;

      // Hoge metallische coin chimes (twee opeenvolgende tonen)
      const osc1 = ac.createOscillator();
      const osc2 = ac.createOscillator();
      const gain = ac.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(987.77, now); // B5
      osc1.frequency.setValueAtTime(1318.51, now + 0.08); // E6
      osc2.frequency.setValueAtTime(1318.51, now);
      osc2.frequency.setValueAtTime(1975.53, now + 0.08); // B6

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ac.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.45);
      osc2.stop(now + 0.45);
    },

    select() {
      if (S.muted) return;
      const ac = getAudioContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    },

    start() {
      if (S.muted) return;
      const ac = getAudioContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      [440, 554, 659, 880].forEach((freq, idx) => {
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      });
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.35);
    },

    back() {
      if (S.muted) return;
      const ac = getAudioContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.12);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  };

  // CRT Scanlines Toggle (werkt over de hele pagina)
  function toggleCRT(force) {
    S.crt = force !== undefined ? force : !S.crt;
    localStorage.setItem('neonarcade.crt', S.crt ? '1' : '0');
    localStorage.setItem('neonpanic.crt', S.crt ? '1' : '0');
    const overlays = document.querySelectorAll('.crt-lines, #crt-overlay');
    overlays.forEach((el) => el.classList.toggle('hidden', !S.crt));
    const chkList = document.querySelectorAll('#chk-crt, #arcade-chk-crt');
    chkList.forEach((chk) => { chk.checked = S.crt; });
    const btnList = document.querySelectorAll('#btn-toggle-crt, #arcade-btn-crt');
    btnList.forEach((btn) => { btn.classList.toggle('active', S.crt); });
  }

  // Audio Toggle
  function toggleMute() {
    S.muted = !S.muted;
    localStorage.setItem('neonarcade.muted', S.muted ? '1' : '0');
    localStorage.setItem('neonpanic.muted', S.muted ? '1' : '0');
    const btnList = document.querySelectorAll('#btn-toggle-audio, #arcade-btn-audio');
    btnList.forEach((btn) => {
      btn.textContent = S.muted ? NeonI18n.t('audio.muted') : NeonI18n.t('audio.on');
      btn.classList.toggle('muted', S.muted);
    });
  }

  function updateAudioLabel() {
    const btnList = document.querySelectorAll('#btn-toggle-audio, #arcade-btn-audio');
    btnList.forEach((btn) => {
      btn.textContent = S.muted ? NeonI18n.t('audio.muted') : NeonI18n.t('audio.on');
    });
  }

  // Lobby & Game Switching
  function openLobby() {
    sfx.back();
    // Pauzeer actieve games
    if (window.NeonPanic && typeof window.NeonPanic.pause === 'function') {
      window.NeonPanic.pause();
    }
    if (window.NeonBreakout && typeof window.NeonBreakout.pause === 'function') {
      window.NeonBreakout.pause();
    }
    if (window.NeonPhoenix && typeof window.NeonPhoenix.pause === 'function') {
      window.NeonPhoenix.pause();
    }
    if (window.NeonMissile && typeof window.NeonMissile.pause === 'function') {
      window.NeonMissile.pause();
    }

    const lobby = document.getElementById('arcade-lobby');
    const panicContainer = document.getElementById('neon-panic-container');
    const breakoutContainer = document.getElementById('neon-breakout-container');
    const phoenixContainer = document.getElementById('neon-phoenix-container');
    const missileContainer = document.getElementById('neon-missile-container');

    if (lobby) lobby.classList.remove('hidden');
    if (panicContainer) panicContainer.classList.add('hidden');
    if (breakoutContainer) breakoutContainer.classList.add('hidden');
    if (phoenixContainer) phoenixContainer.classList.add('hidden');
    if (missileContainer) missileContainer.classList.add('hidden');

    S.activeGame = null;
    updateLobbyStats();
  }

  function launchGame(gameId) {
    sfx.coin();
    setTimeout(() => sfx.start(), 80);

    const lobby = document.getElementById('arcade-lobby');
    const panicContainer = document.getElementById('neon-panic-container');
    const breakoutContainer = document.getElementById('neon-breakout-container');
    const phoenixContainer = document.getElementById('neon-phoenix-container');
    const missileContainer = document.getElementById('neon-missile-container');

    if (lobby) lobby.classList.add('hidden');

    if (gameId === 'panic') {
      S.activeGame = 'panic';
      if (panicContainer) panicContainer.classList.remove('hidden');
      if (breakoutContainer) breakoutContainer.classList.add('hidden');
      if (phoenixContainer) phoenixContainer.classList.add('hidden');
      if (missileContainer) missileContainer.classList.add('hidden');
      if (window.NeonPanic && typeof window.NeonPanic.focus === 'function') {
        window.NeonPanic.focus();
      }
    } else if (gameId === 'breakout') {
      S.activeGame = 'breakout';
      if (breakoutContainer) breakoutContainer.classList.remove('hidden');
      if (panicContainer) panicContainer.classList.add('hidden');
      if (phoenixContainer) phoenixContainer.classList.add('hidden');
      if (missileContainer) missileContainer.classList.add('hidden');
      if (window.NeonBreakout && typeof window.NeonBreakout.start === 'function') {
        window.NeonBreakout.start();
      }
    } else if (gameId === 'phoenix') {
      S.activeGame = 'phoenix';
      if (phoenixContainer) phoenixContainer.classList.remove('hidden');
      if (panicContainer) panicContainer.classList.add('hidden');
      if (breakoutContainer) breakoutContainer.classList.add('hidden');
      if (missileContainer) missileContainer.classList.add('hidden');
      if (window.NeonPhoenix && typeof window.NeonPhoenix.start === 'function') {
        window.NeonPhoenix.start();
      }
    } else if (gameId === 'missile') {
      S.activeGame = 'missile';
      if (missileContainer) missileContainer.classList.remove('hidden');
      if (panicContainer) panicContainer.classList.add('hidden');
      if (breakoutContainer) breakoutContainer.classList.add('hidden');
      if (phoenixContainer) phoenixContainer.classList.add('hidden');
      if (window.NeonMissile && typeof window.NeonMissile.start === 'function') {
        window.NeonMissile.start();
      }
    }
  }

  function updateLobbyStats() {
    const panicHi = localStorage.getItem('neonpanic.hi') || '0';
    const breakoutHi = localStorage.getItem('neonbreakout.hi') || '0';
    const phoenixHi = localStorage.getItem('neonphoenix.hi') || '0';
    const missileHi = localStorage.getItem('neonmissile.hi') || '0';
    const panicGal = (() => {
      try { return JSON.parse(localStorage.getItem('neonpanic.gallery') || '[]').length; } catch(e) { return 0; }
    })();

    const elPanicHi = document.getElementById('arcade-hi-panic');
    const elPanicGal = document.getElementById('arcade-gal-panic');
    const elBreakoutHi = document.getElementById('arcade-hi-breakout');
    const elPhoenixHi = document.getElementById('arcade-hi-phoenix');
    const elMissileHi = document.getElementById('arcade-hi-missile');

    if (elPanicHi) elPanicHi.textContent = (+panicHi).toLocaleString(NeonI18n.locale());
    if (elPanicGal) elPanicGal.textContent = panicGal;
    if (elBreakoutHi) elBreakoutHi.textContent = (+breakoutHi).toLocaleString(NeonI18n.locale());
    if (elPhoenixHi) elPhoenixHi.textContent = (+phoenixHi).toLocaleString(NeonI18n.locale());
    if (elMissileHi) elMissileHi.textContent = (+missileHi).toLocaleString(NeonI18n.locale());
  }

  // Initialisatie bij laden
  function init() {
    // Knoppen in Arcade Lobby
    const btnPlayPanic = document.getElementById('btn-play-panic');
    const btnPlayBreakout = document.getElementById('btn-play-breakout');
    const btnPlayPhoenix = document.getElementById('btn-play-phoenix');
    const btnPlayMissile = document.getElementById('btn-play-missile');
    const btnArcadeCrt = document.getElementById('arcade-btn-crt');
    const btnArcadeAudio = document.getElementById('arcade-btn-audio');
    const btnCoin = document.getElementById('arcade-btn-coin');

    if (btnPlayPanic) btnPlayPanic.addEventListener('click', () => launchGame('panic'));
    if (btnPlayBreakout) btnPlayBreakout.addEventListener('click', () => launchGame('breakout'));
    if (btnPlayPhoenix) btnPlayPhoenix.addEventListener('click', () => launchGame('phoenix'));
    if (btnPlayMissile) btnPlayMissile.addEventListener('click', () => launchGame('missile'));
    if (btnArcadeCrt) btnArcadeCrt.addEventListener('click', () => toggleCRT());
    if (btnArcadeAudio) btnArcadeAudio.addEventListener('click', toggleMute);
    if (btnCoin) btnCoin.addEventListener('click', () => {
      sfx.coin();
      S.credits++;
      const crEl = document.getElementById('arcade-credits-val');
      if (crEl) crEl.textContent = S.credits;
    });

    // Knoppen om terug te keren naar de arcade
    document.querySelectorAll('.btn-to-arcade').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        openLobby();
      });
    });

    // Toetsenbord shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.code === 'KeyC') toggleCRT();
      if (e.code === 'KeyM') toggleMute();
      if (e.code === 'Escape' && S.activeGame) {
        // Indien in een spel, escape kan ook teruggaan naar lobby of pauzeren
      }
    });

    toggleCRT(S.crt);
    updateLobbyStats();
    updateAudioLabel();
    NeonI18n.onChange(() => { updateLobbyStats(); updateAudioLabel(); });
  }

  // Wacht tot DOM klaar is
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    sfx,
    openLobby,
    launchGame,
    toggleCRT,
    toggleMute,
    updateLobbyStats
  };
})();
