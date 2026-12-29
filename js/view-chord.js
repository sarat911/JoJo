import { NOTE_NAMES, StringEar, median, noteName, toDb, triad } from './dsp.js';
import { chordSvg } from './diagram.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';
import { hearChord, inShort } from './judge.js';
import { $, clock, ear, make, note, saved, state, tint } from './state.js';
import { StrumWatch } from './strums.js';

const FINGERS = ['', 'index', 'middle', 'ring', 'little'];
let chord, watch, picks = [], lit = new Set(), each = null;

export function mountChord() {
  $('#chord-hear').onclick = () => {
    ear.strum(chordNotes(saved.instrument, chord));
    say(`This is ${chord}`, 'Listen, then strum it yourself.');
  };
  $('#chord-each').onclick = () => (each ? stopEach() : startEach());
  // While strings are being checked, keep a running note of which one sounds.
  ear.listen((samples, frame, deaf) => {
    if (!each || deaf || state.view !== 'chord' || ear.end - ear.first < each.ear.length) return;
    const t = ear.end / ear.rate;
    if (t - each.last < 0.042) return;
    each.last = t;
    const heard = each.ear.hear(ear.latest(each.ear.length));
    if (heard) each.heard.push({ t, ...heard });
    if (each.heard.length > 40) each.heard.shift();
  });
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
  if (!hit.sure) return;
  const asked = chord;
  watch.hear(hit, 0.25, heard => {
    if (asked !== chord || each) return;
    const j = hearChord(heard, saved.instrument, chord);
    if (j.score < 0.5 && j.rivalScore < 0.6) return;           // a knock or a voice, not a chord
    notes(j.notes);
    const word = j.verdict === 'right' ? `That’s ${chord}` : j.verdict === 'nearly' ? `Nearly ${chord}` : j.sounded ? `That sounded like ${j.sounded}` : `Not ${chord} yet`;
    say(word, j.tip || (j.clean ? 'Every note is ringing.' : ''));
    const el = $('#chord-word');                                // a small jump shows this strum was heard
    el.classList.remove('heard'); void el.offsetWidth; el.classList.add('heard');
    if (j.verdict === 'right') { lit.add(chord); picks[INSTRUMENTS[saved.instrument].set.indexOf(chord)].classList.add('lit'); }
    const tally = (saved.log.tally[`${saved.instrument} ${chord}`] ??= { right: 0, nearly: 0, wrong: 0 });
    tally[j.verdict]++;
    note('chords', {
      on: saved.instrument, when: clock(), want: chord, got: j.verdict, sounded: j.sounded, slips: inShort(j, saved.instrument), score: +j.score.toFixed(2), rival: j.rival + ' ' + j.rivalScore.toFixed(2),
      heard: [...heard.chroma].map(v => Math.round(v * 9)).join(''), db: Math.round(toDb(hit.level)), parts: parts(heard.tones),
    }, 12, e => e.on + e.want);
  });
}

// For the report: the strongest tones, as Hz:dB below the loudest.
const parts = tones => [...tones].sort((a, b) => b.amp - a.amp).slice(0, 14).sort((a, b) => a.hz - b.hz).map(t => `${Math.round(t.hz)}:${Math.round(toDb(t.amp))}`).join(' ');

// ---------- One string at a time ----------

function startEach() {
  const { strings, chords } = INSTRUMENTS[saved.instrument], { frets, fingers } = chords[chord];
  if (!ear.on) return say('Turn on the mic first');
  const notes_ = chordNotes(saved.instrument, chord);
  each = {
    at: -1, marks: strings.map(() => ''), rows: [], busy: false, last: 0, heard: [],
    ear: new StringEar(ear.rate, strings.map((s, i) => ({ midi: notes_[i] ?? s.midi }))),
  };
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
  setTimeout(() => {
    run.busy = false;
    if (each !== run) return;
    // What sounded in the half second after the pluck.
    const reads = run.heard.filter(h => h.t > hit.time + 0.13 && h.t < hit.time + 0.62);
    const row = run.rows[i].querySelector('em'), n = strings[i].number;
    if (reads.length < 4) {
      row.textContent = 'muted';
      return say(`String ${n} is muted`, fret ? `Press just behind fret ${fret}, on your fingertip, and pluck it again.` : 'A finger is touching it. Arch your fingers and pluck it again.');
    }
    // The string most looks agree on, and the note it gave.
    const votes = strings.map((_, k) => reads.filter(h => h.index === k).length), who = votes.indexOf(Math.max(...votes));
    const m = run.ear.strings[who].midi + median(reads.filter(h => h.index === who).map(h => h.off));
    if (Math.abs(m - want) <= 0.6) {
      run.marks[i] = 'ok';
      row.textContent = 'rings';
      return nextString();
    }
    row.textContent = '';
    const other = who !== i && Math.abs(m - run.ear.strings[who].midi) < 0.6 ? who : -1;
    if (other >= 0 && run.marks[other] === 'ok') say(`I still hear string ${strings[other].number}`, `Rest your palm on the strings to stop them, then pluck string ${n}.`);
    else if (other >= 0) say(`That was string ${strings[other].number}`, `Pluck string ${n}, the one marked in the picture.`);
    else if (fret && Math.abs(m - strings[i].midi) < 0.6) say(`String ${n} is ringing open`, `Press harder at fret ${fret} and pluck it again.`);
    else say(`String ${n} sounds like ${noteName(m)}`, `It should be ${noteName(want)}. ${fret ? `Check you’re at fret ${fret}.` : 'It should be open. Check your tuning too.'}`);
  }, 640);
}
