import { NOTE_NAMES, PitchFinder, hzToMidi, median, noteName, toDb, triad } from './dsp.js';
import { chordSvg } from './diagram.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';
import { hearChord } from './judge.js';
import { $, ear, make, note, saved, state, tint } from './state.js';
import { StrumWatch } from './strums.js';

const FINGERS = ['', 'index', 'middle', 'ring', 'little'];
let chord, watch, picks = [], lit = new Set(), each = null, finder;

export function mountChord() {
  $('#chord-hear').onclick = () => {
    ear.strum(chordNotes(saved.instrument, chord));
    say(`This is ${chord}`, 'Listen, then strum it yourself.');
  };
  $('#chord-each').onclick = () => (each ? stopEach() : startEach());
}
export function resetChord() {
  const { set } = INSTRUMENTS[saved.instrument];
  lit = new Set();
  picks = set.map(name => {
    const b = tint(make('button', {}, make('b', { textContent: name })), name);
    b.onclick = () => choose(name);
    return b;
  });
  $('#chord-pick').replaceChildren(...picks);
  choose(set[0]);
}
export function openChord() {
  closeChord();
  if (ear.on) watch = new StrumWatch(ear, saved.instrument, strum);
}
export function closeChord() { watch?.close(); watch = null; }

function choose(name) {
  chord = name;
  each = null;
  const { set } = INSTRUMENTS[saved.instrument];
  picks.forEach((p, i) => { p.ariaPressed = String(set[i] === name); });
  draw();
  $('#each').hidden = true;
  $('#chord-each').textContent = 'Check each string';
  say(`Strum ${name}`, 'Numbers are fingers: 1 index, 2 middle, 3 ring, 4 little. ○ is an open string' + (INSTRUMENTS[saved.instrument].chords[name].frets.includes(-1) ? ', ✕ is one to leave out.' : '.'));
  notes(triad(name).pcs.map(pc => ({ name: NOTE_NAMES[pc], heard: false })));
}
function draw(marks) {
  const pic = tint($('#chord-pic'), chord);
  pic.innerHTML = chordSvg(saved.instrument, chord, { marks });
}
function say(word, tip = '') { $('#chord-word').textContent = word; $('#chord-tip').textContent = tip; }
function notes(list) {
  $('#chord-notes').replaceChildren(...(list || []).map(n => {
    const li = tint(make('li', { textContent: n.name, className: n.heard ? 'lit' : '' }), n.name);
    li.append(make('span', { className: 'sr', textContent: n.heard ? ' heard' : ' not heard yet' }));
    return li;
  }));
}

function strum(hit) {
  if (state.view !== 'chord') return;
  if (each) return pluckCheck(hit);
  const asked = chord;
  watch.hear(hit, 0.25, heard => {
    if (asked !== chord || each) return;
    const j = hearChord(heard.chroma, saved.instrument, chord);
    if (j.score < 0.5 && j.rivalScore < 0.6) return;           // a knock or a voice, not a chord
    notes(j.notes);
    const word = j.verdict === 'right' ? `That’s ${chord}` : j.verdict === 'nearly' ? `Nearly ${chord}` : j.sounded ? `That sounded like ${j.sounded}` : `Not ${chord} yet`;
    say(word, j.tip || (j.clean ? 'Every note is ringing.' : ''));
    if (j.verdict === 'right') { lit.add(chord); picks[INSTRUMENTS[saved.instrument].set.indexOf(chord)].classList.add('lit'); }
    note('chords', {
      on: saved.instrument, want: chord, got: j.verdict, sounded: j.sounded, score: +j.score.toFixed(2), rival: j.rival + ' ' + j.rivalScore.toFixed(2),
      heard: [...heard.chroma].map(v => Math.round(v * 9)).join(''), db: Math.round(toDb(hit.level)),
    });
  });
}

// ---------- One string at a time ----------

function startEach() {
  const { strings, chords } = INSTRUMENTS[saved.instrument], { frets, fingers } = chords[chord];
  if (!ear.on) return say('Turn on the mic first');
  each = { at: -1, marks: strings.map(() => ''), rows: [], busy: false };
  each.rows = strings.map((s, i) => make('li', { hidden: frets[i] < 0 },
    make('b', { textContent: `String ${s.number}` }),
    make('span', { textContent: frets[i] === 0 ? 'open' : `fret ${frets[i]}, ${FINGERS[fingers[i]]} finger` }),
    make('em', {})));
  $('#each').replaceChildren(...each.rows);
  $('#each').hidden = false;
  $('#chord-each').textContent = 'Stop checking';
  notes(null);
  nextString();
}
function stopEach() { choose(chord); }
function nextString() {
  const { strings, chords } = INSTRUMENTS[saved.instrument], { frets } = chords[chord];
  do each.at++; while (each.at < strings.length && frets[each.at] < 0);
  if (each.at >= strings.length) {
    each.marks = each.marks.map(m => (m === 'now' ? '' : m));
    draw(each.marks);
    say('Every string rings', `Now strum ${chord} all at once.`);
    each = null;
    $('#chord-each').textContent = 'Check each string';
    return;
  }
  each.marks[each.at] = 'now';
  draw(each.marks);
  each.rows.forEach((r, i) => r.classList.toggle('now', i === each.at));
  say(`Pluck string ${strings[each.at].number}`, 'Hold the whole chord, but pluck only this string.');
}
function pluckCheck(hit) {
  if (each.busy) return;
  const run = each, i = each.at, { strings, chords } = INSTRUMENTS[saved.instrument];
  const want = chordNotes(saved.instrument, chord)[i], fret = chords[chord].frets[i];
  run.busy = true;
  if (!finder || finder.fs !== ear.rate) finder = new PitchFinder(ear.rate, 4096);
  setTimeout(() => {
    run.busy = false;
    if (each !== run) return;
    // Several looks at the half second after the pluck.
    const reads = [];
    for (let k = 0; k < 7; k++) {
      const from = Math.round(hit.index + (0.05 + k * 0.05) * ear.rate);
      const r = finder.find(ear.slice(from, finder.size));
      if (r.clarity > 0.86 && r.rms > ear.floor * 2.2) reads.push(hzToMidi(r.hz));
    }
    const row = run.rows[i].querySelector('em'), n = strings[i].number;
    if (reads.length < 4) {
      row.textContent = 'muted';
      return say(`String ${n} is muted`, fret ? `Press just behind fret ${fret}, on your fingertip, and pluck it again.` : 'A finger is touching it. Arch your fingers and pluck it again.');
    }
    const m = median(reads);
    if (Math.abs(m - want) <= 0.6) {
      run.marks[i] = 'ok';
      row.textContent = 'rings';
      return nextString();
    }
    row.textContent = '';
    const other = strings.findIndex((s, k) => k !== i && chordNotes(saved.instrument, chord)[k] !== null && Math.abs(chordNotes(saved.instrument, chord)[k] - m) < 0.6);
    if (other >= 0 && run.marks[other] === 'ok') say(`I still hear string ${strings[other].number}`, `Rest your palm on the strings to stop them, then pluck string ${n}.`);
    else if (other >= 0) say(`That was string ${strings[other].number}`, `Pluck string ${n}, the one marked in the picture.`);
    else if (fret && Math.abs(m - strings[i].midi) < 0.6) say(`String ${n} is ringing open`, `Press harder at fret ${fret} and pluck it again.`);
    else say(`String ${n} sounds like ${noteName(m)}`, `It should be ${noteName(want)}. ${fret ? `Check you’re at fret ${fret}.` : 'It should be open. Check your tuning too.'}`);
  }, 520);
}
