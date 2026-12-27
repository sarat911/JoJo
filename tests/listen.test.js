// Made-up string sounds, so the tests need no recordings. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChordEar, Needle, OnsetFinder, StringEar, midiToHz } from '../js/dsp.js';
import { INSTRUMENTS, chordNotes } from '../js/instruments.js';
import { Run, hearChord } from '../js/judge.js';
import { SONGS, barsOf } from '../js/songs.js';

const FS = 48000;
let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function pluck(out, midi, at, gain = 0.2, odd = 1, stop = Infinity) {
  const f = midiToHz(midi), from = Math.round(at * FS);
  for (let h = 1; h <= 12; h++) {
    const amp = (h % 2 ? odd : 1) * gain * Math.abs(Math.sin(Math.PI * h * 0.18)) / h ** 0.8, fall = 1.4 / h ** 0.6, turn = rand() * 6.28;
    const end = Math.min(out.length - from, 2 * FS, (stop - at) * FS);
    for (let i = 0; i < end; i++) out[from + i] += Math.min(1, (end - i) / 900) * amp * Math.exp(-i / FS / fall) * Math.min(1, i / 60) * Math.sin(2 * Math.PI * f * h * i / FS + turn);
  }
}
function sound(seconds, draw) {
  const x = new Float32Array(seconds * FS);
  draw(x);
  for (let i = 0; i < x.length; i++) x[i] += (rand() - 0.5) * 0.002;
  return x;
}
// A string plucked hard starts sharp and sinks as it fades.
function sink(x, cents, from) {
  const y = new Float32Array(x.length);
  for (let i = 0, p = 0; i < y.length && p + 1 < x.length; i++) {
    const j = Math.floor(p);
    y[i] = x[j] * (1 - p + j) + x[j + 1] * (p - j);
    p += 2 ** (i < from * FS ? 0 : cents * Math.exp((from - i / FS) / 0.8) / 1200);
  }
  return y;
}
// A new strum stops the strings that were ringing.
const strum = (x, notes, at, stop) => notes.filter(m => m !== null).forEach((m, i) => pluck(x, m, at + i * 0.01, 0.12 + rand() * 0.08, 1, stop));

for (const name of Object.keys(INSTRUMENTS)) {
  const { strings, set, range } = INSTRUMENTS[name];

  const tune = (x, listener = new StringEar(FS, strings), needle = new Needle()) => {
    let got = null;
    for (let end = listener.length; end <= x.length; end += 2048) got = needle.update(listener.hear(x.subarray(end - listener.length, end)), end / FS) || got;
    return got;
  };

  test(`${name}: tuner reads every string to within 3 cents`, () => {
    strings.forEach((s, i) => {
      for (const off of [-0.3, 0, 0.2]) {
        const got = tune(sound(1.2, y => pluck(y, s.midi + off, 0.3)));
        assert.equal(got?.index, i, `string ${s.number}`);
        assert.ok(Math.abs(got.cents - off * 100) < 3, `string ${s.number}: ${got.cents} for ${off * 100}`);
      }
    });
  });

  test(`${name}: a string that sounds mostly like its octave is still itself`, () => {
    strings.forEach((s, i) => assert.equal(tune(sound(1.2, y => pluck(y, s.midi, 0.3, 0.2, 0.12)))?.index, i, `string ${s.number}`));
  });

  test(`${name}: a hard pluck is shown nearer to where it will settle, and the next one straight away`, () => {
    strings.forEach((s, i) => {
      const listener = new StringEar(FS, strings), needle = new Needle(), hard = seconds => sink(sound(seconds, y => pluck(y, s.midi, 0.3)), 40, 0.3);
      const first = tune(hard(1.2), listener, needle);
      assert.equal(first?.index, i, `string ${s.number}`);
      assert.ok(first.now > 12, `string ${s.number}: still sounding ${first.now} sharp`);
      assert.ok(Math.abs(first.cents) < 12, `string ${s.number}: showed ${first.cents}`);
      listener.reset(); needle.reset();
      const next = tune(hard(0.62), listener, needle);
      assert.ok(next.now > 20, `string ${s.number}: still sounding ${next.now} sharp`);
      assert.ok(Math.abs(next.cents) < 12, `string ${s.number}: showed ${next.cents} soon after the next pluck`);
    });
  });

  test(`${name}: a low string missing its odd overtones isn't taken for a higher one that is out of tune`, () => {
    // The low strings, as a tuner app on another phone plays them.
    strings.filter(s => s.midi < 48).forEach(s => {
      const got = tune(sound(1.2, y => { for (const [h, a] of [[2, 0.15], [4, 0.08], [6, 0.05]]) for (let i = 0; i + 14400 < y.length; i++) y[i + 14400] += a * Math.exp(-i / FS) * Math.min(1, i / 60) * Math.sin(2 * Math.PI * midiToHz(s.midi) * h * i / FS); }));
      assert.equal(strings[got?.index]?.number, s.number);
      assert.ok(Math.abs(got.cents) < 3, `${got.cents}`);
    });
  });

  test(`${name}: a string plucked again in another place keeps its name`, () => {
    strings.forEach((s, i) => {
      const x = sound(3.5, y => {
        for (const [at, place, stop] of [[0.3, 0.18, 1.4], [1.4, 0.34, 2.4], [2.4, 0.09, 9]]) for (let h = 1; h <= 12; h++) {
          const amp = 0.25 * Math.abs(Math.sin(Math.PI * h * place)) / h ** 0.8 * (h * midiToHz(s.midi) < 130 ? 0.2 : 1), turn = rand() * 6.28, from = Math.round(at * FS);
          for (let n = 0; from + n < Math.min(y.length, stop * FS); n++) y[from + n] += amp * Math.exp(-n / FS / 1.4 * h ** 0.6) * Math.min(1, n / 60) * Math.sin(2 * Math.PI * midiToHz(s.midi) * h * n / FS + turn);
        }
      });
      const listener = new StringEar(FS, strings), needle = new Needle();
      for (let end = listener.length; end <= x.length; end += 2048) {
        const got = needle.update(listener.hear(x.subarray(end - listener.length, end)), end / FS);
        if (got) assert.equal(got.index, i, `string ${s.number} at ${(end / FS).toFixed(2)} s`);
      }
    });
  });

  test(`${name}: the tuner follows new plucks while old ones ring, and stays quiet in silence`, () => {
    assert.equal(tune(sound(2, () => {})), null);
    const x = sound(0.3 + strings.length, y => strings.forEach((s, i) => pluck(y, s.midi, 0.3 + i)));
    for (let i = 0; i < strings.length; i++) assert.equal(tune(x.subarray(0, Math.round((1.2 + i) * FS)), new StringEar(FS, strings), new Needle())?.index, i, `string ${strings[i].number}`);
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
      times.forEach((t, i) => strum(y, chordNotes(name, set[i % 4]), t, times[i + 1]));
      for (let b = 0; b < 14; b++) for (let i = 0; i < 672; i++) y[Math.round((0.3 + b * 0.3) * FS) + i] += 0.2 * Math.sin(2 * Math.PI * 4200 * i / FS) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 672));
    });
    const finder = new OnsetFinder(FS), hits = [];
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
