// A 3D fretting hand on the first frets of the neck. It moves from one chord shape to the next.
// Three.js draws it, and loads only when the Chord screen first opens.

import { INSTRUMENTS } from './instruments.js';

export const FINGER_COLOURS = ['', '#ffc93c', '#4fd6c4', '#ff7aa8', '#9db8ff'];
export const VIEWS = ['Mirror', 'Your eyes', 'Teacher', 'Side'];

let T;                                         // three.js
function loadThree() {
  if (window.THREE) return Promise.resolve(window.THREE);
  return new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/three.min.js', import.meta.url);
    s.onload = () => done(window.THREE);
    s.onerror = fail;
    document.head.append(s);
  });
}
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);

const KNUCKLE = [0, -2.5, -0.8, 0.9, 2.5];     // where each finger starts, along the neck from the middle of the hand
const BONES = [0, [4.5, 2.9, 2.2], [4.9, 3.2, 2.3], [4.6, 3, 2.3], [3.7, 2.3, 1.9]];

// Where each finger presses, by finger number: { 1: { string, fret } }
export function shape(instrument, name) {
  const { frets, fingers } = INSTRUMENTS[instrument].chords[name], out = {};
  fingers.forEach((f, i) => { if (f) out[f] = { string: i, fret: frets[i] }; });
  return out;
}
export const stays = (a, b) => !!a && !!b && a.string === b.string && a.fret === b.fret;

export async function makeHand(stage) {
  T = await loadThree();
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 1, 200);
  scene.add(new T.HemisphereLight(0xfff2e6, 0x6b5f98, 0.75));
  const sun = new T.DirectionalLight(0xffffff, 0.85);
  sun.position.set(-4, 16, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 3; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16, far: 60 });
  scene.add(sun);

  const linear = c => new T.Color(c).convertSRGBToLinear();
  const mat = (c, r = 0.6, m = 0) => new T.MeshStandardMaterial({ color: linear(c), roughness: r, metalness: m });
  const skin = mat('#c58560', 0.62);
  let root = null, name = '', half = 3, gap = 0.95, scale = 65, n = 6, count = 0, fingers = [], wires = [], letters = [], palm, thumb, cache = {}, pathKey = '';
  let view = 0, yaw = 0, pitch = 0;

  // ---------- Where things are ----------

  const fretX = f => scale * (1 - 2 ** (-f / 12));
  const stringY = i => ((n - 1) / 2 - i) * gap;
  // Everything the hand needs to know about one chord.
  function chord(c) {
    if (cache[c]) return cache[c];
    const s = shape(name, c), at = [];
    let x = 0, y = 0, k = 0;
    for (const f in s) {
      const { string, fret } = s[f];
      // Two fingers at one fret stand side by side.
      const beside = Object.keys(s).filter(g => g !== f && s[g].fret === fret), shift = beside.length ? (beside.some(g => g < f) ? 0.2 : -0.7) : 0;
      at[f] = V(fretX(fret - 1) * 0.32 + fretX(fret) * 0.68 + shift * scale / 65, stringY(string), 0.72);
      x += at[f].x - KNUCKLE[f]; y += at[f].y; k++;
    }
    x /= k; y = -half - 2 + clamp(y / k * 0.45, -0.5, 0.7);
    for (let f = 1; f < 5; f++) at[f] = at[f] || (f === 4 ? V(x + 3.6, -0.9, 2.5) : V(x + KNUCKLE[f] - 0.3, -0.4, 2.1));
    return (cache[c] = { s, at, x, y });
  }
  function tip(A, B, f, p) {
    const a = A.at[f].clone(), b = B.at[f];
    if (stays(A.s[f], B.s[f])) return a.lerp(b, ease(p));
    const lift = A.s[f] && B.s[f] ? (A.s[f].fret === B.s[f].fret ? 0.7 : 1.15) : 0.35;
    a.lerp(b, ease(clamp((p - 0.12) / 0.72)));
    a.z += lift * Math.sin(Math.PI * p);
    return a;
  }

  // ---------- Soft tubes for fingers, thumb and palm ----------

  const M = 18;
  function tube(rings) {
    const g = new T.BufferGeometry(), ix = [];
    for (const k of ['position', 'normal']) g.setAttribute(k, new T.BufferAttribute(new Float32Array(rings * M * 3), 3));
    for (let i = 0; i < rings - 1; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M; ix.push(a, a + M, b, b, a + M, b + M); }
    g.setIndex(ix);
    const o = new T.Mesh(g, skin);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    o.userData.rings = rings;
    root.add(o);
    return o;
  }
  function bend(o, points, radius) {
    const { rings } = o.userData, curve = new T.CatmullRomCurve3(points, false, 'centripetal'), P = o.geometry.attributes.position, N = o.geometry.attributes.normal, len = curve.getLength();
    for (let i = 0; i < rings; i++) {
      const e = 1 - i / (rings - 1), u = clamp(1 - e * e * 0.35 - e * 0.65);
      const p = curve.getPointAt(u), t = curve.getTangentAt(u), s = V(1, 0, 0);
      s.addScaledVector(t, -s.dot(t)).normalize();
      const b = V().crossVectors(s, t), [ra, rb] = radius(u, len), round = Math.max(0, 1 - (1 - u) * len / rb);
      for (let j = 0; j < M; j++) {
        const q = j / M * Math.PI * 2, x = Math.cos(q), y = Math.sin(q);
        const w = V().addScaledVector(s, x * rb).addScaledVector(b, y * ra).normalize().addScaledVector(t, round * 2).normalize();
        P.setXYZ(i * M + j, p.x + s.x * x * ra + b.x * y * rb, p.y + s.y * x * ra + b.y * y * rb, p.z + s.z * x * ra + b.z * y * rb);
        N.setXYZ(i * M + j, w.x, w.y, w.z);
      }
    }
    P.needsUpdate = N.needsUpdate = true;
  }
  const dome = (u, len, r) => { const d = (1 - u) * len; return d < r ? Math.sqrt(Math.max(0, 1 - (1 - d / r) ** 2)) : 1; };

  function sign(text, colour, size, back) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), depthTest: false }));
    s.scale.set(size, size, 1);
    s.renderOrder = 9;
    s.put = (t, col, bg) => {
      const g = c.getContext('2d');
      g.clearRect(0, 0, 96, 96);
      if (bg) { g.fillStyle = bg; g.beginPath(); g.arc(48, 48, 44, 0, 7); g.fill(); }
      g.fillStyle = col; g.font = '700 64px Atkinson, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, 48, 52);
      s.material.map.needsUpdate = true;
    };
    s.put(text, colour, back);
    root.add(s);
    return s;
  }

  // ---------- The neck ----------

  function setInstrument(which) {
    if (which === name) return;
    name = which; cache = {}; pathKey = '';
    if (root) { scene.remove(root); root.traverse(o => { o.geometry?.dispose(); if (o.material && o.material !== skin) { o.material.map?.dispose(); o.material.dispose(); } }); }
    root = new T.Group();
    scene.add(root);
    const { strings } = INSTRUMENTS[name];
    n = strings.length; gap = n === 6 ? 0.95 : 1.15; scale = n === 6 ? 65 : 50;
    const wide = (n - 1) * gap + 1.25, long = 27;
    half = wide / 2;
    const box = (w, h, d, x, z, m) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, 0, z); o.receiveShadow = true; root.add(o); };
    box(long, wide, 0.6, long / 2, -0.3, mat('#54301f', 0.75));
    box(long + 6, wide - 0.1, 1.9, long / 2 - 3, -1.5, mat('#c98a4b'));
    box(9, wide + 1.4, 1.3, -5, -1.1, mat('#7a4526'));
    box(0.5, wide, 0.95, -0.2, 0.02, mat('#f4ead6'));
    const back = new T.CylinderGeometry(half - 0.05, half - 0.05, long + 6, 48);
    back.rotateZ(Math.PI / 2); back.scale(1, 1, 0.6);
    const b = new T.Mesh(back, mat('#c98a4b'));
    b.position.set(long / 2 - 3, 0, -2.35);
    root.add(b);
    for (let f = 1; f < 12 && fretX(f) < long; f++) {
      const o = new T.Mesh(new T.CylinderGeometry(0.11, 0.11, wide, 10), mat('#e6e3df', 0.3, 0.5));
      o.position.set(fretX(f), 0, 0.05); o.castShadow = true;
      root.add(o);
    }
    for (const f of n === 6 ? [3, 5, 7] : [5, 7, 10]) {
      const d = new T.Mesh(new T.CircleGeometry(0.38, 28), mat('#f0e6d8'));
      d.position.set((fretX(f) + fretX(f - 1)) / 2, 0, 0.012); d.receiveShadow = true;
      root.add(d);
    }
    wires = strings.map((s, i) => {
      const r = n === 6 ? 0.108 - i * 0.013 : 0.06, colour = n === 6 && i < 3 ? '#d9a566' : '#f1f1f1';
      const o = new T.Mesh(new T.CylinderGeometry(r, r, long + 8, 10), mat(colour, 0.35, 0.4));
      o.rotation.z = Math.PI / 2; o.position.set(long / 2 - 4, stringY(i), 0.32); o.castShadow = true;
      o.userData.colour = linear(colour);
      root.add(o);
      return o;
    });
    letters = strings.map((s, i) => { const l = sign(s.note, '#fff', 1.05); l.position.set(-1.5, stringY(i), 0.7); return l; });
    for (let f = 1; f < 6; f++) sign(f, '#fff', 1.25).position.set((fretX(f) + fretX(f - 1)) / 2, half + 0.75, 0.2);
    palm = tube(30); thumb = tube(26);
    count = Math.max(3, ...Object.values(INSTRUMENTS[name].chords).flatMap(c => c.fingers));
    fingers = [1, 2, 3, 4].map(f => {
      const nail = new T.Mesh(new T.SphereGeometry(1, 20, 14), mat(f <= count ? FINGER_COLOURS[f] : '#e0ab8c', 0.35)), it = { body: tube(44), nail };
      root.add(nail);
      if (f > count) return it;
      const paint = () => new T.MeshBasicMaterial({ color: linear(FINGER_COLOURS[f]), transparent: true, side: 2, depthWrite: false });
      it.label = sign(f, '#1c1330', 1.05, FINGER_COLOURS[f]);
      it.ring = new T.Mesh(new T.RingGeometry(0.5, 0.68, 36), paint());
      it.path = new T.Mesh(new T.BufferGeometry(), paint());
      root.add(it.ring, it.path);
      return it;
    });
    look();
  }

  // ---------- The hand, part way (p, 0 to 1) from chord a to chord b ----------

  function pose(a, b, p, hint) {
    const A = chord(a), B = chord(b), e = ease(p), x = A.x + (B.x - A.x) * e, y = A.y + (B.y - A.y) * e, h = half - 3;
    bend(palm, [V(x + 3.6, y - 15, -6), V(x + 2, y - 8.5, -4), V(x + 0.6, y - 3.6, -2), V(x, y - 0.1, -0.2), V(x, y + 0.9, 0.15)], (u, len) => {
      const c = dome(u, len, 1.5), w = 2.3 + 1.2 * ease(clamp((u - 0.25) / 0.45));
      return [w * (0.35 + 0.65 * c) * (u > 0.999 ? 0.01 : 1), (1.75 - 0.55 * u) * c + 0.001];
    });
    bend(thumb, [V(x - 0.6, y - 3.4, -2.6), V(x - 2.4, -5.8 - h, -4.2), V(x - 2.6, -2.4 - h * 0.5, -5.2), V(x - 2.2, 0.6 + h * 0.3, -5.2), V(x - 1.9, 3 + h, -4.6)], (u, len) => {
      const r = 1.2 - 0.35 * u, c = dome(u, len, r) + 0.001;
      return [r * c, r * 0.85 * c];
    });
    const key = name + a + '>' + b, fresh = key !== pathKey;
    pathKey = key;
    fingers.forEach((it, i) => {
      const f = i + 1, end = tip(A, B, f, p), [l1, l2, l3] = BONES[f], from = V(x + KNUCKLE[f], y - [0, 0.15, 0, 0, 0.5][f], 0.1), size = f === 4 ? 0.84 : 1;
      const up = V((from.x - end.x) * 0.07, -0.62, 1).normalize(), last = end.clone().addScaledVector(up, l3 - 0.4);
      let d = last.clone().sub(from), far = d.length();
      const most = l1 + l2 - 0.12;
      if (far > most) { from.addScaledVector(d, (far - most) / far); d = last.clone().sub(from); far = d.length(); }
      const dir = d.clone().normalize(), along = (l1 * l1 - l2 * l2 + far * far) / (2 * far), high = Math.sqrt(Math.max(0, l1 * l1 - along * along)), out = V(0, -0.45, 1);
      out.addScaledVector(dir, -out.dot(dir)).normalize();
      const mid = from.clone().addScaledVector(dir, along).addScaledVector(out, high);
      bend(it.body, [from.clone().add(V(0, -1.3, -0.5)), from, mid.clone().lerp(from, 0.13), mid.clone().lerp(last, 0.15), last, end.clone().addScaledVector(up, -0.42)], (u, len) => {
        const bump = (c, w) => Math.exp(-(((u - c) / w) ** 2)), r = size * (0.86 - 0.3 * u + 0.07 * bump(0.56, 0.07) + 0.03 * bump(0.8, 0.05)), c = dome(u, len, 0.5) + 0.001;
        return [r * c, r * 0.94 * c];
      });
      const back = V().crossVectors(up, V(1, 0, 0));
      if (back.y < 0) back.negate();
      back.normalize();
      it.nail.position.copy(end).addScaledVector(up, 0.42).addScaledVector(back, 0.5 * size);
      it.nail.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V().crossVectors(up, back).normalize(), up, back));
      it.nail.scale.set(0.37 * size, 0.56 * size, 0.16);
      if (!it.label) return;
      it.label.position.copy(mid).lerp(last, 0.35).addScaledVector(back, 0.7);
      const moves = a !== b && !!B.s[f] && !stays(A.s[f], B.s[f]), show = p > 0 ? 1 : hint;
      it.ring.visible = moves && show > 0 && p < 1;
      it.ring.position.set(B.at[f].x, B.at[f].y, 0.42);
      it.ring.material.opacity = show;
      it.path.visible = moves && show > 0;
      it.path.material.opacity = 0.8 * show;
      if (fresh) {
        it.path.geometry.dispose();
        const line = Array.from({ length: 25 }, (_, k) => tip(A, B, f, k / 24).add(V(0, 0, 0.15)));
        it.path.geometry = moves ? new T.TubeGeometry(new T.CatmullRomCurve3(line), 30, 0.07, 8) : new T.BufferGeometry();
      }
    });
  }

  // ---------- Where you look from ----------

  const EYES = [
    [1, [5.6, 3, 29], [7, -1.6, 0], [0, 1, 0]],
    [-1, [-7, 20, 19], [-7, -0.6, 0.8], [0, 0, 1]],
    [-1, [-5.6, 3, 29], [-7, -1.6, 0], [0, 1, 0]],
    [1, [-15, 7, 17], [6, -0.8, 1], [0, 1, 0]],
  ];
  let turns = 0;                               // goes up whenever the picture must be drawn again
  function look() {
    turns++;
    const [side, from, to, upward] = EYES[view], w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h || !root) return;
    root.scale.x = side;                       // the mirror shows the guitar the other way round
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const at = V(...to), up = V(...upward), d = V(...from).sub(at).multiplyScalar(Math.max(1, 1.45 / cam.aspect));
    d.applyAxisAngle(up, yaw);
    d.applyAxisAngle(V().crossVectors(up, d).normalize(), pitch);
    cam.up.copy(up);
    cam.position.copy(at).add(d);
    cam.lookAt(at);
  }
  let grab = null;
  stage.addEventListener('pointerdown', e => { grab = [e.clientX, e.clientY, yaw, pitch]; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', e => {
    if (!grab) return;
    yaw = clamp(grab[2] - (e.clientX - grab[0]) * 0.006, -1.1, 1.1);
    pitch = clamp(grab[3] - (e.clientY - grab[1]) * 0.005, -0.7, 0.7);
    look();
  });
  for (const k of ['pointerup', 'pointercancel']) stage.addEventListener(k, () => { grab = null; });
  new ResizeObserver(look).observe(stage);

  return {
    setInstrument,
    turned: () => turns,
    setView(v) { view = v; yaw = pitch = 0; look(); },
    // Strings to leave out get a cross in place of their letter.
    setChord(c) { INSTRUMENTS[name].strings.forEach((s, i) => { const skip = INSTRUMENTS[name].chords[c].frets[i] < 0; letters[i].put(skip ? '×' : s.note, skip ? '#ff9d8a' : '#fff'); }); },
    // marks: 'now' for the string to pluck, 'ok' for one that rang. shake: 0 to 1, how much the strings move.
    draw({ from, to, p = 0, hint = 0, marks = [], shake = 0 }) {
      pose(from, to, p, hint);
      const t = performance.now(), { frets } = INSTRUMENTS[name].chords[from];
      wires.forEach((w, i) => {
        const now = marks[i] === 'now', amount = now ? 0.05 : frets[i] < 0 ? 0 : shake * 0.07;
        w.position.y = stringY(i) + amount * Math.sin(t * 0.09 + i * 2);
        w.scale.x = w.scale.z = now ? 1.7 : 1;
        w.material.color.copy(now ? linear('#ff3355') : marks[i] === 'ok' ? linear('#3ddc84') : w.userData.colour);
      });
      renderer.render(scene, cam);
    },
  };
}
