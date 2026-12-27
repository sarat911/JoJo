// Turns what was heard into something a player can act on.

import { ALL_TRIADS, NOTE_NAMES, fit, pitchClass, triad } from './dsp.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';

const FINGERS = ['', 'index finger', 'middle finger', 'ring finger', 'little finger'];
const list = items => (items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]);

// verdict: 'right', 'nearly' (one string off) or 'wrong'
export function hearChord(chroma, instrument, name) {
  const { set } = INSTRUMENTS[instrument];
  const want = triad(name);
  const score = fit(chroma, want.pcs);
  const rivals = set.filter(n => n !== name).map(n => ({ name: n, score: fit(chroma, triad(n).pcs) }));
  const rival = rivals.sort((a, b) => b.score - a.score)[0];
  let extra = -1;
  for (let i = 0; i < 12; i++) if (!want.pcs.includes(i) && (extra < 0 || chroma[i] > chroma[extra])) extra = i;
  const extraAmount = chroma[extra];
  let foreign = 0, total = 0;                  // how much of the sound is outside the chord
  for (let i = 0; i < 12; i++) { total += chroma[i]; if (!want.pcs.includes(i)) foreign += chroma[i]; }
  foreign /= total || 1;
  const missing = want.pcs.filter(pc => chroma[pc] < 0.16);
  const leads = score > rival.score;

  let verdict = 'wrong';
  if (score >= 0.7 && leads && extraAmount < 0.4 && foreign < 0.21) verdict = 'right';
  else if (score >= 0.7 && score > rival.score - 0.02 && extraAmount < 0.72 && foreign < 0.36) verdict = 'nearly';

  let sounded = null;
  if (verdict === 'wrong') {
    const others = ALL_TRIADS.map(t => ({ name: t.name, score: fit(chroma, t.pcs) })).sort((a, b) => b.score - a.score);
    if (rival.score >= 0.86) sounded = rival.name;
    else if (others[0].score >= 0.92 && others[0].name !== name) sounded = others[0].name;
  }

  return {
    verdict,
    sounded,
    score,
    rival: rival.name,
    rivalScore: rival.score,
    notes: want.pcs.map(pc => ({ name: NOTE_NAMES[pc], heard: chroma[pc] >= 0.16 })),
    tip: tipFor(chroma, instrument, name, { extra: verdict !== 'right' && extraAmount >= 0.3 ? extra : -1, missing, sounded }),
    clean: verdict === 'right' && !missing.length,
  };
}

function tipFor(chroma, instrument, name, { extra, missing, sounded }) {
  const { strings, chords } = INSTRUMENTS[instrument];
  const { frets, fingers } = chords[name];
  if (sounded && INSTRUMENTS[instrument].set.includes(sounded)) return `Check the shape against the picture.`;
  if (extra >= 0) {
    const open = strings.findIndex((s, i) => frets[i] > 0 && pitchClass(s.midi) === extra);
    if (open >= 0) return `String ${strings[open].number} is ringing open. Press it at fret ${frets[open]} with your ${FINGERS[fingers[open]]}.`;
    const skip = strings.findIndex((s, i) => frets[i] < 0 && pitchClass(s.midi) === extra);
    if (skip >= 0) return `Leave out string ${strings[skip].number}. Start the strum one string later.`;
    const near = strings.findIndex((s, i) => frets[i] > 0 && [1, -1].some(d => pitchClass(s.midi + frets[i] + d) === extra));
    if (near >= 0) return `Check string ${strings[near].number}. It should be at fret ${frets[near]}.`;
    return `There's an extra ${NOTE_NAMES[extra]} in there. Use “Check each string” to find it.`;
  }
  if (missing.length) {
    const pc = missing[0];
    const on = chordNotes(instrument, name).map((m, i) => (m !== null && pitchClass(m) === pc ? strings[i].number : 0)).filter(Boolean);
    return `I can't hear ${NOTE_NAMES[pc]}. Check string${on.length > 1 ? 's' : ''} ${list(on)}: press close to the fret, and keep other fingers off.`;
  }
  return '';
}

// ---------- Timing ----------

// beats: [{ time, chord }] in seconds. Keeps track of which beat each strum belongs to.
export class Run {
  constructor(beats, gap) {
    this.beats = beats.map((b, i) => ({ ...b, i, state: 'due', off: null, verdict: null }));
    this.reach = Math.min(0.45 * gap, 0.38);
    this.good = 0.09;
  }
  // A strum at this time: which beat was it for?
  hit(time) {
    let best = null;
    for (const b of this.beats) {
      if (b.state !== 'due') continue;
      const d = time - b.time;
      if (Math.abs(d) <= this.reach && (!best || Math.abs(d) < Math.abs(time - best.time))) best = b;
    }
    if (!best) return null;
    best.off = time - best.time;
    best.state = Math.abs(best.off) <= this.good ? 'on' : best.off < 0 ? 'early' : 'late';
    return best;
  }
  // Beats that have gone by without a strum.
  missedBy(time) {
    const gone = this.beats.filter(b => b.state === 'due' && time > b.time + this.reach);
    for (const b of gone) b.state = 'missed';
    return gone;
  }
  summary() {
    const n = this.beats.length;
    const full = this.beats.filter(b => b.state === 'on' && b.verdict === 'right').length;
    const chordRight = this.beats.filter(b => b.verdict === 'right').length;
    const heard = this.beats.filter(b => b.off !== null);
    const offs = heard.map(b => b.off).sort((a, b) => a - b);
    const mid = offs.length ? offs[offs.length >> 1] : 0;
    const spread = offs.length ? offs.map(o => Math.abs(o - mid)).sort((a, b) => a - b)[offs.length >> 1] : 0;
    const changes = new Map();
    this.beats.forEach((b, i) => {
      const from = i ? this.beats[i - 1].chord : null;
      if (!from || from === b.chord) return;
      const key = from + ' to ' + b.chord;
      const c = changes.get(key) || { key, from, to: b.chord, tries: 0, bad: 0, late: 0 };
      c.tries++;
      if (!(b.state === 'on' && b.verdict === 'right')) c.bad++;
      if (b.state === 'late') c.late++;
      changes.set(key, c);
    });
    const worst = [...changes.values()].filter(c => c.bad).sort((a, b) => b.bad / b.tries - a.bad / a.tries || b.bad - a.bad)[0] || null;
    return { n, full, chordRight, heard: heard.length, mid, spread, changes: [...changes.values()], worst };
  }
}
