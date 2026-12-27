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

// ---------- Filter ----------
// Keeps a band of sound and remembers where it was, so a stream can go through in pieces.

export class Band {
  constructor(sampleRate, low, high) {
    this.stages = [['high', low], ['high', low], ['low', high]].map(([kind, hz]) => {
      const w = 2 * Math.PI * hz / sampleRate, a = Math.sin(w) / Math.SQRT2, c = Math.cos(w);
      const k = kind === 'high' ? (1 + c) / 2 : (1 - c) / 2;
      const b = kind === 'high' ? [k, -2 * k, k] : [k, 2 * k, k];
      return { c: [...b, -2 * c, 1 - a].map(v => v / (1 + a)), x1: 0, x2: 0, y1: 0, y2: 0 };
    });
  }
  run(input, out = new Float32Array(input.length)) {
    out.set(input);
    for (const s of this.stages) {
      const [b0, b1, b2, a1, a2] = s.c;
      let { x1, x2, y1, y2 } = s;
      for (let i = 0; i < out.length; i++) {
        const x = out[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y;
      }
      s.x1 = x1; s.x2 = x2; s.y1 = y1; s.y2 = y2;
    }
    return out;
  }
}

// ---------- One string at a time (tuner, string check) ----------
// Looks for the family of overtones that one string makes. Each overtone stands far above
// the noise around it, so this works for a quiet guitar in a noisy room, and for low strings
// whose deepest part a phone mic drops.

const TOP_HZ = 1500, BOTTOM_HZ = 70;

export class StringEar {
  constructor(sampleRate, strings) {
    this.fs = sampleRate;
    this.n = sampleRate > 60000 ? 32768 : 16384;
    this.length = this.n / 2;                  // samples wanted per look, about 0.17 s
    this.fft = new FFT(this.n);
    this.re = new Float64Array(this.n);
    this.im = new Float64Array(this.n);
    this.window = Float64Array.from({ length: this.length }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.length));
    this.scale = 4 / this.length;
    this.lo = Math.floor(BOTTOM_HZ * this.n / sampleRate);
    this.bins = Math.ceil(TOP_HZ * this.n / sampleRate) - this.lo + 1;
    this.setStrings(strings);
  }
  setStrings(strings) { this.strings = strings; this.lock = null; this.reset(); }
  reset() { this.quiet = null; this.before = null; this.past = []; this.held = null; this.earlier = null; this.since = 99; this.lost = 0; }

  spectrum(x) {
    const { re, im, n, length, window: w, lo, bins, scale } = this;
    re.fill(0); im.fill(0);
    for (let i = 0; i < length; i++) re[i] = x[i] * w[i];
    this.fft.run(re, im);
    const p = new Float64Array(bins);
    for (let b = 0; b < bins; b++) p[b] = (re[b + lo] ** 2 + im[b + lo] ** 2) * scale * scale;
    return p;
  }

  // x: the newest `length` samples. Returns { index, off, hz, score, db, since } or null.
  // off is in semitones from where that string should be, since is in looks after the pluck.
  hear(x) {
    const p = this.spectrum(x), { bins } = this;
    let total = 0;
    for (const v of p) total += v;
    // Steady sounds in the room: a floor that drops at once and rises slowly.
    if (!this.quiet) this.quiet = Float64Array.from(p);
    else for (let b = 0; b < bins; b++) this.quiet[b] = Math.min(this.quiet[b] * 1.03, p[b]);
    // A fresh pluck: remember what was ringing just before it.
    const old = this.past[0];
    this.since++;
    // (It takes ten looks for one pluck to fill the window, so don't count it twice.)
    if (old && total > old.total * 2 && this.since > 10) { this.before = old.p; this.earlier = this.held; this.since = 0; this.held = null; }
    else if (this.before) for (let b = 0; b < bins; b++) this.before[b] *= 0.94;
    this.past.push({ p, total });
    if (this.past.length > 5) this.past.shift();
    const peaks = this.seen = this.peaks(p), found = peaks.length ? this.explain(peaks) : null;
    // One pluck is one string: as it fades it can start to look like another, so hold on to it.
    if (found) {
      this.held = found.index;
      this.lost = 0;
      // The same string plucked again: what rang before was not another string.
      if (this.since > 4 && found.index === this.earlier) this.before = this.earlier = null;
    } else if (++this.lost > 12) this.held = null;
    return found && { ...found, since: this.since };
  }

  // Everything that stands out of the noise. amp is what the pluck added. A sound that only rang on
  // from before it has an amp of 0: it may be this string or another, so it is a hint and no more.
  peaks(p) {
    const { bins, lo, fs, n, quiet, before } = this, out = [], block = 40;
    const noise = [];
    for (let b = 0; b < bins; b += block) noise.push([...p.subarray(b, b + block)].sort((a, c) => a - c)[Math.floor(Math.min(block, bins - b) * 0.4)]);
    for (let b = 3; b < bins - 3; b++) {
      const v = p[b] - 3 * quiet[b];
      if (v < 1e-11 || p[b] < p[b - 1] || p[b] <= p[b + 1] || p[b] < p[b - 3] || p[b] < p[b + 3]) continue;
      const k = b / block - 0.5, i = Math.max(0, Math.min(noise.length - 2, Math.floor(k))), f = Math.max(0, Math.min(1, k - i));
      const floor = noise[i] * (1 - f) + noise[i + 1] * f;
      if (v < 14 * floor) continue;
      const added = v - (before ? 1.5 * before[b] : 0);
      const l = Math.log(p[b - 1] + 1e-30), m = Math.log(p[b] + 1e-30), r = Math.log(p[b + 1] + 1e-30), d = l - 2 * m + r;
      out.push({ hz: (b + lo + (d ? 0.5 * (l - r) / d : 0)) * fs / n, amp: added > 14 * floor ? Math.sqrt(added) : 0, rang: Math.sqrt(v), over: v / floor });
    }
    // A chance speck of noise can poke out once in a while; a string always has one clear overtone.
    if (!out.some(q => q.amp && q.over > 28)) return [];
    out.sort((a, c) => c.amp - a.amp || c.rang - a.rang);
    // Drop side lobes and specks far below the main sound.
    return out.filter(q => q.rang > out[0].amp * 0.02).slice(0, 20);
  }

  explain(peaks) {
    // One very loud overtone shouldn't outvote all the others.
    const size = q => q.amp ** 0.6, all = peaks.reduce((s, q) => s + size(q), 0), free = this.lock === null;
    let best = null;
    for (const lead of peaks.slice(0, 7)) for (let k = 1; k <= 8 && lead.amp; k++) {
      const guess = lead.hz / k;
      if (guess < 45) break;
      const midi = hzToMidi(guess);
      let index = -1, off = 99;
      this.strings.forEach((s, i) => {
        if (!free && i !== this.lock) return;
        if (Math.abs(midi - s.midi) < Math.abs(off)) { off = midi - s.midi; index = i; }
      });
      if (index < 0 || Math.abs(off) > (free ? 3.2 : 9)) continue;
      // How much of the sound do this note's overtones explain, and how many of them are there?
      let held = 0, full = 0, there = 0, sum = 0, weight = 0;
      // As a string we already know fades, its overtones drop into the noise one by one. Only miss
      // those that should still be clear of it, taking each to be 6 dB weaker than the one before.
      const known = index === this.held && this.since > 4;
      for (let h = 1; h <= 10 && h * guess < TOP_HZ - 60; h++) {
        const slack = h < 5 ? 0.012 : 0.018;
        let hit = null;
        for (const q of peaks) if (Math.abs(q.hz / (h * guess) - 1) < slack && (!hit || q.amp > hit.amp)) hit = q;
        const b = h > 6 ? 0 : (h * guess < 140 ? 0.25 : 1) * 0.85 ** (h - 1);
        if (hit && !hit.amp) { full += b * 0.5; there += b * 0.3; continue; }
        if (hit || !known || lead.over / 4 ** Math.abs(h - k) > 14) full += b;
        if (!hit) continue;
        there += b;
        held += size(hit);
        if (h <= 5) { const w = hit.amp / h ** 0.5; sum += w * hit.hz / h; weight += w; }
      }
      if (!weight) continue;
      const score = held / all * (there / full) ** 0.7 * (known ? 1.6 : 1);
      // Two answers an octave or so apart can fit equally well. A string is seldom far out of tune.
      const rank = score * Math.exp(-0.5 * (off / (free ? 2.2 : 4)) ** 2);
      if (!best || rank > best.rank) {
        const hz = sum / weight;
        best = { index, hz, off: hzToMidi(hz) - this.strings[index].midi, score, rank };
      }
    }
    return best && best.score > 0.5 ? { ...best, db: 20 * Math.log10(peaks.reduce((s, q) => s + q.amp, 0)) } : null;
  }
}

// Turns single looks into a steady needle.
// A string plucked hard is stretched, so it starts sharp and sinks as it fades, by 40 cents or
// more on a slack string. Pitch and loudness fall together, so a line through the two shows where
// the string will settle, and the needle can go there at once instead of sliding down with it.
// How much a string sinks is its own habit, so what one pluck shows helps to read the next.
const LEARN = 0.7;   // seconds after the pluck; later changes are more likely the peg being turned
export class Needle {
  constructor() { this.forget(); }
  forget() { this.habit = {}; this.reset(); }
  reset() { this.points = []; this.shown = []; this.index = this.next = null; this.last = -9; }
  // heard: from StringEar.hear, time in seconds
  update(heard, time) {
    if (!heard) return null;
    // One odd look doesn't change the string; two in a row do.
    if (heard.index !== this.index) {
      if (this.next !== heard.index) { this.next = heard.index; if (this.points.length) return null; }
      this.points = [];
      this.index = heard.index;
    }
    this.next = null;
    if (time - this.last > 0.6 || heard.since < 4) this.points = [];
    this.last = time;
    if (!this.points.length) { this.shown = []; this.began = time; this.top = this.slide = 0; this.learnt = false; }
    const amp = 10 ** (heard.db / 20);
    this.top = Math.max(this.top, amp);
    this.points.push({ cents: heard.off * 100, amp });
    if (this.points.length < 3) return null;
    if (time - this.began < LEARN) this.learn();
    else { this.keep(); if (this.points.length > 30) this.points.shift(); }
    // From what is heard now, take off what it still has to sink.
    const lately = this.points.slice(-5), now = median(lately.map(q => q.cents)), left = median(lately.map(q => q.amp)) / this.top;
    this.shown.push(now - this.slide * Math.max(0, left - 0.15));
    if (this.shown.length > 5) this.shown.shift();
    return { index: this.index, cents: median(this.shown), now, slide: this.slide, began: this.began, db: heard.db, score: heard.score };
  }
  // The slope: how many cents the string sinks between its loudest and silence.
  learn() {
    const { top } = this, p = this.points.slice(this.points.findIndex(q => q.amp === top)), n = p.length;
    let mx = 0, my = 0;
    for (const q of p) { mx += q.amp / top / n; my += q.cents / n; }
    let xx = 0, xy = 0;
    for (const q of p) { const dx = q.amp / top - mx; xx += dx * dx; xy += dx * (q.cents - my); }
    this.fit = { slope: xx ? xy / xx : 0, spread: xx };
    // Until the loudness has moved enough to say, go by the plucks before this one.
    const usual = Math.min(90, (this.habit[this.index] || 0) * top);
    this.slide = Math.max(0, Math.min(90, (xy + 0.15 * usual) / (xx + 0.15)));
  }
  // Once per pluck: carry half of what it showed over to the next. The louder, the more it sinks.
  keep() {
    if (this.learnt || !this.fit) return;
    this.learnt = true;
    const { slope, spread } = this.fit, trust = spread < 0.03 ? 0 : Math.min(1, spread / 0.3);
    const seen = Math.max(0, Math.min(90, slope)) / this.top, was = this.habit[this.index];
    if (was === undefined) this.habit[this.index] = seen * trust;
    else this.habit[this.index] += (seen - was) * 0.5 * trust;
  }
}

// ---------- Strums ----------
// Watches for a sudden rise between 90 Hz and 2.6 kHz, measured at each pitch against the
// room's own noise there. The page's click sits above that band, so it is not taken for a strum.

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
    this.bins = Math.round(2600 * this.win / sampleRate) - this.loBin + 1;
    this.re = new Float64Array(this.win);
    this.im = new Float64Array(this.win);
    this.smooth = new Float64Array(this.bins);
    this.noise = new Float64Array(this.bins);
    this.seen = 0;
    this.least = 0;                            // quieter than this is never a strum
    this.loud = 0;                             // the loudest strum lately
    this.reset();
  }
  reset() {
    this.buf = new Float32Array(this.win);
    this.filled = 0;
    this.frames = [];
    this.flux = [];
    this.lastOnset = -1e9;
  }
  push(samples, firstIndex) {
    const found = [];
    let at = 0;
    while (at < samples.length) {
      const take = Math.min(this.hop - (this.filled % this.hop), samples.length - at);
      this.buf.copyWithin(0, take);
      this.buf.set(samples.subarray(at, at + take), this.win - take);
      this.filled += take;
      at += take;
      if (this.filled % this.hop === 0 && this.filled >= this.win) {
        const hit = this.frame(firstIndex + at);
        if (hit) found.push(hit);
      }
    }
    return found;
  }
  frame(endIndex) { return this.sharp(endIndex) || this.soft(); }
  sharp(endIndex) {
    const { win, re, im, window: w, loBin, bins, smooth, noise } = this;
    for (let i = 0; i < win; i++) { re[i] = this.buf[i] * w[i]; im[i] = 0; }
    this.fft.run(re, im);
    const log = new Float32Array(bins);
    let energy = 0;
    this.seen++;
    for (let b = 0; b < bins; b++) {
      const mag = Math.hypot(re[b + loBin], im[b + loBin]);
      energy += mag * mag;
      // The room at this pitch: drops as soon as it is quiet, rises about 1 dB a second.
      smooth[b] = this.seen === 1 ? mag : smooth[b] * 0.9 + mag * 0.1;
      noise[b] = this.seen < 12 ? smooth[b] : Math.min(noise[b] * 1.0006, smooth[b]);
      log[b] = Math.log2(1 + mag / Math.max(2 * noise[b], 2e-5));
    }
    this.frames.push(log);
    if (this.frames.length > 3) this.frames.shift();
    let flux = 0;
    if (this.frames.length === 3) {
      const old = this.frames[0];
      for (let b = 0; b < bins; b++) {
        const d = log[b] - Math.max(old[b], b ? old[b - 1] : 0, b < bins - 1 ? old[b + 1] : 0);
        if (d > 0) flux += d;
      }
      flux /= bins;
    }
    this.flux.push({ flux, level: Math.sqrt(energy), index: endIndex - win / 2 });
    if (this.flux.length > 80) this.flux.shift();
    this.loud *= 0.9998;
    // Decide about the frame three steps back, once we can see it was a peak.
    const n = this.flux.length;
    if (n < 12) return null;
    const c = this.flux[n - 4];
    for (let i = n - 7; i < n; i++) if (i !== n - 4 && this.flux[i].flux > c.flux) return null;
    const past = this.flux.slice(Math.max(0, n - 44), n - 7).map(f => f.flux);
    if (c.flux < 0.17 + median(past)) return null;
    // It also has to get louder, by 3 dB or more, and not be a mere tap beside real strums.
    let before = Infinity, after = 0;
    for (let i = Math.max(0, n - 18); i < n - 4; i++) before = Math.min(before, this.flux[i].level);
    for (let i = n - 4; i < n; i++) after = Math.max(after, this.flux[i].level);
    if (after < before * 1.41 || after < this.least || after < this.loud * 0.05) return null;
    if (c.index - this.lastOnset < 0.11 * this.fs) return null;
    this.lastOnset = c.index;
    this.loud = Math.max(this.loud, after);
    return { index: c.index, strength: c.flux, level: after };
  }
  // In a noisy room a soft or slow strum has no single sharp rise, but it stays louder than
  // before: by 8 dB or more over the next 60 ms.
  soft() {
    const f = this.flux, n = f.length;
    if (n < 80) return null;
    let c = n - 30;
    for (let i = n - 30; i < n - 12; i++) if (f[i].flux > f[c].flux) c = i;
    if (c === n - 30 || c === n - 13 || f[c].index - this.lastOnset < 0.25 * this.fs) return null;
    if (f[c].flux < 0.09 + median(f.slice(c - 40, c - 3).map(q => q.flux))) return null;
    let before = 0, after = 0, least = Infinity;
    for (let i = c - 24; i < c - 5; i++) before += f[i].level ** 2 / 19;
    for (let i = n - 12; i < n; i++) { after += f[i].level ** 2 / 12; least = Math.min(least, f[i].level); }
    if (after < before * 6 || least < Math.sqrt(before) * 1.8 || Math.sqrt(after) < Math.max(this.least, this.loud * 0.1)) return null;
    this.lastOnset = f[c].index;
    this.loud = Math.max(this.loud, Math.sqrt(after));
    return { index: f[c].index, strength: f[c].flux, level: Math.sqrt(after) };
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
