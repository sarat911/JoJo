// Songs: JoJo's band plays, the words roll by with their chords, and every chord you strum turns green, amber or red.

import { Band, STRUMS, fetchSounds, loadSounds } from './band.js';
import { fromTaps, seqOf, withBeats } from './beats.js';
import { readChart } from './chart.js';
import { chordSvg } from './diagram.js';
import { stringShare } from './dsp.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';
import { hearChord, inShort } from './judge.js';
import { mapSong, shapeAs } from './lyrics.js';
import { cues, timeWords } from './sing.js';
import { NAMES, SONGS, keysOf, layOut, near, plainParts } from './songs.js';
import { $, delay, ear, make, note, save, saved, state, tint } from './state.js';
import { StrumWatch } from './strums.js';
import { practise } from './view-chord.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GOT = { right: 'Right', nearly: 'Nearly', wrong: 'Not yet', none: 'Not heard' }, SIGN = { right: '✓', nearly: '~', wrong: '✕', none: '–' };
let song, parts, plan, boxes = [], rows = [], sung = [], who = 'you', run = null, starting = false, edit = '', pick = null, tap = null, changing = null;

const mine = () => (saved.songs[song.id] ??= { text: '', kinds: {}, move: {}, order: 'album' });
// A song someone added: its chord sheet is read again each time, so a better reader helps old songs too.
function ownSong(rec) {
  const chart = readChart(rec.text, { beats: rec.beats });
  return { id: rec.id, title: rec.title, by: 'Your own song. It stays in this browser.', link: rec.link, tempo: rec.tempo, beats: rec.beats, own: rec, chart };
}
const allSongs = () => [...SONGS, ...saved.mySongs];
function list() {
  const add = make('button', { textContent: 'Add a song', className: 'add', ariaPressed: String(!$('#song-form').hidden) });
  add.onclick = () => form();
  $('#song-list').replaceChildren(...allSongs().map(s => {
    const b = make('button', { textContent: s.title, ariaPressed: String($('#song-form').hidden && s.id === song?.id) });
    b.onclick = () => { if (s.id !== song.id || !$('#song-form').hidden) open(s); };
    return b;
  }), add);
}

export function mountSongs() {
  $('#song-go').onclick = () => start(0);
  $('#song-stop').onclick = () => stopSong(true);
  radio('strummer2', v => { who = v; }, () => who);
  radio('out', v => { saved.songOut = v; save(); about(); }, () => saved.songOut);
  radio('order', v => { mine().order = v; save(); map(); }, () => mine().order);
  $('#words-go').onclick = take;
  $('#words').onpaste = () => setTimeout(take);
  $('#words-clear').onclick = () => { $('#words').value = ''; take(); $('#words-box').open = true; };
  $('#song-move').onclick = () => turnOn('move');
  $('#song-beats').onclick = () => turnOn('beats');
  $('#song-key').onchange = e => { (mine().by ??= {})[saved.instrument] = +e.target.value; save(); map(); };
  $('#form-go').onclick = keep;
  $('#form-back').onclick = () => open(allSongs().find(s => s.id === song.id) || SONGS[0]);
  $('#own-change').onclick = () => form(song.own);
  $('#own-remove').onclick = () => { $('#own-sure').hidden = false; $('#own-remove').hidden = true; $('#own-no').focus(); };
  $('#own-no').onclick = () => { $('#own-sure').hidden = true; $('#own-remove').hidden = false; };
  $('#own-yes').onclick = () => { saved.mySongs = saved.mySongs.filter(s => s.id !== song.id); delete saved.songs[song.id]; delete saved.tempos[song.id]; open(SONGS[0]); };
  $('#own-tap').onclick = startTap;
  $('#tap').onpointerdown = e => { e.preventDefault(); onTap(); };
  $('#tap').onclick = e => { if (!e.detail) onTap(); };          // from the keyboard
  $('#tap-again').onclick = tapAgain;
  $('#tap-done').onclick = () => endTap(true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSong(); });
}
// A small row of either-or buttons: data-<name>="value"
const radios = {};
function radio(name, set, get) {
  const all = [...document.querySelectorAll(`[data-${name}]`)], val = b => b.getAttribute('data-' + name);
  const show = () => all.forEach(b => { b.ariaChecked = String(val(b) === get()); });
  all.forEach(b => { b.onclick = () => { set(val(b)); show(); }; });
  radios[name] = show;
}
export function resetSongs() { stopSong(); open(allSongs().find(s => s.id === saved.song) || SONGS[0]); }
export function openSongs() { fetchSounds().catch(() => {}); about(); if (run && ear.on && !run.watch) listen(); }

function open(next) {
  stopSong();
  song = next.text ? ownSong(next) : next;
  $('#song-form').hidden = true;
  $('#view-songs').classList.remove('adding');
  saved.song = song.id;
  saved.songBpm = saved.tempos[song.id] || song.tempo;
  save();
  list();
  $('#song-title').textContent = song.title;
  $('#song-by').replaceChildren(song.by, ...(song.link ? [' ', make('a', { href: song.link, target: '_blank', rel: 'noopener', textContent: 'Hear the original' })] : []));
  $('#song-bpm').textContent = saved.songBpm;
  $('#song-sum').hidden = true;
  $('#words').value = mine().text;
  $('#words-box').hidden = !song.shapes;
  $('#order-box').hidden = !song.album;
  $('#own-box').hidden = !song.own;
  $('#own-sure').hidden = true;
  $('#own-remove').hidden = false;
  $('#words-box').open = !!song.shapes && !mine().text;
  edit = '';
  radios.strummer2(); radios.out(); radios.order();
  map();
}

// ---------- Words and chords ----------

function take() {
  saved.songs[song.id] = { ...mine(), text: $('#words').value, kinds: {}, move: {} };
  save();
  map();
  if (parts.some(p => p.words)) { $('#words-box').open = false; $('#song-found').scrollIntoView({ block: 'center' }); }
}
function map() {
  let say = '';
  parts = song.own ? withBeats(song.chart.parts, song.own.set, song.beats) : plainParts(song);
  const { text, kinds, order, by } = mine();
  if (song.shapes && text.trim()) {
    const got = mapSong(text, song.shapes);
    if (got.sections.length) {
      parts = got.sections.map((s, i) => ({ ...((kinds[i] && shapeAs(song.shapes, kinds[i], s.words.flat())) || s), src: i }));
      say = `Chords placed on ${parts.length} parts.` + (got.left ? ` ${got.left} line${got.left > 1 ? 's' : ''} didn’t fit this song and ${got.left > 1 ? 'were' : 'was'} left out.` : '')
        + (song.album && order === 'album' ? '' : ' If a part has the wrong name, change it beside its heading.');
    } else say = 'These words don’t look like this song. Paste the full lyrics, with each sung line on its own row if you can.';
  }
  if (song.album && order === 'album') {
    const full = song.album(parts);
    if (full) parts = full; else say += ' The recorded order needs both verses, a chorus and the whole bridge, so this is the order you pasted.';
  }
  if (song.own) say = ownSays();
  $('#song-found').textContent = say;
  // The key: where the chords are ones JoJo teaches, easiest first.
  const keys = keysOf(parts, saved.instrument), key = keys.find(k => k.by === by?.[saved.instrument]) || keys[0];
  $('#song-key').replaceChildren(...keys.map(k => make('option', { value: k.by, selected: k === key, textContent: k.chords.join(', ') + (song.own && !k.by && keys.length > 1 ? ' (as pasted)' : '') })));
  plan = layOut(song, parts, saved.instrument, key.by);
  const stand = [...new Map(plan.slots.filter(s => s.real !== s.chord).map(s => [s.real, s.chord]))];
  $('#key-note').textContent = stand.map(([real, c]) => `Play ${c} where it says “for ${real}”: JoJo doesn’t teach ${real} yet, and ${c} fits over it.`).join(' ');
  $('#song-part').replaceChildren(make('option', { value: -1, textContent: 'The whole song' }), ...plan.sections.map((s, i) => make('option', { value: i, textContent: s.name + ', round and round' })));
  sheet();
}

function sheet() {
  const { move, kinds } = mine(), beatsOn = edit === 'beats';
  boxes = [];
  rows = [];
  let n = 0;
  $('#sheet').replaceChildren(...parts.map((p, k) => {
    const head = make('button', { textContent: plan.sections[k].name }), top = make('div', { className: 'part-head' }, head);
    head.onclick = () => start(plan.sections[k].from);
    if (song.shapes && p.words && mine().text.trim() && !(song.album && mine().order === 'album')) {
      const all = p.words.flat(), sel = make('select', { ariaLabel: `What ${plan.sections[k].name} is` }, ...Object.entries(NAMES).map(([v, t]) => make('option', { value: v, textContent: t, selected: v === p.kind, disabled: v !== p.kind && !shapeAs(song.shapes, v, all) })));
      sel.onchange = () => { kinds[p.src] = sel.value; for (const m in move) if (m.startsWith(p.src + '-')) delete move[m]; save(); map(); };
      top.append(sel);
    }
    return make('div', { className: 'part' }, top, ...p.lines.map((l, r) => {
      const id = p.src + '-' + ((p.row || 0) + r), words = p.words ? p.words[r] : [], count = words.length, row = make('div', { className: count ? 'line sung' : 'line' }), spans = [];
      // Where each chord lands. If this line has another number of words than the charts, keep the same place along it.
      let min = 0;
      const land = l.on.map(([, , w], i) => (min = Math.max(min, Math.min(count + 1, move[id]?.[i] ?? (w > l.words ? count + 1 : count === l.words || l.words < 2 ? Math.min(w, count) : Math.round(1 + (w - 1) * (count - 1) / (l.words - 1)))))));
      const say = (from, to) => make('p', {}, ...words.slice(from, to).flatMap((w, i) => { const x = make('span', { textContent: w }); x.onclick = () => drop(id, land, from + i + 1); spans.push(x); return [x, ' ']; }));
      rows.push({ row, spans, words, land, part: k, at: l.on.map((_, i) => plan.slots[n + i].at) });
      if (!l.on.length) {                      // a whole line sung while the chord before still holds
        row.append(make('div', { className: 'k pre' }, make('small', { textContent: n ? `still ${plan.slots[n - 1].chord}` : '\u00a0' }), say(0, count)));
        return row;
      }
      if (count && land[0] > 1) row.append(make('div', { className: 'k pre' }, make('small', { textContent: n ? `still ${plan.slots[n - 1].chord}` : '\u00a0' }), say(0, land[0] - 1)));   // sung while the chord before still holds
      l.on.forEach(([, long], i) => {
        const s = n++, { chord, real, part } = plan.slots[s], name = make('button', {}, make('b', { textContent: chord }), ...(real === chord ? [] : [make('small', { textContent: `for ${real}` })]), make('span', { className: 'got' }));
        const dots = make('i', { ariaHidden: 'true' }, ...Array.from({ length: long }, (_, d) => make('u', { className: d % song.beats ? '' : 'one' }))), box = make('div', { className: 'k' }, name);
        if (count) box.append(say(land[i] - 1, i + 1 < land.length ? land[i + 1] - 1 : count));
        box.append(dots);
        if (beatsOn) {
          const less = make('button', { textContent: '−', ariaLabel: `Fewer beats on this ${chord}` }), more = make('button', { textContent: '+', ariaLabel: `More beats on this ${chord}` });
          less.onclick = () => lengthen(part, s, -1); more.onclick = () => lengthen(part, s, 1);
          box.append(make('div', { className: 'beat-step' }, less, make('span', { textContent: long }), more));
        }
        row.append(box);
        name.onclick = () => (edit === 'move' ? count && choose(id, i, name) : start(plan.slots[s].at));
        boxes.push({ box, row, name, dots: [...dots.children], word: words[land[i] - 1] || '' });
      });
      return row;
    }));
  }));
  sung = timeWords(rows, plan.beats, song.beats);
  for (const w of sung) { w.span = rows[w.line].spans[w.i]; if (!w.i) Object.assign(rows[w.line], { t: w.t, to: w.to }); }
  for (const r of rows) if (r.at.length) { r.t = Math.min(r.t ?? Infinity, r.at[0]); r.to ??= r.at[0]; }
  tools();
}
function turnOn(what) {
  edit = edit === what ? '' : what;
  pick = null;
  sheet();
}
function tools() {
  const words = (song.shapes || song.own) && parts.some(p => p.words?.some(w => w.length));
  if (!words && edit === 'move') edit = '';
  $('#song-move').hidden = !words || edit === 'beats';
  $('#song-move').ariaPressed = String(edit === 'move');
  $('#song-move').textContent = edit === 'move' ? 'Finish moving' : 'Move a chord';
  $('#song-beats').hidden = !song.own || edit === 'move';
  $('#song-beats').ariaPressed = String(edit === 'beats');
  $('#song-beats').textContent = edit === 'beats' ? 'Finish beats' : 'Change beats';
  $('#sheet').classList.toggle('edit', edit === 'move');
  document.querySelector('#sheet .pick-me')?.classList.remove('pick-me');
  $('#song-hint').textContent = edit === 'move' ? 'Tap a chord, then the word it should land on.'
    : edit === 'beats' ? 'The last chord of a part fills up its bar. Parts with the same chords change together.' : 'Tap a heading or a chord to start from there.';
}
function choose(id, i, name) {
  document.querySelector('#sheet .pick-me')?.classList.remove('pick-me');
  name.classList.add('pick-me');
  pick = { id, i };
  $('#song-hint').textContent = 'Now tap the word it should land on.';
}
function drop(id, land, word) {
  if (edit !== 'move' || pick?.id !== id) return;
  const next = [...land];
  next[pick.i] = word;
  for (let i = pick.i - 1; i >= 0; i--) next[i] = Math.min(next[i], next[i + 1]);
  for (let i = pick.i + 1; i < next.length; i++) next[i] = Math.max(next[i], next[i - 1]);
  mine().move[id] = next;
  pick = null;
  save();
  sheet();
  $('#song-hint').textContent = 'Moved. Tap another chord, or finish.';
}

// ---------- Your own songs ----------

function form(rec = null) {
  stopSong();
  changing = rec;
  $('#song-form').hidden = false;
  $('#view-songs').classList.add('adding');
  $('#form-title').textContent = rec ? 'Change this song' : 'Add a song';
  $('#form-name').value = rec?.title || '';
  $('#form-text').value = rec?.text || '';
  $('#form-link').value = rec?.link || '';
  $('#form-beats').value = rec?.beats || 0;
  $('#form-go').textContent = rec ? 'Save' : 'Read the chords';
  $('#form-wrong').textContent = '';
  list();
  $('#form-text').focus({ preventScroll: true });
}
function keep() {
  const text = $('#form-text').value, chart = readChart(text, { beats: +$('#form-beats').value || undefined }), wrong = t => { $('#form-wrong').textContent = t; };
  if (!text.trim()) return wrong('Paste a chord sheet first.');
  if (chart.chords < 2) return wrong('I found no chords in this. It needs chord letters such as C, G or Am above the words, not the words alone.');
  let link = $('#form-link').value.trim();
  if (link) try { const u = new URL(link); if (!/^https?:$/.test(u.protocol)) throw 0; link = u.href; } catch { return wrong('That link doesn’t look right. Copy it from the address bar, or leave it out.'); }
  const title = $('#form-name').value.trim() || chart.title || 'My song', old = changing;
  const rec = old || { id: 'my-' + Date.now().toString(36), set: {}, tempo: Math.max(40, Math.min(140, chart.tempo || 70)), told: !!chart.tempo };
  if (old && old.text !== text) delete saved.songs[old.id];
  if (old && old.beats !== chart.beats) rec.set = {};
  Object.assign(rec, { title, link, text, beats: chart.beats });
  if (!old) saved.mySongs.push(rec);
  save();
  open(rec);
  $('#own-box').scrollIntoView({ block: 'center' });
}
function ownSays() {
  const { chart, own } = song, names = [...new Set(chart.parts.map(p => p.name))], many = new Set(chart.parts.map(seqOf)), done = [...many].filter(q => own.set[q]?.every(Boolean)).length;
  $('#own-tap').className = done ? '' : 'main';
  return `${names.length} part${names.length > 1 ? 's' : ''}: ${names.join(', ')}.` + chart.borrowed.map(([to, from]) => ` ${to} had no chords, so it takes those of ${from}.`).join('')
    + (done >= many.size ? '' : done ? ' Some parts still have the beats of the sheet, or 4 for each chord.' : ` Each chord lasts ${song.beats} beats for now, unless the sheet says otherwise. Tap the beats to get them from the real song.`);
}
function lengthen(part, s, by) {
  const at = plan.slots.map((x, i) => ({ ...x, i })).filter(x => x.part === part), beats = at.map(x => x.long), i = at.findIndex(x => x.i === s), step = i === at.length - 1 ? song.beats : 1;
  if (beats[i] + by * step < 1) return;
  beats[i] += by * step;
  song.own.set[seqOf(parts[part])] = beats;
  save();
  map();
}

// The person plays the recording and taps at every chord change.
function startTap() {
  stopSong();
  const first = plan.slots.findIndex(s => s.at >= (plan.sections[$('#song-part').value]?.from ?? 0));
  tap = { runs: [{ first, taps: [] }], last: 0 };
  edit = '';
  sheet();
  boxes.forEach(clear);
  $('#tap-bar').hidden = false;
  document.body.classList.add('playing');
  document.documentElement.style.scrollPaddingBottom = $('#tap-bar').offsetHeight + 'px';
  boxes[first].row.scrollIntoView({ block: 'center' });
  tapSays();
  $('#tap').focus({ preventScroll: true });
}
const tapNow = () => { const r = tap.runs.at(-1); return r.first + r.taps.length; };        // the chord the next tap is for
function tapSays() {
  const i = tapNow(), s = plan.slots[i], begun = tap.runs.at(-1).taps.length, name = s && plan.sections[s.part].name;
  $('#tap-next').textContent = s ? `${begun ? 'Next' : 'First'}: ${s.chord}` : 'The end';
  $('#tap-tip').textContent = !s ? 'Tap once more when the last chord is over.' : !begun ? `Play the recording. Tap when ${name} begins.` : boxes[i].word ? `${plan.slots[i - 1].part === s.part ? '' : name + ', '}on “${boxes[i].word.replace(/[,.;:!?]+$/, '')}”` : plan.slots[i - 1].part === s.part ? '' : `${name} begins`;
  boxes.forEach((b, k) => { b.box.classList.toggle('on', begun > 0 && k === i - 1); b.box.classList.toggle('next', k === i); });
}
function onTap() {
  const now = performance.now() / 1000;
  if (!tap || now - tap.last < 0.2) return;
  tap.last = now;
  const i = tapNow();
  tap.runs.at(-1).taps.push(now);
  if (i >= plan.slots.length) return endTap(true);
  const { row } = boxes[i];
  if (row !== tap.row) { tap.row?.classList.remove('now'); tap.row = row; row.classList.add('now'); row.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' }); }
  tapSays();
}
function tapAgain() {
  const r = tap.runs.at(-1), at = plan.slots[Math.max(r.first, tapNow() - 1)].part, first = plan.slots.findIndex(s => s.part === at);
  r.taps.length = Math.max(0, Math.min(r.taps.length, first - r.first + 1));                // the tap that began this part also ends the one before
  tap.runs.push({ first, taps: [] });
  tap.row?.classList.remove('now'); tap.row = null;
  boxes[first].row.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  tapSays();
}
function endTap(use) {
  if (!tap) return;
  const { runs } = tap, { own } = song;
  tap = null;
  $('#tap-bar').hidden = true;
  document.body.classList.remove('playing');
  document.documentElement.style.scrollPaddingBottom = '';
  boxes.forEach(b => { b.box.classList.remove('on', 'next'); b.row.classList.remove('now'); });
  const got = use && fromTaps(parts, runs, song.beats, own.told ? own.tempo : 0);
  if (!got) return;
  for (const q in got.set) own.set[q] = got.set[q].map((b, i) => b || own.set[q]?.[i] || 0);
  own.told = true;
  own.tempo = song.tempo = saved.songBpm = saved.tempos[song.id] = Math.max(40, Math.min(140, got.bpm));
  $('#song-bpm').textContent = saved.songBpm;
  save();
  map();
  $('#song-found').textContent = `Beats set, at about ${got.bpm} beats a minute. Press Start to hear them with the band. If a chord comes too early or late, use Change beats. ` + $('#song-found').textContent;
  $('#song-found').scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
}

function about() {
  $('#song-out').textContent = saved.songOut === 'ear'
    ? 'Full band. Wear earphones, or JoJo may hear its own band and take it for you.'
    : 'Drums and soft bass only, so that JoJo can still hear you.';
}

// ---------- Playing ----------

async function start(from) {
  if (starting) return;
  stopSong();
  starting = true;
  const go = $('#song-go'), asked = song, part = plan.sections[$('#song-part').value];
  go.textContent = 'Loading…';
  let sounds;
  try {
    ear.openContext();
    await ear.ctx.resume();
    sounds = await loadSounds(ear.ctx);
  } catch (e) {
    console.warn(e);
    $('#song-out').textContent = 'The band’s sounds didn’t load. Check the connection and try again.';
  }
  starting = false;
  go.textContent = 'Start';
  if (!sounds || state.view !== 'songs' || song !== asked) return;
  saved.tempos[song.id] = saved.songBpm;
  save();
  const spb = 60 / saved.songBpm, per = song.beats, loop = !!part;
  if (part) from = from >= part.from && from < part.to ? from : part.from;
  from = Math.floor(from / per) * per;
  const start_ = part ? part.from : 0, end = part ? part.to : plan.beats, band = new Band(ear.ctx, sounds, ear.out);
  // Count one bar in, or two when the words begin so early that one bar has no room for the 3, 2, 1.
  const show = script(from, start_, end, loop), early = show.first.lit[0]?.t - (from - start_), lead = early < -per ? per * 2 : per;
  run = { spb, per, lead, loop, start: start_, end, skip: from - start_, long: end - start_, t0: ear.now + 0.35 + lead * spb, bar: (from - start_) / per, stroke: 0, band, watch: null, seen: new Map(), all: [], shown: '', row: null, aim: null, lit: null, show, soon: early < 0, tick: -99, hush: 0, probe: null };
  setOut(saved.songOut === 'spk' || (who === 'jojo' && saved.songOut === 'spk'));
  boxes.forEach(clear);
  $('#song-sum').hidden = true;
  $('#song-bar').hidden = false;
  document.body.classList.add('playing');
  document.documentElement.style.scrollPaddingBottom = $('#song-bar').offsetHeight + 'px';
  // With the count comes a piano chord: if the mic hears that, the band isn't in earphones.
  for (let b = 0; b < lead; b++) ear.click(run.t0 + (b - lead) * spb, !(b % per), band.master);
  say('', 'Get ready');
  if (ear.on && who === 'you') {
    listen();
    if (saved.songOut === 'ear') { run.probe = run.t0 - lead * spb; band.hello(plan.bars[(start_ + run.skip) / per].chords[0][0], run.probe); }
  }
  hands(at(0));
  requestAnimationFrame(tick);
}
const setOut = spk => { run.spk = spk; run.band.speaker(spk); };
function listen() { run.watch = new StrumWatch(ear, saved.instrument, strum); }
// Beats since this run began, and where in the song that is.
const since = time => (time - run.t0) / run.spb + run.skip;
const at = beat => run.start + (run.loop ? ((beat % run.long) + run.long) % run.long : beat);

export function stopSong(ask = false) {
  endTap(false);
  if (!run) return;
  const was = run;
  run = null;
  was.band.stop();
  was.watch?.close();
  ear.lastStrum?.gain.setTargetAtTime(0, ear.now, 0.05);
  if (who === 'jojo') ear.deafUntil = ear.now + 0.6;
  document.body.classList.remove('playing');
  document.documentElement.style.scrollPaddingBottom = '';
  $('#song-bar').hidden = true;
  boxes.forEach(b => { b.box.classList.remove('on'); b.row.classList.remove('now'); b.dots.forEach(d => d.classList.remove('p')); });
  rows.forEach(r => r.row.classList.remove('now'));
  light(was, null);
  if (ask || was.over) sum(was);
}

// Everything is booked a moment ahead on the audio clock, so it never stutters.
function book() {
  const { spb, per, band } = run, ahead = since(ear.now + 0.5);
  while (run.bar * per < ahead) {
    const beat = run.bar * per, time = run.t0 + (beat - run.skip) * spb;
    if (!run.loop && beat >= run.long) {       // come to rest on the last chord
      if (beat === run.long) { const c = plan.bars.at(-1).chords.at(-1)[0]; band.bar(Math.max(time, ear.now), spb, { chords: [[song.shapes ? plan.slots[0].real : c, per]], beats: per, level: 0 }); }
      run.bar++;
      if (beat > run.long) return;
      continue;
    }
    band.bar(Math.max(time, ear.now), spb, plan.bars[at(beat) / per]);
    run.bar++;
  }
  if (who !== 'jojo') return;
  const pattern = STRUMS[per];
  while (true) {
    const beat = run.skip + run.stroke / 2, time = run.t0 + (beat - run.skip) * spb;
    if (time > ear.now + 0.2 || (!run.loop && beat >= run.long)) return;
    const s = pattern[run.stroke++ % pattern.length];
    if (s === '.') continue;
    ear.deafen(spb * 2 + 1);
    ear.strumAt(chordNotes(saved.instrument, plan.slots[slotAt(at(beat))].chord), Math.max(time, ear.now), { up: s === 'U', gain: s === 'U' ? 0.13 : 0.2 });
  }
}
const slotAt = beat => { let i = plan.slots.length - 1; while (i && plan.slots[i].at > beat + 1e-6) i--; return i; };

function tick() {
  if (!run) return;
  if (state.view !== 'songs') return stopSong();
  book();
  const now = since(ear.now - Math.min(ear.ctx.outputLatency || 0, 0.3)), first = run.skip;
  if (now < first) {
    const c = Math.floor(now - first + run.lead) + 1;
    if (c !== run.tick && c > 0) { run.tick = c; say('', run.soon ? 'Get ready' : String(c), run.leak ? LEAK : run.soon ? '' : 'Get ready'); }
  } else if (run.tick > -99) {
    run.tick = -99;
    if (run.leak) say('', 'I can hear the band', LEAK); else rest();
    run.hush = ear.now + (run.leak ? 6 : 0);
  }
  sing(now);
  if (now >= first) follow(now);
  settle(since(ear.now - delay() - 0.4));
  if (run.hush && ear.now > run.hush) { run.hush = 0; rest(); }
  if (!run.loop && now > run.long + run.per) { run.over = true; return stopSong(); }
  requestAnimationFrame(tick);
}
const LEAK = 'So I’m playing only drums and soft bass. Put on earphones for the full band.';
function rest() {
  if (who === 'jojo') say('', 'JoJo plays', 'Watch and listen.');
  else if (!ear.on) say('', 'Mic off', 'Turn the mic on to see green, amber or red.');
  else say('', 'Strum along');
}

// What the sheet does during a run, in beats from the start of the part: the words, the line being sung, and the line to
// scroll to, which comes up as soon as its countdown begins. Round and round needs two: `first` starts where the person
// chose, `again` is every later time.
function script(from, start, end, loop) {
  const make = (from, before) => {
    const words = sung.filter(w => w.to >= from && w.to < end), lit = cues(words, before), lines = rows.filter(r => r.to >= from && r.to < end);
    const ahead = new Map();
    for (const c of lit) if (c.n && !ahead.has(c.w.line)) ahead.set(c.w.line, c.t);
    const now = lines.map(r => ({ t: r.t, row: r.row })), aim = lines.map(r => ({ t: Math.min(r.t, ahead.get(rows.indexOf(r)) ?? r.t), row: r.row }));
    return Object.fromEntries(Object.entries({ lit, now, aim }).map(([k, list]) => [k, list.map(c => ({ ...c, t: c.t - start }))]));
  };
  const first = make(from, null), last = sung.filter(w => w.to >= start && w.to < end).at(-1);
  return { first, again: loop ? make(start, last && { ...last, t: last.t - (end - start) }) : null, row: boxes[slotAt(from)].row };
}
// The newest thing on one of those lists.
function latest(what, now) {
  const pass = run.loop ? Math.max(0, Math.floor(now / run.long)) : 0;
  let best = null;
  for (let k = run.loop ? pass + 1 : 0; k >= Math.max(0, pass - 1); k--) {
    const c = (k ? run.show.again : run.show.first)[what].findLast(c => c.t + k * run.long <= now + 1e-6);
    if (c && (!best || c.t + k * run.long > best.t)) best = { ...c, t: c.t + k * run.long };
  }
  return best;
}
function light(on, cue) {
  const key = cue?.w ? cue.w.line + '-' + cue.w.i + '-' + (cue.n || 0) : '';
  if (on.lit?.key === key) return;
  on.lit?.span?.classList.remove('lit');
  on.lit?.span?.removeAttribute('data-count');
  const span = cue?.w?.span;
  on.lit = { key, span };
  if (cue?.n) span.dataset.count = cue.n; else span?.classList.add('lit');
}
// Count down to each line, light each word as it is sung, and keep the line in the middle of the screen.
function sing(now) {
  light(run, latest('lit', now));
  const row = latest('now', now)?.row || run.show.row, aim = latest('aim', now)?.row || run.show.row;
  if (row !== run.row) { run.row?.classList.remove('now'); run.row = row; row.classList.add('now'); }
  if (aim !== run.aim) { run.aim = aim; aim.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' }); }
}
// Light the chord that is on.
function follow(now) {
  if (!run.loop && now >= run.long) return;
  const beat = at(now), i = slotAt(beat), s = plan.slots[i], b = boxes[i];
  if (run.shown !== i) {
    boxes[run.shown]?.box.classList.remove('on');
    boxes[run.shown]?.dots.forEach(d => d.classList.remove('p'));
    run.shown = i;
    b.box.classList.add('on');
    if (!run.seen.get(turn(now, i))) clear(b);
    hands(beat);
  }
  b.dots.forEach((d, k) => d.classList.toggle('p', beat - s.at >= k));
}
let drawn = '';
function hands(beat) {
  const i = slotAt(beat), now = plan.slots[i].chord;
  let next = plan.slots.slice(i + 1).find(s => s.chord !== now)?.chord;
  if (run.loop) { const ring = plan.slots.filter(s => s.at >= run.start && s.at < run.end), k = ring.indexOf(plan.slots[i]); next = [...ring.slice(k + 1), ...ring.slice(0, k)].find(s => s.chord !== now)?.chord; }
  const key = saved.instrument + now + next;
  if (key === drawn) return;
  drawn = key;
  for (const [id, c] of [['#hand-now', now], ['#hand-next', next]]) {
    const el = $(id);
    el.innerHTML = c ? `<b>${c}</b>` + chordSvg(saved.instrument, c, { numbers: false }) : '<b>End</b>';
    if (c) tint(el, c);
  }
}

// ---------- What was heard ----------

function say(cls, word, tip = '') {
  $('#song-verdict').className = 'verdict ' + cls;
  $('#song-word').textContent = word;
  $('#song-tip').textContent = tip;
}
function clear({ box, name }) { box.classList.remove('right', 'nearly', 'wrong', 'none'); name.lastChild.textContent = ''; name.removeAttribute('aria-label'); }
// One chord in one pass through a loop.
const turn = (beat, i) => (run.loop ? Math.floor((beat + (i === 0 ? 1e-6 : 0)) / run.long) : 0) + ':' + i;

function strum(hit) {
  if (!run || !hit.sure || who !== 'you') return;
  const mineRun = run, time = hit.time - delay(), beat = since(time);
  if (beat < run.skip - 0.6) {
    // Only the count-in has sounded so far. If this comes with its piano chord, the band is on a speaker.
    if (run.probe !== null && !run.leak && time > run.probe - 0.15 && time < run.probe + 0.3) { run.leak = true; setOut(true); say('', 'I can hear the band', LEAK); }
    return;
  }
  // A strum close to a change may belong to either chord: take the one it fits.
  const pass = run.loop ? Math.floor(beat / run.long) : 0, slots = plan.slots.filter(s => s.at >= run.start && s.at < run.end), base = plan.slots.indexOf(slots[0]);
  const fits = near(slots, at(beat)).map(i => i + base);
  if (!fits.length) return;
  const seconds = Math.min(0.25, run.spb * 0.5 * 0.85 - 0.05);
  run.watch.hear(hit, Math.max(0.12, seconds), heard => {
    if (run !== mineRun) return;
    if (run.spk && stringShare(ear, hit.index, Math.max(0.12, seconds)) < 0.22) return;      // that was the band
    let best = null;
    const rank = { right: 2, nearly: 1, wrong: 0 };
    for (const i of fits) {
      const j = hearChord(heard, saved.instrument, plan.slots[i].chord);
      if (!best || rank[j.verdict] > rank[best.j.verdict]) best = { i, j };
    }
    const { i, j } = best;
    if (j.score < 0.5 && j.rivalScore < 0.6) return;           // a knock or a voice, not a chord
    const key = pass + ':' + i, got = run.seen.get(key) || { i, chord: plan.slots[i].chord, right: 0, nearly: 0, wrong: 0, slips: '', sounded: '' };
    run.seen.set(key, got);
    got[j.verdict]++;
    if (j.verdict !== 'right') { got.slips = inShort(j, saved.instrument); got.sounded = j.sounded || ''; }
    // A chord takes the colour most of its strums had.
    const most = ['right', 'nearly', 'wrong'].reduce((m, k) => (got[k] > got[m] ? k : m));
    paint(i, most);
    const c = got.chord;
    say(j.verdict, j.verdict === 'right' ? `${c}: right` : j.verdict === 'nearly' ? `Nearly ${c}` : j.sounded ? `Sounded like ${j.sounded}` : `Not ${c} yet`, j.verdict === 'right' ? '' : j.tip);
    run.hush = ear.now + 2.5;
  });
}
function paint(i, cls) {
  const b = boxes[i];
  clear(b);
  b.box.classList.add(cls);
  b.name.lastChild.textContent = SIGN[cls];
  b.name.setAttribute('aria-label', `${plan.slots[i].chord}, ${GOT[cls].toLowerCase()}`);
}
// Chords that have gone by.
function settle(now) {
  if (!run.watch) return;
  while (true) {
    const n = run.all.length, slots = run.slots ??= plan.slots.map((s, i) => ({ ...s, i })).filter(s => s.at >= run.start && s.at < run.end), k = run.next ??= slots.findIndex(s => s.at + s.long > at(run.skip));
    const s = slots[k % slots.length], pass = Math.floor(k / slots.length), over = pass * run.long + s.at + s.long - run.start;
    if (now < over + 0.5 || (!run.loop && k >= slots.length)) return;
    run.next++;
    const got = run.seen.get(pass + ':' + s.i), most = got ? ['right', 'nearly', 'wrong'].reduce((m, c) => (got[c] > got[m] ? c : m)) : 'none';
    if (!got && run.shown !== s.i) paint(s.i, 'none');
    run.all[n] = { chord: s.chord, i: s.i, most, slips: got?.slips || '', sounded: got?.sounded || '' };
  }
}

// ---------- Afterwards ----------

function sum({ all, spk }) {
  const heard = all.filter(a => a.most !== 'none'), box = $('#song-sum');
  if (all.length < 3 || who !== 'you') return;
  const right = all.filter(a => a.most === 'right').length, changes = new Map();
  all.forEach((a, k) => {
    const from = all[k - 1]?.chord;
    if (!from || from === a.chord || a.most === 'none') return;
    const key = from + ' to ' + a.chord, c = changes.get(key) || { from, to: a.chord, key, tries: 0, bad: 0 };
    c.tries++;
    if (a.most !== 'right') c.bad++;
    changes.set(key, c);
  });
  const worst = [...changes.values()].filter(c => c.bad).sort((a, b) => b.bad - a.bad || b.bad / b.tries - a.bad / a.tries)[0];
  note('runs', { on: saved.instrument, piece: song.title, bpm: saved.songBpm, out: spk ? 'speaker' : 'earphones', n: all.length, right, heard: heard.length, delay: Math.round(delay() * 1000),
    map: all.map(a => a.chord + { right: '', nearly: '~' + a.slips, wrong: a.sounded ? '=' + a.sounded : '?', none: '-' }[a.most]).join(' ') }, 12);
  const lines = [make('h2', { textContent: heard.length ? `${right} of ${all.length} chords right` : 'I heard no strums' })], row = make('div', { className: 'row' });
  if (!heard.length) lines.push(make('p', { textContent: 'Strum a little harder, or bring the device closer to the sound hole.' }));
  else if (heard.length < all.length) lines.push(make('p', { textContent: `${all.length - heard.length} went by without a strum.` }));
  if (worst) {
    lines.push(make('p', { textContent: `Hardest change: ${worst.key}. ${worst.bad} of ${worst.tries} slipped.` }));
    const b = make('button', { textContent: `Practise ${worst.key}`, className: 'main' });
    b.onclick = () => { practise(worst.from, worst.to); location.hash = 'chord'; };
    row.append(b);
  }
  const again = make('button', { textContent: 'Play it again' });
  again.onclick = () => start(0);
  row.append(again);
  box.replaceChildren(...lines, row);
  box.hidden = false;
  box.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
}
