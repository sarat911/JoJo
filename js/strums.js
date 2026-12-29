// Spots strums in the mic sound, and names the chord once enough of it has rung.

import { ChordEar, OnsetFinder } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { saved } from './state.js';

export class StrumWatch {
  // onStrum({ time, level, sure }): time is on the audio clock, not yet corrected for the device's delay.
  // sure: most of the sound grew, so it isn't just the strings swelling as they fade
  constructor(ear, instrument, onStrum) {
    this.ear = ear;
    this.onStrum = onStrum;
    this.finder = new OnsetFinder(ear.rate);
    this.finder.least = saved.delay?.leak || 0;
    this.chords = new ChordEar(ear.rate, ...INSTRUMENTS[instrument].range);
    this.waiting = [];
    this.stopListening = ear.listen((samples, frame, deaf) => this.block(samples, frame, deaf));
  }
  close() { this.stopListening(); this.waiting = []; }
  block(samples, frame, deaf) {
    if (deaf) { this.finder.reset(); this.waiting = []; return; }
    for (const hit of this.finder.push(samples, frame)) {
      this.onStrum({ ...hit, time: hit.index / this.ear.rate });
    }
    while (this.waiting.length && this.ear.end >= this.waiting[0].until) {
      const w = this.waiting.shift();
      w.done(this.chords.analyse(this.ear.slice(w.from, w.until - w.from)));
    }
  }
  // Listen to what follows the pick noise, then hand over the notes heard.
  hear(strum, seconds, done) {
    const fs = this.ear.rate, from = Math.round(strum.index + 0.045 * fs);
    this.waiting.push({ from, until: from + Math.round(seconds * fs), done });
  }
}
