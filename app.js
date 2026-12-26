(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const MODES = ['reading', 'color'];
  const SWATCHES = [
    { name: 'Candle', hex: '#ffb35c' },
    { name: 'Coral', hex: '#ff6b4a' },
    { name: 'Rose', hex: '#ff4f7a' },
    { name: 'Magenta', hex: '#ff4fd8' },
    { name: 'Violet', hex: '#9b6bff' },
    { name: 'Blue', hex: '#4c7dff' },
    { name: 'Cyan', hex: '#35d6ff' },
    { name: 'Mint', hex: '#46f0b0' },
    { name: 'Daylight', hex: '#fff4e0' },
  ];
  const DEFAULTS = { mode: 'reading', brightness: 85, color: '#ff6b4a', hue: 12, warmth: 55 };
  const STORAGE_KEY = 'glow-settings-v1';
  const IDLE_MS = 6000;
  const FADE_MS = 20000;

  // ---------- state ----------
  const state = loadSettings();
  let powerOff = false;
  let lastRestoreAt = 0;

  function loadSettings() {
    const s = { ...DEFAULTS };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          if (MODES.includes(saved.mode)) s.mode = saved.mode;
          if (Number.isFinite(saved.brightness)) s.brightness = clamp(saved.brightness, 0, 100);
          if (/^#[0-9a-f]{6}$/i.test(saved.color)) s.color = saved.color.toLowerCase();
          if (Number.isFinite(saved.warmth)) s.warmth = clamp(saved.warmth, 0, 100);
        }
      }
    } catch (e) { /* storage unavailable: fall back to defaults */ }
    if (s.brightness < 5) s.brightness = DEFAULTS.brightness;
    s.hue = Math.round(rgbToHue(s.color));
    return s;
  }

  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    }, 120);
  }

  // ---------- color math ----------
  function kelvin() {
    return 2700 + (state.warmth / 100) * 4300;
  }

  function kelvinToRgb(k) {
    const t = k / 100;
    let r, g, b;
    if (t <= 66) {
      r = 255;
      g = 99.4708025861 * Math.log(t) - 161.1195681661;
      b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    } else {
      r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
      g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
      b = 255;
    }
    return [clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255];
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function rgbToHue(hex) {
    const [r, g, b] = hexToRgb(hex);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d === 0) return 0;
    let h;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    return (h + 360) % 360;
  }

  function hsvToHex(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const to = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
    return '#' + to(r) + to(g) + to(b);
  }

  function currentLightRgb() {
    return state.mode === 'reading' ? kelvinToRgb(kelvin()) : hexToRgb(state.color);
  }

  // ---------- elements ----------
  const lightEl = $('#light');
  const sheet = $('#sheet');
  const wakeBtn = $('#wakeBtn');
  const fsBtn = $('#fsBtn');
  const timerBtn = $('#timerBtn');
  const timerBtnVal = $('#timerBtnVal');
  const timerMenu = $('#timerMenu');
  const timerChip = $('#timerChip');
  const timerLabel = $('#timerLabel');
  const hintToast = $('#hintToast');
  const toastEl = $('#toast');
  const brightnessInput = $('#brightness');
  const brightVal = $('#brightVal');
  const warmthInput = $('#warmth');
  const warmthVal = $('#warmthVal');
  const hueInput = $('#hue');
  const hueVal = $('#hueVal');
  const swatchWrap = $('#swatches');
  const modeButtons = $$('.mode');
  const panels = $$('.panel');
  const timerOptions = $$('#timerMenu button');

  // ---------- light rendering ----------
  let lastLightCss = '';
  let lastAccentCss = '';
  let lastAccentAt = 0;

  function sleepFade() {
    if (!timer.endsAt) return 1;
    const rem = timer.endsAt - Date.now();
    if (rem <= 0) return 0;
    if (rem >= FADE_MS) return 1;
    const x = rem / FADE_MS;
    return x * x * (3 - 2 * x);
  }

  function renderLight(now) {
    const base = currentLightRgb();
    const k = clamp(state.brightness / 100, 0, 1) * sleepFade() * (powerOff ? 0 : 1);
    const css = `rgb(${Math.round(base[0] * k * 255)} ${Math.round(base[1] * k * 255)} ${Math.round(base[2] * k * 255)})`;
    if (css !== lastLightCss) {
      lastLightCss = css;
      lightEl.style.backgroundColor = css;
    }
    if (now - lastAccentAt > 150) {
      lastAccentAt = now;
      const accent = `rgb(${Math.round(base[0] * 255)} ${Math.round(base[1] * 255)} ${Math.round(base[2] * 255)})`;
      if (accent !== lastAccentCss) {
        lastAccentCss = accent;
        document.documentElement.style.setProperty('--accent', accent);
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    renderLight(now);
  }

  // ---------- range helpers ----------
  function fillRange(input) {
    const min = Number(input.min), max = Number(input.max), v = Number(input.value);
    const p = max === min ? 0 : ((v - min) / (max - min)) * 100;
    input.style.setProperty('--p', p.toFixed(2) + '%');
  }

  // ---------- UI sync ----------
  function syncBrightnessUI() {
    brightnessInput.value = state.brightness;
    fillRange(brightnessInput);
    brightVal.textContent = Math.round(state.brightness) + '%';
  }

  function syncColorUI() {
    hueInput.value = state.hue;
    fillRange(hueInput);
    hueVal.textContent = state.hue + '\u00b0';
    const color = state.color.toLowerCase();
    $$('.swatch', swatchWrap).forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.hex === color ? 'true' : 'false');
    });
  }

  function syncWarmthUI() {
    warmthInput.value = state.warmth;
    fillRange(warmthInput);
    warmthVal.textContent = Math.round(kelvin() / 50) * 50 + 'K';
  }

  function buildSwatches() {
    SWATCHES.forEach((sw) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.dataset.hex = sw.hex;
      b.title = sw.name;
      b.setAttribute('aria-label', sw.name);
      b.setAttribute('aria-pressed', 'false');
      b.style.setProperty('--sw', sw.hex);
      b.addEventListener('click', () => {
        state.color = sw.hex;
        state.hue = Math.round(rgbToHue(sw.hex));
        syncColorUI();
        save();
        resetIdle();
      });
      swatchWrap.appendChild(b);
    });
  }

  function applyStateToUI() {
    syncBrightnessUI();
    syncWarmthUI();
    syncColorUI();
  }

  function setMode(mode, initial = false) {
    if (!MODES.includes(mode)) return;
    state.mode = mode;
    document.body.dataset.mode = mode;
    modeButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.mode === mode ? 'true' : 'false');
    });
    panels.forEach((p) => {
      p.hidden = p.dataset.panel !== mode;
    });
    if (!initial) {
      save();
      resetIdle();
    }
  }

  function stepBrightness(delta) {
    state.brightness = clamp(state.brightness + delta, 0, 100);
    syncBrightnessUI();
    save();
    resetIdle();
  }

  // ---------- sleep timer ----------
  const timer = { endsAt: 0, minutes: 0 };

  function fmtRemaining(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function updateTimerUI(rem) {
    const active = timer.endsAt > 0;
    timerChip.hidden = !active;
    if (active) {
      timerLabel.textContent = fmtRemaining(rem != null ? rem : timer.endsAt - Date.now());
    }
    timerBtnVal.textContent = active ? timer.minutes + ' min' : 'Off';
    timerBtn.classList.toggle('active', active);
    timerOptions.forEach((b) => {
      const min = Number(b.dataset.min);
      const checked = active ? min === timer.minutes : min === 0;
      b.setAttribute('aria-checked', checked ? 'true' : 'false');
    });
  }

  function setTimer(minutes) {
    if (!minutes) {
      timer.endsAt = 0;
      timer.minutes = 0;
      updateTimerUI();
      showToast('Sleep timer off');
      return;
    }
    timer.minutes = minutes;
    timer.endsAt = Date.now() + minutes * 60000;
    updateTimerUI();
    showToast('Sleep timer set for ' + minutes + (minutes === 1 ? ' minute' : ' minutes'));
  }

  function tickTimer() {
    if (!timer.endsAt) return;
    const rem = timer.endsAt - Date.now();
    if (rem <= 0) {
      endTimer();
      return;
    }
    updateTimerUI(rem);
  }

  function endTimer() {
    timer.endsAt = 0;
    timer.minutes = 0;
    powerOff = true;
    updateTimerUI();
    closeTimerMenu();
    showToast('Sleep timer ended');
  }

  function restoreFromSleep() {
    if (!powerOff) return;
    powerOff = false;
    lastRestoreAt = performance.now();
    updateTimerUI();
    showUI();
    showToast('Light back on');
  }

  function openTimerMenu() {
    timerMenu.hidden = false;
    timerBtn.setAttribute('aria-expanded', 'true');
    resetIdle();
  }

  function closeTimerMenu() {
    timerMenu.hidden = true;
    timerBtn.setAttribute('aria-expanded', 'false');
  }

  function toggleTimerMenu() {
    if (timerMenu.hidden) openTimerMenu();
    else closeTimerMenu();
  }

  // ---------- chrome visibility ----------
  let idleHandle = null;
  let hintVisible = true;
  let hintDismissedAt = 0;
  let hintTimer = null;

  function resetIdle() {
    clearTimeout(idleHandle);
    if (document.body.classList.contains('ui-hidden')) return;
    idleHandle = setTimeout(() => {
      if (!timerMenu.hidden) {
        closeTimerMenu();
      }
      hideUI();
    }, IDLE_MS);
  }

  function showUI() {
    document.body.classList.remove('ui-hidden');
    resetIdle();
  }

  function hideUI() {
    document.body.classList.add('ui-hidden');
    closeTimerMenu();
    clearTimeout(idleHandle);
  }

  function toggleUI() {
    if (document.body.classList.contains('ui-hidden')) showUI();
    else hideUI();
  }

  function dismissHint() {
    if (!hintVisible) return;
    hintVisible = false;
    hintDismissedAt = performance.now();
    hintToast.classList.remove('show');
  }

  // ---------- toast ----------
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  // ---------- wake lock ----------
  const wakeSupported = 'wakeLock' in navigator;
  let wakeLock = null;
  let wakeWanted = true;

  function updateWakeUI() {
    wakeBtn.setAttribute('aria-pressed', wakeLock ? 'true' : 'false');
    wakeBtn.title = wakeLock ? 'Screen stays on' : 'Keep screen on';
  }

  async function acquireWake() {
    if (!wakeSupported || !wakeWanted || wakeLock) {
      updateWakeUI();
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
        updateWakeUI();
      });
    } catch (e) {
      wakeLock = null;
    }
    updateWakeUI();
  }

  function releaseWake() {
    if (wakeLock) {
      try { wakeLock.release(); } catch (e) { /* ignore */ }
      wakeLock = null;
    }
    updateWakeUI();
  }

  // ---------- fullscreen ----------
  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      } else {
        await document.exitFullscreen();
      }
    } catch (e) {
      showToast('Fullscreen isn\u2019t available here');
    }
  }

  function syncFullscreenUI() {
    fsBtn.setAttribute('aria-pressed', document.fullscreenElement ? 'true' : 'false');
    fsBtn.title = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
  }

  // ---------- events ----------
  function bindEvents() {
    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        setMode(btn.dataset.mode);
      });
    });

    brightnessInput.addEventListener('input', () => {
      state.brightness = Number(brightnessInput.value);
      fillRange(brightnessInput);
      brightVal.textContent = Math.round(state.brightness) + '%';
      save();
      resetIdle();
    });

    warmthInput.addEventListener('input', () => {
      state.warmth = Number(warmthInput.value);
      syncWarmthUI();
      save();
      resetIdle();
    });

    hueInput.addEventListener('input', () => {
      state.hue = Number(hueInput.value);
      state.color = hsvToHex(state.hue, 0.85, 1);
      syncColorUI();
      save();
      resetIdle();
    });

    timerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleTimerMenu();
    });

    timerChip.addEventListener('click', () => {
      showUI();
      openTimerMenu();
    });

    timerOptions.forEach((b) => {
      b.addEventListener('click', () => {
        setTimer(Number(b.dataset.min));
        closeTimerMenu();
        resetIdle();
      });
    });

    wakeBtn.addEventListener('click', async () => {
      if (!wakeSupported) return;
      if (wakeLock) {
        wakeWanted = false;
        releaseWake();
        showToast('Screen can sleep again');
      } else {
        wakeWanted = true;
        await acquireWake();
        showToast(wakeLock ? 'Screen will stay on' : 'Couldn\u2019t keep the screen on');
      }
      resetIdle();
    });

    fsBtn.addEventListener('click', () => {
      toggleFullscreen();
      resetIdle();
    });

    document.addEventListener('fullscreenchange', syncFullscreenUI);

    // First contact: wake the hardware, restore a timed-out light, reveal controls.
    document.addEventListener('pointerdown', (e) => {
      if (powerOff) restoreFromSleep();
      if (wakeWanted) acquireWake();
      dismissHint();
      resetIdle();
    }, true);

    document.addEventListener('keydown', (e) => {
      if (powerOff) restoreFromSleep();
      if (wakeWanted) acquireWake();
      dismissHint();
      resetIdle();
      handleKey(e);
    }, true);

    let lastMoveReset = 0;
    document.addEventListener('pointermove', () => {
      const now = performance.now();
      if (now - lastMoveReset < 400) return;
      lastMoveReset = now;
      if (document.body.classList.contains('ui-hidden')) {
        if (!hintVisible) showUI();
      } else {
        resetIdle();
      }
    }, { passive: true });

    document.addEventListener('click', (e) => {
      if (powerOff) {
        restoreFromSleep();
        return;
      }
      if (e.target.closest('#sheet, .topbar, .timer-menu, .toast')) {
        if (timerMenu.hidden === false && !e.target.closest('.timer-wrap')) closeTimerMenu();
        return;
      }
      if (performance.now() - lastRestoreAt < 400) return;
      if (hintVisible || performance.now() - hintDismissedAt < 350) {
        dismissHint();
        showUI();
        return;
      }
      toggleUI();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (wakeLock) {
          try { wakeLock.release(); } catch (e) { /* ignore */ }
          wakeLock = null;
          updateWakeUI();
        }
      } else {
        tickTimer();
        if (wakeWanted) acquireWake();
      }
    });

    window.addEventListener('beforeunload', () => {
      if (wakeLock) {
        try { wakeLock.release(); } catch (e) { /* ignore */ }
      }
    });
  }

  function handleKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const key = e.key.toLowerCase();
    if (key === '1') setMode('reading');
    else if (key === '2') setMode('color');
    else if (e.key === 'ArrowUp') { e.preventDefault(); stepBrightness(5); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); stepBrightness(-5); }
    else if (key === 'f') toggleFullscreen();
    else if (key === 'h') toggleUI();
    else if (key === 't') toggleTimerMenu();
    else if (key === 'escape') closeTimerMenu();
    else if (e.key === ' ') {
      if (tag === 'BUTTON') return;
      e.preventDefault();
      toggleUI();
    }
  }

  // ---------- service worker ----------
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (!(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
    });
  }

  // ---------- start ----------
  function init() {
    buildSwatches();
    applyStateToUI();
    setMode(state.mode, true);
    updateTimerUI();

    if (!wakeSupported) {
      wakeBtn.disabled = true;
      wakeBtn.title = 'Screen wake isn\u2019t supported in this browser';
      wakeBtn.setAttribute('aria-label', 'Screen wake is not supported');
    } else {
      updateWakeUI();
    }
    syncFullscreenUI();

    bindEvents();
    registerSW();

    requestAnimationFrame(frame);
    setInterval(tickTimer, 250);
    hintTimer = setTimeout(dismissHint, 5000);
    resetIdle();
  }

  init();
})();
