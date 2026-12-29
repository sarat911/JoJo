// The mic, the click, and a plucked-string sound. Everything shares one audio clock.

import { Band, OnsetFinder, median, midiToHz, rms } from './dsp.js';

const CLICK_HZ = 4200, ACCENT_HZ = 5200, CLICK_SECONDS = 0.014;

export class Ear {
  constructor() {
    this.size = 1 << 19;                       // about 11 s of sound
    this.ring = new Float32Array(this.size);
    this.end = 0;                              // audio-clock position of the newest sample
    this.first = 0;
    this.fans = new Set();
    this.level = 0;
    this.floor = 0;
    this.deafUntil = 0;
    this.clipped = -9;                         // when the mic was last overloaded
    this.on = false;
  }

  async start() {
    if (this.on) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) throw new Error('insecure');
    // Voice clean-up would treat a ringing string as noise, so ask for it to be off.
    const want = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...want, channelCount: { ideal: 1 } } });
    this.openContext();
    await this.ctx.resume();
    if (!this.tapReady) {
      await this.ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
      this.tapReady = true;
    }
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.tap = new AudioWorkletNode(this.ctx, 'mic-tap', { numberOfOutputs: 1 });
    this.tap.port.onmessage = e => this.take(e.data);
    this.silent = new GainNode(this.ctx, { gain: 0 });
    this.source.connect(this.tap).connect(this.silent).connect(this.ctx.destination);
    this.settings = this.stream.getAudioTracks()[0].getSettings?.() || {};
    this.band = new Band(this.rate, 90, 2600); // where strings sound: no rumble, no hiss
    this.floor = 0;
    this.rawFloor = 0;
    this.blocks = [];
    this.first = 0;
    this.on = true;
    this.keepAwake();
  }
  stop() {
    this.stream?.getTracks().forEach(t => t.stop());
    this.source?.disconnect();
    this.tap?.disconnect();
    this.silent?.disconnect();
    this.on = false;
    this.level = 0;
    this.lock?.release?.().catch(() => {});
    this.lock = null;
  }
  // Sound out works without the mic.
  openContext() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.out = new GainNode(this.ctx, { gain: 1 });
      this.out.connect(this.ctx.destination);
      this.clicks = [CLICK_HZ, ACCENT_HZ].map(hz => this.makeClick(hz));
      this.plucks = new Map();
    }
    return this.ctx;
  }
  async keepAwake() {
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch { /* the screen may dim, nothing else changes */ }
  }
  get rate() { return this.ctx?.sampleRate || 48000; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  take({ frame, samples }) {
    if (!this.on) return;
    if (!this.first) this.first = frame;
    let over = 0;
    for (let i = 0; i < samples.length; i++) {
      this.ring[(frame + i) % this.size] = samples[i];
      if (Math.abs(samples[i]) > 0.985) over++;
    }
    if (over > 2) this.clipped = frame / this.rate;
    this.end = frame + samples.length;
    this.scratch = this.band.run(samples, this.scratch);
    const level = rms(this.scratch);
    this.level = Math.max(level, this.level * 0.86);
    // Room noise: the quietest quarter second lately, in the strings' range and overall.
    this.blocks.push([level, rms(samples)]);
    if (this.blocks.length >= Math.round(0.25 * this.rate / samples.length)) {
      const quiet = k => Math.sqrt(this.blocks.reduce((sum, v) => sum + v[k] * v[k], 0) / this.blocks.length);
      const settle = (was, now) => (now > 0 ? (was ? Math.min(now, was * 1.003) : now) : was);
      this.floor = settle(this.floor, quiet(0));
      this.rawFloor = settle(this.rawFloor, quiet(1));
      this.blocks = [];
    }
    const deaf = frame / this.rate < this.deafUntil;
    for (const fan of this.fans) fan(samples, frame, deaf);
  }
  listen(fan) { this.fans.add(fan); return () => this.fans.delete(fan); }
  // Stop judging while the page itself is making a guitar sound.
  deafen(seconds) { this.deafUntil = Math.max(this.deafUntil, this.now + seconds); }

  slice(from, length) {
    const out = new Float32Array(length), start = Math.max(this.first, this.end - this.size);
    for (let i = 0; i < length; i++) {
      const at = from + i;
      out[i] = at >= start && at < this.end ? this.ring[((at % this.size) + this.size) % this.size] : 0;
    }
    return out;
  }
  latest(length) { return this.slice(this.end - length, length); }

  // ---------- Click ----------

  makeClick(hz) {
    const n = Math.round(CLICK_SECONDS * this.rate), buf = this.ctx.createBuffer(1, n, this.rate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.sin(2 * Math.PI * hz * i / this.rate) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    return buf;
  }
  click(time, accent, to = this.out) {
    const s = new AudioBufferSourceNode(this.ctx, { buffer: this.clicks[accent ? 1 : 0] });
    s.connect(to);
    s.start(time);
    return s;
  }

  // ---------- Plucked string (Karplus-Strong) ----------

  pluck(midi) {
    if (this.plucks.has(midi)) return this.plucks.get(midi);
    const fs = this.rate, hz = midiToHz(midi), n = Math.floor(2.6 * fs), period = fs / hz;
    const len = Math.floor(period - 0.5), part = period - 0.5 - len, tune = (1 - part) / (1 + part);
    const line = new Float32Array(len), pick = Math.max(1, Math.round(len * 0.17));
    let low = 0;
    for (let i = 0; i < len; i++) { low += 0.55 * ((Math.random() * 2 - 1) - low); line[i] = low; }
    const burst = Float32Array.from(line);
    for (let i = 0; i < len; i++) line[i] = burst[i] - 0.8 * burst[(i - pick + len) % len];
    const buf = this.ctx.createBuffer(1, n, fs), d = buf.getChannelData(0);
    const keep = 0.001 ** (1 / (hz * (midi < 55 ? 4.2 : 3)));
    let last = 0, ax = 0, ay = 0, at = 0, top = 0;
    for (let i = 0; i < n; i++) {
      const x = line[at];
      d[i] = x;
      const y = keep * 0.5 * (x + last);
      last = x;
      const z = tune * y + ax - tune * ay;
      ax = y; ay = z;
      line[at] = z;
      at = at + 1 === len ? 0 : at + 1;
    }
    for (const v of d) top = Math.max(top, Math.abs(v));
    for (let i = 0; i < n; i++) d[i] *= 0.9 / top * Math.min(1, (n - i) / (0.2 * fs));
    this.plucks.set(midi, buf);
    return buf;
  }
  // notes: midi numbers, nulls skipped
  strum(notes, { gap = 0.022, gain = 0.3 } = {}) {
    this.openContext();
    this.ctx.resume();
    const t = this.ctx.currentTime + 0.06;
    notes.filter(m => m !== null).forEach((m, i) => {
      const s = new AudioBufferSourceNode(this.ctx, { buffer: this.pluck(m) });
      s.connect(new GainNode(this.ctx, { gain })).connect(this.out);
      s.start(t + i * gap);
    });
    this.deafen(2.9);
  }

  // One strum at a set time, cutting off the one before. up: thin strings first
  strumAt(notes, time, { up = false, gain = 0.3, gap = 0.012 } = {}) {
    const order = notes.filter(m => m !== null), bus = new GainNode(this.ctx, { gain });
    if (up) order.reverse();
    this.lastStrum?.gain.setTargetAtTime(0, time, 0.012);
    this.lastStrum = bus;
    bus.connect(this.out);
    order.forEach((m, i) => {
      const s = new AudioBufferSourceNode(this.ctx, { buffer: this.pluck(m) });
      s.connect(bus);
      s.start(time + i * gap);
    });
  }

  // ---------- How long sound takes to leave the speaker and come back through the mic ----------

  async measureDelay(onBeat = () => {}) {
    const count = 8, step = 0.45, first = this.now + 0.5, fs = this.rate;
    this.deafen(0.5 + count * step + 0.7);
    for (let i = 0; i < count; i++) {
      this.click(first + i * step, false);
      setTimeout(() => onBeat(i + 1, count), (0.5 + i * step) * 1000);
    }
    await new Promise(r => setTimeout(r, (0.5 + count * step + 0.6) * 1000));
    const n = Math.round(CLICK_SECONDS * fs), reach = Math.round(0.42 * fs);
    const cos = new Float32Array(n), sin = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n), a = 2 * Math.PI * CLICK_HZ * i / fs;
      cos[i] = w * Math.cos(a); sin[i] = w * Math.sin(a);
    }
    const found = [];
    for (let k = 0; k < count; k++) {
      const x = this.slice(Math.round((first + k * step) * fs), reach + n), env = [];
      for (let at = 0; at < reach; at += 12) {
        let c = 0, s = 0;
        for (let i = 0; i < n; i++) { c += x[at + i] * cos[i]; s += x[at + i] * sin[i]; }
        env.push(Math.hypot(c, s));
      }
      const top = Math.max(...env), usual = median(env);
      // The first clear arrival, not a later echo off the wall.
      const at = env.findIndex((v, i) => v > 0.6 * top && v >= (env[i + 1] ?? 0));
      if (top > 6 * usual && top > 2e-5) found.push(at * 12 / fs);
    }
    if (found.length < 5) return { ok: false, heard: found.length };
    const mid = median(found), spread = median(found.map(v => Math.abs(v - mid)));
    // Does this speaker rattle enough for a click to pass as a strum? Then ask for more than that.
    const finder = new OnsetFinder(fs), from = Math.round((first - 0.4) * fs);
    const fooled = finder.push(this.slice(from, Math.round((count * step + 0.8) * fs)), from).filter(h => h.sure).map(h => h.level);
    const leak = fooled.length > 1 ? Math.max(...fooled) * 1.6 : 0;
    return { ok: spread < 0.012, heard: found.length, seconds: mid, spread, leak, fooled: fooled.length };
  }
}

// 16-bit WAV, for saving a sample of what the mic hears.
export function toWav(samples, rate) {
  const b = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); b.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  text(36, 'data'); b.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Blob([b.buffer], { type: 'audio/wav' });
}
