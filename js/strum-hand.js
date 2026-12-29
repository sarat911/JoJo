// The strumming hand over the sound hole. It swings like a pendulum, down on the beats and up between them,
// and only touches the strings where the pattern says so.

import { INSTRUMENTS } from './instruments.js';
import { V, bend, clamp, dome, ease, linear, loadThree, makeStage, mat, sign, tube } from './soft.js';

export const STRUM_VIEWS = ['Mirror', 'Your eyes', 'Teacher'];
const EYES = [
  [1, [1.6, 0.4, 30], [1.6, 1, 0], [0, 1, 0]],
  [-1, [-1.6, 20, 21], [-1.6, 1.6, 0], [0, 0, 1]],
  [-1, [-1.6, 0.4, 30], [-1.6, 1, 0], [0, 1, 0]],
];
const LIFT = 2.1;                              // how far the hand clears the strings on a miss

export async function makeStrumHand(box) {
  const T = await loadThree(), stage = makeStage(box, EYES), skin = mat('#c58560', 0.62);
  let root, name = '', n = 6, gap = 1.05, wires = [], letters = [], parts = {}, swing = 5;
  const stringY = i => ((n - 1) / 2 - i) * gap;

  function setInstrument(which) {
    if (which === name) return;
    name = which;
    root = stage.fresh(skin);
    const { strings } = INSTRUMENTS[name], small = strings.length === 4 ? 0.8 : 1;
    n = strings.length; gap = n === 6 ? 1.05 : 1.3;
    const wide = (n - 1) * gap;
    swing = wide / 2 + 2;
    const add = (g, m, x, y, z) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; root.add(o); return o; };
    // The body: a narrow waist between a small and a large round.
    const line = [[-13, 0], [-12, 5.6], [-7, 8.4], [-1, 7.2], [3, 7], [9, 10], [17, 10.4], [23, 6], [24.5, 0]], edge = [...line, ...line.slice(1, -1).reverse().map(([x, y]) => [x, -y])];
    const plate = new T.Shape(new T.CatmullRomCurve3(edge.map(([x, y]) => V(x * small, y * small, 0)), true).getPoints(90).map(p => new T.Vector2(p.x, p.y)));
    const body = new T.ExtrudeGeometry(plate, { depth: 3, bevelEnabled: false });
    root.add(Object.assign(new T.Mesh(body, [mat(n === 6 ? '#dba463' : '#b9743c', 0.55), mat('#7a4526')]), { receiveShadow: true }).translateZ(-4));
    const hole = 3.7 * small;
    add(new T.CircleGeometry(hole, 60), mat('#1d0f0a', 1), -1, 0, -0.98);
    add(new T.RingGeometry(hole + 0.12, hole + 0.6, 60), mat('#5b2f1b'), -1, 0, -0.97);
    add(new T.RingGeometry(hole + 0.75, hole + 0.88, 60), mat('#f4ead6'), -1, 0, -0.97);
    add(new T.BoxGeometry(20, wide + 1.2, 1.2), mat('#54301f', 0.75), -15.6, 0, -0.5);
    add(new T.BoxGeometry(1.6, wide + 4, 0.9), mat('#3d2116', 0.7), 13 * small, 0, -0.6).castShadow = true;
    add(new T.BoxGeometry(0.3, wide + 0.8, 0.5), mat('#f4ead6'), 12.7 * small, 0, 0.05);
    for (const x of [-7, -8.6, -10.3, -12.1]) add(new T.BoxGeometry(0.14, wide + 1.2, 0.12), mat('#e6e3df', 0.3, 0.5), x, 0, 0.13);
    wires = strings.map((s, i) => {
      const r = n === 6 ? 0.115 - i * 0.013 : 0.07, long = 13 * small + 25;
      const o = add(new T.CylinderGeometry(r, r, long, 10), mat(n === 6 && i < 3 ? '#a8652a' : '#f6f6f6', 0.35, 0.4), 13 * small - long / 2, stringY(i), 0.36);
      o.rotation.z = Math.PI / 2; o.castShadow = true;
      return o;
    });
    letters = strings.map((s, i) => { const l = sign(root, s.note, '#fff', 1.15); l.position.set(-9.45, stringY(i), 0.9); return l; });
    const nail = c => { const o = new T.Mesh(new T.SphereGeometry(1, 20, 14), mat(c, 0.35)); root.add(o); return o; };
    parts = { arm: tube(root, 34, skin), thumb: tube(root, 34, skin), fingers: [0, 1, 2, 3].map(() => tube(root, 36, skin)), thumbNail: nail('#ff9d5c'), nail: nail('#ffc93c') };
    const tri = new T.Shape([new T.Vector2(-0.62, 1.1), new T.Vector2(0.62, 1.1), new T.Vector2(0.1, -0.35), new T.Vector2(-0.1, -0.35)]);
    parts.pick = new T.Mesh(new T.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.03, bevelSegments: 3 }), mat('#37e0c8', 0.35));
    parts.pick.castShadow = true;
    // The arrow beside the hand: which way it is going, solid only when it plays.
    parts.arrow = new T.Group();
    const glow = parts.glow = new T.MeshBasicMaterial({ color: linear('#ffc93c'), transparent: true });
    const stem = new T.Mesh(new T.CylinderGeometry(0.17, 0.17, 3.2, 12), glow), head = new T.Mesh(new T.ConeGeometry(0.62, 1.4, 20), glow);
    head.position.y = -2.2; head.rotation.x = Math.PI;
    parts.arrow.add(stem, head);
    root.add(parts.pick, parts.arrow);
    stage.look();
  }

  // at: where in the bar, in half beats; even numbers pass the strings going down, odd ones going up.
  // plays(k): does the hand touch the strings on half beat k? hold: 'pick', 'fingers' or 'index'
  function draw({ at, plays, hold, skip = [], moving }) {
    const near = Math.round(at), y = -swing * Math.sin(Math.PI * at), down = Math.cos(Math.PI * at) > 0;
    // Between two passes, well clear of the strings, the hand moves in or out.
    const k = Math.floor(at), t = at - k, mix = ease(clamp((t - 0.36) / 0.28)), off = i => (plays(i) ? 0 : LIFT);
    const lift = off(k) * (1 - mix) + off(k + 1) * mix, thumbLeads = hold === 'fingers' ? 1 - ease(clamp(((((at % 2) + 2) % 2 > 1 ? 2 - ((at % 2) + 2) % 2 : ((at % 2) + 2) % 2) - 0.36) / 0.28)) : 0;
    const reach = hold === 'pick' ? 7.4 : 8.5;  // wrist to tip
    const wy = y * 0.52 + 4.4, dy = wy - y, dx = Math.sqrt(Math.max(4, reach * reach - dy * dy));
    const tip = V(3.9 - dx * 0.5, y, 0.42 + lift), wrist = V(3.9 + dx * 0.5, wy, 3.3 + lift * 0.8);
    const h = V(tip.x - wrist.x, tip.y - wrist.y, 0).normalize(), s = V(h.y, -h.x, 0);   // along the hand; towards the thumb
    if (s.x > 0) s.negate();
    const P = (a, b, z) => wrist.clone().addScaledVector(h, a).addScaledVector(s, b).setZ(wrist.z + z);
    bend(parts.arm, [V(wrist.x + 13, wrist.y * 0.4 + 14, 5.2), V(wrist.x + 5.5, wrist.y * 0.75 + 5.6, 4.4), P(-0.6, 0, 0.1), P(1.8, 0, 0.35), P(4, 0, 0.1)], (u, len) => {
      const c = dome(u, len, 1.3), hand = ease(clamp((u - 0.68) / 0.2)), arm = 2.35 - 0.75 * clamp(u / 0.7);
      return [(arm + (2.35 - arm) * hand) * (0.4 + 0.6 * c) * (u > 0.999 ? 0.01 : 1), (arm * 0.82 + (1.05 - arm * 0.82) * hand) * c + 0.001];
    });
    const thick = (r0, r1) => (u, len) => { const r = r0 + (r1 - r0) * u, c = dome(u, len, r) + 0.001; return [r * c, r * 0.94 * c]; };
    const pick = hold === 'pick', back = thumbLeads;
    // Where the finger that leads touches, and where the other one waits.
    const lead = tip.clone(), wait = tip.clone().addScaledVector(h, -1.7).setZ(tip.z + 1.5);
    const first = pick ? tip.clone().addScaledVector(h, -1.15).setZ(tip.z + 1.25) : hold === 'fingers' ? lead.clone().lerp(wait, back) : lead;
    const thumbTip = pick ? tip.clone().addScaledVector(h, -1.0).addScaledVector(s, 0.75).setZ(tip.z + 1.45) : hold === 'fingers' ? wait.clone().addScaledVector(s, 1).lerp(lead, back) : P(4.6, 1.5, -1.6);
    bend(parts.fingers[0], [P(2.4, 1.25, 0), P(3.7, 1.3, 0.35), P(5.6, 1.35, pick ? 0.55 : 0.2), first.clone().addScaledVector(h, -0.7).add(V(0, 0, 0.75)), first], thick(0.86, 0.52));
    [[0.4, 5.5, 1], [-0.5, 5.2, 0.96], [-1.35, 4.7, 0.82]].forEach(([side, long, size], i) => {
      const open = pick ? 0 : -0.35;
      bend(parts.fingers[i + 1], [P(2.4, side, 0), P(3.6, side * 1.05, 0.35), P(long, side * 1.1, 0.35), P(long + 0.6 + open, side * 1.05, -0.8), P(long - 0.1 + open * 2, side, -1.75)], thick(0.86 * size, 0.55 * size));
    });
    bend(parts.thumb, [P(0.1, 0.5, -0.3), P(1.9, 1.8, -0.1), P(3.7, 2.5, -0.2), thumbTip.clone().addScaledVector(h, -0.9).addScaledVector(s, 0.35).add(V(0, 0, 0.45)), thumbTip], thick(1.0, 0.6));
    const nail = (o, at_, size) => { o.position.copy(at_).addScaledVector(h, -0.28).add(V(0, 0, 0.42)); o.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(s, h, V().crossVectors(s, h))); o.scale.set(0.38 * size, 0.55 * size, 0.2); };
    nail(parts.nail, first, 1); nail(parts.thumbNail, thumbTip, 1.15);
    parts.pick.visible = pick;
    parts.pick.position.copy(tip);
    // The pick trails a little behind the hand, as it does when it brushes the strings.
    parts.pick.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(s, h.clone().negate().multiplyScalar(0.75).add(V(0, 0, 0.66)).normalize(), V().crossVectors(s, h.clone().negate().multiplyScalar(0.75).add(V(0, 0, 0.66)).normalize())));
    parts.arrow.position.set(-4.6, down ? -0.2 : 0.2, 2.2);
    parts.arrow.rotation.z = down ? 0 : Math.PI;
    parts.glow.opacity = plays(near) ? 1 : 0.22;
    const clock = performance.now();
    wires.forEach((w, i) => {
      // How long ago the hand crossed this string, over the last few passes.
      let shake = 0;
      for (let j = near; moving && j > near - 5; j--) {
        if (!plays(j) || skip[i]) continue;
        const since = at - (j + Math.asin(clamp(stringY(i) / swing, -1, 1)) / Math.PI * (j % 2 ? 1 : -1));
        if (since >= 0) { shake = Math.exp(-since * 0.9); break; }
      }
      w.position.y = stringY(i) + shake * 0.11 * Math.sin(clock * 0.09 + i * 2);
    });
    stage.render();
  }

  return {
    setInstrument, setView: stage.setView, turned: () => stage.turns, draw,
    setChord(c) { const { strings, chords } = INSTRUMENTS[name]; strings.forEach((s, i) => { const no = chords[c].frets[i] < 0; letters[i].put(no ? '×' : s.note, no ? '#ff9d8a' : '#fff'); }); },
  };
}
