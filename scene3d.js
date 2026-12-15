/* Explainable Hire 3D — WebGL scenes (Three.js):
   1) hero thermal terrain that heats under the cursor, plus a particle portrait that morphs into section shapes on scroll
   2) AniLarm: orbitable thermal car with a steerable warm animal + tracked detection box
   3) PIMCO: floating 3D data pipeline with packets flowing along curves
   If this module fails to load, app.js keeps running the 2D versions. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = innerWidth < 700;
const fine = matchMedia('(pointer: fine)').matches;

/* ---------- adaptive quality ----------
   tier 2 = full, 1 = reduced, 0 = low-power. Weak hardware starts at 1; the main loop watches the frame rate
   and steps down (never up) when a machine can't keep up, so 30 fps laptops get a lighter page instead of a stutter.
   The tier reached is kept for the rest of the browsing session (a one-off slow moment doesn't downgrade future visits). */
const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
let tier = Math.min(weak || small ? 1 : 2, +(sessionStorage.getItem('eh-tier') ?? 2));
if (!(tier >= 0)) tier = 2;
// only the internal render resolution changes between tiers: every particle, shape and animation stays the same
// (point sizes are scaled by the pixel ratio, so dots look the same size at any tier)
const PR = () => Math.min(devicePixelRatio || 1, small ? 1.5 : 2, [1, 1.5, 2][tier]);
const markTier = () => { document.documentElement.classList.toggle('lite0', tier === 0); };
markTier();

// bail out quietly if WebGL is unavailable → 2D fallbacks stay
const probe = document.createElement('canvas');
if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no webgl');
document.documentElement.classList.add('has3d');

/* ---------- shared GLSL ---------- */
const THERMAL = /* glsl */`
vec3 thermal(float t){
  t = clamp(t, 0., 1.);
  vec3 c0 = vec3(18.,12.,9.)/255., c1 = vec3(58.,26.,18.)/255., c2 = vec3(138.,58.,30.)/255.;
  vec3 c3 = vec3(208.,116.,58.)/255., c4 = vec3(238.,181.,108.)/255., c5 = vec3(247.,230.,196.)/255.;
  if (t < .3)  return mix(c0, c1, t / .3);
  if (t < .55) return mix(c1, c2, (t - .3) / .25);
  if (t < .75) return mix(c2, c3, (t - .55) / .2);
  if (t < .9)  return mix(c3, c4, (t - .75) / .15);
  return mix(c4, c5, (t - .9) / .1);
}`;
const NOISE = /* glsl */`
vec3 mod289(vec3 x){return x - floor(x*(1./289.))*289.;}
vec2 mod289(vec2 x){return x - floor(x*(1./289.))*289.;}
vec3 permute(vec3 x){return mod289(((x*34.)+1.)*x);}
float snoise(vec2 v){
  const vec4 C = vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);
  vec2 i = floor(v + dot(v, C.yy)); vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.,0.) : vec2(0.,1.);
  vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1; i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0., i1.y, 1.)) + i.x + vec3(0., i1.x, 1.));
  vec3 m = max(.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.); m = m*m; m = m*m;
  vec3 x = 2.*fract(p*C.www) - 1.; vec3 h = abs(x) - .5; vec3 ox = floor(x + .5); vec3 a0 = x - ox;
  m *= 1.79284291400159 - .85373472095314*(a0*a0 + h*h);
  vec3 g; g.x = a0.x*x0.x + h.x*x0.y; g.yz = a0.yz*x12.xz + h.yz*x12.yw;
  return 130.*dot(m, g);
}`;

/* ---------- tiny scene manager: render only what's visible ---------- */
const scenes = [];
function stage(canvas, container, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(PR());
  const s = { renderer, container, visible: true, update: null, camera: null, scene: new THREE.Scene(), w: 1, h: 1 };
  const fit = () => {
    const r = container.getBoundingClientRect();
    s.w = Math.max(1, r.width); s.h = Math.max(1, r.height);
    renderer.setSize(s.w, s.h, false);
    if (s.camera) { s.camera.aspect = s.w / s.h; s.camera.updateProjectionMatrix(); }
  };
  s.fit = fit;
  new ResizeObserver(fit).observe(container);
  if (!opts.always) new IntersectionObserver(e => { s.visible = e[0].isIntersecting; }, { rootMargin: '100px' }).observe(container);
  scenes.push(s);
  return s;
}
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,236,200,1)'); gr.addColorStop(.35, 'rgba(232,162,90,.55)'); gr.addColorStop(1, 'rgba(232,162,90,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const glow = (size, opacity = 1) => {
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity }));
  m.scale.set(size, size, 1); return m;
};
const ndc = new THREE.Vector2(), ray = new THREE.Raycaster();
function groundHit(e, s, plane) {
  const r = s.container.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, s.camera);
  const p = new THREE.Vector3();
  return ray.ray.intersectPlane(plane, p) ? p : null;
}

/* =========================================================
   1) HERO — thermal terrain (points), heats under the cursor
   ========================================================= */
{
  const canvas = document.getElementById('field3d');
  const s = stage(canvas, canvas, { always: true });
  s.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 60);
  s.camera.position.set(0, 2.1, 6.2);
  const geo = new THREE.PlaneGeometry(18, 11, small ? 100 : 200, small ? 60 : 120);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMouse: { value: new THREE.Vector3(99, 0, 99) }, uHeat: { value: 0 }, uFade: { value: 1 }, uPx: { value: Math.min(devicePixelRatio || 1, 2) }, uSize: { value: small ? .6 : 1 } },
    vertexShader: NOISE + /* glsl */`
      uniform float uTime, uHeat, uPx, uSize; uniform vec3 uMouse;
      varying float vH; varying float vFog;
      void main(){
        vec3 p = position;
        float n = snoise(p.xz * .2 + vec2(0., uTime * .06)) * .9 + snoise(p.xz * .55 - uTime * .09) * .3;
        float d = distance(p.xz, uMouse.xz);
        float warm = exp(-d * d / 1.4) * uHeat;
        p.y = n * .55 + warm * .75;
        vH = clamp(.33 + n * .33 + warm * .7, 0., 1.);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (1.6 + vH * 2.4) * (6. / -mv.z) * uSize;
        vFog = smoothstep(17., 4.5, -mv.z) * smoothstep(1.2, 3.2, -mv.z);
      }`,
    fragmentShader: THERMAL + /* glsl */`
      uniform float uFade; varying float vH; varying float vFog;
      void main(){
        float d = length(gl_PointCoord - .5); if (d > .5) discard;
        float a = smoothstep(.5, .05, d) * vFog * uFade * (.22 + vH * .95);
        gl_FragColor = vec4(thermal(vH) * a, 1.);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.position.y = -1.5;
  s.scene.add(pts);
  s.fit();

  /* ---- one particle cloud living inside the terrain scene (same thermal palette, additive):
          hero → the profile-photo portrait in the right gutter (≥1680px), rising out of the waves,
          then, as you scroll, it morphs (centred behind the content, like DNA-glass) into a neural network (Work), a torus knot (Experience)
          graduation cap (Education), gear with a </> glyph (Toolkit), fanned pages (Papers), star (Honors) and an orb (Contact) ---- */
  const portrait = (() => {
    const WIDE = 1680, MIN = 0, N = small ? 14000 : 28000; // portrait: right gutter when wide, beside the name on single-column layouts
    const st = { group: null, mat: null, mouse: new THREE.Vector2(99, 99), prog: 0, hasFace: false };
    const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const readPixels = (img, W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const boxBlur = (src, W, H, r) => {
      const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let q = 0, c = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < W) { q += src[y * W + xx]; c++; } } tmp[y * W + x] = q / c; }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let q = 0, c = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < H) { q += tmp[yy * W + x]; c++; } } out[y * W + x] = q / c; }
      return out;
    };
    // seeded random so the shapes are the same on every visit
    let seed = 7; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    function network() {
      const layers = [5, 8, 10, 8, 4], nodes = [];
      layers.forEach((count, li) => { const x = (li - 2) * 1.45; for (let k = 0; k < count; k++) { const a = k / count * Math.PI * 2, r = .35 + count * .11; nodes.push({ li, p: [x, Math.cos(a) * r, Math.sin(a) * r] }); } });
      const by = layers.map((_, li) => nodes.filter(n => n.li === li)), a = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        if (i % 5 < 2) { const n = nodes[Math.floor(rnd() * nodes.length)].p; a[i * 3] = n[0] + gauss() * .06; a[i * 3 + 1] = n[1] + gauss() * .06; a[i * 3 + 2] = n[2] + gauss() * .06; }
        else { const li = Math.floor(rnd() * 4), A = by[li][Math.floor(rnd() * by[li].length)].p, B = by[li + 1][Math.floor(rnd() * by[li + 1].length)].p, t = rnd();
          for (let k = 0; k < 3; k++) a[i * 3 + k] = A[k] + (B[k] - A[k]) * t + gauss() * .006; }
      }
      return a;
    }
    function torusKnot() {
      const a = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const t = i / N * Math.PI * 2, r = .62 * (2 + Math.cos(3 * t)), tube = .17 + rnd() * .05, u = rnd() * Math.PI * 2;
        a[i * 3] = r * Math.cos(2 * t) + Math.cos(u) * tube * .9 + gauss() * .01; a[i * 3 + 1] = r * Math.sin(2 * t) + Math.sin(u) * tube * .9; a[i * 3 + 2] = .62 * -Math.sin(3 * t) + Math.cos(u + 1.3) * tube;
      }
      return a;
    }
    function gearCode() { // Toolkit: a gear with a </> code glyph in its hub
      const a = new Float32Array(N * 3), T = 12, R0 = 1.55, R1 = 1.95, Ri = 1.05, th = .22;
      // gear outline as a closed polyline: teeth are trapezoids around the rim
      const P = [];
      for (let k = 0; k < T; k++) {
        const b = k / T * Math.PI * 2, w = Math.PI * 2 / T;
        [[0, R0], [.18, R0], [.3, R1], [.7, R1], [.82, R0]].forEach(([f, r]) => P.push([Math.cos(b + f * w) * r, Math.sin(b + f * w) * r]));
      }
      const L = P.map((p, k) => Math.hypot(P[(k + 1) % P.length][0] - p[0], P[(k + 1) % P.length][1] - p[1])), tot = L.reduce((x, y) => x + y, 0);
      const glyph = [[[-.42, .38], [-.78, 0]], [[-.78, 0], [-.42, -.38]], [[.42, .38], [.78, 0]], [[.78, 0], [.42, -.38]], [[.16, .5], [-.16, -.5]]];
      for (let i = 0; i < N; i++) {
        const m = rnd(); let x, y, z;
        if (m < .5) { // rim with teeth, front/back faces and the side wall between them
          let d = rnd() * tot, k = 0; while (d > L[k]) { d -= L[k]; k++; }
          const A = P[k], B = P[(k + 1) % P.length], t = d / L[k];
          x = A[0] + (B[0] - A[0]) * t; y = A[1] + (B[1] - A[1]) * t; z = rnd() < .7 ? (rnd() < .5 ? -th : th) : (rnd() * 2 - 1) * th;
        } else if (m < .68) { // inner ring
          const an = rnd() * Math.PI * 2, r = Ri + gauss() * .02; x = Math.cos(an) * r; y = Math.sin(an) * r; z = rnd() < .5 ? -th : th;
        } else if (m < .8) { // faint web between the ring and the rim
          const an = rnd() * Math.PI * 2, r = Ri + rnd() * (R0 - Ri); x = Math.cos(an) * r; y = Math.sin(an) * r; z = (rnd() < .5 ? -th : th) * .9;
        } else { // </> glyph floating in the hub
          const sg = glyph[Math.floor(rnd() * glyph.length)], t = rnd();
          x = sg[0][0] + (sg[1][0] - sg[0][0]) * t; y = sg[0][1] + (sg[1][1] - sg[0][1]) * t; z = gauss() * .03;
        }
        a[i * 3] = x + gauss() * .012; a[i * 3 + 1] = y + gauss() * .012; a[i * 3 + 2] = z + gauss() * .012;
      }
      return a;
    }
    function gradCap() { // Education: a graduation cap — square board, skull cap, button and swinging tassel
      const a = new Float32Array(N * 3), h = 1.7, top = .55;
      for (let i = 0; i < N; i++) {
        const m = rnd(); let x, y, z;
        if (m < .42) { // board: a square seen as a diamond, edges denser than the surface
          const u = rnd() * 2 - 1, v = rnd() * 2 - 1, e = rnd() < .45;
          const uu = e ? Math.sign(u) : u, vv = e ? v : v; const [U, V] = e && rnd() < .5 ? [vv, uu] : [uu, vv];
          const bx = U * h, bz = V * h; x = (bx - bz) * .7071; z = (bx + bz) * .7071; y = top + gauss() * (e ? .012 : .025);
        } else if (m < .72) { // skull cap: a short flared band under the board
          const an = rnd() * Math.PI * 2, t = rnd(), r = .95 + t * .15; x = Math.cos(an) * r; z = Math.sin(an) * r * .8; y = top - .08 - (1 - t) * .75;
          if (rnd() < .3) { const rr = Math.sqrt(rnd()) * .95; x = Math.cos(an) * rr; z = Math.sin(an) * rr * .8; y = top - .83; }
        } else if (m < .76) { // button on top
          const an = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * .14; x = Math.cos(an) * r; z = Math.sin(an) * r; y = top + .05;
        } else if (m < .8) { // cord from the button to the front corner
          const t = rnd(); x = t * h * 1.414 * .98; z = 0; y = top + .04 + Math.sin(t * Math.PI) * .05;
        } else { // tassel hanging from the corner, fringe fanning out at the bottom
          const t = rnd(), cx = h * 1.414 * .98, len = 1.6;
          if (t < .5) { x = cx + gauss() * .035; z = gauss() * .035; y = top - t / .5 * len * .5; }
          else { const k = (t - .5) / .5; x = cx + gauss() * .1 * (.5 + k); z = gauss() * .1 * (.5 + k); y = top - len * .5 - k * len * .5; }
        }
        a[i * 3] = x + gauss() * .006; a[i * 3 + 1] = y - .1; a[i * 3 + 2] = z + gauss() * .006;
      }
      return a;
    }
    function pages() { // Papers: a fan of five sheets with lines of "text"
      const a = new Float32Array(N * 3), W = 1.25, H = 1.65;
      for (let i = 0; i < N; i++) {
        const k = i % 5, ang = (k - 2) * .32, cx = (k - 2) * .95, cz = -Math.abs(k - 2) * .35;
        let x, y; const m = rnd();
        if (m < .3) { const e = rnd() * 2 * (W + H); x = e < W ? e : e < W + H ? W : e < 2 * W + H ? 2 * W + H - e : 0; y = e < W ? 0 : e < W + H ? e - W : e < 2 * W + H ? H : 2 * (W + H) - e; x -= W / 2; y -= H / 2; }
        else if (m < .92) { const row = Math.floor(rnd() * 11); x = (rnd() * (row % 4 === 3 ? .55 : .9) - .45) * W * .9 + W * .02; y = H / 2 - .22 - row * .12; }
        else { x = (rnd() - .5) * W; y = (rnd() - .5) * H; }
        const c = Math.cos(ang), sn = Math.sin(ang);
        a[i * 3] = cx + x * c + gauss() * .008; a[i * 3 + 1] = y + gauss() * .008 - Math.abs(k - 2) * .08; a[i * 3 + 2] = cz - x * sn;
      }
      return a;
    }
    function star() { // Honors: a five-point star inside a laurel-like ring
      const a = new Float32Array(N * 3), P = [];
      for (let k = 0; k < 10; k++) { const r = k % 2 ? .62 : 1.45, an = Math.PI / 2 + k * Math.PI / 5; P.push([Math.cos(an) * r, Math.sin(an) * r]); }
      for (let i = 0; i < N; i++) {
        const m = rnd();
        if (m < .5) { const k = Math.floor(rnd() * 10), A = P[k], B = P[(k + 1) % 10], t = rnd(); a[i * 3] = A[0] + (B[0] - A[0]) * t + gauss() * .02; a[i * 3 + 1] = A[1] + (B[1] - A[1]) * t + gauss() * .02; a[i * 3 + 2] = gauss() * .05; }
        else if (m < .72) { const k = Math.floor(rnd() * 10), A = P[k], B = P[(k + 1) % 10], u = rnd(), v = rnd() * (1 - u); a[i * 3] = A[0] * u + B[0] * v; a[i * 3 + 1] = A[1] * u + B[1] * v; a[i * 3 + 2] = gauss() * .12 * (1 - u - v); }
        else { const an = rnd() * Math.PI * 2, r = 1.9 + gauss() * .05 + (Math.sin(an * 24) > .6 ? .12 : 0); a[i * 3] = Math.cos(an) * r; a[i * 3 + 1] = Math.sin(an) * r; a[i * 3 + 2] = gauss() * .04; }
      }
      return a;
    }
    function orb() { // Contact: a glowing sphere with an inner core
      const a = new Float32Array(N * 3), golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < N; i++) {
        const y = 1 - i / (N - 1) * 2, r = Math.sqrt(1 - y * y), t = golden * i, sh = i % 5 === 0 ? .55 + rnd() * .35 : 1 + gauss() * .015;
        a[i * 3] = Math.cos(t) * r * 1.55 * sh; a[i * 3 + 1] = y * 1.55 * sh; a[i * 3 + 2] = Math.sin(t) * r * 1.55 * sh;
      }
      return a;
    }
    // left-gutter SHAP beeswarm: one row per feature, each dot an explained prediction, coloured by feature value.
    // Its points belong to the same cloud as the portrait, so both flow into the section shapes together.
    const isSwarm = i => i % 4 === 3;
    function beeswarm(w, wf, val) {
      const ROWS = 8, rows = Array.from({ length: ROWS }, (_, k) => ({ spread: 1.45 - k * .14, skew: (k % 2 ? -1 : 1) * (.35 - k * .03) }));
      const bins = rows.map(() => new Map());
      for (let i = 0; i < N; i++) {
        if (!isSwarm(i)) continue;
        const j = (i - 3) / 4, k = j % 40 === 0 ? -1 : j % ROWS; let x, y, v;
        if (k < 0) { x = 0; y = (rnd() * 2 - 1) * 1.6; v = 0; } // the faint zero line
        else {
          const R = rows[k]; v = rnd();
          x = (v - .5) * 2 * R.spread * .55 + R.skew * .4 + gauss() * .18 * R.spread; // high values push one way, low the other
          x = Math.max(-1.75, Math.min(1.75, x));
          const b = Math.round(x / .045), m = bins[k], c = (m.get(b) || 0) + 1; m.set(b, c); // stack dots where the row is dense
          y = 1.4 - k * .4 + Math.max(-.16, Math.min(.16, Math.ceil(c / 2) * .022 * (c % 2 ? 1 : -1)));
        }
        w[i * 3] = x; w[i * 3 + 1] = y; w[i * 3 + 2] = 0;
        wf[i * 3] = x * (1.3 + rnd() * .6); wf[i * 3 + 1] = -2.4 - rnd() * 1.4; wf[i * 3 + 2] = 0;
        val[i] = v;
      }
    }
    async function samplePortrait(pos, from, lum) {
      let img, map; try { [img, map] = await Promise.all([loadImg('assets/portrait.jpg'), loadImg('assets/portrait-map.png')]); } catch (e) { return false; }
      const W = 360, H = 400; let px, mp;
      try { px = readPixels(img, W, H); mp = readPixels(map, W, H); } catch (e) { return false; } // file://
      const M = new Float32Array(W * H), L = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) { M[i] = mp[i * 4] / 255; L[i] = (.2126 * px[i * 4] + .7152 * px[i * 4 + 1] + .0722 * px[i * 4 + 2]) / 255; }
      const bl = boxBlur(boxBlur(L, W, H, 5), W, H, 5);
      for (let i = 0; i < W * H; i++) L[i] = L[i] + .65 * (L[i] - bl[i]);
      const vals = []; for (let i = 0; i < W * H; i += 3) if (M[i] > .5) vals.push(L[i]);
      vals.sort((a, b) => a - b);
      const lo = vals[Math.floor(vals.length * .02)], hi = vals[Math.floor(vals.length * .99)];
      for (let i = 0; i < W * H; i++) L[i] = Math.pow(Math.min(1, Math.max(0, (L[i] - lo) / (hi - lo))), .9);
      const wt = new Float32Array(W * H); let total = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x; if (M[i] < .5) continue;
        const gx = L[i - W + 1] + 2 * L[i + 1] + L[i + W + 1] - L[i - W - 1] - 2 * L[i - 1] - L[i + W - 1];
        const gy = L[i + W - 1] + 2 * L[i + W] + L[i + W + 1] - L[i - W - 1] - 2 * L[i - W] - L[i - W + 1];
        const edge = Math.min(1, Math.hypot(gx, gy) * .9);
        const hx = (x - 180) / 100, hy = (y - 112) / 112, face = Math.exp(-(hx * hx + hy * hy) * 1.6);
        const w = (.035 + Math.pow(L[i], 1.35) + .35 * edge) * (.4 + 3.2 * face);
        wt[i] = w; total += w;
      }
      const cdf = new Float32Array(W * H); let acc = 0; for (let i = 0; i < W * H; i++) { acc += wt[i]; cdf[i] = acc; }
      const sc = 3.3 / H;
      for (let n = 0; n < N; n++) {
        const r = Math.random() * total; let a = 0, b = W * H - 1;
        while (a < b) { const m = (a + b) >> 1; if (cdf[m] < r) a = m + 1; else b = m; }
        const x = (a % W) + Math.random(), y = Math.floor(a / W) + Math.random();
        pos[n * 3] = (x - W / 2) * sc; pos[n * 3 + 1] = -(y - H / 2) * sc; pos[n * 3 + 2] = 0;
        // start low, as if rising out of the waves
        from[n * 3] = pos[n * 3] * (1.4 + Math.random() * .8); from[n * 3 + 1] = -2.2 - Math.random() * 1.4; from[n * 3 + 2] = 0;
        lum[n] = L[a];
      }
      return true;
    }
    async function build() {
      if (st.group || st.building) return; st.building = true;
      const pos = new Float32Array(N * 3), from = new Float32Array(N * 3), lum = new Float32Array(N).fill(.5), rr = new Float32Array(N);
      for (let i = 0; i < N; i++) rr[i] = rnd();
      // one shape per section, in page order: Papers, Honors, Work, Experience, Education, Toolkit, Contact
      const SH = [pages(), star(), network(), torusKnot(), gradCap(), gearCode(), orb()], B = SH[0];
      const wpos = new Float32Array(N * 3), wfrom = new Float32Array(N * 3), wval = new Float32Array(N);
      beeswarm(wpos, wfrom, wval);
      st.hasFace = await samplePortrait(pos, from, lum);
      if (!st.hasFace) for (let i = 0; i < N * 3; i++) { pos[i] = B[i] * .5; from[i] = B[i] * .5; }
      // beeswarm points reuse the same attributes (WebGL caps the attribute count): aLS = (tone, side)
      const ls = new Float32Array(N * 2);
      for (let i = 0; i < N; i++) {
        if (isSwarm(i)) { for (let c = 0; c < 3; c++) { pos[i * 3 + c] = wpos[i * 3 + c]; from[i * 3 + c] = wfrom[i * 3 + c]; } ls[i * 2] = wval[i]; ls[i * 2 + 1] = 1; }
        else ls[i * 2] = lum[i];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aFrom', new THREE.BufferAttribute(from, 3));
      SH.forEach((a, i) => g.setAttribute('aS' + i, new THREE.BufferAttribute(a, 3)));
      g.setAttribute('aLS', new THREE.BufferAttribute(ls, 2));
      g.setAttribute('aR', new THREE.BufferAttribute(rr, 1));
      // draw order is shuffled, so drawing only part of the cloud still covers every shape evenly
      const order = new Uint32Array(N); for (let i = 0; i < N; i++) order[i] = i;
      for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
      g.setIndex(new THREE.BufferAttribute(order, 1));
      st.mat = new THREE.ShaderMaterial({
        // pure additive (colour and alpha), so particles that are faded out leave the page untouched
        transparent: true, depthWrite: false, depthTest: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        uniforms: {
          uIn: { value: 0 }, uTime: { value: 0 }, uPx: { value: 2 }, uDpr: { value: 1 }, uProg: { value: 0 }, uFace: { value: 0 }, uDim: { value: 1 },
          uPOff: { value: new THREE.Vector3() }, uPScale: { value: 1 }, uSScale: { value: 1 }, uSOff: { value: new THREE.Vector3(0, 0, -6) }, uSpin: { value: 0 }, uTilt: { value: .35 },
          uWOff: { value: new THREE.Vector3() }, uWScale: { value: 1 }, uSw: { value: 0 },
          uMouse: { value: st.mouse },
        },
        vertexShader: /* glsl */`
          attribute vec3 aFrom, aS0, aS1, aS2, aS3, aS4, aS5, aS6; attribute vec2 aLS; attribute float aR;
          uniform float uIn, uTime, uPx, uDpr, uProg, uPScale, uSScale, uSpin, uTilt, uWScale; uniform vec3 uPOff, uSOff, uWOff; uniform vec2 uMouse;
          varying float vL; varying float vA; varying float vS; varying float vDepth; varying float vR; varying float vSide; varying float vV;
          mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
          mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
          float ease(float x){ x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
          void main(){
            float aL = aLS.x, aSide = aLS.y, aV = aLS.x;
            // portrait, assembled out of the waves (camera space, right gutter)
            float k = clamp(uIn * 1.7 - aR * .7, 0., 1.); k = k * k * (3. - 2. * k);
            vec3 q = mix(aFrom, position, k);
            q.xy += vec2(sin(uTime * 1.1 + aR * 40.), cos(uTime * .9 + aR * 31.)) * .006;
            float low = smoothstep(-.55, -1.65, position.y);           // shoulders keep sinking back into the terrain
            float ph = fract(uTime * .06 + aR * 3.);
            q.y -= ph * ph * 1.1 * low * k;
            q.x += sin(aR * 60.) * ph * .25 * low * k;
            vec3 P = uPOff + q * uPScale;
            // beeswarm points (left gutter): rise out of the waves, then breathe along their rows
            float kw = clamp(uIn * 1.6 - aR * .6, 0., 1.); kw = kw * kw * (3. - 2. * kw);
            vec3 qw = mix(aFrom, position, kw);
            qw.x += sin(uTime * .7 + aR * 30.) * .025 * kw; qw.y += cos(uTime * .9 + aR * 21.) * .006;
            P = mix(P, uWOff + qw * uWScale, aSide);
            k = mix(k, kw, aSide); ph *= 1. - aSide;
            // section shapes: staggered morph through the seven section shapes, gently swaying
            float stg = aR * .35;
            float s1 = ease(uProg * 1.35 - stg);
            float w1 = ease((uProg - 1.) * 1.35 - stg), w2 = ease((uProg - 2.) * 1.35 - stg), w3 = ease((uProg - 3.) * 1.35 - stg),
                  w4 = ease((uProg - 4.) * 1.35 - stg), w5 = ease((uProg - 5.) * 1.35 - stg), w6 = ease((uProg - 6.) * 1.35 - stg);
            vec3 sh = mix(mix(mix(mix(mix(mix(aS0, aS1, w1), aS2, w2), aS3, w3), aS4, w4), aS5, w5), aS6, w6);
            float sc = w4 * (1. - w5);   // so does the cap, so the board reads as a diamond from above
            float inMotion = s1 * (1. - s1) + w1 * (1. - w1) + w2 * (1. - w2) + w3 * (1. - w3) + w4 * (1. - w4) + w5 * (1. - w5) + w6 * (1. - w6);
            sh = rotY(inMotion * 2.2 * (aR - .5)) * sh;
            float t = uTime * .6;
            sh += .03 * vec3(sin(sh.y * 3.1 + t + aR * 6.28), sin(sh.z * 2.7 + t * 1.13), sin(sh.x * 2.9 + t * .87));
            sh = rotY(uSpin) * rotX(uTilt + sc * .18) * sh;
            vec3 S = uSOff + sh * uSScale;
            vec3 p = mix(P, S, s1);
            vec2 d = p.xy - uMouse; float f = exp(-dot(d, d) * mix(14. / (uPScale * uPScale), 3., s1)) * mix(.22 * uPScale, .25, s1);
            p.xy += normalize(d + 1e-4) * f;
            vL = aL; vS = s1; vR = aR; vSide = aSide; vV = aV;
            vA = mix(k * (1. - ph * low * .95), 1., s1);
            vDepth = clamp((-p.z - 4.5) / 3., 0., 1.);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
            // portrait: fine stipple; shapes: big soft bokeh dots like the DNA-glass version
            float psP = mix(uPx * (1. + aL * 1.15), uPx * (1.7 + aR * .9), aSide);
            float psS = uDpr * (3. + aR * 4.) * (5.6 / -p.z) * clamp(uSScale / 1.07, .55, 1.);
            gl_PointSize = mix(psP, psS, s1) + uPx * f * 6. / max(uPScale, .2);
          }`,
        fragmentShader: THERMAL + /* glsl */`
          uniform float uFace, uDim, uSw; varying float vL; varying float vA; varying float vS; varying float vDepth; varying float vR; varying float vSide; varying float vV;
          void main(){
            float d = length(gl_PointCoord - .5); if (d > .5) discard;
            // portrait: tone follows the photo
            float aP = smoothstep(.5, .05, d) * mix((.3 + vL * 1.05) * uFace, (.55 + vV * .6) * uSw, vSide);
            // shapes: soft embers in the thermal palette, nearer = warmer and brighter
            float aS = smoothstep(.5, .05, d) * (.75 - vDepth * .38) * (exp(-d * d * 28.) * 1.6 + .25);
            float a = vA * uDim * mix(aP, aS, vS);
            vec3 col = mix(mix(thermal(.5 + vL * .5), thermal(.38 + vV * .58), vSide), thermal(.7 + (1. - vDepth) * .26), vS);
            gl_FragColor = vec4(col * a, min(1., a));
          }`,
      });
      st.group = new THREE.Points(g, st.mat);
      st.group.frustumCulled = false;
      s.camera.add(st.group); s.scene.add(s.camera);
      st.t0 = null;
    }
    if (innerWidth >= MIN) build();
    addEventListener('resize', () => { if (innerWidth >= MIN) build(); });
    let ptr = null;
    addEventListener('pointermove', e => { ptr = e; }, { passive: true });
    // single-column hero (≤1020px): the empty space right of the name, from the eyebrow down to the role line
    let slot = null, slotN = 0;
    const heroSlot = () => {
      const h1 = document.querySelector('.hero h1'), eb = document.querySelector('.hero .eyebrow'), role = document.querySelector('.hero .role'), copy = document.querySelector('.hero-copy');
      if (!h1 || !copy) return null;
      const txt = el => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
      const a = txt(h1), b = eb ? txt(eb) : a, c = copy.getBoundingClientRect();
      const top = Math.min(a.top, b.top), bot = role ? role.getBoundingClientRect().bottom : a.bottom;
      return { left: Math.max(a.right, b.right) + 14, right: Math.min(innerWidth - 10, c.right + 8), top: top + scrollY, bot: bot + scrollY };
    };
    addEventListener('resize', () => { slot = null; });
    // scroll → morph progress: hold each section's shape, morph to the next in the last part of the section
    const keys = ['#papers', '#honors', '#evidence', '#experience', '#education', '#toolkit', '#contact'];
    // section positions are measured when the layout changes, not every frame (per-frame layout reads stall slow machines)
    let tops = null, pageH = 0;
    const measure = () => {
      tops = [0, ...keys.map(k => { const el = document.querySelector(k); return el ? el.getBoundingClientRect().top + scrollY : 1e9; })];
      pageH = document.documentElement.scrollHeight;
    };
    new ResizeObserver(() => { tops = null; slot = null; }).observe(document.body);
    const progress = () => {
      if (!tops) measure();
      const y = scrollY + innerHeight * .45;
      if (scrollY >= pageH - innerHeight - 4) return tops.length - 1; // page bottom: final shape
      if (y < tops[1]) return Math.min(1, scrollY / (innerHeight * .75)); // hero: portrait → network as the hero scrolls away
      // each section holds its shape; the morph to the next is centred on the section boundary (works for short sections too)
      let p = 1;
      for (let i = 2; i < tops.length; i++) {
        const span = Math.min(innerHeight * .4, (tops[i] - tops[i - 1]) * .5);
        p += Math.min(1, Math.max(0, (y - (tops[i] - span * .5)) / span));
      }
      return p;
    };
    return (t, dt) => {
      if (!st.group) return;
      const on = innerWidth >= MIN; st.group.visible = on; if (!on) return;
      if (st.t0 === null) st.t0 = t;
      const D = 6, halfH = D * Math.tan(THREE.MathUtils.degToRad(s.camera.fov / 2)), halfW = halfH * s.camera.aspect;
      // portrait in the gutter right of the 1200px content column, scrolling away with the hero
      const gutter = (innerWidth - 1200) / 2;
      let cxPx = innerWidth / 2 + 600 + gutter / 2, hPx = Math.min(innerHeight * .6, gutter * 1.02), cyPx = innerHeight * .45 - scrollY;
      let face = innerWidth >= WIDE;
      if (innerWidth <= 1020) { // single-column hero: fit the portrait beside the name
        if (!slot) slot = heroSlot();
        if (slot) {
          const w = slot.right - slot.left, h = slot.bot - slot.top;
          hPx = Math.min(h * 1.08, w / .8); cxPx = (slot.left + slot.right) / 2; cyPx = (slot.top + slot.bot) / 2 - scrollY;
          face = hPx > 110;
        } else face = false;
      }
      const pscale = Math.max(.05, (hPx / innerHeight) * 2 * halfH / 3.3);
      const u = st.mat.uniforms;
      u.uPOff.value.set((cxPx / innerWidth * 2 - 1) * halfW, -(cyPx / innerHeight * 2 - 1) * halfH, -D);
      u.uPScale.value = pscale;
      u.uFace.value = st.hasFace && face ? 1 : 0;
      // beeswarm in the left gutter, also scrolling away with the hero
      const wh = Math.min(innerHeight * .5, gutter * .9), wy = innerHeight * .48 - scrollY;
      u.uWOff.value.set((gutter / 2 / innerWidth * 2 - 1) * halfW, -(wy / innerHeight * 2 - 1) * halfH, -D);
      u.uWScale.value = Math.max(.05, (wh / innerHeight) * 2 * halfH / 3.3);
      u.uSw.value = innerWidth >= WIDE ? 1 : 0;
      // shapes span most of the viewport width, behind the content
      // section shapes sit centred behind the content, like the DNA-glass version
      u.uSOff.value.set(0, 0, -D);
      st.prog += (progress() - st.prog) * (1 - Math.pow(.02, dt));
      u.uProg.value = st.prog;
      // per-shape size (page order): Papers, Work and Experience sit behind big glass panels, so their shapes
      // are large enough to spill past them; Education, Toolkit, Honors and Contact keep the smaller size
      const BIG = [1, 0, 1, 1, 0, 0, 0], k = Math.min(6, Math.max(0, st.prog - 1)), k0 = Math.floor(k), k1 = Math.min(6, k0 + 1);
      const big = BIG[k0] + (BIG[k1] - BIG[k0]) * (k - k0);
      const fitW = 2 * halfW / 5.2; // narrow / portrait screens: keep shapes within the screen width
      u.uSScale.value = Math.min(innerWidth < 1200 ? .62 + big * .23 : .72 + big * .4, fitW * (big ? 1.12 : .92));
      // gentle sway rather than a full spin, so flat shapes (cap, gear, pages, star) never turn edge-on
      u.uSpin.value = (reduce ? 0 : Math.sin(t * .18) * .45) + (ptr ? (ptr.clientX / innerWidth - .5) * .5 : 0);
      u.uTilt.value = .35 + (ptr ? (ptr.clientY / innerHeight - .5) * .3 : 0);
      u.uIn.value = reduce ? 1 : Math.min(1, (t - st.t0) / 2.8);
      u.uTime.value = reduce ? 0 : t;
      const pr = s.renderer.getPixelRatio();
      u.uPx.value = Math.max(1.1, hPx / 340) * pr;
      u.uDpr.value = pr;
      u.uDim.value = 1;
      if (ptr) st.mouse.lerp(new THREE.Vector2((ptr.clientX / innerWidth * 2 - 1) * halfW, -(ptr.clientY / innerHeight * 2 - 1) * halfH), 1 - Math.pow(.001, dt));
    };
  })();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.5);
  let mx = 0, my = 0, lastMove = -9, target = new THREE.Vector3(99, 0, 99);
  addEventListener('pointermove', e => {
    mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5;
    const p = groundHit(e, s, plane);
    if (p) { target.set(p.x, 0, p.z); lastMove = performance.now() / 1000; }
  }, { passive: true });
  s.update = (t, dt) => {
    mat.uniforms.uPx.value = s.renderer.getPixelRatio();
    mat.uniforms.uTime.value = reduce ? 0 : t;
    mat.uniforms.uMouse.value.lerp(target, 1 - Math.pow(.002, dt));
    const heatT = t - lastMove < 1.6 ? 1 : 0;
    mat.uniforms.uHeat.value += (heatT - mat.uniforms.uHeat.value) * (1 - Math.pow(.05, dt));
    mat.uniforms.uFade.value = Math.max(.12, 1 - scrollY / (innerHeight * .9)) * (innerWidth < 700 ? .3 : .45);
    s.camera.position.x += (mx * .9 - s.camera.position.x) * (1 - Math.pow(.02, dt));
    s.camera.position.y += (2.1 - my * .5 - s.camera.position.y) * (1 - Math.pow(.02, dt));
    s.camera.lookAt(0, .6, 0); // aim higher so the wave horizon sits around the middle of the hero (button level)
    portrait(t, dt); // portrait + beeswarm, one cloud that morphs through the section shapes
  };
}

/* ============== thermal material for solid meshes ============== */
function thermalMat(base, hot = 0, extra = '') {
  return new THREE.ShaderMaterial({
    uniforms: { uBase: { value: base }, uHot: { value: hot }, uTime: { value: 0 }, uAnimal: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */`
      varying vec3 vW; varying vec3 vN; varying vec3 vV;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: THERMAL + /* glsl */`
      uniform float uBase, uHot, uTime; uniform vec3 uAnimal;
      varying vec3 vW; varying vec3 vN; varying vec3 vV;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        float rim = pow(1. - max(dot(vN, vV), 0.), 2.5);
        float h = uBase + uHot * smoothstep(.7, 1.9, vW.x) + rim * .12;
        ${extra}
        h += (hash(floor(vW.xz * 40.) + floor(uTime * 12.)) - .5) * .025;
        gl_FragColor = vec4(thermal(h), 1.);
      }`,
  });
}

/* =========================================================
   2) AniLarm — orbitable thermal car + steerable warm animal
   ========================================================= */
{
  const box = document.getElementById('car3d');
  const s = stage(box.querySelector('canvas'), box);
  s.camera = new THREE.PerspectiveCamera(34, 1, .1, 60);
  const car = new THREE.Group();
  const mats = [];
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); car.add(m); mats.push(mat); return m; };
  // body
  add(new THREE.BoxGeometry(4.2, .78, 1.8, 8, 2, 4), thermalMat(.4, .38), 0, .78, 0);
  // cabin, tapered
  const cabG = new THREE.BoxGeometry(2.3, .72, 1.62, 6, 2, 4);
  const pa = cabG.attributes.position;
  for (let i = 0; i < pa.count; i++) if (pa.getY(i) > 0) { pa.setX(i, pa.getX(i) * .78 - .1); pa.setZ(i, pa.getZ(i) * .9); }
  cabG.computeVertexNormals();
  add(cabG, thermalMat(.33, .1), -.25, 1.52, 0);
  // wheels
  const wG = new THREE.CylinderGeometry(.43, .43, .32, 28); wG.rotateX(Math.PI / 2);
  for (const x of [-1.35, 1.35]) for (const z of [-.86, .86]) add(wG, thermalMat(.27, .12), x, .43, z);
  // exhaust
  const exG = new THREE.CylinderGeometry(.07, .07, .3, 12); exG.rotateZ(Math.PI / 2);
  add(exG, thermalMat(.86), -2.18, .5, .5);
  s.scene.add(car);
  // ground with warm pool under the animal
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(16, 11), thermalMat(.15, 0, `
      h = .13 + .05 * smoothstep(6., 0., length(vW.xz));
      h += .12 * smoothstep(1.4, .2, length((vW.xz - vec2(1.2, 0.)) * vec2(.8, 1.2)));   // warm under the engine
      h += .5 * exp(-dot(vW.xz - uAnimal.xz, vW.xz - uAnimal.xz) / .12);                 // animal heat on the ground
  `));
  ground.rotation.x = -Math.PI / 2; s.scene.add(ground); mats.push(ground.material);
  // animal (warm blob) + glow
  const animal = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(.2, 24, 16), thermalMat(.98)); body.scale.set(1.45, .8, 1); mats.push(body.material);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.11, 20, 14), thermalMat(1)); head.position.set(.27, .06, 0); mats.push(head.material);
  animal.add(body, head, glow(1.1, .9));
  animal.position.set(0, .16, 0);
  s.scene.add(animal);
  s.fit();

  const det = document.getElementById('det'), alertEl = document.getElementById('alert'), label = document.getElementById('thermLabel');
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let theta = .7, phi = 1.12, dragging = null, steer = null, autoT = 0;
  box.addEventListener('pointerdown', e => { dragging = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    if (dragging) {
      theta -= (e.clientX - dragging.x) * .008; phi = Math.min(1.42, Math.max(.55, phi - (e.clientY - dragging.y) * .006));
      dragging = { x: e.clientX, y: e.clientY }; return;
    }
    const p = groundHit(e, s, plane);
    if (p) steer = new THREE.Vector3(Math.max(-4.5, Math.min(4.5, p.x)), .16, Math.max(-2.6, Math.min(2.6, p.z)));
  });
  const stop = () => { dragging = null; };
  box.addEventListener('pointerup', stop); box.addEventListener('pointercancel', stop);
  box.addEventListener('pointerleave', () => { steer = null; });

  const v = new THREE.Vector3(), prev = new THREE.Vector3();
  s.update = (t, dt) => {
    autoT += dt;
    if (!dragging && !reduce) theta += Math.sin(t * .25) * dt * .12;
    const r = 11.5;
    s.camera.position.set(r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi) + .4, r * Math.sin(phi) * Math.cos(theta));
    s.camera.lookAt(0, .45, 0);
    const target = steer || new THREE.Vector3(2.9 * Math.sin(autoT * .42), .16, .55 * Math.sin(autoT * .9));
    prev.copy(animal.position);
    animal.position.lerp(target, 1 - Math.pow(.004, dt));
    const vel = v.subVectors(animal.position, prev);
    if (vel.lengthSq() > 1e-6) animal.rotation.y = Math.atan2(-vel.z, vel.x);
    animal.position.y = .16 + Math.abs(Math.sin(t * 9)) * .025 * Math.min(1, vel.length() * 40);
    mats.forEach(m => { m.uniforms.uTime.value = t; m.uniforms.uAnimal.value.copy(animal.position); });
    // detection box tracks the projected animal
    const under = Math.abs(animal.position.x) < 2.0 && Math.abs(animal.position.z) < .95;
    v.copy(animal.position).project(s.camera);
    const sx = (v.x * .5 + .5) * s.w, sy = (-v.y * .5 + .5) * s.h;
    const size = Math.max(34, Math.min(72, 560 / s.camera.position.distanceTo(animal.position) * (s.w / 560)));
    det.style.transform = `translate(${(sx - size / 2).toFixed(1)}px, ${(sy - size * .55).toFixed(1)}px)`;
    det.style.width = det.style.height = size.toFixed(0) + 'px';
    det.classList.toggle('under', under);
    det.firstElementChild.textContent = under ? 'small animal · under car' : 'small animal';
    alertEl.classList.toggle('on', under);
    label.textContent = under ? 'alert · animal under car' : 'animal detected · safe';
  };
}

/* =========================================================
   3) PIMCO — floating 3D data pipeline
   ========================================================= */
{
  const box = document.getElementById('flow3d');
  const s = stage(box.querySelector('canvas'), box);
  s.camera = new THREE.PerspectiveCamera(36, 1, .1, 60);
  s.camera.position.set(0, .3, 9.6);
  s.scene.add(new THREE.AmbientLight(0xffffff, .55));
  const dl = new THREE.DirectionalLight(0xffd9a8, 1.4); dl.position.set(3, 5, 6); s.scene.add(dl);
  const world = new THREE.Group(); s.scene.add(world);
  const N = {
    data:     { p: [-3.3,  .9,  0],   t: 'data',      s: 'financial' },
    snow:     { p: [-1.0,  .9,  .5],  t: 'Snowflake', s: 'ETL · SQL', hot: true },
    quant:    { p: [ 2.3, 1.5, -.5],  t: 'portfolio', s: 'managers' },
    features: { p: [  .3, -.4,  .7],  t: 'data model', s: 'Power BI datasets' },
    pbi:      { p: [-2.3, -1.8,  .2], t: 'Power BI',  s: 'reports' },
    react:    { p: [ 2.5, -1.6,  .3], t: 'React app', s: 'REST · XMLA' },
  };
  const labels = box.querySelector('.labels');
  const nodeGeo = new THREE.BoxGeometry(1.35, .62, .62);
  const edgeGeo = new THREE.EdgesGeometry(nodeGeo);
  Object.entries(N).forEach(([k, n], i) => {
    const g = new THREE.Group(); g.position.set(...n.p);
    g.add(new THREE.Mesh(nodeGeo, new THREE.MeshStandardMaterial({ color: n.hot ? 0x2a1c10 : 0x17140f, roughness: .35, metalness: .2, emissive: n.hot ? 0x3a1d08 : 0x000000 })));
    g.add(new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0xe8a25a, transparent: true, opacity: n.hot ? 1 : .45 })));
    if (n.hot) { const l = new THREE.PointLight(0xe8a25a, 6, 4); g.add(l); g.add(glow(2.4, .35)); }
    n.g = g; n.phase = i * 1.3; world.add(g);
    const el = document.createElement('div'); el.className = 'lab' + (n.hot ? ' hot' : '');
    el.innerHTML = `<b>${n.t}</b><span>${n.s}</span>`; labels.appendChild(el); n.el = el;
  });
  // financial data → Snowflake ETL → data model → Power BI reports + custom React dashboards (XMLA / REST) → portfolio managers
  const E = [['data', 'snow'], ['snow', 'features'], ['features', 'pbi'], ['features', 'react'], ['pbi', 'quant'], ['react', 'quant']];
  const packetGeo = new THREE.SphereGeometry(.055, 12, 10), packetMat = new THREE.MeshBasicMaterial({ color: 0xf2cf92 });
  const flows = E.map(([a, b], i) => {
    const A = new THREE.Vector3(...N[a].p), B = new THREE.Vector3(...N[b].p);
    const mid = A.clone().add(B).multiplyScalar(.5).add(new THREE.Vector3(0, .35, .9));
    const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)), new THREE.LineDashedMaterial({ color: 0xf1ece4, transparent: true, opacity: .25, dashSize: .08, gapSize: .08 }));
    line.computeLineDistances(); world.add(line);
    const packets = [0, .33, .66].map(o => { const m = new THREE.Mesh(packetGeo, packetMat); m.add(glow(.45, .8)); world.add(m); return { m, o }; });
    return { curve, packets, speed: .22 + (i % 3) * .05 };
  });
  s.fit();
  let rotY = 0, rotX = 0, drag = null, tx = 0, ty = 0;
  box.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    const r = box.getBoundingClientRect();
    tx = ((e.clientX - r.left) / r.width - .5); ty = ((e.clientY - r.top) / r.height - .5);
    if (drag) { rotY += (e.clientX - drag.x) * .008; rotX = Math.max(-.6, Math.min(.6, rotX + (e.clientY - drag.y) * .006)); drag = { x: e.clientX, y: e.clientY }; }
  });
  const end = () => { drag = null; };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  box.addEventListener('pointerleave', () => { tx = ty = 0; });
  const v = new THREE.Vector3();
  s.update = (t, dt) => {
    const k = 1 - Math.pow(.02, dt);
    world.rotation.y += ((reduce ? 0 : Math.sin(t * .3) * .28) + rotY + tx * .4 - world.rotation.y) * k;
    world.rotation.x += (rotX + ty * .25 - world.rotation.x) * k;
    Object.values(N).forEach(n => { n.g.position.y = n.p[1] + (reduce ? 0 : Math.sin(t * 1.1 + n.phase) * .06); });
    flows.forEach(f => f.packets.forEach(p => { f.curve.getPointAt(((reduce ? 0 : t) * f.speed + p.o) % 1, p.m.position); }));
    world.updateMatrixWorld();
    Object.values(N).forEach(n => {
      v.set(0, .62, 0); n.g.localToWorld(v); v.project(s.camera);
      n.el.style.transform = `translate(${((v.x * .5 + .5) * s.w).toFixed(1)}px, ${((-v.y * .5 + .5) * s.h).toFixed(1)}px) translate(-50%, -100%)`;
    });
  };
}

/* =========================================================
   4) AniLarm prototype — animated reconstruction of the device workflow
   ========================================================= */
{
  const box = document.getElementById('proto3d');
  if (box) {
  const s = stage(box.querySelector('canvas'), box);
  const r = s.renderer;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.outputColorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(r);
  s.scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
  s.scene.environmentIntensity = .35;
  s.camera = new THREE.PerspectiveCamera(30, 1, .1, 100);
  s.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x1a120c, .6));
  const key = new THREE.DirectionalLight(0xfff0dc, 1.6); key.position.set(3, 5, 4); s.scene.add(key);
  const rim = new THREE.DirectionalLight(0xe8a25a, .8); rim.position.set(-4, 2, -3); s.scene.add(rim);

  const world = new THREE.Group(); world.position.x = -.55; s.scene.add(world);
  const dev = new THREE.Group(); world.add(dev);
  const dark = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: .45, metalness: .3 });
  dev.add(new THREE.Mesh(new RoundedBoxGeometry(3.4, 2.25, .34, 6, .12), dark));
  // screen
  const SC = document.createElement('canvas'); SC.width = 1024; SC.height = 640;
  const g = SC.getContext('2d');
  const scrTex = new THREE.CanvasTexture(SC); scrTex.colorSpace = THREE.SRGBColorSpace; scrTex.anisotropy = 4;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.875), new THREE.MeshBasicMaterial({ map: scrTex, toneMapped: false }));
  screen.position.z = .171; dev.add(screen);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.875), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: .05, roughness: .05, metalness: 1 }));
  glass.position.z = .175; dev.add(glass);
  const top = new THREE.Mesh(new RoundedBoxGeometry(2.1, .85, .85, 6, .38), new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: .55 }));
  top.position.set(0, 1.5, -.1); dev.add(top);
  const bar = new THREE.Mesh(new RoundedBoxGeometry(.9, .26, .34, 4, .1), dark); bar.position.set(0, 1.1, .08); dev.add(bar);
  // battery pack (white module): charge segments glow in its dark window
  const cellMat = new THREE.MeshBasicMaterial({ color: 0xe8a25a, transparent: true, opacity: .85, toneMapped: false });
  const cells = [0, 1, 2, 3].map(i => { const m = new THREE.Mesh(new THREE.PlaneGeometry(.14, .09), i < 3 ? cellMat : new THREE.MeshBasicMaterial({ color: 0x3a3028 })); m.position.set(-.27 + i * .18, 1.1, .252); dev.add(m); return m; });
  // thermal camera: the black unit clipped to the right side of the case
  const cam = new THREE.Group(); cam.position.set(2.08, .22, -.12); cam.rotation.y = -.12; dev.add(cam);
  const camMat = new THREE.MeshStandardMaterial({ color: 0x101010, roughness: .5, metalness: .25 });
  cam.add(new THREE.Mesh(new RoundedBoxGeometry(.56, .98, .72, 5, .12), camMat));
  const clip = new THREE.Mesh(new RoundedBoxGeometry(.42, .3, .44, 4, .08), dark); clip.position.set(-.3, .5, 0); cam.add(clip);
  const grip = new THREE.Mesh(new RoundedBoxGeometry(.6, .07, .76, 3, .03), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: .9 }));
  [-.28, .3].forEach(y => { const m = grip.clone(); m.position.y = y; cam.add(m); });
  // lens faces the scene (away from the viewer)
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: .1, metalness: .9 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.17, .19, .12, 32), camMat); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, .12, -.41); cam.add(barrel);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(.13, 32), lensMat); lens.rotation.y = Math.PI; lens.position.set(0, .12, -.472); cam.add(lens);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xe8a25a, emissive: 0xe8a25a, emissiveIntensity: .2, roughness: .4 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.15, .016, 12, 40), ringMat); ring.position.set(0, .12, -.474); cam.add(ring);
  // status LED on the side the viewer sees
  const led = new THREE.Mesh(new THREE.CircleGeometry(.035, 16), ringMat); led.position.set(.08, .36, .362); cam.add(led);
  const flash = glow(1.2, 0); flash.position.set(.25, .3, .1); cam.add(flash);
  const cable = new THREE.QuadraticBezierCurve3(new THREE.Vector3(1.9, .4, .1), new THREE.Vector3(1.5, .95, .7), new THREE.Vector3(.75, -.05, .25));
  const pkt = new THREE.Mesh(new THREE.SphereGeometry(.05, 12, 10), new THREE.MeshBasicMaterial({ color: 0xf2cf92 }));
  pkt.add(glow(.5, .9)); pkt.visible = false; world.add(pkt);

  // bluetooth speaker
  const spk = new THREE.Group(); spk.position.set(3.25, -.75, .45); world.add(spk);
  spk.add(new THREE.Mesh(new RoundedBoxGeometry(.72, .95, .55, 5, .14), new THREE.MeshStandardMaterial({ color: 0x1b1814, roughness: .7 })));
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, emissive: 0xe8a25a, emissiveIntensity: 0, roughness: .8 });
  const grille = new THREE.Mesh(new THREE.CircleGeometry(.24, 40), grilleMat); grille.position.z = .278; spk.add(grille);
  const waves = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(.28, .31, 48), new THREE.MeshBasicMaterial({ color: 0xe8a25a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.z = .3; spk.add(m); return m;
  });
  const arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(1.72, -.65, .3), new THREE.Vector3(2.4, -.1, 1.0), new THREE.Vector3(2.95, -.5, .65));
  const arcLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(arc.getPoints(40)), new THREE.LineDashedMaterial({ color: 0xe8a25a, transparent: true, opacity: 0, dashSize: .07, gapSize: .06 }));
  arcLine.computeLineDistances(); world.add(arcLine);
  const bt = [0, .5].map(o => { const m = new THREE.Mesh(new THREE.SphereGeometry(.04, 10, 8), new THREE.MeshBasicMaterial({ color: 0xf2cf92 })); m.add(glow(.4, .8)); m.visible = false; world.add(m); return { m, o }; });

  // soft floor shadow
  const sc = document.createElement('canvas'); sc.width = sc.height = 128;
  { const c = sc.getContext('2d'); const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, 128, 128); }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.45; world.add(shadow);

  // labels
  const labels = box.querySelector('.labels');
  const L = [
    { t: 'battery pack', o: top, p: [0, .5, 0], step: 0 },
    { t: 'thermal camera', o: cam, p: [.15, .62, 0], step: 2 },
    { t: 'Raspberry Pi · detection app', o: dev, p: [0, -1.5, .2], step: 3, below: true },
    { t: 'Bluetooth speaker', o: spk, p: [0, -.62, 0], step: 4, below: true },
  ].map(l => { const el = document.createElement('div'); el.className = 'plab'; el.textContent = l.t; labels.appendChild(el); return { ...l, el }; });

  // timeline
  const LOOP = 14, TL = { press: 1.2, f1: 1.6, f2: 3.0, infer: 4.4, result: 6.4, alert: 6.8, end: 13.2 };
  const stepOf = t => t < TL.press - .2 ? 0 : t < TL.f1 ? 1 : t < TL.infer ? 2 : t < TL.alert ? 3 : 4;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

  // jet colormap thumbnail
  const jet = v => { const f = x => Math.round(255 * clamp(1.5 - Math.abs(4 * v - x))); return `rgb(${f(3)},${f(2)},${f(1)})`; };
  const thumb = (seed) => {
    const c = document.createElement('canvas'); c.width = 220; c.height = 150; const x = c.getContext('2d');
    const im = x.createImageData(220, 150);
    for (let j = 0; j < 150; j++) for (let i = 0; i < 220; i++) {
      const bx = 110 + seed * 18, by = 80;
      const d = Math.hypot((i - bx) / 46, (j - by) / 30), d2 = Math.hypot((i - bx - 38) / 18, (j - by + 26) / 15);
      let v = .18 + .06 * Math.sin(i * .05 + seed) * Math.cos(j * .07) + .72 * Math.exp(-d * d * 1.6) + .55 * Math.exp(-d2 * d2 * 1.8);
      v = clamp(v);
      const rgb = jet(v).match(/\d+/g); const k = (j * 220 + i) * 4;
      im.data[k] = rgb[0]; im.data[k + 1] = rgb[1]; im.data[k + 2] = rgb[2]; im.data[k + 3] = 255;
    }
    x.putImageData(im, 0, 0); return c;
  };
  const thumbs = [thumb(0), thumb(1)];
  const rr = (x, y, w, h, rad) => { g.beginPath(); g.roundRect(x, y, w, h, rad); };
  const LOG = [
    [0, '> Ready.'], [TL.f1, '> Capturing thermal frame 1 …'], [TL.f2, '> Capturing thermal frame 2 …'],
    [TL.infer, '> EfficientNetB0 · on-device inference …'], [TL.result, '> Animal Detected in color_output_0.png', 1],
    [TL.result + .25, '> Animal Detected in color_output_1.png', 1], [TL.alert + .4, '> Alert sent to Bluetooth speaker'],
  ];
  function drawScreen(t) {
    g.fillStyle = '#e9e6e1'; g.fillRect(0, 0, 1024, 640);
    // taskbar
    g.fillStyle = '#d6d1ca'; g.fillRect(0, 0, 1024, 34);
    ['#9a8f84', '#b3a99e', '#8c8379', '#a39a90'].forEach((c, i) => { g.fillStyle = c; rr(14 + i * 34, 8, 20, 18, 4); g.fill(); });
    g.fillStyle = '#6d655d'; g.font = '500 16px ui-monospace, Menlo, Consolas, monospace'; g.textAlign = 'right'; g.fillText('09:41', 1006, 23); g.textAlign = 'left';
    // window
    g.fillStyle = '#fbfaf8'; rr(40, 54, 944, 566, 12); g.fill();
    g.fillStyle = '#efebe5'; rr(40, 54, 944, 44, 12); g.fill(); g.fillRect(40, 84, 944, 14);
    g.fillStyle = '#2b2621'; g.font = '600 20px system-ui, sans-serif'; g.fillText('Animal Detection App', 62, 83);
    // button
    const pressed = t > TL.press && t < TL.press + .35, running = t > TL.press && t < TL.result;
    g.fillStyle = pressed ? '#b9773a' : running ? '#c98b4c' : '#e8a25a'; rr(62, 118, 330, 62, 10); g.fill();
    g.fillStyle = '#1b1006'; g.font = '600 22px system-ui, sans-serif'; g.fillText(running ? 'Running…' : 'Run Animal Detection', 84, 157);
    if (t > TL.press - .15 && t < TL.press + .7) {
      const k = clamp((t - TL.press + .15) / .85);
      g.strokeStyle = `rgba(255,255,255,${(1 - k) * .9})`; g.lineWidth = 4; g.beginPath(); g.arc(227, 149, 10 + k * 60, 0, 7); g.stroke();
      g.fillStyle = `rgba(30,20,10,${(1 - k) * .35})`; g.beginPath(); g.arc(227, 149, 16, 0, 7); g.fill();
    }
    // progress during inference
    if (t > TL.infer && t < TL.result + .6) {
      const k = clamp((t - TL.infer) / (TL.result - TL.infer));
      g.fillStyle = '#ece6de'; rr(420, 140, 540, 14, 7); g.fill();
      g.fillStyle = '#e8a25a'; rr(420, 140, 540 * k, 14, 7); g.fill();
      g.fillStyle = '#6d655d'; g.font = '500 15px ui-monospace, Menlo, Consolas, monospace'; g.fillText(k < 1 ? `inference ${Math.round(k * 100)}%` : 'done', 420, 128);
    }
    // log
    g.fillStyle = '#1a1714'; rr(62, 200, 420, 396, 10); g.fill();
    const lines = LOG.filter(l => t >= l[0]).slice(-8);
    g.font = '500 17px ui-monospace, Menlo, Consolas, monospace';
    lines.forEach((l, i) => { g.fillStyle = l[2] ? '#f2b56b' : '#cfc6ba'; g.fillText(l[1], 80, 236 + i * 44); });
    if ((t * 2 | 0) % 2) { g.fillStyle = '#cfc6ba'; g.fillRect(80, 236 + lines.length * 44 - 15, 10, 18); }
    // thumbnails
    [0, 1].forEach(i => {
      const x = 508, y = 200 + i * 200, w = 440, h = 170, at = i ? TL.f2 + .9 : TL.f1 + .9;
      g.fillStyle = '#ece6de'; rr(x, y, w, h, 10); g.fill();
      const k = clamp((t - at) / .5);
      if (k > 0) {
        g.save(); rr(x, y, w, h, 10); g.clip();
        g.drawImage(thumbs[i], 0, 0, 220, 150 * k, x, y, w, h * k);
        if (t > TL.infer && t < TL.result) { const sy = y + ((t - TL.infer) * 1.4 + i * .5) % 1 * h; g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x, sy, w, 3); }
        g.restore();
        if (t > TL.result + i * .25) {
          const bx = x + 140 + i * 36, by = y + 34;
          g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(bx, by, 200, 112);
          g.fillStyle = '#fff'; g.fillRect(bx, by - 26, 80, 26); g.fillStyle = '#1a1714'; g.font = '600 16px ui-monospace, Menlo, Consolas, monospace'; g.fillText('animal', bx + 8, by - 7);
        }
      }
      g.fillStyle = '#6d655d'; g.font = '500 14px ui-monospace, Menlo, Consolas, monospace';
      if (k > 0) g.fillText(`color_output_${i}.png`, x + 4, y + h + 20);
    });
    scrTex.needsUpdate = true;
  }

  // step rail + controls
  const steps = [...document.querySelectorAll('#protoSteps li')];
  let lt = 0, lastStep = -1, lastDraw = -1;
  steps.forEach(li => li.addEventListener('click', () => { lt = +li.dataset.t; }));
  document.getElementById('protoReplay')?.addEventListener('click', () => { lt = 0; });

  let drag = null, oth = 0, oph = 0, hx = 0, hy = 0;
  box.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    const b = box.getBoundingClientRect(); hx = (e.clientX - b.left) / b.width - .5; hy = (e.clientY - b.top) / b.height - .5;
    if (drag) { oth = clamp(oth - (e.clientX - drag.x) * .006, -1.1, 1.1); oph = clamp(oph + (e.clientY - drag.y) * .004, -.35, .5); drag = { x: e.clientX, y: e.clientY }; }
  });
  const end = () => { drag = null; };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  box.addEventListener('pointerleave', () => { hx = hy = 0; });

  s.fit();
  const v = new THREE.Vector3(), look = new THREE.Vector3(0, .1, 0), lookT = new THREE.Vector3();
  let th = 0, ph = .12, rad = 8.6, wasNarrow = false;
  s.update = (T, dt) => {
    lt = (lt + dt) % LOOP;
    const t = lt, st = stepOf(t);
    const narrow = s.w / s.h < 1.3;
    if (narrow !== wasNarrow) { // pull the side parts in on tall/narrow stages
      spk.position.x = narrow ? 3.0 : 3.25; wasNarrow = narrow;
    }
    // camera focus per step
    const fth = st === 2 ? .45 : st === 4 ? .25 : 0, frad = (st === 3 ? .85 : 1) * (narrow ? 10.2 : 8.6);
    lookT.set(st === 2 ? .9 : st === 4 ? .5 : 0, st === 3 ? .25 : .1, 0);
    const k = 1 - Math.pow(.15, dt);
    th += (fth + oth + hx * .25 + (reduce ? 0 : Math.sin(T * .25) * .08) - th) * k;
    ph += (.12 + oph + hy * .12 - ph) * k;
    rad += (frad - rad) * k; look.lerp(lookT, k);
    s.camera.position.set(Math.sin(th) * Math.cos(ph) * rad, Math.sin(ph) * rad + .3, Math.cos(th) * Math.cos(ph) * rad).add(look);
    s.camera.lookAt(look);
    dev.position.y = reduce ? 0 : Math.sin(T * .9) * .04;

    cellMat.opacity = .55 + .35 * (.5 + .5 * Math.sin(T * 2.2));
    // capture: camera LED/flash + frame packet into the Pi
    const fl = Math.max(Math.exp(-Math.pow((t - TL.f1 - .1) * 6, 2)), Math.exp(-Math.pow((t - TL.f2 - .1) * 6, 2)));
    flash.material.opacity = fl * .9; ringMat.emissiveIntensity = .2 + (st === 2 ? .8 + .4 * Math.sin(T * 8) : 0) + fl * 2;
    const pp = [TL.f1 + .15, TL.f2 + .15].map(a => (t - a) / .75).find(x => x > 0 && x < 1);
    pkt.visible = pp !== undefined; if (pkt.visible) cable.getPointAt(pp, pkt.position);

    // alert: speaker pulse, sound rings, BT packets
    const on = t > TL.alert && t < TL.end;
    const ak = on ? clamp((t - TL.alert) / .3) * clamp((TL.end - t) / .5) : 0;
    arcLine.material.opacity = ak * .8;
    bt.forEach(b => { b.m.visible = on; if (on) arc.getPointAt(((t - TL.alert) * .9 + b.o) % 1, b.m.position); });
    grilleMat.emissiveIntensity = ak * (.6 + .5 * Math.sin(T * 14));
    spk.scale.setScalar(1 + ak * .03 * Math.sin(T * 28));
    waves.forEach((w, i) => { const p = ((t - TL.alert) * .7 + i / 3) % 1; w.scale.setScalar(1 + p * 2.6); w.material.opacity = on ? ak * (1 - p) * .8 : 0; });

    // screen (throttled to ~30 fps)
    if (Math.abs(t - lastDraw) > .033) { drawScreen(t); lastDraw = t; }

    // step rail
    if (st !== lastStep) { steps.forEach((li, i) => { li.classList.toggle('on', i + 1 === st); li.classList.toggle('done', i + 1 < st); }); lastStep = st; dispatchEvent(new CustomEvent('proto:step', { detail: st })); }
    const bounds = [TL.press - .2, TL.f1, TL.infer, TL.alert, TL.end];
    steps.forEach((li, i) => li.style.setProperty('--p', (clamp((t - bounds[i]) / (bounds[i + 1] - bounds[i])) * 100).toFixed(1) + '%'));

    // labels
    world.updateMatrixWorld();
    L.forEach(l => {
      v.set(...l.p); l.o.localToWorld(v); v.project(s.camera);
      l.el.style.transform = `translate(${((v.x * .5 + .5) * s.w).toFixed(1)}px, ${((-v.y * .5 + .5) * s.h).toFixed(1)}px) translate(-50%, ${l.below ? '0' : '-100%'})`;
      l.el.classList.toggle('on', l.step === st);
    });
  };
  }
}

/* ---------- one loop for every stage ---------- */
let last = performance.now(), T = 0, fT = 0, fN = 0, warm = 0;
function setTier(t) {
  tier = t; sessionStorage.setItem('eh-tier', t); markTier();
  scenes.forEach(s => { s.renderer.setPixelRatio(PR()); s.fit(); });
}
function loop(now) {
  const raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now; T += dt;
  for (const s of scenes) {
    if (!s.visible || !s.update) continue;
    s.update(T, dt);
    s.renderer.render(s.scene, s.camera);
  }
  // frame-rate watch: skip the first seconds (loading) and long gaps (hidden tab), then judge every ~2.5 s
  if (raw < .25 && document.visibilityState === 'visible' && (warm += raw) > 3) {
    fT += raw; fN++;
    if (fT > 2.5) { if (fN / fT < 45 && tier > 0) { setTier(tier - 1); warm = 1.5; } fT = 0; fN = 0; }
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
