// Made-up string sounds, so the tests need no recordings. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChordEar, OnsetFinder, PitchFinder, StringTuner, midiToHz } from '../js/dsp.js';
import { INSTRUMENTS, chordNotes } from '../js/instruments.js';
import { Run, hearChord } from '../js/judge.js';
import { SONGS, barsOf } from '../js/songs.js';

const FS = 48000;
let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function pluck(out, midi, at, gain = 0.2) {
  const f = midiToHz(midi), from = Math.round(at * FS);
  for (let h = 1; h <= 12; h++) {
    const amp = gain * Math.abs(Math.sin(Math.PI * h * 0.18)) / h ** 0.8, fall = 1.4 / h ** 0.6, turn = rand() * 6.28;
    for (let i = 0; from + i < out.length && i < 2 * FS; i++) out[from + i] += amp * Math.exp(-i / FS / fall) * Math.min(1, i / 60) * Math.sin(2 * Math.PI * f * h * i / FS + turn);
  }
}
function sound(seconds, draw) {
  const x = new Float32Array(seconds * FS);
  draw(x);
  for (let i = 0; i < x.length; i++) x[i] += (rand() - 0.5) * 0.002;
  return x;
}
const strum = (x, notes, at) => notes.filter(m => m !== null).forEach((m, i) => pluck(x, m, at + i * 0.01, 0.12 + rand() * 0.08));

for (const name of Object.keys(INSTRUMENTS)) {
  const { strings, set, range } = INSTRUMENTS[name];

  test(`${name}: tuner reads every string to within 3 cents`, () => {
    const finder = new PitchFinder(FS);
    strings.forEach((s, i) => {
      for (const off of [-0.3, 0, 0.2]) {
        const x = sound(1, y => pluck(y, s.midi + off, 0)), tuner = new StringTuner(strings);
        let got;
        for (let at = 4800; at < 24000; at += 2400) got = tuner.update(finder.find(x.subarray(at, at + 4096)), at / FS) || got;
        assert.equal(got.index, i);
        assert.ok(Math.abs(got.cents - off * 100) < 3, `string ${s.number}: ${got.cents} for ${off * 100}`);
      }
    });
  });

  test(`${name}: each chord is told apart from the others and from open strings`, () => {
    const ear = new ChordEar(FS, ...range);
    const listen = notes => ear.analyse(sound(1, y => strum(y, notes, 0.1)).subarray(0.15 * FS, 0.15 * FS + 12288)).chroma;
    for (const played of set) {
      const chroma = listen(chordNotes(name, played));
      for (const want of set) assert.equal(hearChord(chroma, name, want).verdict === 'right', want === played, `asked ${want}, played ${played}`);
    }
    const open = listen(strings.map(s => s.midi));
    for (const want of set) assert.notEqual(hearChord(open, name, want).verdict, 'right', `open strings passed for ${want}`);
  });

  test(`${name}: finds strums on time and ignores the click`, () => {
    const times = [0.6, 1.2, 1.83, 2.4, 2.97, 3.6];
    const x = sound(4.4, y => {
      times.forEach((t, i) => strum(y, chordNotes(name, set[i % 4]), t));
      for (let b = 0; b < 14; b++) for (let i = 0; i < 672; i++) y[Math.round((0.3 + b * 0.3) * FS) + i] += 0.2 * Math.sin(2 * Math.PI * 4200 * i / FS) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 672));
    });
    const finder = new OnsetFinder(FS), hits = [];
    finder.setFloor(0.001);
    for (let i = 0; i < x.length; i += 512) hits.push(...finder.push(x.subarray(i, Math.min(x.length, i + 512)), i));
    assert.equal(hits.length, times.length);
    // A strum takes 30 to 50 ms to cross the strings, so allow for where in it the peak falls.
    hits.forEach((h, i) => assert.ok(h.index / FS - times[i] > -0.01 && h.index / FS - times[i] < 0.06, `strum ${i}: ${h.index / FS - times[i]}`));
  });
}

test('a run sorts strums into on time, early, late and missed', () => {
  const run = new Run([0, 1, 2, 3].map(time => ({ time, chord: time < 2 ? 'G' : 'C' })), 1);
  assert.equal(run.hit(0.02).state, 'on');
  assert.equal(run.hit(0.85).state, 'early');
  assert.equal(run.hit(2.2).state, 'late');
  assert.equal(run.hit(2.21), null);
  assert.equal(run.missedBy(3.5).length, 1);
  assert.equal(run.summary().worst.key, 'G to C');
});

test('every song has a chord and words for every bar, on both instruments', () => {
  for (const song of SONGS) for (const name of Object.keys(INSTRUMENTS)) {
    const bars = barsOf(song, name);
    for (const c of bars) assert.ok(INSTRUMENTS[name].chords[c], `${song.title}: no ${c} on ${name}`);
    for (const v of song.verses) assert.equal(v.bars.length, bars.length);
  }
});
