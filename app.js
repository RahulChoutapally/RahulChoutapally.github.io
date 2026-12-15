/* Explainable Hire 3D — 2D fallbacks (replaced by scene3d.js when WebGL + Three.js load), hero prediction waterfall, thermal-camera demo, URL feature explainer,
   and a thermal "heat field" terrain in the background. Plain JS, no libraries. */
(() => {
  'use strict';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* shared thermal colormap (cold graphite → ember → pale gold) */
  const STOPS = [[0, [18, 12, 9]], [0.3, [58, 26, 18]], [0.55, [138, 58, 30]], [0.75, [208, 116, 58]], [0.9, [238, 181, 108]], [1, [247, 230, 196]]];
  const LUT = new Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255; let k = 0;
    while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
    const [t0, c0] = STOPS[k], [t1, c1] = STOPS[k + 1], f = (t - t0) / (t1 - t0);
    LUT[i] = [0, 1, 2].map(j => Math.round(c0[j] + (c1[j] - c0[j]) * f));
  }
  const heatRGB = h => LUT[Math.max(0, Math.min(255, (h * 255) | 0))];

  /* ---------------- background heat field (3D dot terrain) ---------------- */
  (() => {
    const cv = document.getElementById('field');
    const ctx = cv.getContext('2d');
    let W, H, dpr, mx = -9999, my = -9999, heat = 0;
    const COLS = innerWidth < 700 ? 64 : 110, ROWS = innerWidth < 700 ? 30 : 44;
    function resize() { dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; }
    resize(); addEventListener('resize', resize);
    addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; }, { passive: true });
    let t = 0, last = performance.now();
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const fade = Math.max(0.18, 1 - scrollY / (innerHeight * 0.9));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const horizon = H * 0.46, spread = Math.max(W, H * 1.2);
      for (let r = 0; r < ROWS; r++) {
        const z = 1 + (ROWS - 1 - r) / (ROWS - 1) * 3.2;       // far → near
        for (let c = 0; c < COLS; c++) {
          const x = (c / (COLS - 1) - 0.5) * 3.6;
          let h = 0.5 + 0.22 * Math.sin(x * 1.7 + t * 0.35 + z * 0.9) + 0.16 * Math.sin(z * 2.3 - t * 0.5 + x * 0.6) + 0.08 * Math.sin((x + z) * 4.1 + t);
          const sx = W * 0.5 + x * spread * 0.34 / z;
          let sy = horizon + (0.95 - h * 0.35) * spread * 0.2 / z;
          const d2 = (sx - mx) ** 2 + (sy - my) ** 2;
          const warm = Math.exp(-d2 / (2 * 110 * 110));
          h = Math.min(1, h * 0.75 + warm * 0.55);
          sy -= warm * 14 / z;
          const col = heatRGB(h);
          const a = (0.08 + 0.55 * (1 - (z - 1) / 3.2)) * fade * (0.55 + h * 0.6);
          ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(3)})`;
          const s = 2.4 / z + 0.5;
          ctx.fillRect(sx, sy, s, s);
        }
      }
      if (!reduceMotion && !document.documentElement.classList.contains('has3d')) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  /* ---------------- hero: explainable "hire" prediction ---------------- */
  const FACTORS = [
    ['Best Paper Award', 'IEEE CARS 2024 · PaciPhish', 0.12, '#ev-xai'],
    ['Ships ML to the edge', 'AniLarm · 97.83% on a Raspberry Pi', 0.09, '#ev-edge'],
    ['Production data pipelines', 'PIMCO · Power BI, Snowflake, SQL', 0.07, '#ev-data'],
    ['4 peer-reviewed papers', 'IEEE CARS · IEEE CAI ×2 · NDSS', 0.07, '#papers'],
    ['Explainable by default', 'SHAP in PaciPhish', 0.06, '#ev-xai'],
    ['4.0 GPA, M.S. CS', 'Outstanding Graduate Award 2025', 0.04, '#toolkit'],
    ['3+ years of engineering', 'TCS · 21 apps migrated', 0.03, '#ev-swe'],
    ['Over-explains his predictions', 'evidence: this widget', -0.01, null],
  ];
  const shap = document.getElementById('shap');
  const LO = 0.45, SPAN = 0.55; // lane maps 0.45 … 1.00
  let cum = 0.5;
  shap.innerHTML = FACTORS.map(([l, s, v], i) => {
    const a = Math.min(cum, cum + v), left = (a - LO) / SPAN * 100, w = Math.abs(v) / SPAN * 100;
    cum += v;
    return `<li class="${v < 0 ? 'neg' : ''}" data-i="${i}" tabindex="0" role="button" style="--zero:${((0.5 - LO) / SPAN * 100).toFixed(1)}%">
      <span class="lbl">${l}<small>${s}</small></span>
      <span class="lane"><span class="seg" style="left:${left.toFixed(1)}%" data-w="${w.toFixed(1)}"></span></span>
      <span class="v">${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}</span></li>`;
  }).join('');
  const arc = document.getElementById('arc'), num = document.getElementById('scoreNum'), verdict = document.getElementById('verdict');
  const C = 2 * Math.PI * 52;
  const setScore = s => { arc.style.strokeDashoffset = (C * (1 - s)).toFixed(1); num.textContent = s.toFixed(2); };
  setScore(0.5);
  function runPrediction() {
    let s = 0.5;
    const items = [...shap.children];
    items.forEach((li, i) => setTimeout(() => {
      li.classList.add('on');
      const seg = li.querySelector('.seg'); seg.style.width = seg.dataset.w + '%';
      s += FACTORS[i][2]; setScore(s);
      if (i === items.length - 1) { verdict.textContent = 'Strong hire'; verdict.classList.add('hire'); }
      else verdict.textContent = 'Weighing evidence…';
    }, reduceMotion ? 0 : 500 + i * 330));
  }
  setTimeout(runPrediction, reduceMotion ? 0 : 400);
  function goEvidence(i) {
    const target = FACTORS[i][3]; if (!target) return;
    const el = document.querySelector(target); if (!el) return;
    el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    el.classList.add('pulse'); setTimeout(() => el.classList.remove('pulse'), 1800);
  }
  shap.addEventListener('click', e => { const li = e.target.closest('li'); if (li) goEvidence(+li.dataset.i); });
  shap.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const li = e.target.closest('li'); if (li) { e.preventDefault(); goEvidence(+li.dataset.i); } } });

  /* ---------------- AniLarm: thermal camera illustration ---------------- */
  (() => {
    const cv = document.getElementById('thermal');
    const ctx = cv.getContext('2d');
    cv.width = 480; cv.height = 300;
    const GW = 96, GH = 60, S = 5;
    const off = document.createElement('canvas'); off.width = GW; off.height = GH;
    const octx = off.getContext('2d'); const img = octx.createImageData(GW, GH);
    const label = document.getElementById('thermLabel');
    // static scene heat
    const base = new Float32Array(GW * GH);
    const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      let h = y < 48 ? 0.1 + y * 0.0015 : 0.2 + (y - 48) * 0.006;           // air / ground
      if (inRect(x, y, 30, 15, 64, 25) && !(x < 30 + (25 - y) * 0.9) && !(x > 64 - (25 - y) * 0.6)) h = 0.33; // cabin
      if (inRect(x, y, 12, 25, 84, 39)) h = 0.4;                             // body
      if (inRect(x, y, 68, 26, 84, 37)) h = 0.72;                            // engine bay
      if (inRect(x, y, 9, 34, 13, 37)) h = 0.8;                              // exhaust
      for (const cx of [26, 70]) { const d = Math.hypot(x - cx, y - 41); if (d < 7) h = 0.26 + (d > 5 ? 0.05 : 0); }
      base[y * GW + x] = h;
    }
    // soften edges so it reads like a real thermal image, not blocks
    for (let pass = 0; pass < 2; pass++) {
      const src = base.slice();
      for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
        let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += src[(y + j) * GW + x + i];
        base[y * GW + x] = s / 9;
      }
    }
    let ax = 48, ay = 45, pointer = null, t = 0, last = performance.now();
    cv.addEventListener('pointermove', e => {
      const r = cv.getBoundingClientRect();
      pointer = [(e.clientX - r.left) / r.width * GW, (e.clientY - r.top) / r.height * GH];
    });
    cv.addEventListener('pointerleave', () => { pointer = null; });
    let visible = false;
    new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(cv);
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (visible) {
        t += dt;
        const tx = pointer ? pointer[0] : 48 + 34 * Math.sin(t * 0.45);
        const ty = pointer ? pointer[1] : 45.5 + 1.2 * Math.sin(t * 1.7);
        const k = 1 - Math.pow(0.001, dt); ax += (tx - ax) * k; ay += (ty - ay) * k;
        const d = img.data;
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
          const i = y * GW + x;
          const blob = Math.exp(-((x - ax) ** 2 + ((y - ay) * 1.3) ** 2) / (2 * 2.4 * 2.4));
          const n = (Math.sin(x * 12.9898 + y * 78.233 + t * 9) * 43758.5453) % 1;
          const h = Math.min(1, base[i] + blob * 0.85 + Math.abs(n) * 0.035);
          const c = heatRGB(h); d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
        }
        octx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true; ctx.drawImage(off, 0, 0, cv.width, cv.height);
        // HUD
        ctx.strokeStyle = 'rgba(241,236,228,.35)'; ctx.lineWidth = 1.5;
        [[10, 10, 1, 1], [470, 10, -1, 1], [10, 290, 1, -1], [470, 290, -1, -1]].forEach(([x, y, sx, sy]) => { ctx.beginPath(); ctx.moveTo(x, y + 14 * sy); ctx.lineTo(x, y); ctx.lineTo(x + 14 * sx, y); ctx.stroke(); });
        ctx.font = '500 11px "JetBrains Mono", monospace'; ctx.fillStyle = 'rgba(241,236,228,.6)'; ctx.textAlign = 'left';
        ctx.fillText('THERMAL · ON-DEVICE · EfficientNetB0', 18, 30);
        // detection
        const under = ax > 31 && ax < 66 && ay > 39 && ay < 52;
        const bx = ax * S, by = ay * S;
        ctx.strokeStyle = under ? '#f2cf92' : 'rgba(241,236,228,.7)'; ctx.lineWidth = 2;
        ctx.strokeRect(bx - 24, by - 20, 48, 40);
        ctx.fillStyle = under ? '#f2cf92' : 'rgba(241,236,228,.85)';
        ctx.fillText(under ? 'small animal · under car' : 'small animal', Math.min(bx - 24, 480 - 190), by - 27);
        if (under) {
          ctx.fillStyle = 'rgba(242,207,146,.92)'; ctx.fillRect(18, 262, 182, 22);
          ctx.fillStyle = '#1b1006'; ctx.fillText('♪ BLUETOOTH ALERT SENT', 26, 277);
        }
        label.textContent = under ? 'alert · animal under car' : 'animal detected · safe';
      }
      if (!document.documentElement.classList.contains('has3d')) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  /* ---------------- PaciPhish: toy per-feature URL explainer ---------------- */
  (() => {
    const input = document.getElementById('urlIn'), list = document.getElementById('urlFeat'), out = document.getElementById('urlVerdict');
    const WORDS = ['login', 'signin', 'verify', 'secure', 'account', 'update', 'bank', 'confirm', 'password', 'wallet'];
    function features(raw) {
      const s = raw.trim();
      const m = s.match(/^([a-z]+):\/\//i); const scheme = m ? m[1].toLowerCase() : '';
      const rest = s.replace(/^[a-z]+:\/\//i, '');
      const host = rest.split(/[\/?#]/)[0].toLowerCase();
      const labels = host.split('.').filter(Boolean);
      const isIP = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host);
      const reg = labels.slice(-2).join('.');
      const lower = s.toLowerCase();
      const words = WORDS.filter(w => lower.includes(w));
      const tld = labels[labels.length - 1] || '';
      const hyphens = (host.match(/-/g) || []).length;
      return [
        ['uses HTTPS', scheme === 'https' ? -0.6 : 0],
        ['no HTTPS', scheme === 'http' ? 0.7 : 0],
        ['IP address as host', isIP ? 1.6 : 0],
        ['“@” in the URL', s.includes('@') ? 1.2 : 0],
        ['very long URL', s.length > 54 ? Math.min(1, (s.length - 54) / 30) * 0.8 : 0],
        ['many subdomains', !isIP && labels.length >= 4 ? 0.9 : 0],
        ['hyphens in domain', Math.min(1.2, hyphens * 0.45)],
        [`trigger words${words.length ? ' (' + words.slice(0, 2).join(', ') + ')' : ''}`, Math.min(1.6, words.length * 0.45)],
        ['digits posing as letters', /[a-z][0-9][a-z-]|[a-z]{3,}[0-9]+(?=[.-])/.test(host) && !isIP ? 0.8 : 0],
        ['risky TLD', /^(xyz|top|click|zip|buzz|rest|cam)$/.test(tld) ? 0.9 : 0],
        ['short plain domain', !isIP && labels.length <= 2 && hyphens === 0 && !/\d/.test(reg) && labels.length > 1 ? -0.9 : 0],
      ];
    }
    function render() {
      const f = features(input.value);
      const z = -1.2 + f.reduce((a, [, v]) => a + v, 0);
      const p = 1 / (1 + Math.exp(-z));
      out.textContent = input.value.trim() ? (p >= 0.5 ? `phishing-like · ${p.toFixed(2)}` : `looks benign · ${p.toFixed(2)}`) : '—';
      out.className = p >= 0.5 ? 'bad' : 'ok';
      list.innerHTML = f.map(([n, v]) => `<li class="${v > 0 ? 'pos' : v < 0 ? 'neg' : 'off'}"><span>${n}</span><span class="lane"><span class="seg" style="width:${(Math.abs(v) / 1.8 * 50).toFixed(1)}%"></span></span><span class="v">${v ? (v > 0 ? '+' : '−') + Math.abs(v).toFixed(2) : '0'}</span></li>`).join('');
    }
    input.addEventListener('input', render);
    document.getElementById('urlForm').addEventListener('submit', e => e.preventDefault());
    document.getElementById('urlEx').addEventListener('click', e => { if (e.target.matches('button')) { input.value = e.target.textContent; render(); } });
    render();
  })();

  /* ---------------- reveal ---------------- */
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1, rootMargin: '0px 0px -5% 0px' });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));
})();
