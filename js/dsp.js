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

// A bell curve: 1 at the middle, less the further out.
export const likely = (off, width) => Math.exp(-0.5 * (off / width) ** 2);

const common = (a, b) => (b ? common(b, a % b) : a);   // greatest common divisor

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
  setStrings(strings) { this.strings = strings; this.reset(); }
  // How likely is it that string i was plucked and is this many semitones out? The tuner knows better.
  odds(i, off) { return Math.abs(off) > 3.2 ? 0 : likely(off, 2.2); }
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
    const size = q => q.amp ** 0.6, all = peaks.reduce((s, q) => s + size(q), 0);
    let best = null;
    for (const lead of peaks.slice(0, 7)) for (let k = 1; k <= 8 && lead.amp; k++) {
      const guess = lead.hz / k;
      if (guess < 45) break;
      const midi = hzToMidi(guess);
      let index = -1, odds = 0;
      this.strings.forEach((s, i) => { const o = this.odds(i, midi - s.midi); if (o > odds) { odds = o; index = i; } });
      if (index < 0) continue;
      // How much of the sound do this note's overtones explain, and how many of them are there?
      let held = 0, full = 0, there = 0, sum = 0, weight = 0, step = 0;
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
        step = common(step, h);
        if (h <= 5) { const w = hit.amp / h ** 0.5; sum += w * hit.hz / h; weight += w; }
      }
      if (!weight) continue;
      const score = held / all * (there / full) ** 0.7 * (known ? 1.6 : 1);
      // Two answers an octave or so apart can fit equally well. Take the likelier one. If only every
      // second or third overtone is there, it is almost surely a higher note.
      const rank = score * odds * (step > 1 && !known ? 0.25 : 1);
      if (score > 0.5 && (!best || rank > best.rank)) {
        const hz = sum / weight;
        best = { index, hz, off: hzToMidi(hz) - this.strings[index].midi, score, rank };
      }
    }
    return best && { ...best, db: 20 * Math.log10(peaks.reduce((s, q) => s + q.amp, 0)) };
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
    this.gap = 0.15 * sampleRate;              // no two strums are closer than this
    this.long = new FFT(LONG);
    this.near = Math.round(0.012 * sampleRate);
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
    this.buf = new Float32Array(4 * LONG);
    this.filled = 0;
    this.frames = [];
    this.flux = [];
    this.lastOnset = this.lastSure = -1e9;
    this.maybe = this.next = null;
  }
  push(samples, firstIndex) {
    const found = [];
    let at = 0;
    while (at < samples.length) {
      const take = Math.min(this.hop - (this.filled % this.hop), samples.length - at);
      this.buf.copyWithin(0, take);
      this.buf.set(samples.subarray(at, at + take), this.buf.length - take);
      this.filled += take;
      at += take;
      if (this.filled % this.hop === 0 && this.filled >= this.win) {
        const end = firstIndex + at, hit = this.sharp(end) || this.soft();
        if (hit) this.maybe = hit;
        while (this.maybe && end >= this.maybe.index + this.near + LONG) {
          // A far stronger rise right behind it is the strum, and this was something before it.
          const { maybe, next } = this, sure = !(next?.strength > 3 * maybe.strength) && this.grew(maybe.index - end);
          found.push({ ...maybe, sure });
          if (sure) this.lastSure = maybe.index;
          this.maybe = sure ? null : next;
          this.lastOnset = this.maybe?.index ?? this.lastSure;
          this.next = null;
        }
      }
    }
    return found;
  }
  // Strings that ring together swell and fade, which can look like a soft strum. So once the sound has
  // gone on for a moment, compare it with the moment before: a strum makes most of its tones louder.
  grew(at) {
    const spectrum = from => {
      const re = new Float64Array(LONG), im = new Float64Array(LONG);
      for (let i = 0; i < LONG; i++) re[i] = this.buf[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / LONG)) * 4 / LONG;
      this.long.run(re, im);
      return re.map((v, k) => Math.hypot(v, im[k]));
    };
    const start = this.buf.length + at, before = spectrum(start - Math.round(0.02 * this.fs) - LONG), after = spectrum(start + this.near);
    const step = LONG / this.win, high = Math.round(3000 * LONG / this.fs);
    let tones = 0, louder = 0;
    for (let k = 2 * step; k < high; k++) {
      const m = Math.max(before[k], after[k]), room = this.noise[Math.min(this.bins - 1, Math.max(0, Math.round(k / step) - this.loBin))];
      if (m < Math.max(before[k - 1], after[k - 1], before[k + 1], after[k + 1], 2 * room, 1e-5)) continue;
      tones++;
      if (after[k] > before[k] * 1.26) louder++;
    }
    return louder >= 0.33 * tones;
  }
  sharp(endIndex) {
    const { win, re, im, window: w, loBin, bins, smooth, noise } = this;
    for (let i = 0, from = this.buf.length - win; i < win; i++) { re[i] = this.buf[from + i] * w[i]; im[i] = 0; }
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
    const hit = { index: c.index, strength: c.flux, level: after };
    if (c.index - this.lastOnset < this.gap) {
      if (this.maybe && c.flux > (this.next?.strength || 0)) this.next = hit;
      return null;
    }
    this.lastOnset = c.index;
    this.loud = Math.max(this.loud, after);
    return hit;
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
const LONG = 4096;                          // samples for a second look at a strum
const FFT_SIZE = 16384;
// How loud each overtone of a note is: mellow, bright, and hollow, where the second one leads, as on
// strings plucked near the bridge or heard through a small mic.
const TONES = [h => 0.45 ** h, h => 0.88 ** h, h => [0.25, 1, 0.45, 0.5, 0.25, 0.25, 0.2, 0.15, 0.1, 0.1][h]];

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
        const f = f0 * h, amp = tone(h - 1);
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
    // The separate tones in the sound, loudest 1, so that an overtone can be told from a note.
    const tones = [], from = Math.floor(75 / hzPerBin), to = Math.ceil(1500 / hzPerBin), mag = new Float64Array(to + 3);
    let most = 0;
    for (let k = from - 2; k < to + 3; k++) { mag[k] = Math.hypot(re[k], im[k]); most = Math.max(most, mag[k]); }
    for (let k = from; k < to; k++) {
      if (mag[k] < most * 0.01 || mag[k] <= mag[k - 1] || mag[k] < mag[k + 1] || mag[k] <= mag[k - 2] || mag[k] <= mag[k + 2]) continue;
      // It has to stand out from the room, which is what the quieter parts near it are.
      const near = mag.slice(Math.max(from - 2, k - 24), k + 25).sort();
      if (mag[k] < 7 * near[near.length >> 2]) continue;
      const l = Math.log(mag[k - 1]), m = Math.log(mag[k]), r = Math.log(mag[k + 1]);
      tones.push({ hz: (k + 0.5 * (l - r) / (l - 2 * m + r)) * hzPerBin, amp: mag[k] / most });
    }
    return { chroma, tones, notes, level };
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

// ---------- Up or down? ----------

// A down strum reaches the thick strings first, an up strum the thin ones. For each tone that belongs to one
// string only, find the moment it is struck, then see whether those moments run up or down the strings.
// Chord by chord the answer leans a little to one side, whatever the guitar; `middle` (ms a string) takes that off.
export function strumWay(ear, index, notes, middle = 0) {
  const fs = ear.rate, step = Math.round(0.002 * fs), blocks = 118, half = 11, wide = half * 2;
  const from = Math.round(index - 0.083 * fs), x = ear.slice(from, step * blocks);
  const strings = notes.map((m, i) => ({ m, i })).filter(s => s.m !== null), seen = [];
  const hann = Float64Array.from({ length: wide }, (_, k) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (k + 0.5) / wide));
  for (const s of strings) for (let h = 1; h <= 10; h++) {
    const hz = midiToHz(s.m) * h;
    if (hz > 2600) break;
    if (strings.some(o => o.i !== s.i && Math.abs(hz - midiToHz(o.m) * Math.max(1, Math.round(hz / midiToHz(o.m)))) < 22)) continue;
    // Turn the sound so this tone stands still: it then jumps only when the string is struck again.
    const turn = 2 * Math.PI * hz / fs, c = Math.cos(turn), d = Math.sin(turn), re = new Float64Array(blocks), im = new Float64Array(blocks);
    let a = 1, b = 0;
    for (let k = 0, n = 0; k < blocks; k++) for (let j = 0; j < step; j++, n++) {
      re[k] += x[n] * a; im[k] += x[n] * b;
      const t = a * c - b * d; b = a * d + b * c; a = t;
    }
    const R = [], I = [];
    for (let k = 0; k + wide <= blocks; k++) {
      let r = 0, i = 0;
      for (let j = 0; j < wide; j++) { r += re[k + j] * hann[j]; i += im[k + j] * hann[j]; }
      R.push(r); I.push(i);
    }
    const jump = [];
    for (let k = half; k < R.length - half; k++) jump.push(Math.hypot(R[k + half] - R[k - half], I[k + half] - I[k - half]));
    const top = Math.max(...jump), usual = jump.reduce((p, q) => p + q, 0) / jump.length;
    if (!top) continue;
    let at = 0, all = 0;
    jump.forEach((v, k) => { const w = Math.max(0, v / top - 0.6); at += w * k; all += w; });
    seen.push({ i: s.i, t: at / all * step / fs * 1000, w: Math.max(0, top / usual - 1.3) * Math.sqrt(top) });
  }
  const sum = f => seen.reduce((p, s) => p + s.w * f(s), 0), all = sum(() => 1);
  if (!all) return { way: null, lean: 0 };
  const mi = sum(s => s.i) / all, mt = sum(s => s.t) / all, across = sum(s => (s.i - mi) ** 2);
  const lean = across > 1e-9 ? sum(s => (s.i - mi) * (s.t - mt)) / across - middle : 0;
  return { way: Math.abs(lean) < 3 ? null : lean > 0 ? 'down' : 'up', lean };
}

// A soft strum over ringing strings is easy to miss. Look closely around the moment it was due: a string
// that is struck again changes its tones at once. Returns how much changed (0 to 1) and where.
export function struckNear(ear, index, notes, reach) {
  const size = 2048, step = 240, from = Math.round(index) - reach - size, x = ear.slice(from, 2 * (reach + size));
  const tones = notes.filter(m => m !== null).flatMap(m => [1, 2, 3, 4].map(h => 2 * Math.PI * midiToHz(m) * h / ear.rate));
  const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const tone = (at, w) => {
    const c = Math.cos(2 * w), d = Math.sin(2 * w);
    let a = Math.cos(w * at), b = Math.sin(w * at), re = 0, im = 0;
    for (let i = 0; i < size; i += 2) { const v = x[at + i] * hann[i]; re += v * a; im += v * b; const t = a * c - b * d; b = a * d + b * c; a = t; }
    return [re, im];
  };
  let best = { much: 0, index };
  for (let at = size; at <= size + 2 * reach; at += step) {
    let change = 0, all = 0;
    for (const w of tones) {
      const [ar, ai] = tone(at - size, w), [br, bi] = tone(at, w);
      change += Math.hypot(ar - br, ai - bi); all += Math.hypot(ar, ai) + Math.hypot(br, bi);
    }
    if (all && change / all > best.much) best = { much: change / all, index: from + at };
  }
  return best;
}
// How loud a strum rings, in dB, once the noise of the pick is over.
export function strumLevel(ear, index) {
  const fs = ear.rate, lead = 1024, x = new Band(fs, 90, 2600).run(ear.slice(Math.round(index + 0.03 * fs) - lead, lead + Math.round(0.1 * fs)));
  return toDb(rms(x, lead));
}

// How much of a strum lies where strings sound and the band on a speaker stays out. Strings give 0.4 or more, the band 0.13 or less.
export function stringShare(ear, index, seconds) {
  const fs = ear.rate, lead = 2048, x = ear.slice(Math.round(index + 0.045 * fs) - lead, lead + Math.round(seconds * fs));
  return rms(new Band(fs, 300, 2600).run(x), lead) / (rms(new Band(fs, 50, 250).run(x), lead) + 1e-9);
}
