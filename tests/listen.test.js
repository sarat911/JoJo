// Made-up string sounds, so the tests need no recordings. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChordEar, OnsetFinder, StringEar, median, midiToHz, struckNear, strumLevel, strumWay, triad } from '../js/dsp.js';
import { INSTRUMENTS, chordNotes } from '../js/instruments.js';
import { hearChord } from '../js/judge.js';
import { cues, timeWords } from '../js/sing.js';
import { SONGS, layOut, near, plainParts } from '../js/songs.js';
import { mapSong } from '../js/lyrics.js';

const FS = 48000;
let seed = +process.env.SEED || 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Some guitars and mics give far more of a string's second overtone than of the note itself.
const HOLLOW = [0.18, 1, 0.4, 0.4, 0.15, 0.1];
function pluck(out, midi, at, gain = 0.2, odd = 1, stop = Infinity, shape = null) {
  const f = midiToHz(midi), from = Math.round(at * FS);
  for (let h = 1; h <= (shape?.length || 12); h++) {
    const amp = gain * (shape ? shape[h - 1] : (h % 2 ? odd : 1) * Math.abs(Math.sin(Math.PI * h * 0.18)) / h ** 0.8), fall = 1.4 / h ** 0.6, turn = rand() * 6.28;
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
// A new strum stops the strings that were ringing.
const strum = (x, notes, at, stop, shape) => notes.filter(m => m !== null).forEach((m, i) => pluck(x, m, at + i * 0.01, 0.12 + rand() * 0.08, 1, stop, shape));

for (const name of Object.keys(INSTRUMENTS)) {
  const { strings, set, range, chords } = INSTRUMENTS[name];

  // The string named most in the last half second, and its middle reading.
  const tune = (x, listener = new StringEar(FS, strings)) => {
    const heard = [];
    for (let end = listener.length; end <= x.length; end += 2048) heard.push(listener.hear(x.subarray(end - listener.length, end)));
    const late = heard.slice(-12).filter(Boolean), index = strings.map((_, i) => late.filter(h => h.index === i).length).reduce((m, n, i, all) => (n > all[m] ? i : m), 0);
    return late.length ? { index, cents: median(late.filter(h => h.index === index).map(h => h.off * 100)) } : null;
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

  test(`${name}: a string plucked again in another place keeps its name`, () => {
    strings.forEach((s, i) => {
      const x = sound(3.5, y => {
        for (const [at, place, stop] of [[0.3, 0.18, 1.4], [1.4, 0.34, 2.4], [2.4, 0.09, 9]]) for (let h = 1; h <= 12; h++) {
          const amp = 0.25 * Math.abs(Math.sin(Math.PI * h * place)) / h ** 0.8 * (h * midiToHz(s.midi) < 130 ? 0.2 : 1), turn = rand() * 6.28, from = Math.round(at * FS);
          for (let n = 0; from + n < Math.min(y.length, stop * FS); n++) y[from + n] += amp * Math.exp(-n / FS / 1.4 * h ** 0.6) * Math.min(1, n / 60) * Math.sin(2 * Math.PI * midiToHz(s.midi) * h * n / FS + turn);
        }
      });
      const listener = new StringEar(FS, strings), named = [];
      for (let end = listener.length; end <= x.length; end += 2048) { const got = listener.hear(x.subarray(end - listener.length, end)); if (got && got.since > 3) named.push(got.index); }
      assert.ok(named.filter(k => k !== i).length <= named.length * 0.03, `string ${s.number}: ${named.join('')}`);
    });
  });

  test(`${name}: the tuner follows new plucks while old ones ring, and stays quiet in silence`, () => {
    assert.equal(tune(sound(2, () => {})), null);
    const x = sound(0.3 + strings.length, y => strings.forEach((s, i) => pluck(y, s.midi, 0.3 + i)));
    for (let i = 0; i < strings.length; i++) assert.equal(tune(x.subarray(0, Math.round((1.2 + i) * FS)))?.index, i, `string ${strings[i].number}`);
  });

  const ear = new ChordEar(FS, ...range);
  const listen = (notes, shape) => ear.analyse(sound(1, y => strum(y, notes, 0.1, Infinity, shape)).subarray(0.15 * FS, 0.15 * FS + 12288));

  test(`${name}: each chord is told apart from the others and from open strings`, () => {
    for (const played of set) {
      const heard = listen(chordNotes(name, played));
      for (const want of set) assert.equal(hearChord(heard, name, want).verdict === 'right', want === played, `asked ${want}, played ${played}`);
    }
    const open = listen(strings.map(s => s.midi));
    for (const want of set) assert.notEqual(hearChord(open, name, want).verdict, 'right', `open strings passed for ${want}`);
  });

  test(`${name}: strong overtones aren't taken for extra notes`, () => {
    for (const played of set) for (let k = 0; k < 5; k++) {
      const got = hearChord(listen(chordNotes(name, played), HOLLOW), name, played);
      assert.equal(got.verdict, 'right', `${played}: ${got.verdict}. ${got.tip}`);
    }
  });

  test(`${name}: a noisy room isn't taken for wrong notes`, () => {
    for (const played of set) for (let k = 0; k < 8; k++) {
      let rumble = 0;
      const x = sound(1, y => { strum(y, chordNotes(name, played), 0.1); for (let i = 0; i < y.length; i++) { rumble = 0.996 * rumble + rand() - 0.5; y[i] = y[i] * 0.2 + rumble * 0.003; } });
      const got = hearChord(ear.analyse(x.subarray(0.15 * FS, 0.15 * FS + 12288)), name, played);
      assert.equal(got.verdict, 'right', `${played}: ${got.verdict}. ${got.tip}`);
      assert.equal(got.slips.length, 0, `${played}: ${got.tip}`);
    }
  });

  test(`${name}: a finger that isn't pressing is missed, and named`, () => {
    for (const shape of [null, HOLLOW]) for (const want of set) chords[want].frets.forEach((fret, i) => {
      if (fret < 1) return;
      // E minor on the ukulele is still E minor with string 2 open: the same three notes are there.
      const left = new Set(chordNotes(name, want).map((m, k) => (k === i ? strings[i].midi : m)).filter(m => m !== null).map(m => m % 12));
      if (triad(want).pcs.length === left.size && triad(want).pcs.every(p => left.has(p))) return;
      const got = hearChord(listen(chordNotes(name, want).map((m, k) => (k === i ? strings[i].midi : m)), shape), name, want);
      assert.equal(got.verdict, 'nearly', `${want} without string ${strings[i].number}`);
      assert.match(got.tip, new RegExp(`^String ${strings[i].number} is ringing open`), want);
    });
  });

  test(`${name}: finds strums on time and ignores the click`, () => {
    const times = [0.6, 1.2, 1.83, 2.4, 2.97, 3.6];
    const x = sound(4.4, y => {
      times.forEach((t, i) => strum(y, chordNotes(name, set[i % 4]), t, times[i + 1]));
      for (let b = 0; b < 14; b++) for (let i = 0; i < 672; i++) y[Math.round((0.3 + b * 0.3) * FS) + i] += 0.2 * Math.sin(2 * Math.PI * 4200 * i / FS) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 672));
    });
    const finder = new OnsetFinder(FS), hits = [];
    for (let i = 0; i < x.length; i += 512) hits.push(...finder.push(x.subarray(i, Math.min(x.length, i + 512)), i).filter(h => h.sure));
    assert.equal(hits.length, times.length);
    // A strum takes 30 to 50 ms to cross the strings, so allow for where in it the peak falls.
    hits.forEach((h, i) => assert.ok(h.index / FS - times[i] > -0.01 && h.index / FS - times[i] < 0.06, `strum ${i}: ${h.index / FS - times[i]}`));
  });

  test(`${name}: strings that swell as they ring aren't taken for more strums`, () => {
    for (const chord of set) for (let k = 0; k < 6; k++) {
      const x = sound(3, y => strum(y, chordNotes(name, chord), 0.4)), finder = new OnsetFinder(FS), hits = [];
      for (let i = 0; i < x.length; i += 512) hits.push(...finder.push(x.subarray(i, Math.min(x.length, i + 512)), i).filter(h => h.sure));
      assert.equal(hits.length, 1, `${chord}: ${hits.map(h => (h.index / FS).toFixed(2))}`);
    }
  });
}

test('every song fits its bars, and has shapes for every chord on both instruments', () => {
  for (const song of SONGS) for (const name of Object.keys(INSTRUMENTS)) {
    const plain = plainParts(song);
    for (const parts of [plain, song.album?.(plain)].filter(Boolean)) {
      const { slots, sections, bars, beats } = layOut(song, parts, name);
      for (const s of slots) assert.ok(INSTRUMENTS[name].chords[s.chord], `${song.title}: no ${s.chord} on ${name}`);
      for (const b of bars) assert.equal(b.chords.reduce((n, c) => n + c[1], 0), song.beats);
      for (const s of sections) assert.equal(s.from % song.beats, 0);
      assert.equal(bars.length * song.beats, beats);
      for (const p of parts) p.words?.forEach((w, i) => assert.equal(w.length, p.lines[i].words));
    }
  }
});
test('What a Beautiful Name keeps time with the album: 94 bars at 68 beats a minute', () => {
  const song = SONGS[0], { sections } = layOut(song, song.album(plainParts(song)), 'ukulele'), at = name => sections.find(s => s.name === name).from * 60 / song.tempo;
  assert.equal(sections.at(-1).to, 93 * 4);
  // Seconds from verse 1, against timed lyrics of the recording; singing starts up to 3 s before a chorus or bridge lands.
  for (const [name, sung] of [['Chorus 1', 25.6], ['Chorus 2', 85.4], ['Bridge', 163.4], ['Chorus 3', 219.5], ['Bridge, second half', 248.2], ['Chorus 4', 276.2]]) {
    const lead = at(name) - at('Verse 1') - sung;
    assert.ok(lead > 2 && lead < 3.2, `${name}: ${lead.toFixed(1)}`);
  }
});
test('pasted words find their parts, with or without headings', () => {
  const { shapes, plain } = SONGS[0];
  let n = 0;
  const line = l => Array.from({ length: l.words }, () => 'w' + ++n).join(' '), songs = plain.map(([k, v]) => shapes[k][v].map(line));
  const looks = text => mapSong(text, shapes).sections.map(s => s.kind + s.lines.length).join(' '), want = 'verse4 chorus7 verse4 chorus9 bridge12 chorus7';
  assert.equal(looks(songs.map(s => s.join('\n')).join('\n\n')), want);
  assert.equal(looks(songs.map(s => s.join('\n')).join('\n')), want);
  assert.equal(looks(songs.map((s, i) => `[${plain[i][0][0].toUpperCase()}${plain[i][0].slice(1)}]\n` + s.join('\n')).join('\n\n')), want);
  assert.equal(looks(songs.map(s => s.join(' ')).join('\n\n')), want);
  assert.equal(looks('some other song altogether'), '');
});
test('a strum near a change may belong to either chord', () => {
  const slots = [{ at: 0, long: 4 }, { at: 4, long: 2 }, { at: 6, long: 4 }];
  assert.deepEqual(near(slots, 2), [0]);
  assert.deepEqual(near(slots, 3.6), [0, 1]);
  assert.deepEqual(near(slots, 4.3), [1, 0]);
  assert.deepEqual(near(slots, -0.3), [0]);
  assert.deepEqual(near(slots, 11), []);
});

// ---------- Strumming patterns ----------

import { PATTERNS, PatternRun } from '../js/patterns.js';
// Strings that are struck again stop what they were ringing, one after the other.
function pattern(name, chord, strokes) {
  const notes = chordNotes(name, chord), hits = notes.map(() => []);
  for (const { t, up, gain } of strokes) {
    const order = notes.map((_, i) => i).filter(i => notes[i] !== null);
    if (up) order.reverse();
    order.forEach((i, k) => hits[i].push({ t: t + k * 0.009, gain }));
  }
  const x = sound(strokes.at(-1).t + 1, y => hits.forEach((l, i) => l.forEach((h, k) => pluck(y, notes[i], h.t, h.gain, 1, l[k + 1]?.t))));
  return { rate: FS, slice: (a, n) => Float32Array.from({ length: n }, (_, i) => x[a + i] || 0) };
}
test('up strums are told from down strums, or left open, on every chord that has a lean', () => {
  for (const name of Object.keys(INSTRUMENTS)) for (const [chord, lean] of Object.entries(INSTRUMENTS[name].leans)) {
    const strokes = Array.from({ length: 12 }, (_, i) => ({ t: 0.5 + i * 0.4, up: i % 2 === 1, gain: 0.15 })), ear = pattern(name, chord, strokes);
    const said = strokes.map(s => [s.up ? 'up' : 'down', strumWay(ear, Math.round((s.t + 0.02) * FS), chordNotes(name, chord), lean).way]);
    const wrong = said.filter(([a, b]) => b && a !== b).length;
    assert.ok(wrong <= 3, `${name} ${chord}: ${wrong} wrong of 12`);
  }
});
test('a closer look finds soft strums, and nothing where none was played', () => {
  const ear = pattern('guitar', 'Em', [{ t: 0.5, gain: 0.2 }, { t: 1, up: true, gain: 0.08 }, { t: 2, gain: 0.2 }]), notes = chordNotes('guitar', 'Em');
  assert.ok(struckNear(ear, 1.01 * FS, notes, 3000).much > 0.4);
  assert.ok(struckNear(ear, 1.5 * FS, notes, 3000).much < 0.4);
});
test('a leaned strum measures louder', () => {
  const ear = pattern('guitar', 'Em', [{ t: 0.5, gain: 0.12 }, { t: 1.2, gain: 0.22 }]);
  assert.ok(strumLevel(ear, 1.21 * FS) - strumLevel(ear, 0.51 * FS) > 2.6);
});
test('a pattern run matches strums to strokes, and knows a gap from a miss', () => {
  const run = new PatternRun(PATTERNS.pop, 0.5);               // D . D U . U D U
  assert.equal(run.hit(0.02).state, 'on');
  assert.equal(run.hit(0.55).extra, true);
  assert.equal(run.hit(0.86).state, 'early');
  assert.equal(run.hit(1.68).state, 'late');
  assert.equal(run.hit(2.4, false), null);
  assert.deepEqual(run.missedBy(3.4), [5, 6]);
  assert.deepEqual([0, 2, 3, 5, 6, 7].map(k => run.way(k)), ['down', 'down', 'up', 'up', 'down', 'up']);
  assert.equal(run.hit(4.01).k, 8);
});

// ---------- Chord sheets people paste, and beats from taps ----------

import { chordIn, readChart } from '../js/chart.js';
import { countBeats, fromTaps, seqOf, whole, withBeats } from '../js/beats.js';
import { keysFor, move, standIn } from '../js/keys.js';
const look = p => p.lines.map(l => l.words + ':' + l.on.map(([c, b, w]) => `${c}${b}@${w}`).join(','));

test('chord names come down to major or minor', () => {
  for (const [text, name] of Object.entries({ 'Bm7/A': 'Bm', Bbmaj7: 'A#', 'F#m7b5': 'F#m', 'G/B': 'G', Csus4: 'C', 'C(add9)': 'C', A2: 'A', '(G)': 'G', E7sus4: 'E', 'D/F#': 'D' })) assert.equal(chordIn(text), name, text);
  for (const word of ['Go', 'Be', 'Add', 'Dad', 'Am-I', 'Grace']) assert.equal(chordIn(word), null, word);
});
test('a chord sheet with chords above the words', () => {
  const { title, tempo, parts, borrowed } = readChart('Morning Song Chords by Somebody\nCapo: 1st fret\nTempo: 72\n\n[Intro]\nG  C/G  G  C/G\n\n[Verse 1]\nG              D/F#      Em7\none two three four five six seven\nC                         G\none two three four\nfive six seven\n\n[Chorus x2]\n         C          G\none two three four five\n\n[Verse 2]\none two three four five six seven\none two three four\n\n[Chorus]\n\n[Bridge]\n| Am / / / | F / G / | C | % |\nalpha beta gamma\n');
  assert.deepEqual([title, tempo], ['Morning Song', 72]);
  assert.equal(parts.map(p => p.name).join(), 'Intro,Verse 1,Chorus,Chorus,Verse 2,Chorus,Bridge');
  assert.deepEqual(look(parts[1]), ['7:G4@1,D4@4,Em4@6', '4:C4@1,G4@5', '3:']);
  assert.deepEqual(look(parts[4]), ['7:G4@1,D4@4,Em4@6', '4:C4@1,G4@5']);
  assert.deepEqual(borrowed, [['Verse 2', 'Verse 1']]);
  assert.deepEqual(look(parts[6]), ['3:Am4@1,F2@3,G2@4,C8@4']);
});
test('chords inside the words, and rows broken at every chord', () => {
  const a = readChart('{title: Pro}\n{soc}\n[C]one two [F]three fo[G]ur\n{eoc}\nOutro: C F C (x2)');
  assert.deepEqual([a.title, look(a.parts[0]), look(a.parts[1])], ['Pro', ['4:C4@1,F4@3,G4@4'], ['0:C4@1,F4@1,C4@1,C4@1,F4@1,C4@1']]);
  const b = readChart('Verse 1\nC\nAlpha beta\nF\none two\nthree\nC\nRed five six\nG\nseven eight\nAm\nnine ten\nF\nSun blue green\nC\nblack');
  assert.deepEqual(look(b.parts[0]), ['5:C4@1,F4@3', '7:C4@1,G4@4,Am4@6', '4:F4@1,C4@4']);
  assert.equal(readChart('only words here\nand here too').chords, 0);
});
test('a song moves to chords JoJo teaches', () => {
  assert.equal(move('A', 3), 'C');
  assert.equal(move('F#m', 3), 'Am');
  assert.equal(standIn('guitar', 'Bm'), 'D');
  for (const [counts, on, want] of [[{ A: 5, E: 3, 'F#m': 2, D: 5 }, 'ukulele', 'C,G,Am,F'], [{ 'G#': 5, 'D#': 3, Fm: 2, 'C#': 5 }, 'guitar', 'G,D,Em,C'], [{ B: 5, 'F#': 3, 'G#m': 2, E: 5, 'D#m': 1 }, 'ukulele', 'C,G,Am,F,Em']]) {
    const [best] = keysFor(counts, on);
    assert.deepEqual([best.chords.join(), best.miss.length], [want, 0]);
  }
});
test('taps at the chord changes give the tempo and the beats', () => {
  for (const [bpm, per, beats] of [[72, 4, [8, 4, 4, 4, 4, 2, 2, 4]], [63, 4, [4, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 4]], [68, 4, [4, 4, 2, 2, 4, 4, 4]], [84, 3, [6, 3, 3, 6, 6]], [120, 4, [4, 4, 4, 4, 8, 4]]]) for (let k = 0; k < 20; k++) {
    let t = 10; const taps = [t + (rand() - 0.5) * 0.12, ...beats.map(b => (t += b * 60 / bpm) + (rand() - 0.5) * 0.12)];
    const got = countBeats(taps.slice(1).map((x, i) => x - taps[i]), per, bpm > 100 ? bpm : 0);
    assert.deepEqual(got.beats, beats, `${bpm}: ${got.bpm} ${got.beats}`);
    assert.ok(Math.abs(got.bpm - bpm) <= 2, `${got.bpm} for ${bpm}`);
  }
  assert.deepEqual(whole([4, 4, 3], 4), [4, 4, 4]);
  assert.deepEqual(whole([4, 4, 5], 4), [4, 4, 4]);
  const { parts } = readChart('[Verse 1]\nC F G\n[Chorus]\nAm G\n[Verse 2]\nC F G'), at = [0, 2, 4, 8, 12, 16].map(b => b * 60 / 70);
  const { set } = fromTaps(parts, [{ first: 0, taps: at }], 4, 70), done = withBeats(parts, set, 4);
  assert.deepEqual(set[seqOf(parts[0])], [2, 2, 4]);
  assert.deepEqual(look(done[2]), ['0:C2@1,F2@1,G4@1']);
});
test('Goodness of God and Cornerstone keep time with their recordings', () => {
  const start = (song, parts, name) => { const s = layOut(song, parts, 'ukulele').sections; return s.find(x => x.name === name).from * 60 / song.tempo; };
  const good = SONGS.find(s => s.id === 'goodness-of-god'), a = good.album(plainParts(good));
  // Seconds in the live recording at which each part is first sung, less verse 1.
  for (const [name, sung] of [['Chorus 1', 30.4], ['Verse 2', 59.1], ['Chorus 2', 92.5], ['Bridge 1', 122.5], ['Bridge 2', 153.8], ['Chorus 3', 188], ['Ending', 253]]) {
    const off = start(good, a, name) - start(good, a, 'Verse 1') - sung;
    assert.ok(Math.abs(off) < 3, `${name}: ${off.toFixed(1)}`);
  }
  const stone = SONGS.find(s => s.id === 'cornerstone'), p = plainParts(stone);
  assert.ok(Math.abs(start(stone, p, 'Chorus 1') - 28.05) < 1.5);
});
test('every word gets a time: in order, on its chord, with a countdown where there is room', () => {
  const all = [];
  for (const song of SONGS) {
    const parts = plainParts(song), { slots, beats } = layOut(song, parts, 'ukulele');
    let n = 0;
    // Where the words aren't in the repo, use as many stand-in words as the charts have.
    const lines = parts.flatMap((p, part) => p.lines.map((l, r) => ({ part, words: p.words?.[r] || Array(l.words).fill('la'), land: l.on.map(o => o[2]), at: l.on.map(() => slots[n++].at) })));
    const words = timeWords(lines, beats, song.beats);
    assert.equal(words.length, lines.reduce((k, l) => k + l.words.length, 0));
    words.forEach((w, k) => {
      assert.ok(Number.isFinite(w.t) && w.long > 0.1, `${song.title}: word ${k} ${w.t} ${w.long}`);
      if (k) assert.ok(w.t > words[k - 1].t, `${song.title}: word ${k} comes before the one it follows`);
      const c = lines[w.line].land.indexOf(w.i + 1);
      if (c >= 0) assert.equal(w.t, lines[w.line].at[c]);
    });
    const shown = cues(words);
    shown.forEach((c, k) => { if (k) assert.ok(c.t >= shown[k - 1].t, `${song.title}: cue ${k}`); if (c.n) assert.ok(Number.isInteger(c.t) && c.t <= c.w.t - 0.5); });
    all.push([song.id, lines, shown]);
  }
  // Goodness of God: the chorus starts one word ahead of its chord, and has a full 3, 2, 1.
  const [, lines, shown] = all.find(a => a[0] === 'goodness-of-god'), line = lines.findIndex(l => l.part === 1);
  assert.deepEqual(shown.filter(c => c.w?.line === line && c.n).map(c => c.n), [3, 2, 1]);
  const first = shown.find(c => c.w?.line === line && !c.n);
  assert.ok(first.t < lines[line].at[0] && first.t >= lines[line].at[0] - 1);
});
test('words with no chord of their own, and words after the last chord, still get a time', () => {
  const lines = [{ words: ['one', 'two', 'three'], land: [1], at: [0], part: 0 }, { words: ['four', 'five'], land: [], at: [], part: 0 }, { words: ['six', 'seven'], land: [2, 3], at: [8, 12], part: 0 }];
  const t = timeWords(lines, 16).map(w => w.t);
  assert.equal(t[0], 0); assert.equal(t[6], 8);
  assert.ok(t.every((x, i) => !i || x > t[i - 1]) && t[3] > 2 && t[5] >= 6.5, t.join());
});
