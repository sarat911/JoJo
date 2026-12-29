// Drawing tools shared by the two hands: three.js, a stage with light, and soft tubes for fingers.

let T;                                         // three.js
export function loadThree() {
  if (window.THREE) return Promise.resolve(T = window.THREE);
  return new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/three.min.js', import.meta.url);
    s.onload = () => done(T = window.THREE);
    s.onerror = fail;
    document.head.append(s);
  });
}
export const V = (x, y, z) => new T.Vector3(x, y, z);
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = t => t * t * (3 - 2 * t);

// ---------- Soft tubes for fingers, thumb and palm ----------

const M = 18;
export function tube(root, rings, skin) {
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
export function bend(o, points, radius) {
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
export const dome = (u, len, r) => { const d = (1 - u) * len; return d < r ? Math.sqrt(Math.max(0, 1 - (1 - d / r) ** 2)) : 1; };

export function sign(root, text, colour, size, back) {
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

// ---------- A lit stage you can turn by dragging ----------

// eyes: for each view, [side, camera, target, up]. side -1 turns the mirror picture into the real one.
export function makeStage(box, eyes) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  box.prepend(renderer.domElement);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 1, 200);
  scene.add(new T.HemisphereLight(0xfff2e6, 0x6b5f98, 0.75));
  const sun = new T.DirectionalLight(0xffffff, 0.85);
  sun.position.set(-4, 16, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 3; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16, far: 60 });
  scene.add(sun);
  let root = null, view = 0, yaw = 0, pitch = 0, grab = null;
  const stage = {
    turns: 0,                                  // goes up whenever the picture must be drawn again
    fresh(keep) {
      if (root) { scene.remove(root); root.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) if (m !== keep) { m.map?.dispose(); m.dispose(); } }); }
      root = new T.Group();
      scene.add(root);
      return root;
    },
    setView(v) { view = v; yaw = pitch = 0; stage.look(); },
    look() {
      stage.turns++;
      const [side, from, to, upward] = eyes[view], w = box.clientWidth, h = box.clientHeight;
      if (!w || !h || !root) return;
      root.scale.x = side;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      const at = V(...to), up = V(...upward), d = V(...from).sub(at).multiplyScalar(Math.max(1, 1.45 / cam.aspect));
      d.applyAxisAngle(up, yaw);
      d.applyAxisAngle(V().crossVectors(up, d).normalize(), pitch);
      cam.up.copy(up);
      cam.position.copy(at).add(d);
      cam.lookAt(at);
    },
    render() { renderer.render(scene, cam); },
  };
  box.addEventListener('pointerdown', e => { grab = [e.clientX, e.clientY, yaw, pitch]; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    if (!grab) return;
    yaw = clamp(grab[2] - (e.clientX - grab[0]) * 0.006, -1.1, 1.1);
    pitch = clamp(grab[3] - (e.clientY - grab[1]) * 0.005, -0.7, 0.7);
    stage.look();
  });
  for (const k of ['pointerup', 'pointercancel']) box.addEventListener(k, () => { grab = null; });
  new ResizeObserver(stage.look).observe(box);
  return stage;
}

export const linear = c => new T.Color(c).convertSRGBToLinear();
export const mat = (c, r = 0.6, m = 0) => new T.MeshStandardMaterial({ color: linear(c), roughness: r, metalness: m });
