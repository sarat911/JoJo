import { NOTE_NAMES, StringEar, median, noteName, toDb, triad } from './dsp.js';
import { chordSvg } from './diagram.js';
import { FINGER_COLOURS, VIEWS, makeHand, shape, stays } from './hand.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';
import { hearChord, inShort } from './judge.js';
import { $, clock, delay, ear, make, note, save, saved, state, tint } from './state.js';
import { StrumWatch } from './strums.js';

const FINGERS = ['', 'index', 'middle', 'ring', 'little'];
const BEATS = 4, BARS = 4, LOOP = BEATS * BARS;
const LEAVE = 3.1, TRAVEL = 0.88;              // in beats: when the hand lets go, and how long it takes to land

let loop = [], chord, watch, each = null, hand = null, flat = false, loading = null;
let at = 0, playing = false, slow = false, who = 'you', past = [], shakeAt = -9999, frame = 0, last = 0, shown = '', drawn = '', panes = [], tally = null;

const clampTo = (v, a, b) => Math.min(b, Math.max(a, v));
const barAt = t => Math.floor(Math.max(0, t) / BEATS) % BARS;

export function mountChord() {
  $('#chord-hear').onclick = () => {
    if (each) stopEach();
    pause();
    ear.strum(chordNotes(saved.instrument, chord));
    shakeAt = performance.now();
    say('', `This is ${chord}`, 'Listen, then strum it yourself.');
  };
  $('#chord-each').onclick = () => (each ? stopEach() : startEach());
  $('#chord-go').onclick = () => (playing ? pause() : play());
  $('#chord-slow').onclick = e => { slow = !slow; e.currentTarget.ariaPressed = String(slow); };
  $('#chord-scrub').oninput = e => { leaveEach(); pause(); at = Math.min(LOOP - 0.01, +e.target.value); };
  $('#chord-loop').onchange = e => { const l = INSTRUMENTS[saved.instrument].loops[e.target.value]; if (l) setLoop(l[1].split(' ')); };
  document.querySelectorAll('[data-who]').forEach(b => {
    b.onclick = () => {
      who = b.dataset.who;
      document.querySelectorAll('[data-who]').forEach(o => { o.ariaChecked = String(o === b); });
      if (who === 'jojo') { ear.openContext(); ear.ctx.resume(); }
      invite();
    };
  });
  $('#chord-views').replaceChildren(...VIEWS.map((v, i) => {
    const b = make('button', { textContent: v, ariaPressed: String(i === saved.handView) });
    b.onclick = () => {
      saved.handView = i; save();
      [...$('#chord-views').children].forEach((o, k) => { o.ariaPressed = String(k === i); });
      hand?.setView(i);
      drawn = '';
    };
    return b;
  }));
  // While strings are being checked, keep a running note of which one sounds.
  ear.listen((samples, frame_, deaf) => {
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
  const { chords, loops } = INSTRUMENTS[saved.instrument], kept = saved.loops[saved.instrument];
  leaveEach();
  pause();
  $('#chord-loop').replaceChildren(...loops.map(([name, l], i) => make('option', { value: i, textContent: `${name}: ${l.split(' ').join(', ')}` })), make('option', { value: -1, textContent: 'Your own: choose a chord under each bar' }));
  setLoop(kept?.length === BARS && kept.every(c => chords[c]) ? kept : loops[4][1].split(' '));
}
export function openChord() {
  closeChord();
  if (ear.on) watch = new StrumWatch(ear, saved.instrument, strum);
  invite();
  hands();
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
}
export function closeChord() { watch?.close(); watch = null; }

// Go back and forth between two chords, from another screen.
export function practise(a, b) { setLoop([a, b, a, b]); pause(); at = 0; }

async function hands() {
  if (flat) return;
  try {
    hand ||= await (loading ||= makeHand($('#hand')));
    hand.setInstrument(saved.instrument);
    hand.setView(saved.handView);
    shown = drawn = '';
  } catch (e) {                                // no 3D here: the flat chord picture does the job
    console.warn(e);
    flat = true;
    $('#hand-flat').hidden = false;
    shown = '';
  }
}

// ---------- The loop ----------

function setLoop(next) {
  leaveEach();
  loop = [...next];
  saved.loops[saved.instrument] = loop; save();
  const names = Object.keys(INSTRUMENTS[saved.instrument].chords);
  panes = loop.map((c, i) => {
    const b = make('button', { ariaLabel: `Bar ${i + 1}, ${c}` }, make('b', { textContent: c }), make('span', { className: 'got', textContent: ' ' }));
    b.onclick = () => { leaveEach(); pause(); at = i * BEATS; tally = null; shown = ''; };
    const pick = make('select', { ariaLabel: `Chord for bar ${i + 1}` }, ...names.map(n => make('option', { textContent: n, selected: n === c })));
    pick.onchange = () => setLoop(loop.map((o, k) => (k === i ? pick.value : o)));
    return tint(make('div', { className: 'pane' }, b, pick), c);
  });
  $('#chord-bars').replaceChildren(...panes);
  $('#chord-loop').value = INSTRUMENTS[saved.instrument].loops.findIndex(l => l[1] === loop.join(' '));
  tally = null; shown = drawn = '';
}
async function play() {
  leaveEach();
  ear.openContext();
  await ear.ctx.resume();
  at = -BEATS;                                 // one bar counted in
  playing = true; past = []; tally = null;
  panes.forEach(p => mark(p, '', ' '));
  $('#chord-go').textContent = 'Stop';
  beat(at);
  invite();
}
function pause() {
  playing = false;
  at = Math.max(0, at) % LOOP;
  $('#chord-go').textContent = 'Start';
}
// On every beat: a click, or JoJo's own strum.
function beat(b) {
  const first = ((b % BEATS) + BEATS) % BEATS === 0;
  if (who === 'jojo' && b >= 0) { ear.strum(chordNotes(saved.instrument, loop[barAt(b)])); shakeAt = performance.now(); }
  else ear.click(ear.now, first);
}
function tick(now) {
  frame = 0;
  if (state.view !== 'chord' || document.hidden) { pause(); return void document.addEventListener('visibilitychange', wake, { once: true }); }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) {
    const was = Math.floor(at), inBar = ((at % BEATS) + BEATS) % BEATS;
    at += dt * saved.chordBpm / 60 * (slow && at >= 0 && inBar > LEAVE - 0.05 ? 0.3 : 1);
    if (Math.floor(at) !== was) beat(Math.floor(at));
    past.push([ear.now, at]);
    if (past.length > 400) past.splice(0, 200);
  }
  show(now);
  frame = requestAnimationFrame(tick);
}
function wake() { if (!document.hidden && state.view === 'chord' && !frame) { last = performance.now(); frame = requestAnimationFrame(tick); } }

function show(now) {
  const bar = barAt(at), t = Math.max(0, at) % BEATS, a = loop[bar], b = loop[(bar + 1) % BARS], p = a === b || each ? 0 : clampTo((t - LEAVE) / TRAVEL, 0, 1), hint = a === b || each ? 0 : clampTo((t - 2.3) / 0.5, 0, 1);
  if (shown !== bar + a + b) {
    shown = bar + a + b;
    chord = a;
    panes.forEach((e, i) => e.classList.toggle('now', i === bar));
    moves(a, b);
    hand?.setChord(a);
    if (flat) $('#hand-flat').innerHTML = chordSvg(saved.instrument, a);
    if (!playing && !each) invite();
  }
  const count = at < 0;
  $('#hand-chord').textContent = p > 0.5 ? b : a;
  $('#hand-phase').textContent = count ? 'Get ready' : p <= 0 ? (hint > 0 ? `Next: ${b}` : 'Hold') : p < 0.22 ? 'Lift a little' : p < 0.78 ? 'Move together' : 'Land';
  const lit = Math.floor(((at % BEATS) + BEATS) % BEATS);
  [...$('#hand-beats').children].forEach((e, i) => e.classList.toggle('on', i === lit && (playing || !count)));
  if (playing) $('#chord-scrub').value = Math.max(0, at) % LOOP;
  else if (document.activeElement !== $('#chord-scrub')) $('#chord-scrub').value = at;
  if (!hand) return;
  // Draw only when something moves, to save the battery.
  const shake = Math.max(0, 1 - (now - shakeAt) / 700), key = [at, a, b, hand.turned(), shake, each ? now : ''].join();
  if (key === drawn) return;
  drawn = key;
  hand.draw({ from: a, to: b, p, hint, marks: each?.marks, shake });
}

// What each finger does in this change, in words.
function moves(a, b) {
  const A = shape(saved.instrument, a), B = shape(saved.instrument, b), { strings } = INSTRUMENTS[saved.instrument];
  const where = f => `string ${strings[f.string].number}, fret ${f.fret}`, still = [], glide = [], go = [];
  $('#moves-title').textContent = a === b ? `Hold ${a}` : `${a} to ${b}`;
  $('#moves').replaceChildren(...[1, 2, 3, 4].filter(f => f < 4 || A[4] || B[4]).map(f => {
    const from_ = A[f], to = B[f];
    let text = 'waits close to the strings';
    if (stays(from_, to)) { text = `stays on ${where(to)}`; still.push(f); }
    else if (from_ && to) {
      text = `goes to ${where(to)}`;
      if (from_.fret === to.fret && Math.abs(from_.string - to.string) === 1) { text += ', the same fret'; glide.push(f); }
      go.push([f, to.string - from_.string, to.fret - from_.fret]);
    } else if (to) text = `comes down on ${where(to)}`;
    else if (from_) text = 'lifts and waits close by';
    const dot = make('i', { textContent: f });
    dot.style.background = FINGER_COLOURS[f];
    return make('li', {}, dot, make('span', { textContent: `${FINGERS[f][0].toUpperCase()}${FINGERS[f].slice(1)} ${text}` }));
  }));
  const names = l => l.map(f => FINGERS[f]).join(' and ');
  $('#moves-tip').textContent = a === b ? '' : still.length ? `Keep the ${names(still)} pressed. The hand turns around ${still.length > 1 ? 'them' : 'it'}.`
    : go.length === 2 && go[0][1] === go[1][1] && go[0][2] === go[1][2] ? `The ${names(go.map(g => g[0]))} move together, as one block.`
      : glide.length ? `The ${names(glide)} keeps its fret, so let it guide the hand.` : 'Form the new shape in the air, then land every finger together.';
}

// ---------- What was heard ----------

const GOT = { right: 'Right', nearly: 'Nearly', wrong: 'Not yet' };
function mark(pane, cls, text) {
  pane.classList.remove('right', 'nearly', 'wrong', 'lit');
  if (cls) pane.classList.add(cls);
  if (cls === 'right') pane.classList.add('lit');
  pane.querySelector('.got').textContent = text;
}
function invite() {
  if (each) return;
  notes(null);
  if (who === 'jojo') say('', playing ? 'JoJo is playing' : 'JoJo plays', 'Watch the hand and listen. Choose “I play” when you want to be heard.');
  else if (!ear.on) say('', 'Mic off', 'Turn the mic on to see green, amber or red for each strum.');
  else say('', playing ? 'Strum along' : `Strum ${chord || loop[0]}`, playing ? 'Strum on the clicks. Each bar shows how it went.' : 'Press Start for the whole loop.');
}
function say(cls, word, tip = '') {
  $('#verdict').className = 'verdict ' + cls;
  $('#chord-word').textContent = word;
  $('#chord-tip').textContent = tip;
}
function notes(list) {
  $('#chord-notes').replaceChildren(...(list || []).map(n => {
    const li = tint(make('li', { textContent: n.name, className: n.heard ? 'lit' : '' }), n.name);
    li.append(make('span', { className: 'sr', textContent: n.heard ? ' heard' : ' not heard' }));
    return li;
  }));
}
// Where the loop was at this moment on the audio clock.
function loopAt(time) {
  for (let i = past.length - 1; i > 0; i--) if (past[i - 1][0] <= time) {
    const [t0, a0] = past[i - 1], [t1, a1] = past[i];
    return t1 > t0 ? a0 + (a1 - a0) * Math.min(1, (time - t0) / (t1 - t0)) : a1;
  }
  return at;
}

function strum(hit) {
  if (state.view !== 'chord') return;
  if (each) return pluckCheck(hit);
  if (!hit.sure || who !== 'you') return;
  // The nearest beat says which bar this strum was meant for.
  const live = playing, beat_ = live ? Math.round(loopAt(hit.time - delay())) : 0;
  if (live && beat_ < 0) return;
  const turn = live ? Math.floor(beat_ / BEATS) : -1, bar = live ? turn % BARS : barAt(at), want = loop[bar];
  shakeAt = performance.now();
  const seconds = live ? Math.min(0.25, 60 / saved.chordBpm * 0.8 - 0.06) : 0.25;
  watch.hear(hit, seconds, heard => {
    if (loop[bar] !== want || each || playing !== live) return;
    const j = hearChord(heard, saved.instrument, want);
    if (j.score < 0.5 && j.rivalScore < 0.6) return;           // a knock or a voice, not a chord
    notes(j.notes);
    say(j.verdict, j.verdict === 'right' ? `That’s ${want}` : j.verdict === 'nearly' ? `Nearly ${want}` : j.sounded ? `That sounded like ${j.sounded}` : `Not ${want} yet`, j.tip || (j.clean ? 'Every note is ringing.' : ''));
    const el = $('#chord-word');                                // a small jump shows this strum was heard
    el.classList.remove('heard'); void el.offsetWidth; el.classList.add('heard');
    // A bar takes the colour most of its strums had.
    if (!tally || tally.turn !== turn || tally.bar !== bar) tally = { turn, bar, right: 0, nearly: 0, wrong: 0 };
    tally[j.verdict]++;
    const most = ['right', 'nearly', 'wrong'].reduce((m, k) => (tally[k] > tally[m] ? k : m));
    mark(panes[bar], most, GOT[most]);
    const all = (saved.log.tally[`${saved.instrument} ${want}`] ??= { right: 0, nearly: 0, wrong: 0 });
    all[j.verdict]++;
    note('chords', {
      on: saved.instrument, when: clock(), want, got: j.verdict, sounded: j.sounded, slips: inShort(j, saved.instrument), score: +j.score.toFixed(2), rival: j.rival + ' ' + j.rivalScore.toFixed(2),
      heard: [...heard.chroma].map(v => Math.round(v * 9)).join(''), db: Math.round(toDb(hit.level)), parts: parts(heard.tones),
    }, 12, e => e.on + e.want);
  });
}

// For the report: the strongest tones, as Hz:dB below the loudest.
const parts = tones => [...tones].sort((a, b) => b.amp - a.amp).slice(0, 14).sort((a, b) => a.hz - b.hz).map(t => `${Math.round(t.hz)}:${Math.round(toDb(t.amp))}`).join(' ');

// ---------- One string at a time ----------

function startEach() {
  const { strings, chords } = INSTRUMENTS[saved.instrument], { frets, fingers } = chords[chord];
  if (!ear.on) return say('', 'Turn on the mic first');
  pause();
  at = barAt(at) * BEATS;
  chord = loop[barAt(at)];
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
function leaveEach() {
  each = null;
  $('#each').hidden = true;
  $('#chord-each').textContent = 'Check each string';
}
function stopEach() { leaveEach(); invite(); }
function nextString() {
  const { strings, chords } = INSTRUMENTS[saved.instrument], { frets } = chords[chord];
  do each.at++; while (each.at < strings.length && frets[each.at] < 0);
  if (each.at >= strings.length) {
    say('right', 'Every string rings', `Now strum ${chord} all at once.`);
    each = null;
    $('#chord-each').textContent = 'Check each string';
    return;
  }
  each.marks[each.at] = 'now';
  each.rows.forEach((r, i) => r.classList.toggle('now', i === each.at));
  say('', `Pluck string ${strings[each.at].number}`, 'Hold the whole chord, but pluck only this string.');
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
      return say('wrong', `String ${n} is muted`, fret ? `Press just behind fret ${fret}, on your fingertip, and pluck it again.` : 'A finger is touching it. Arch your fingers and pluck it again.');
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
    if (other >= 0 && run.marks[other] === 'ok') say('', `I still hear string ${strings[other].number}`, `Rest your palm on the strings to stop them, then pluck string ${n}.`);
    else if (other >= 0) say('', `That was string ${strings[other].number}`, `Pluck string ${n}, the one marked in the picture.`);
    else if (fret && Math.abs(m - strings[i].midi) < 0.6) say('nearly', `String ${n} is ringing open`, `Press harder at fret ${fret} and pluck it again.`);
    else say('wrong', `String ${n} sounds like ${noteName(m)}`, `It should be ${noteName(want)}. ${fret ? `Check you’re at fret ${fret}.` : 'It should be open. Check your tuning too.'}`);
  }, 640);
}
