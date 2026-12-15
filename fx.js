/* Explainable Hire 3D — interface effects: split-letter title, word reveals, 3D tilt + glare,
   magnetic buttons, custom cursor, scroll progress, and a draggable 3D ring of tools. */
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;

  /* split hero title into 3D letters */
  const h1 = document.querySelector('h1.split');
  if (h1) {
    let i = 0;
    const walk = node => [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        [...n.textContent].forEach(ch => {
          const sp = document.createElement('span'); sp.className = 'ch'; sp.textContent = ch; sp.style.setProperty('--i', i++);
          frag.appendChild(sp);
        });
        n.replaceWith(frag);
      }
    });
    h1.setAttribute('aria-label', h1.textContent.replace(/\s+/g, ' ').trim());
    walk(h1);
    requestAnimationFrame(() => h1.classList.add('go'));
  }

  /* section headings: word-by-word rise (the existing reveal observer adds .in) */
  document.querySelectorAll('.sec-head h2, .contact h2').forEach(h => {
    let i = 0;
    const walk = node => [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(w => {
          if (!w) return;
          if (/^\s+$/.test(w)) { frag.appendChild(document.createTextNode(w)); return; }
          const m = document.createElement('span'); m.className = 'wm';
          const s = document.createElement('span'); s.className = 'w'; s.textContent = w; s.style.setProperty('--i', i++);
          m.appendChild(s); frag.appendChild(m);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
    });
    walk(h);
  });

  /* scroll progress */
  const bar = document.getElementById('progress');
  // page height is measured on resize only, so scrolling never forces a layout
  let maxScroll = 1;
  const measure = () => { maxScroll = document.documentElement.scrollHeight - innerHeight; onScroll(); };
  const onScroll = () => { bar.style.transform = `scaleX(${maxScroll > 0 ? Math.min(1, scrollY / maxScroll) : 0})`; };
  addEventListener('scroll', onScroll, { passive: true });
  new ResizeObserver(measure).observe(document.body); measure();

  if (!fine || reduce) return; // pointer effects only on desktop pointers

  /* custom cursor */
  const cur = document.getElementById('cursor');
  let cx = innerWidth / 2, cy = innerHeight / 2, tx = cx, ty = cy;
  document.documentElement.classList.add('has-cursor');
  addEventListener('pointermove', e => { tx = e.clientX; ty = e.clientY; cur.classList.add('on'); }, { passive: true });
  document.addEventListener('pointerleave', () => cur.classList.remove('on'));
  document.addEventListener('pointerover', e => {
    const t = e.target;
    cur.classList.toggle('link', !!t.closest('a, button, [role="button"], input'));
    cur.classList.toggle('grab', !!t.closest('.stage3d, .ring3d'));
  });
  // time-based easing: the cursor trails the same way at 30, 60 or 144 fps
  let lastF = performance.now();
  (function follow(now = lastF) {
    const k = 1 - Math.pow(.78, Math.min(.1, (now - lastF) / 1000) * 60); lastF = now;
    cx += (tx - cx) * k; cy += (ty - cy) * k;
    cur.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
    requestAnimationFrame(follow);
  })();

  /* 3D tilt + glare */
  document.querySelectorAll('.tilt').forEach(el => {
    const max = el.classList.contains('predict') ? 7 : el.classList.contains('case') ? 3.2 : el.classList.contains('panel') ? 2.4 : 5;
    const glare = document.createElement('span'); glare.className = 'glare'; el.appendChild(glare);
    el.addEventListener('pointermove', e => {
      if (el.classList.contains('reveal') && !el.classList.contains('in')) return; // panels have no reveal of their own
      if (e.target.closest('.case-demo, .proto')) { reset(); return; }
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.transition = 'transform .12s ease-out';
      el.style.transform = `perspective(1100px) rotateX(${((.5 - y) * max).toFixed(2)}deg) rotateY(${((x - .5) * max).toFixed(2)}deg) translateZ(0)`;
      glare.style.setProperty('--gx', (x * 100).toFixed(1) + '%'); glare.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
      glare.style.opacity = 1;
    });
    const reset = () => { el.style.transition = 'transform .6s cubic-bezier(.2,.8,.2,1)'; el.style.transform = ''; glare.style.opacity = 0; };
    el.addEventListener('pointerleave', reset);
  });

  /* magnetic buttons */
  document.querySelectorAll('.btn').forEach(b => {
    b.addEventListener('pointermove', e => {
      const r = b.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      b.style.transform = `translate(${(dx * .22).toFixed(1)}px, ${(dy * .32).toFixed(1)}px)`;
    });
    b.addEventListener('pointerleave', () => { b.style.transform = ''; });
  });
})();

/* draggable 3D ring of tools (runs on touch too) */
(() => {
  const host = document.getElementById('ring3d'); if (!host) return;
  const rot = host.querySelector('.ring-rot');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TOOLS = ['Python', 'PyTorch', 'TensorFlow', 'Keras', 'scikit-learn', 'SHAP', 'EfficientNet', 'BERT', 'Transformers', 'Pandas', 'NumPy', 'SQL', 'Snowflake', 'Power BI', 'React', 'REST APIs', 'Raspberry Pi', 'Git', 'Jupyter', 'C#', 'Java', 'C++', 'MATLAB', 'Postman'];
  const chips = TOOLS.map((t, i) => { const s = document.createElement('span'); s.textContent = t; rot.appendChild(s); return { el: s, a: i * 360 / TOOLS.length }; });
  let R = 0;
  const layout = () => {
    // big enough that the chips never overlap: on narrow screens the ring is wider than the screen and its sides fade out
    const cw = (chips[0] ? chips[0].el.offsetWidth : 132) + 12;
    R = Math.max(Math.min(560, host.clientWidth * .46), chips.length * cw / (2 * Math.PI));
    chips.forEach(c => { c.el.style.transform = `rotateY(${c.a}deg) translateZ(${R}px)`; });
  };
  new ResizeObserver(layout).observe(host); layout();
  let angle = 0, vel = reduce ? 0 : -.09, drag = null, visible = false;
  new IntersectionObserver(e => { visible = e[0].isIntersecting; }).observe(host);
  host.addEventListener('pointerdown', e => { drag = { x: e.clientX }; host.setPointerCapture(e.pointerId); });
  host.addEventListener('pointermove', e => { if (!drag) return; const d = (e.clientX - drag.x) * .25; angle += d; vel = d; drag.x = e.clientX; });
  const end = () => { drag = null; };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
  let lastS = performance.now();
  (function spin(now = lastS) {
    const f60 = Math.min(.1, (now - lastS) / 1000) * 60; lastS = now; // frames' worth of time at 60 fps
    if (visible) {
      if (!drag) { vel += ((reduce ? 0 : -.09) - vel) * (1 - Math.pow(.97, f60)); angle += vel * f60; }
      rot.style.transform = `translateZ(-${R}px) rotateX(-5deg) rotateY(${angle}deg)`;
      chips.forEach(c => {
        const f = Math.cos((c.a + angle) * Math.PI / 180);
        c.el.style.opacity = (.18 + .82 * Math.max(0, f)).toFixed(2);
        c.el.classList.toggle('front', f > .93);
      });
    }
    requestAnimationFrame(spin);
  })();
})();

/* image preview: the card grows out of the link that was clicked and shrinks back into it on close */
(() => {
  const dlg = document.getElementById('lightbox'); if (!dlg) return;
  const card = dlg.querySelector('.lb-card'), img = dlg.querySelector('img'), cap = dlg.querySelector('figcaption');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dots = dlg.querySelector('.lb-dots'), frame = dlg.querySelector('.lb-frame');
  let src = null, busy = false, items = [], at = 0;
  const show = i => { at = (i + items.length) % items.length; img.src = items[at][0]; img.alt = items[at][1].replace(/<[^>]+>/g, ''); cap.innerHTML = items[at][1];
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === at)); };
  // gallery: slide the next photo in from the side it comes from
  async function go(dir) {
    if (busy || items.length < 2) return; busy = true;
    const next = items[(at + dir + items.length) % items.length][0];
    const pre = new Image(); pre.src = next; try { await pre.decode(); } catch (e) {}
    if (!still) await frame.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-dir * 40}px)`, opacity: 0 }], { duration: 180, easing: 'ease-in' }).finished;
    show(at + dir);
    try { await img.decode(); } catch (e) {}
    if (!still) await frame.animate([{ transform: `translateX(${dir * 40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished;
    busy = false;
  }
  // transform that places the card's centre on the link, at the link's width
  const toLink = () => {
    const r = src.getBoundingClientRect(), c = card.getBoundingClientRect();
    const s = Math.max(.05, r.width / c.width);
    return `translate(${(r.left + r.width / 2 - (c.left + c.width / 2)).toFixed(1)}px, ${(r.top + r.height / 2 - (c.top + c.height / 2)).toFixed(1)}px) scale(${s.toFixed(3)})`;
  };
  async function open(a) {
    if (busy || dlg.open) return;
    busy = true; src = a;
    items = [[a.getAttribute('href'), a.dataset.lb], ...(a.dataset.more ? JSON.parse(a.dataset.more) : [])];
    dots.innerHTML = items.length > 1 ? items.map(() => '<i></i>').join('') : '';
    dlg.classList.toggle('multi', items.length > 1);
    show(0);
    try { await img.decode(); } catch (e) {}
    dlg.classList.remove('closing');
    dlg.showModal();
    a.classList.add('lb-src');
    if (still) { busy = false; return; }
    const from = toLink();
    card.animate([
      { transform: from, opacity: .35, filter: 'blur(4px) brightness(1.6)', borderRadius: '40px' },
      { opacity: 1, offset: .3 },
      { transform: 'none', opacity: 1, filter: 'blur(0) brightness(1)', borderRadius: '20px' }
    ], { duration: 680, easing: 'cubic-bezier(.16,.9,.24,1)' }).finished.finally(() => { busy = false; });
    card.classList.remove('shine'); void card.offsetWidth; card.classList.add('shine');
  }
  async function close() {
    if (busy || !dlg.open) return;
    busy = true;
    dlg.classList.add('closing');
    if (!still) {
      await card.animate([
        { transform: 'none', opacity: 1, filter: 'blur(0) brightness(1)', borderRadius: '20px' },
        { opacity: 1, offset: .65 },
        { transform: toLink(), opacity: 0, filter: 'blur(4px) brightness(1.6)', borderRadius: '40px' }
      ], { duration: 520, easing: 'cubic-bezier(.55,0,.75,.35)' }).finished.catch(() => {});
    }
    dlg.close(); dlg.classList.remove('closing');
    src.classList.remove('lb-src');
    if (!still) { src.classList.remove('lb-land'); void src.offsetWidth; src.classList.add('lb-land'); } // the link "catches" it
    busy = false;
  }
  document.querySelectorAll('a[data-lb]').forEach(a => a.addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; // still lets people open it in a new tab
    e.preventDefault(); open(a);
  }));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); }); // Esc
  dlg.querySelector('.lb-close').addEventListener('click', close);
  dlg.querySelector('.lb-nav.prev').addEventListener('click', () => go(-1));
  dlg.querySelector('.lb-nav.next').addEventListener('click', () => go(1));
  dlg.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); });
  let sx = null; // swipe on touch screens
  frame.addEventListener('pointerdown', e => { sx = e.clientX; });
  frame.addEventListener('pointerup', e => { if (sx !== null && Math.abs(e.clientX - sx) > 40) go(e.clientX < sx ? 1 : -1); sx = null; });
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { if (src) src.classList.remove('lb-src'); });
})();

/* education: expandable research & honors */
document.querySelectorAll('.deg-more').forEach(b => b.addEventListener('click', () => {
  const open = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', open);
  b.closest('.degree').classList.toggle('open', open);
  const l = b.querySelector('.lbl'); if (l) l.textContent = (open ? 'Hide' : 'Show') + ' research & honors';
}));
