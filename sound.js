/* Explainable Hire 3D — UI sound design.
   Everything is synthesized with the Web Audio API (no audio files):
   soft ticks on hover, plucks on click, a warm bell when a new section comes into view,
   a whoosh for in-page jumps, key ticks while typing, and cues synced to the prototype animation.
   Browsers only allow audio after a gesture, so the engine wakes on the first click/key.
   The nav toggle mutes everything; the choice is remembered. */
(() => {
  const KEY = 'eh-sound';
  const btn = document.getElementById('soundToggle');
  let on = localStorage.getItem(KEY) !== 'off';
  let ctx = null, out = null, wet = null;

  // A-minor pentatonic around A4 — warm, never dissonant
  const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880];

  function wake() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
    out = ctx.createGain(); out.gain.value = on ? .9 : 0;
    // small generated room reverb
    const len = ctx.sampleRate * 1.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    wet = ctx.createGain(); wet.gain.value = .22;
    wet.connect(conv); conv.connect(out);
    out.connect(comp); comp.connect(ctx.destination);
  }
  const ready = () => on && ctx && ctx.state === 'running';

  // one enveloped oscillator voice
  function tone(freq, { type = 'sine', at = 0, attack = .004, decay = .25, gain = .1, glide = 0, rev = .5, pan = 0 } = {}) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + decay);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + attack + decay);
    o.connect(g);
    const node = p ? (p.pan.value = pan, g.connect(p), p) : g;
    node.connect(out);
    if (rev) { const s = ctx.createGain(); s.gain.value = rev; node.connect(s); s.connect(wet); }
    o.start(t); o.stop(t + attack + decay + .05);
  }
  function noise({ at = 0, dur = .35, from = 400, to = 2400, gain = .05, q = 1.2 } = {}) {
    const t = ctx.currentTime + at, n = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * .4); g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(f); f.connect(g); g.connect(out); const s = ctx.createGain(); s.gain.value = .4; g.connect(s); s.connect(wet);
    src.start(t); src.stop(t + dur + .02);
  }
  const panOf = el => { const r = el.getBoundingClientRect(); return Math.max(-.6, Math.min(.6, ((r.left + r.width / 2) / innerWidth - .5) * 1.2)); };

  const S = {
    hover: (el) => tone(1760 + Math.random() * 120, { type: 'sine', decay: .07, gain: .025, rev: .15, pan: panOf(el) }),
    click: (el) => { const pan = panOf(el); tone(587.33, { type: 'triangle', decay: .18, gain: .09, glide: .985, pan }); tone(1174.7, { decay: .12, gain: .03, at: .005, pan }); },
    whoosh: () => noise({ dur: .42, from: 300, to: 3200, gain: .06 }),
    section: (i) => { const r = SCALE[(i * 2) % 6]; [1, 1.5, 2].forEach((m, k) => tone(r * m, { at: k * .07, decay: 1.1, gain: .045 - k * .01, rev: .9, attack: .01 })); },
    key: () => tone(2400 + Math.random() * 400, { type: 'square', decay: .02, gain: .012, rev: 0 }),
    toggleOn: () => [0, 2, 4, 7].forEach((n, i) => tone(SCALE[n], { at: i * .06, decay: .4, gain: .06 })),
    // prototype cues
    tap: () => tone(880, { type: 'triangle', decay: .09, gain: .07, glide: .9 }),
    shutter: (at = 0) => { noise({ at, dur: .08, from: 3000, to: 1200, gain: .07, q: .8 }); tone(1318.5, { at: at + .02, decay: .06, gain: .03 }); },
    infer: () => { for (let i = 0; i < 6; i++) tone(SCALE[4 + (i % 3)] * 2, { at: i * .28, decay: .12, gain: .018, rev: .6 }); },
    alert: () => [0, .32].forEach(at => { tone(659.25, { at, decay: .22, gain: .07, type: 'triangle' }); tone(880, { at: at + .11, decay: .3, gain: .06, type: 'triangle' }); }),
  };
  const play = (name, ...a) => { if (ready()) try { S[name](...a); } catch (e) { /* never break the page for sound */ } };

  // ---------- toggle ----------
  const sync = () => {
    if (!btn) return;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on);
    btn.setAttribute('aria-label', on ? 'Mute sound' : 'Turn sound on');
    btn.querySelector('.snd-t').textContent = on ? 'Sound on' : 'Sound off';
  };
  sync();
  btn?.addEventListener('click', () => {
    on = !on; localStorage.setItem(KEY, on ? 'on' : 'off'); wake(); sync();
    if (ctx) out.gain.setTargetAtTime(on ? .9 : 0, ctx.currentTime, .05);
    if (on) setTimeout(() => play('toggleOn'), 30);
  });

  // ---------- wake on first gesture ----------
  const first = () => { wake(); removeEventListener('pointerdown', first, true); removeEventListener('keydown', first, true); };
  addEventListener('pointerdown', first, true); addEventListener('keydown', first, true);

  // ---------- hover / click ----------
  const HOVER = 'a, button, .tilt, .steps li, .shap-row, [data-ev], .tool, .chip, .honor';
  let lastHover = null, lastT = 0;
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest(HOVER); if (!el || el === lastHover) return;
    lastHover = el; const now = performance.now(); if (now - lastT < 70) return; lastT = now;
    play('hover', el);
  });
  document.addEventListener('pointerout', e => { const el = e.target.closest(HOVER); if (el && !el.contains(e.relatedTarget)) lastHover = null; });
  document.addEventListener('click', e => {
    const el = e.target.closest('a, button, .steps li, [data-ev], .shap-row, .chip'); if (!el || el === btn) return;
    const href = el.getAttribute('href') || '';
    if (href.startsWith('#') && href.length > 1) play('whoosh'); else play('click', el);
  });
  document.addEventListener('keydown', e => { if (e.target.matches?.('input, textarea') && e.key.length === 1) play('key'); });

  // ---------- section arrivals ----------
  const secs = [...document.querySelectorAll('main section, body > section, section[id]')].filter((s, i, a) => a.indexOf(s) === i);
  let current = -1, lastSec = 0;
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      const i = secs.indexOf(en.target); if (i === current) return;
      current = i; const now = performance.now();
      if (now - lastSec > 600) play('section', i); lastSec = now;
    });
  }, { rootMargin: '-45% 0px -45% 0px' });
  secs.forEach(s => io.observe(s));

  // ---------- prototype animation cues (dispatched by scene3d.js) ----------
  addEventListener('proto:step', e => {
    const st = e.detail;
    if (st === 1) play('tap');
    else if (st === 2) { play('shutter'); play('shutter', 1.4); }
    else if (st === 3) play('infer');
    else if (st === 4) play('alert');
  });
})();
