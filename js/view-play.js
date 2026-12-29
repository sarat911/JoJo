import { chordSvg } from './diagram.js';
import { INSTRUMENTS } from './instruments.js';
import { Run, hearChord, inShort } from './judge.js';
import { SONGS, barsOf } from './songs.js';
import { $, delay, ear, make, note, save, saved, state, tint } from './state.js';
import { StrumWatch } from './strums.js';

const song = SONGS[0], LEAD = 2;               // bars counted in
let piece, run = null, watch, bars = [], beatPx = 60;

export function mountPlay() {
  $('#play-go').onclick = () => (run ? stopPlay('Stopped') : start());
  document.querySelectorAll('[data-every]').forEach(b => {
    b.onclick = () => { if (run) return; saved.every = +b.dataset.every; save(); showEvery(); lay(); };
  });
  addEventListener('resize', () => { if (!run && state.view === 'play') lay(); });
  showEvery();
}
function showEvery() {
  document.querySelectorAll('[data-every]').forEach(b => { b.ariaChecked = String(+b.dataset.every === saved.every); });
}
export function resetPlay() { stopPlay(); load(songPiece(0)); }
export function openPlay() { lay(); }

const songPiece = v => ({ kind: 'song', verse: v, title: song.title, chords: barsOf(song, saved.instrument), words: song.verses[v] });
const drillPiece = (a, b) => ({ kind: 'drill', title: `${a} to ${b}`, chords: [a, b, a, b, a, b, a, b], words: null });

function load(next) {
  piece = next;
  const used = [...new Set(piece.chords)];
  $('#song-title').textContent = piece.title;
  $('#song-info').textContent = piece.kind === 'song'
    ? `Verse ${piece.verse + 1}, chords ${used.join(', ')}. Strum as each chord reaches the line.`
    : 'One bar each, back and forth. Slow it down until every change lands.';
  $('#result').hidden = true;
  $('#play-word').textContent = '';
  lay();
}

// One pane per bar; each strum you play right lights its part of the pane.
function barPane(name, words, strums) {
  const el = tint(make('div', { className: 'bar' }), name);
  const glass = make('div', { className: 'glass' });
  for (let i = 0; i < strums; i++) glass.append(make('i'));
  glass.append(make('b', { textContent: name }));
  el.append(glass);
  if (words !== null) el.append(make('span', { className: 'words', textContent: words || '\u00a0' }));
  return el;
}

function lay() {
  const lane = $('#lane'), strip = $('#strip');
  beatPx = Math.max(46, Math.min(116, lane.clientWidth / 7.2));
  strip.style.setProperty('--bar', beatPx * song.beatsPerBar + 'px');
  bars = piece.chords.map((c, i) => barPane(c, piece.words ? piece.words.bars[i] : null, song.beatsPerBar / saved.every));
  if (piece.words) {
    const up = make('span', { className: 'pickup', textContent: piece.words.pickup });
    up.style.right = '100%';
    bars[0].append(up);
  }
  strip.replaceChildren(...bars);
  place(-1.3);
  hands(0);
}
// Slide the song so that this beat sits on the line.
function place(beat) {
  const x = $('#lane').clientWidth * 0.2 - beat * beatPx;
  $('#strip').style.transform = `translate3d(${x}px,0,0)`;
}
function hands(bar) {
  const now = piece.chords[Math.min(bar, piece.chords.length - 1)];
  const next = piece.chords.slice(bar + 1).find(c => c !== now);
  for (const [id, c] of [['#hand-now', now], ['#hand-next', next]]) {
    const el = $(id);
    if (el.dataset.chord === (c || '') + saved.instrument) continue;
    el.dataset.chord = (c || '') + saved.instrument;
    el.innerHTML = c ? `<b>${c}</b>` + chordSvg(saved.instrument, c, { numbers: false }) : '<b>End</b>';
    if (c) tint(el, c);
  }
}

async function start() {
  if (!ear.on) { $('#play-word').textContent = 'Turn on the mic first'; return; }
  await ear.ctx.resume();
  lay();
  const spb = 60 / saved.playBpm, per = song.beatsPerBar, t0 = ear.now + 0.35, bus = new GainNode(ear.ctx);
  bus.connect(ear.out);
  const total = (LEAD + piece.chords.length) * per;
  for (let b = 0; b < total; b++) ear.click(t0 + b * spb, b % per === 0, bus);
  const beats = [];
  piece.chords.forEach((chord, bar) => {
    for (let k = 0; k < per; k += saved.every) beats.push({ chord, bar, cell: k / saved.every, time: t0 + ((LEAD + bar) * per + k) * spb });
  });
  run = { t0, spb, per, bus, judge: new Run(beats, spb * saved.every), end: t0 + total * spb, count: -1, hush: 0 };
  $('#result').hidden = true;
  $('#play-go').textContent = 'Stop';
  document.body.classList.add('playing');
  watch = new StrumWatch(ear, saved.instrument, strum);
  tick();
}

export function stopPlay(word) {
  if (!run) return;
  run.bus.disconnect();
  watch?.close();
  run = null;
  document.body.classList.remove('playing');
  $('#play-go').textContent = 'Start';
  if (word) $('#play-word').textContent = word;
}

function strum(hit) {
  if (!run || !hit.sure) return;
  const b = run.judge.hit(hit.time - delay()), mine = run;
  if (!b) return;
  const line = $('#lane .hit');
  line.classList.remove('beat'); void line.offsetWidth; line.classList.add('beat');
  const seconds = Math.min(0.25, run.spb * saved.every * 0.8 - 0.06);
  watch.hear(hit, seconds, heard => {
    if (run !== mine) return;
    const j = hearChord(heard, saved.instrument, b.chord);
    b.verdict = j.verdict;
    b.sounded = j.sounded;
    b.slips = inShort(j, saved.instrument);
    const cell = bars[b.bar].querySelectorAll('i')[b.cell];
    cell.className = j.verdict === 'right' ? { on: 'lit', early: 'early', late: 'late' }[b.state] : j.verdict === 'nearly' ? 'nearly' : '';
    word(j.verdict === 'wrong' ? (j.sounded ? `That was ${j.sounded}` : 'Wrong chord')
      : j.verdict === 'nearly' ? 'Nearly' : { on: 'Good', early: 'Early', late: 'Late' }[b.state]);
  });
}
function word(text) {
  $('#play-word').textContent = text;
  run.hush = ear.now + 1.4;
}

function tick() {
  if (!run) return;
  if (state.view !== 'play' || !ear.on) return stopPlay('');
  const lag = Math.min(ear.ctx.outputLatency || 0, delay());
  const beat = (ear.now - lag - run.t0) / run.spb - LEAD * run.per;
  place(beat);
  hands(Math.max(0, Math.floor((beat + 0.4) / run.per)));
  if (beat < 0) {
    const c = Math.floor(beat + LEAD * run.per);
    if (c !== run.count && c >= 0) { run.count = c; $('#play-word').textContent = String((c % run.per) + 1); }
  } else if (run.count >= 0) { run.count = -1; $('#play-word').textContent = ''; }
  for (const b of run.judge.missedBy(ear.now - delay() - 0.25)) { b.verdict = b.verdict || 'none'; word('Missed'); }
  if (run.hush && ear.now > run.hush) { run.hush = 0; $('#play-word').textContent = ''; }
  if (ear.now > run.end + 0.5) return finish();
  requestAnimationFrame(tick);
}

// ---------- Afterwards: the song as a window, lit where you played it ----------

function finish() {
  const { judge } = run, s = judge.summary();
  note('runs', {
    on: saved.instrument, piece: piece.title, bpm: saved.playBpm, every: saved.every, n: s.n, full: s.full, chord: s.chordRight, heard: s.heard,
    mid: Math.round(s.mid * 1000), spread: Math.round(s.spread * 1000), delay: Math.round(delay() * 1000),
    map: judge.beats.map(b => `${b.chord}:${b.off === null ? '-' : Math.round(b.off * 1000)}${b.verdict === 'right' ? '' : b.verdict === 'nearly' ? '~' + b.slips : b.sounded ? '=' + b.sounded : b.off === null ? '' : '?'}`).join(' '),
  }, 12);
  stopPlay(' ');
  $('#play-word').textContent = '';
  const box = $('#result'), window_ = make('div', { className: 'window' });
  bars.forEach((b, i) => { const c = b.cloneNode(true); c.querySelector('.pickup')?.remove(); window_.append(c); });
  const lines = [make('h2', { textContent: s.full === s.n ? 'Every pane lit' : `${s.full} of ${s.n} strums right and on time` })];
  const about = [];
  if (!s.heard) about.push('JoJo heard no strums. Check the mic, and strum a little harder.');
  else {
    if (s.chordRight > s.full) about.push(`${s.chordRight} had the right chord, some a little early or late.`);
    if (s.worst) about.push(`Hardest change: ${s.worst.key}, ${s.worst.bad} of ${s.worst.tries} slipped.`);
  }
  if (about.length) lines.push(make('p', { textContent: about.join(' ') }));
  const row = make('div', { className: 'row' });
  const add = (text, act, main) => { const b = make('button', { textContent: text, className: main ? 'main' : '' }); b.onclick = act; row.append(b); };
  if (piece.kind === 'song') {
    if (s.worst && s.heard) add(`Practise ${s.worst.key}`, () => { load(drillPiece(s.worst.from, s.worst.to)); top_(); }, true);
    add('Play it again', () => { load(piece); top_(); }, !s.worst);
    const other = piece.verse ? 0 : 1;
    add(`Play verse ${other + 1}`, () => { load(songPiece(other)); top_(); });
  } else {
    add('Again', () => { load(piece); top_(); }, true);
    add(`Back to ${song.title}`, () => { load(songPiece(0)); top_(); });
  }
  box.replaceChildren(...lines, window_, row);
  box.hidden = false;
  box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
const top_ = () => $('#view-play').scrollIntoView({ block: 'start' });
