// Moves a song to a key whose chords JoJo teaches.

import { ALL_TRIADS, triad } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';

// How hard a chord is to land on. Used to choose between keys.
const EFFORT = {
  guitar: { G: 1, C: 1, D: 1, Em: 0.8, Am: 1, A: 1.3, E: 1.3, Dm: 2 },
  ukulele: { C: 0.7, Am: 0.7, F: 1, G: 1.4, A: 1.1, Dm: 1.5, D: 1.8, Em: 2 },
};
export const move = (chord, by) => { const { pcs } = triad(chord), minor = chord.endsWith('m') ? 'm' : ''; return ALL_TRIADS.find(t => t.pcs[0] === (pcs[0] + by) % 12 && t.name.endsWith('m') === !!minor).name; };
// A chord JoJo doesn't teach gives way to the one that shares the most notes with it, and best
// its relative: D for B minor.
export function standIn(instrument, chord) {
  const { chords } = INSTRUMENTS[instrument], want = triad(chord).pcs, kin = chord.endsWith('m') ? move(chord, 3).slice(0, -1) : move(chord, 9) + 'm';
  const near = c => { const { pcs } = triad(c); return pcs.filter(p => want.includes(p)).length * 10 + (c === kin ? 4 : 0) - EFFORT[instrument][c]; };
  return chords[chord] ? chord : Object.keys(chords).reduce((a, b) => (near(b) > near(a) ? b : a));
}
// counts: how often each chord comes, in the key it was written in. Best key first.
export function keysFor(counts, instrument) {
  const { chords } = INSTRUMENTS[instrument], names = Object.keys(counts), all = names.reduce((n, c) => n + counts[c], 0) || 1;
  const keys = Array.from({ length: 12 }, (_, by) => {
    const real = names.map(c => move(c, by)), miss = real.filter(c => !chords[c]);
    const effort = names.reduce((sum, c) => sum + counts[c] * EFFORT[instrument][standIn(instrument, move(c, by))], 0) / all;
    return { by, chords: real, miss, cost: miss.length * 10 + names.reduce((sum, c) => sum + (chords[move(c, by)] ? 0 : counts[c] * 4), 0) / all + effort + (by ? 0.25 : 0) };
  }).sort((a, b) => a.cost - b.cost);
  const least = keys[0].miss.length;
  return keys.filter(k => k.miss.length <= least);
}
export function count(parts) {
  const out = {};
  for (const p of parts) for (const l of p.lines) for (const [c] of l.on) out[c] = (out[c] || 0) + 1;
  return out;
}
