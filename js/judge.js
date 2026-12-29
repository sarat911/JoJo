// Turns what was heard into something a player can act on.

import { ALL_TRIADS, NOTE_NAMES, fit, midiToHz, triad } from './dsp.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';

const FINGERS = ['', 'index finger', 'middle finger', 'ring finger', 'little finger'];
const list = items => (items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]);

// Is this tone one of the note's first `top` overtones?
const fits = (hz, note, top, near = 0.016) => { const k = hz / midiToHz(note), h = Math.round(k); return h > 0 && h <= top && Math.abs(k / h - 1) < near; };
const size = tone => tone.amp ** 0.6;        // one very loud tone shouldn't outvote all the others
const played = (instrument, name) => chordNotes(instrument, name).filter(m => m !== null);

// Of the tones this note would make: how many can't come from the strings of the chord?
// share: out of this note's own tones; proof: out of the whole sound; body: how many of its first four are there.
function alone(tones, chord, note, near) {
  let its = 0, only = 0, all = 0;
  for (const t of tones) {
    all += size(t);
    if (!fits(t.hz, note, 6)) continue;
    its += size(t);
    if (!chord.some(m => fits(t.hz, m, 12, near))) only += size(t);
  }
  return { share: its ? only / its : 0, proof: all ? only / all : 0, body: body(tones, note) };
}
const body = (tones, note) => [1, 2, 3, 4].filter(h => tones.some(t => Math.abs(t.hz / midiToHz(note) / h - 1) < 0.016)).length / 4;

// Can this note of the chord be heard? Some of its tones can't come from the other strings, and those tell.
function rings(tones, chord, pc) {
  const its = chord.filter(m => m % 12 === pc), rest = chord.filter(m => m % 12 !== pc);
  let own = 0, all = 0;
  for (const t of tones) { all += size(t); if (its.some(m => fits(t.hz, m, 6)) && !rest.some(m => fits(t.hz, m, 12))) own += size(t); }
  return own > 0.023 * all;
}

// How well do these notes explain the sound? 1 when every tone is theirs and all of them are there.
function match(tones, notes) {
  let all = 0, theirs = 0;
  for (const t of tones) { all += size(t); if (notes.some(m => fits(t.hz, m, 12))) theirs += size(t); }
  return all ? theirs / all * notes.reduce((sum, m) => sum + body(tones, m), 0) / notes.length : 0;
}

// The notes heard, without those that are only overtones of the chord. (B rings with an F sharp in it.)
function heardIn({ chroma, tones }, instrument, name) {
  const out = Float64Array.from(chroma), { pcs } = triad(name), chord = played(instrument, name), [low, high] = INSTRUMENTS[instrument].range;
  for (let pc = 0; pc < 12; pc++) {
    if (pcs.includes(pc) || out[pc] < 0.05) continue;
    let real = 0;
    for (let note = low; note <= high; note++) if (note % 12 === pc) real = Math.max(real, alone(tones, chord, note).share);
    if (real < 0.25) out[pc] *= 0.2;
  }
  return out;
}

// Strings that don't give the note they should: ringing open, pressed at another fret, or played when they should be left out.
function slips(tones, instrument, name, missing) {
  const { strings, chords } = INSTRUMENTS[instrument], { frets } = chords[name], sounding = chordNotes(instrument, name), out = [];
  const rest = i => sounding.filter((m, k) => m !== null && k !== i), left = new Set(strings.keys());
  // Take the clearest one first, since its overtones may look like other strings too.
  while (left.size) {
    const likely = [];
    for (const i of left) {
      const own = sounding[i];
      if (own !== null && alone(tones, rest(i), own).proof > 0.05) continue;     // it can be heard to ring as it should
      // When the string's own note is missing, less is enough, and small differences in pitch count:
      // E minor and E major are one fret apart, and that note hides among the overtones of E.
      const gone = own !== null && missing.includes(own % 12);
      for (let fret = 0; fret < 5; fret++) {
        const note = strings[i].midi + fret, its = gone ? alone(tones, rest(i), note, 0.006) : alone(tones, rest(-1), note);
        // Several strings can give the same note. Take one whose own note is missing, then one that belongs to the chord, then an open one.
        if (fret !== frets[i] && its.proof > (gone ? 0.035 : 0.05)) likely.push({ i, fret, note, sure: its.proof * its.body, rank: 4 * gone + 2 * (own !== null) + !fret });
      }
    }
    if (!likely.length) break;
    const { note } = likely.reduce((a, b) => (b.sure > a.sure ? b : a)), best = likely.filter(t => t.note === note).reduce((a, b) => (b.rank > a.rank ? b : a));
    out.push(best);
    sounding[best.i] = note;
    left.delete(best.i);
  }
  return out;
}

// heard: from ChordEar.analyse. verdict: 'right', 'nearly' (one string off) or 'wrong'
export function hearChord(heard, instrument, name) {
  const { set } = INSTRUMENTS[instrument], want = triad(name), chroma = heardIn(heard, instrument, name);
  const score = fit(chroma, want.pcs);
  const rival = set.filter(n => n !== name).map(n => ({ name: n, score: fit(heardIn(heard, instrument, n), triad(n).pcs) })).sort((a, b) => b.score - a.score)[0];
  let extra = -1, foreign = 0, total = 0;      // the strongest note outside the chord, and all of them
  chroma.forEach((v, pc) => {
    total += v;
    if (want.pcs.includes(pc)) return;
    foreign += v;
    if (extra < 0 || v > chroma[extra]) extra = pc;
  });
  const chord = played(instrument, name), missing = want.pcs.filter(pc => !rings(heard.tones, chord, pc)), found = slips(heard.tones, instrument, name, missing), { frets } = INSTRUMENTS[instrument].chords[name];
  // Brushing a string that should be left out is worth a word, but the chord is still right.
  const off = found.filter(f => frets[f.i] >= 0), brushed = found.filter(f => frets[f.i] < 0);

  // How far the chord, slips and all, explains the sound better than any other one does.
  const withSlips = chordNotes(instrument, name).map((m, i) => found.find(f => f.i === i)?.note ?? m).filter(m => m !== null);
  const other = set.filter(n => n !== name).map(n => ({ name: n, match: match(heard.tones, played(instrument, n)) })).sort((a, b) => b.match - a.match)[0];
  const ahead = match(heard.tones, withSlips) - 0.1 * brushed.length - other.match;

  let verdict = 'wrong';
  if (!off.length && ((score >= 0.7 && score > rival.score) || (ahead > 0.1 && !missing.length)) && (brushed.length || (chroma[extra] < 0.4 && foreign / total < 0.21))) verdict = 'right';
  else if (off.length === 1 ? ahead > -0.02 : !off.length && ((score >= 0.7 && score > rival.score - 0.02 && chroma[extra] < 0.8) || (ahead > 0.1 && missing.length < 2))) verdict = 'nearly';

  let sounded = null;
  if (verdict === 'wrong') {
    const any = ALL_TRIADS.map(t => ({ name: t.name, score: fit(heard.chroma, t.pcs) })).sort((a, b) => b.score - a.score)[0];
    if (other.match >= 0.75 || (rival.score >= 0.86 && rival.name === other.name)) sounded = other.name;
    else if (any.score >= 0.92 && any.name !== name) sounded = any.name;
  }

  return {
    verdict,
    sounded,
    score,
    rival: rival.name,
    rivalScore: rival.score,
    slips: found,
    notes: want.pcs.map(pc => ({ name: NOTE_NAMES[pc], heard: !missing.includes(pc) })),
    tip: tipFor(instrument, name, { off, brushed, extra: verdict !== 'right' && chroma[extra] >= 0.3 ? extra : -1, missing, sounded }),
    clean: verdict === 'right' && !missing.length && !found.length,
  };
}

// For the report: '5at0' is string 5 ringing open
export const inShort = (j, instrument) => j.slips.map(f => `${INSTRUMENTS[instrument].strings[f.i].number}at${f.fret}`).join('+');

function tipFor(instrument, name, { off, brushed, extra, missing, sounded }) {
  const { strings, chords } = INSTRUMENTS[instrument], { frets, fingers } = chords[name];
  if (sounded && INSTRUMENTS[instrument].set.includes(sounded)) return 'Check the shape against the picture.';
  const open = off.filter(f => !f.fret);
  if (open.length > 1) return `Strings ${list(open.map(f => strings[f.i].number))} are ringing open. Press them just behind the fret.`;
  if (off.length) {
    const { i, fret } = off[0], { number } = strings[i];
    if (!fret) return `String ${number} is ringing open. Press it at fret ${frets[i]} with your ${FINGERS[fingers[i]]}.`;
    if (!frets[i]) return `String ${number} should be open. Take your finger off it.`;
    return `String ${number} sounds like fret ${fret}. It should be at fret ${frets[i]}.`;
  }
  if (brushed.length) return `Next time, leave out string${brushed.length > 1 ? 's' : ''} ${list(brushed.map(f => strings[f.i].number).sort((a, b) => b - a))}.`;
  if (extra >= 0) return `There’s an extra ${NOTE_NAMES[extra]} in there. Use “Check each string” to find it.`;
  if (missing.length) {
    const on = strings.map((_, i) => i).filter(i => chordNotes(instrument, name)[i] % 12 === missing[0] && frets[i] >= 0), names = `String${on.length > 1 ? 's' : ''} ${list(on.map(i => strings[i].number))}`;
    const how = on.every(i => !frets[i]) ? `${names} should ring open. Is a finger touching ${on.length > 1 ? 'them' : 'it'}?` : on.length > 1 ? `Check strings ${list(on.map(i => strings[i].number))}: press close to the fret.` : `Press string ${strings[on[0]].number} just behind fret ${frets[on[0]]}, on your fingertip.`;
    return `I can’t hear ${NOTE_NAMES[missing[0]]}. ${how}`;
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
