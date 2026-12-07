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
  const onScroll = () => { const max = document.documentElement.scrollHeight - innerHeight; bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`; };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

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
  (function follow() {
    cx += (tx - cx) * .22; cy += (ty - cy) * .22;
    cur.style.transform = `translate(${cx}px, ${cy}px)`;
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
  (function spin() {
    if (visible) {
      if (!drag) { vel += ((reduce ? 0 : -.09) - vel) * .03; angle += vel; }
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

/* prototype lightbox */
(() => {
  const dlg = document.getElementById('lightbox'); if (!dlg) return;
  const img = dlg.querySelector('img'), cap = dlg.querySelector('p');
  document.querySelectorAll('.shot').forEach(fig => {
    fig.tabIndex = 0; fig.setAttribute('role', 'button');
    const open = () => {
      const i = fig.querySelector('img');
      img.src = fig.dataset.full; img.alt = i.alt;
      cap.innerHTML = fig.querySelector('figcaption').innerHTML;
      dlg.showModal();
    };
    fig.addEventListener('click', open);
    fig.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
  dlg.querySelector('.lb-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
})();

/* education: expandable research & honors */
document.querySelectorAll('.deg-more').forEach(b => b.addEventListener('click', () => {
  const open = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', open);
  b.closest('.degree').classList.toggle('open', open);
  const l = b.querySelector('.lbl'); if (l) l.textContent = (open ? 'Hide' : 'Show') + ' research & honors';
}));
