// JoJo's band: drums, bass, piano and pads that follow a list of chords. No tune and no voice.

import { midiToHz, triad } from './dsp.js';

const N = { C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };
const midi = n => { const m = n.match(/^([A-G]s?)(\d)$/); return 12 * (+m[2] + 1) + N[m[1]]; };
const PIANO = ['A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5'], BASS = ['E1', 'G1', 'As1', 'Cs2', 'E2', 'G2'];
// The three notes of a chord near the middle of the keyboard, so the hand hardly moves.
const hands = {};
function hand(chord) {
  if (hands[chord]) return hands[chord];
  const { pcs } = triad(chord), root = pcs[0], all = [];
  for (let low = 57; low < 69; low++) if (pcs.includes(low % 12)) {
    const notes = [low]; for (let m = low + 1; notes.length < 3; m++) if (pcs.includes(m % 12)) notes.push(m);
    all.push(notes);
  }
  const far = n => Math.abs(n[0] + n[1] + n[2] - 192);
  return (hands[chord] = { root, notes: all.sort((a, b) => far(a) - far(b))[0] });
}
export const SPEAKER = { above: 4800, below: 120 };       // Hz
export const STRUMS = { 4: 'D.DU.UDU', 3: 'D.DUDU' };

let files = null, sounds = null;
// Fetch early, so that Start is quick; decode once there is an audio context.
export function fetchSounds() {
  const get = async (k, n) => { const r = await fetch(new URL(`../snd/${k}-${n}.mp3`, import.meta.url)); if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); };
  files ||= Promise.all([...PIANO.map(n => ['p', n]), ...BASS.map(n => ['b', n])].map(async ([k, n]) => [k + n, await get(k, n)])).then(Object.fromEntries);
  files.catch(() => { files = null; });
  return files;
}
export function loadSounds(ctx) {
  sounds ||= decode(ctx);
  sounds.catch(() => { sounds = null; });
  return sounds;
}
async function decode(ctx) {
  const data = await fetchSounds(), get = async (k, n) => [midi(n), await ctx.decodeAudioData(data[k + n].slice(0))];
  const [p, b] = await Promise.all([Promise.all(PIANO.map(n => get('p', n))), Promise.all(BASS.map(n => get('b', n)))]);
  return { p, b };
}

export class Band {
  constructor(ctx, sounds, out = ctx.destination) {
    this.ctx = ctx; this.sounds = sounds;
    const master = this.master = ctx.createGain(), tame = ctx.createDynamicsCompressor();
    Object.assign(tame.threshold, { value: -14 }); tame.ratio.value = 3; tame.attack.value = 0.01; tame.release.value = 0.2;
    const lid = ctx.createDynamicsCompressor(), trim = ctx.createGain();
    lid.threshold.value = -7; lid.knee.value = 0; lid.ratio.value = 20; lid.attack.value = 0.001; lid.release.value = 0.09; trim.gain.value = 0.72;
    master.gain.value = 0.9; master.connect(tame).connect(lid).connect(trim).connect(out);
    // A soft hall.
    const len = ctx.sampleRate * 2.6 | 0, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let low = 0; for (let i = 0; i < len; i++) { const e = Math.exp(-i / ctx.sampleRate / 0.55); low += ((Math.random() * 2 - 1) - low) * 0.35; d[i] = low * e; } }
    const hall = ctx.createConvolver(); hall.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.5; hall.connect(wet).connect(master);
    // Each part goes through two filters. Wide open for earphones; on a speaker they keep the band out of the
    // range where strings sound, so that the mic hears the player and not the band.
    this.bus = {}; this.gates = {};
    for (const [k, send, level] of [['drums', 0.12, 0.95], ['thump', 0.05, 0.95], ['bass', 0, 0.8], ['piano', 0.4, 0.62], ['pad', 0.55, 0.72]]) {
      const g = this.bus[k] = ctx.createGain(), l = ctx.createGain(), s = ctx.createGain(), type = k === 'drums' ? 'highpass' : 'lowpass';
      const f = this.gates[k] = [0, 1].map(() => { const q = ctx.createBiquadFilter(); q.type = type; return q; });
      l.gain.value = level; s.gain.value = send;
      g.connect(f[0]).connect(f[1]).connect(l).connect(master); l.connect(s).connect(hall);
    }
    this.speaker(false);
    const n = ctx.sampleRate, noise = this.noise = ctx.createBuffer(1, n, n), d = noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.live = new Set();
  }
  speaker(on) {
    const t = this.ctx.currentTime, set = (k, hz) => this.gates[k].forEach(f => f.frequency.setTargetAtTime(hz, t, 0.01));
    set('drums', on ? SPEAKER.above : 10); set('thump', on ? SPEAKER.below : 20000); set('bass', on ? SPEAKER.below : 20000); set('piano', 20000); set('pad', 20000);
    for (const k of ['piano', 'pad']) this.bus[k].gain.setTargetAtTime(on ? 0 : 1, t, 0.03);
  }
  stop() { const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(0, t, 0.05); for (const s of this.live) try { s.stop(t + 0.3); } catch { /* already over */ } this.live.clear(); setTimeout(() => this.master.disconnect(), 600); }
  keep(s) { this.live.add(s); s.onended = () => this.live.delete(s); return s; }

  note(set, m, t, long, gain, bus, fade = 0.25) {
    const [root, buffer] = set.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a)), s = this.keep(this.ctx.createBufferSource()), g = this.ctx.createGain();
    s.buffer = buffer; s.playbackRate.value = 2 ** ((m - root) / 12);
    g.gain.setValueAtTime(gain, t); g.gain.setTargetAtTime(0, t + long, fade / 3);
    s.connect(g).connect(this.bus[bus]); s.start(t); s.stop(t + long + fade * 2);
  }
  pad(notes, t, long, gain, bright) {
    const { ctx } = this, f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(bright * 0.7, t); f.frequency.linearRampToValueAtTime(bright, t + long); f.Q.value = 0.3;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.5); g.gain.setValueAtTime(gain, t + long); g.gain.linearRampToValueAtTime(0, t + long + 0.8);
    f.connect(g).connect(this.bus.pad);
    for (const m of notes) for (const [cents, side] of [[-7, -0.6], [6, 0.6], [0, 0]]) {
      const o = this.keep(ctx.createOscillator()), p = ctx.createStereoPanner();
      o.type = 'sawtooth'; o.frequency.value = midiToHz(m); o.detune.value = cents; p.pan.value = side;
      o.connect(p).connect(f); o.start(t); o.stop(t + long + 0.9);
    }
  }
  hiss(t, long, gain, type, freq, q = 0.7) {
    const { ctx } = this, s = this.keep(ctx.createBufferSource()), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + long);
    s.connect(f).connect(g).connect(this.bus.drums); s.start(t, Math.random() * 0.5); s.stop(t + long + 0.02);
  }
  drum(from, to, t, long, gain, bus = 'drums') {
    const { ctx } = this, o = this.keep(ctx.createOscillator()), g = ctx.createGain();
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long * 0.35);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + long);
    o.connect(g).connect(this.bus[bus]); o.start(t); o.stop(t + long + 0.02);
  }
  kick(t, g = 1) { this.drum(135, 46, t, 0.34, 0.95 * g, 'thump'); this.hiss(t, 0.012, 0.3 * g, 'highpass', 2500); }
  snare(t, g = 1) { this.drum(230, 175, t, 0.16, 0.34 * g); this.hiss(t, 0.2, 0.5 * g, 'bandpass', 2300, 0.5); this.hiss(t, 0.13, 0.22 * g, 'highpass', 6000); }
  stick(t, g = 1) { this.drum(820, 780, t, 0.05, 0.25 * g); this.hiss(t, 0.03, 0.25 * g, 'bandpass', 1900, 1.5); }
  hat(t, g = 1, long = 0.05) { this.hiss(t, long, 0.2 * g, 'highpass', 8000); }
  tom(t, low, g = 1) { this.drum(low * 1.5, low, t, 0.45, 0.7 * g); this.hiss(t, 0.05, 0.1 * g, 'bandpass', 700); }
  crash(t, g = 1) { this.hiss(t, 1.9, 0.2 * g, 'highpass', 5200); this.hiss(t, 1.1, 0.1 * g, 'bandpass', 3600, 0.4); }

  // One bar. chords: [name, beats] pairs that fill it; level: 0 (bare) to 3 (full); first and last: of its part.
  bar(t, beat, { chords, beats, level, first, last, style }) {
    const e = beat / 2, eighths = beats * 2, soft = () => 0.92 + Math.random() * 0.16, late = () => Math.random() * 0.008, { p, b } = this.sounds;
    let from = 0;
    for (const [c, long] of chords) {
      const at = t + from * beat, secs = long * beat, { root, notes: h } = hand(c), low = 36 + root - (root > 5 ? 12 : 0);
      from += long;
      this.pad([h[0] - 12, ...h, ...(level > 1 ? [h[1] + 12] : [])], at, secs, [0.05, 0.06, 0.075, 0.09][level], [700, 900, 1500, 2100][level]);
      // Piano: open and still when the song is quiet, moving when it is full.
      if (level < 2) {
        this.note(p, h[0] - 12, at + late(), secs, 0.5, 'piano');
        h.forEach((m, k) => this.note(p, m, at + k * 0.012, secs, 0.42 * soft(), 'piano'));
        for (let k = 2; k < long * 2; k++) if (level || k % 2 === 0) this.note(p, [h[2], h[1] + 12, h[0] + 12, h[2]][k % 4], at + k * e + late(), beat, (k % 2 ? 0.2 : 0.28) * soft(), 'piano');
      } else {
        for (let k = 0; k < long; k++) h.forEach((m, j) => this.note(p, m + (j ? 0 : 12), at + k * beat + late(), beat * 0.95, (k ? 0.4 : 0.6) * soft(), 'piano'));
        this.note(p, h[0] - 12, at, secs, 0.6, 'piano');
        for (let k = 1; k < long * 2; k += 2) this.note(p, h[(k >> 1) % 3] + 12, at + k * e + late(), beat, 0.26 * soft(), 'piano');
      }
      if (level < 2) this.note(b, low, at, secs * 0.95, level ? 0.8 : 0.55, 'bass');
      else if (style === 'build') for (let k = 0; k < long * 2; k++) this.note(b, low, at + k * e, e * 0.9, (k % 2 ? 0.62 : 0.8) * soft(), 'bass', 0.06);
      else for (const [k, l] of [[0, 2.7], [3, 0.9], [4, 2.7], [7, 0.9]]) if (k < long * 2) this.note(b, low, at + k * e, Math.min(l, long * 2 - k) * e, (k % 4 ? 0.7 : 0.9) * soft(), 'bass', 0.08);
    }
    const at = k => t + k * e + late();
    if (beats === 3) {                         // a waltz
      if (level) { this.kick(at(0), 0.4 + level * 0.15); for (const k of [2, 4]) this.stick(at(k), 0.5 + level * 0.15); }
      for (let k = 0; k < 6; k += level ? 1 : 2) this.hat(at(k), k % 2 ? 0.22 : 0.42, 0.04);
      if (last && level) for (let k = 2; k < 6; k++) this.snare(at(k), 0.1 + k * 0.07);
    } else if (style === 'build') {
      for (let k = 0; k < eighths; k++) this.tom(at(k), k % 4 === 0 ? 74 : 92, (k % 2 ? 0.45 : 0.75) * (level > 2 ? 1 : 0.7));
      this.kick(at(0), 0.9); if (level > 2) { this.kick(at(4), 0.9); this.snare(at(2), 0.5); this.snare(at(6), 0.6); }
      for (const k of [0, 2, 4, 6]) this.hat(at(k), 0.5);
      if (last) for (let k = 8; k < 16; k++) this.snare(t + k * e / 2, 0.25 + (k - 8) * 0.09);
    } else if (level >= 2) {
      for (const k of [0, 3, 4]) this.kick(at(k), k === 3 ? 0.6 : 1);
      this.snare(at(2), 0.9); this.snare(at(6), 1);
      for (let k = 0; k < 8; k++) this.hat(at(k), k % 2 ? 0.55 : 0.95, k === 7 ? 0.22 : 0.05);
      if (last) { this.tom(at(6.5), 150, 0.8); this.tom(at(7), 115, 0.9); this.tom(at(7.5), 86, 1); }
    } else if (level === 1) {
      this.kick(at(0), 0.6); this.kick(at(4), 0.5); this.stick(at(2), 0.8); this.stick(at(6), 0.9);
      for (let k = 0; k < 8; k++) this.hat(at(k), k % 2 ? 0.25 : 0.45, 0.04);
      if (last) for (let k = 4; k < 8; k++) this.snare(at(k), 0.15 + (k - 4) * 0.13);
    } else for (const k of [0, 2, 4, 6]) this.hat(at(k), 0.25, 0.04);
    if (first && level > 1) this.crash(t, 0.9);
  }
  // A short piano chord with the count-in. If the mic hears it, the band is not in earphones.
  hello(chord, t) { const { notes } = hand(chord); notes.forEach(m => this.note(this.sounds.p, m, t, 0.7, 0.6, 'piano')); }
}
