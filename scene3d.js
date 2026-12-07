/* Explainable Hire 3D — WebGL scenes (Three.js):
   1) hero thermal terrain that heats under the cursor
   2) AniLarm: orbitable thermal car with a steerable warm animal + tracked detection box
   3) PIMCO: floating 3D data pipeline with packets flowing along curves
   If this module fails to load, app.js keeps running the 2D versions. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = innerWidth < 700;
const fine = matchMedia('(pointer: fine)').matches;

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
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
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
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.5);
  let mx = 0, my = 0, lastMove = -9, target = new THREE.Vector3(99, 0, 99);
  addEventListener('pointermove', e => {
    mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5;
    const p = groundHit(e, s, plane);
    if (p) { target.set(p.x, 0, p.z); lastMove = performance.now() / 1000; }
  }, { passive: true });
  s.update = (t, dt) => {
    mat.uniforms.uTime.value = reduce ? 0 : t;
    mat.uniforms.uMouse.value.lerp(target, 1 - Math.pow(.002, dt));
    const heatT = t - lastMove < 1.6 ? 1 : 0;
    mat.uniforms.uHeat.value += (heatT - mat.uniforms.uHeat.value) * (1 - Math.pow(.05, dt));
    mat.uniforms.uFade.value = Math.max(.16, 1 - scrollY / (innerHeight * .9)) * (innerWidth < 700 ? .4 : .72);
    s.camera.position.x += (mx * .9 - s.camera.position.x) * (1 - Math.pow(.02, dt));
    s.camera.position.y += (2.1 - my * .5 - s.camera.position.y) * (1 - Math.pow(.02, dt));
    s.camera.lookAt(0, -.4, 0);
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
    quant:    { p: [ 2.3, 1.5, -.5],  t: 'quant',     s: 'models' },
    features: { p: [  .3, -.4,  .7],  t: 'features',  s: 'extraction' },
    pbi:      { p: [-2.3, -1.8,  .2], t: 'Power BI',  s: '−35% manual' },
    react:    { p: [ 2.5, -1.6,  .3], t: 'React',     s: 'dashboard' },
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
  const E = [['data', 'snow'], ['snow', 'quant'], ['snow', 'features'], ['features', 'pbi'], ['features', 'react'], ['features', 'quant']];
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
let last = performance.now(), T = 0;
function loop(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt;
  for (const s of scenes) {
    if (!s.visible || !s.update) continue;
    s.update(T, dt);
    s.renderer.render(s.scene, s.camera);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
