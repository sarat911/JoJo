// Listening: pitch, strum onsets and chords.
// No browser APIs in this file, so the same code runs in the page and in Node tests.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const midiToHz = m => 440 * 2 ** ((m - 69) / 12);
export const hzToMidi = f => 69 + 12 * Math.log2(f / 440);
export const pitchClass = m => ((Math.round(m) % 12) + 12) % 12;
export const noteName = m => NOTE_NAMES[pitchClass(m)];

export function rms(x, from = 0, to = x.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
}
export const toDb = v => 20 * Math.log10(Math.max(v, 1e-9));
export function median(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---------- FFT ----------

export class FFT {
  constructor(n) {
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos(2 * Math.PI * i / n);
      this.sin[i] = -Math.sin(2 * Math.PI * i / n);
    }
    const bits = Math.round(Math.log2(n));
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
  }
  run(re, im) {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const xr = re[b] * cos[k] - im[b] * sin[k];
          const xi = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }
}

// ---------- One note at a time (tuner, string check) ----------
// McLeod pitch method: finds the repeat length of the wave, so it still works
// when a phone mic drops the deepest part of the low strings.

export class PitchFinder {
  constructor(sampleRate, size = 4096) {
    this.fs = sampleRate;
    this.size = size;
    this.fft = new FFT(size * 2);
    this.re = new Float64Array(size * 2);
    this.im = new Float64Array(size * 2);
    this.nsdf = new Float64Array(size >> 1);
    this.clean = new Float64Array(size);
    // Gentle low-pass at 1.3 kHz: hiss goes, the note and its first overtones stay.
    const w = 2 * Math.PI * 1300 / sampleRate, a = Math.sin(w) / Math.SQRT2, c = Math.cos(w);
    this.lp = [(1 - c) / 2, 1 - c, (1 - c) / 2, -2 * c, 1 - a].map(v => v / (1 + a));
  }
  find(raw, lo = 62, hi = 1000) {
    const { size: W, re, im, nsdf, fs, clean: x } = this;
    const [b0, b1, b2, a1, a2] = this.lp;
    let x1 = raw[0], x2 = raw[0], y1 = raw[0], y2 = raw[0];
    for (let i = 0; i < W; i++) {
      const y = b0 * raw[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = raw[i]; y2 = y1; y1 = y; x[i] = y;
    }
    let mean = 0;
    for (let i = 0; i < W; i++) mean += x[i];
    mean /= W;
    re.fill(0); im.fill(0);
    let energy = 0;
    for (let i = 0; i < W; i++) { const v = x[i] - mean; re[i] = v; energy += v * v; }
    const level = Math.sqrt(energy / W);
    if (level < 1e-5) return { hz: 0, clarity: 0, rms: level };
    this.fft.run(re, im);
    for (let i = 0; i < 2 * W; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    this.fft.run(re, im);
    const maxLag = Math.min(nsdf.length - 2, Math.ceil(fs / lo));
    let m = 2 * energy;
    for (let t = 0; t <= maxLag + 1; t++) {
      if (t > 0) {
        const a = x[t - 1] - mean, b = x[W - t] - mean;
        m -= a * a + b * b;
      }
      nsdf[t] = m > 0 ? (2 * re[t] / (2 * W)) / m : 0;
    }
    // Highest point of each positive hump after the first dip.
    const peaks = [];
    let t = 1;
    while (t < maxLag && nsdf[t] > 0) t++;
    const minLag = Math.max(2, Math.floor(fs / hi));
    let best = 0;
    while (t < maxLag) {
      while (t < maxLag && nsdf[t] <= 0) t++;
      let top = t;
      while (t < maxLag && nsdf[t] > 0) { if (nsdf[t] > nsdf[top]) top = t; t++; }
      const a = nsdf[top - 1], b = nsdf[top], c = nsdf[top + 1];
      // A hump cut off by the end of the search range has no real top, so skip it.
      if (top >= minLag && top < maxLag && b > 0 && b >= a && b >= c) {
        const d = a - 2 * b + c;
        const shift = d ? 0.5 * (a - c) / d : 0;
        const value = b - 0.25 * (a - c) * shift;
        peaks.push([top + shift, value]);
        if (value > best) best = value;
      }
    }
    const pick = peaks.find(p => p[1] >= 0.94 * best);
    if (!pick) return { hz: 0, clarity: 0, rms: level };
    return { hz: fs / pick[0], clarity: Math.min(1, pick[1]), rms: level };
  }
}

// Turns raw pitch readings into a steady tuner needle.
export class StringTuner {
  constructor(strings) { this.setStrings(strings); }
  setStrings(strings) { this.strings = strings; this.lock = null; this.reset(); }
  reset() { this.history = []; this.current = null; this.lastTime = -9; }
  // strings: [{midi, ...}], reading: {hz, clarity}, time in seconds
  update(reading, time) {
    if (!reading.hz || reading.clarity < 0.86) {
      if (time - this.lastTime > 0.4) this.history = [];
      return null;
    }
    const midi = hzToMidi(reading.hz);
    let index = this.lock, off;
    if (index == null) {
      let best = 1e9;
      this.strings.forEach((s, i) => {
        const d = Math.abs(midi - s.midi);
        if (d < best) { best = d; index = i; }
      });
      off = midi - this.strings[index].midi;
      if (best > 3.2) return null;
    } else {
      off = midi - this.strings[index].midi;
      // Same note, wrong octave: a strong overtone, not a wildly loose string.
      if (Math.abs(Math.abs(off) - 12) < 1) off -= Math.sign(off) * 12;
      if (Math.abs(off) > 9) return null;
    }
    if (index !== this.current || time - this.lastTime > 0.6) this.history = [];
    this.current = index;
    this.lastTime = time;
    this.history.push(off * 100);
    if (this.history.length > 7) this.history.shift();
    if (this.history.length < 3) return null;
    return { index, cents: median(this.history), hz: reading.hz };
  }
}

// ---------- Strums ----------
// Watches for a sudden rise between 90 Hz and 2.6 kHz. The page's own click
// sits above that band, so it is not mistaken for a strum.

export class OnsetFinder {
  constructor(sampleRate) {
    this.fs = sampleRate;
    this.win = 1024;
    this.hop = 256;
    this.fft = new FFT(this.win);
    this.window = new Float64Array(this.win);
    let sum = 0;
    for (let i = 0; i < this.win; i++) sum += this.window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.win);
    for (let i = 0; i < this.win; i++) this.window[i] *= 2 / sum;
    this.loBin = Math.max(1, Math.round(90 * this.win / sampleRate));
    this.hiBin = Math.round(2600 * this.win / sampleRate);
    this.re = new Float64Array(this.win);
    this.im = new Float64Array(this.win);
    this.floor = 1e-4;
    this.least = 0;                            // quieter than this is never a strum
    this.reset();
  }
  reset() {
    this.buf = new Float32Array(this.win);
    this.filled = 0;
    this.next = null;
    this.frames = [];
    this.flux = [];
    this.lastOnset = -1e9;
  }
  // Quietest level the room allows; set from a moment of silence.
  setFloor(level) { this.floor = Math.max(3e-5, level); }
  push(samples, firstIndex) {
    const found = [];
    if (this.next === null) this.next = firstIndex;
    let at = 0;
    while (at < samples.length) {
      const take = Math.min(this.hop - (this.filled % this.hop), samples.length - at);
      this.buf.copyWithin(0, take);
      this.buf.set(samples.subarray(at, at + take), this.win - take);
      this.filled += take;
      at += take;
      if (this.filled % this.hop === 0) {
        const hit = this.frame(firstIndex + at);
        if (hit) found.push(hit);
      }
    }
    return found;
  }
  frame(endIndex) {
    const { win, re, im, window: w, loBin, hiBin } = this;
    for (let i = 0; i < win; i++) { re[i] = this.buf[i] * w[i]; im[i] = 0; }
    this.fft.run(re, im);
    const bins = hiBin - loBin + 1;
    const log = new Float32Array(bins);
    let energy = 0;
    const gate = this.floor * 0.5;
    for (let b = 0; b < bins; b++) {
      const k = b + loBin;
      const mag = Math.hypot(re[k], im[k]);
      energy += mag * mag;
      log[b] = Math.log2(1 + mag / gate);
    }
    this.frames.push(log);
    if (this.frames.length > 3) this.frames.shift();
    let flux = 0;
    if (this.frames.length === 3) {
      const old = this.frames[0];
      for (let b = 0; b < bins; b++) {
        const ref = Math.max(old[b], b ? old[b - 1] : 0, b < bins - 1 ? old[b + 1] : 0);
        const d = log[b] - ref;
        if (d > 0) flux += d;
      }
      flux /= bins;
    }
    this.flux.push({ flux, level: Math.sqrt(energy), index: endIndex - win / 2 });
    if (this.flux.length > 60) this.flux.shift();
    // Decide about the frame three steps back, once we can see it was a peak.
    const n = this.flux.length;
    if (n < 12) return null;
    const c = this.flux[n - 4];
    for (let i = n - 7; i < n; i++) if (i !== n - 4 && this.flux[i].flux > c.flux) return null;
    const past = this.flux.slice(Math.max(0, n - 44), n - 7).map(f => f.flux);
    if (c.flux < 0.15 + 1.5 * median(past)) return null;
    // It also has to get louder, by 3 dB or more, and stand clear of the room.
    let before = Infinity, after = 0;
    for (let i = Math.max(0, n - 18); i < n - 4; i++) before = Math.min(before, this.flux[i].level);
    for (let i = n - 4; i < n; i++) after = Math.max(after, this.flux[i].level);
    if (after < before * 1.41 || after < this.floor * 4 || after < this.least) return null;
    if (c.index - this.lastOnset < 0.11 * this.fs) return null;
    this.lastOnset = c.index;
    return { index: c.index, strength: c.flux, level: after };
  }
}

// ---------- Chords ----------
// Explains the spectrum as a mix of real string notes, each with its overtones,
// then adds the notes up by name. That stops an overtone counting as a note.

const LOW = 38, HIGH = 91, PER = 3;           // spectrum: D2 to G6, three steps per semitone
const BINS = (HIGH - LOW) * PER + 1;
const FFT_SIZE = 16384;
const TONES = [0.45, 0.88];                   // a mellow and a bright version of every note

export class ChordEar {
  // low and high: the notes this instrument can play in first position
  constructor(sampleRate, low = 40, high = 69) {
    this.fs = sampleRate;
    this.low = low;
    this.count = high - low + 1;
    this.fft = new FFT(FFT_SIZE);
    this.re = new Float64Array(FFT_SIZE);
    this.im = new Float64Array(FFT_SIZE);
    this.dictionaries = new Map();
  }
  // Note shapes depend on how much sound we have: a shorter slice blurs more.
  dictionary(length) {
    const key = Math.round(length / 1024);
    if (this.dictionaries.has(key)) return this.dictionaries.get(key);
    const T = length / this.fs, E = [];
    for (let n = 0; n < this.count; n++) for (const tone of TONES) {
      const col = new Float64Array(BINS);
      const f0 = midiToHz(this.low + n);
      for (let h = 1; h <= 10; h++) {
        const f = f0 * h, amp = tone ** (h - 1);
        for (let b = 0; b < BINS; b++) {
          const fb = midiToHz(LOW + b / PER);
          const u = Math.abs(fb - f) * T;         // distance in window widths
          if (u < 2) col[b] += amp * hannLobe(u);
        }
      }
      let norm = 0;
      for (const v of col) norm += v * v;
      norm = Math.sqrt(norm) || 1;
      for (let b = 0; b < BINS; b++) col[b] /= norm;
      E.push(col);
    }
    const G = E.map(a => Float64Array.from(E, b => dot(a, b)));
    const made = { E, G };
    this.dictionaries.set(key, made);
    return made;
  }
  // samples: the sound just after a strum, 0.12 to 0.34 s
  analyse(samples) {
    const length = Math.min(FFT_SIZE, samples.length - (samples.length % 1024));
    const { re, im, fs } = this;
    re.fill(0); im.fill(0);
    let sum = 0;
    for (let i = 0; i < length; i++) {
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / length);
      sum += w;
      re[i] = samples[i] * w;
    }
    this.fft.run(re, im);
    const spec = new Float64Array(BINS), hzPerBin = fs / FFT_SIZE;
    for (let b = 0; b < BINS; b++) {
      const pos = midiToHz(LOW + b / PER) / hzPerBin;
      const wide = Math.max(1, Math.round(pos * (2 ** (1 / 72) - 1)));
      let top = 0;
      for (let k = Math.floor(pos) - wide + 1; k <= Math.floor(pos) + wide; k++) {
        const m = Math.hypot(re[k], im[k]);
        if (m > top) top = m;
      }
      spec[b] = 2 * top / sum;
    }
    const level = Math.sqrt(dot(spec, spec));
    // Even out the mic and the body of the guitar: compare each point with its surroundings.
    const flat = new Float64Array(BINS), reach = 12 * PER;
    for (let b = 0; b < BINS; b++) {
      let m = 0, s = 0, c = 0;
      for (let k = Math.max(0, b - reach); k <= Math.min(BINS - 1, b + reach); k++) { m += spec[k]; c++; }
      m /= c;
      for (let k = Math.max(0, b - reach); k <= Math.min(BINS - 1, b + reach); k++) s += (spec[k] - m) ** 2;
      s = Math.sqrt(s / c) + level * 0.004 + 1e-9;
      flat[b] = Math.max(0, spec[b] - m) / s ** 0.7;
    }
    const { E, G } = this.dictionary(length);
    const c = Float64Array.from(E, col => dot(col, flat));
    const a = new Float64Array(E.length).fill(1);
    for (let it = 0; it < 80; it++) {
      for (let n = 0; n < a.length; n++) a[n] *= c[n] / (dot(G[n], a) + 1e-9);
    }
    const notes = new Float64Array(this.count);
    for (let n = 0; n < a.length; n++) notes[Math.floor(n / TONES.length)] += a[n];
    const chroma = new Float64Array(12);
    for (let n = 0; n < this.count; n++) chroma[(this.low + n) % 12] += notes[n];
    let top = 0;
    for (const v of chroma) top = Math.max(top, v);
    if (top > 0) for (let i = 0; i < 12; i++) chroma[i] /= top;
    return { chroma, notes, level };
  }
}

function hannLobe(u) {
  // Main lobe of a Hann window, u in units of 1/T, 1 at the centre.
  if (u < 1e-6) return 1;
  if (Math.abs(u - 1) < 1e-6) return 0.5;
  const x = Math.PI * u;
  return Math.max(0, Math.sin(x) / x / (1 - u * u));
}
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const SHAPES = { '': [0, 4, 7], m: [0, 3, 7] };
export const ALL_TRIADS = [];
for (let r = 0; r < 12; r++) for (const kind of ['', 'm']) {
  ALL_TRIADS.push({ name: NOTE_NAMES[r] + kind, pcs: SHAPES[kind].map(i => (r + i) % 12) });
}
export const triad = name => ALL_TRIADS.find(t => t.name === name);

// How well the notes heard fit one chord, 0 to 1.
export function fit(chroma, pcs) {
  let hit = 0, all = 0;
  for (let i = 0; i < 12; i++) {
    const v = Math.sqrt(chroma[i]);
    all += v * v;
    if (pcs.includes(i)) hit += v;
  }
  return all ? hit / Math.sqrt(all * pcs.length) : 0;
}

// Is this the chord we asked for? Compares it with every other major and minor chord.
export function judgeChord(chroma, name) {
  const want = triad(name);
  const score = fit(chroma, want.pcs);
  let rival = null, best = 0;
  for (const t of ALL_TRIADS) {
    if (t.name === name) continue;
    const s = fit(chroma, t.pcs);
    if (s > best) { best = s; rival = t.name; }
  }
  const missing = want.pcs.filter(pc => chroma[pc] < 0.16);
  const extra = [];
  for (let i = 0; i < 12; i++) if (!want.pcs.includes(i) && chroma[i] > 0.5) extra.push(i);
  return { score, rival, rivalScore: best, ok: score >= 0.8 && score > best, missing, extra };
}
