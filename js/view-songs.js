// Songs: JoJo's band plays, the words roll by with their chords, and every chord you strum turns green, amber or red.

import { Band, STRUMS, fetchSounds, loadSounds } from './band.js';
import { chordSvg } from './diagram.js';
import { stringShare } from './dsp.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';
import { hearChord, inShort } from './judge.js';
import { mapSong, shapeAs } from './lyrics.js';
import { NAMES, SONGS, layOut, near, plainParts } from './songs.js';
import { $, delay, ear, make, note, save, saved, state, tint } from './state.js';
import { StrumWatch } from './strums.js';
import { practise } from './view-chord.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GOT = { right: 'Right', nearly: 'Nearly', wrong: 'Not yet', none: 'Not heard' }, SIGN = { right: '✓', nearly: '~', wrong: '✕', none: '–' };
let song, parts, plan, boxes = [], who = 'you', run = null, starting = false, edit = false, pick = null;

const mine = () => (saved.songs[song.id] ??= { text: '', kinds: {}, move: {}, order: 'album' });

export function mountSongs() {
  $('#song-list').replaceChildren(...SONGS.map(s => {
    const b = make('button', { textContent: s.title });
    b.onclick = () => { if (s !== song) open(s); };
    return b;
  }));
  $('#song-go').onclick = () => start(0);
  $('#song-stop').onclick = () => stopSong(true);
  radio('strummer2', v => { who = v; }, () => who);
  radio('out', v => { saved.songOut = v; save(); about(); }, () => saved.songOut);
  radio('order', v => { mine().order = v; save(); map(); }, () => mine().order);
  $('#words-go').onclick = take;
  $('#words').onpaste = () => setTimeout(take);
  $('#words-clear').onclick = () => { $('#words').value = ''; take(); $('#words-box').open = true; };
  $('#song-move').onclick = () => { edit = !edit; pick = null; tools(); };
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
export function resetSongs() { stopSong(); open(SONGS.find(s => s.id === saved.song) || SONGS[0]); }
export function openSongs() { fetchSounds().catch(() => {}); about(); if (run && ear.on && !run.watch) listen(); }

function open(next) {
  stopSong();
  song = next;
  saved.song = song.id;
  saved.songBpm = saved.tempos[song.id] || song.tempo;
  save();
  [...$('#song-list').children].forEach((b, i) => { b.ariaPressed = String(SONGS[i] === song); });
  $('#song-title').textContent = song.title;
  $('#song-by').replaceChildren(song.by, ...(song.link ? [' ', make('a', { href: song.link, target: '_blank', rel: 'noopener', textContent: 'Hear the original' })] : []));
  $('#song-bpm').textContent = saved.songBpm;
  $('#song-sum').hidden = true;
  $('#words').value = mine().text;
  $('#words-box').hidden = $('#order-box').hidden = !song.shapes;
  $('#words-box').open = !!song.shapes && !mine().text;
  edit = false;
  radios.strummer2(); radios.out(); radios.order();
  map();
}

// ---------- Words and chords ----------

function take() {
  saved.songs[song.id] = { text: $('#words').value, kinds: {}, move: {}, order: mine().order };
  save();
  map();
  if (parts.some(p => p.words)) { $('#words-box').open = false; $('#song-found').scrollIntoView({ block: 'center' }); }
}
function map() {
  let say = '';
  parts = plainParts(song);
  const { text, kinds, order } = mine();
  if (song.shapes && text.trim()) {
    const got = mapSong(text, song.shapes);
    if (got.sections.length) {
      parts = got.sections.map((s, i) => ({ ...((kinds[i] && shapeAs(song.shapes, kinds[i], s.words.flat())) || s), src: i }));
      say = `Chords placed on ${parts.length} parts.` + (got.left ? ` ${got.left} line${got.left > 1 ? 's' : ''} didn’t fit this song and ${got.left > 1 ? 'were' : 'was'} left out.` : '')
        + (order === 'album' ? '' : ' If a part has the wrong name, change it beside its heading.');
    } else say = 'These words don’t look like this song. Paste the full lyrics, with each sung line on its own row if you can.';
  }
  if (song.album && order === 'album') {
    const full = song.album(parts);
    if (full) parts = full; else say += ' The recorded order needs both verses, a chorus and the whole bridge, so this is the order you pasted.';
  }
  $('#song-found').textContent = say;
  plan = layOut(song, parts, saved.instrument);
  $('#song-part').replaceChildren(make('option', { value: -1, textContent: 'The whole song' }), ...plan.sections.map((s, i) => make('option', { value: i, textContent: s.name + ', round and round' })));
  sheet();
}

function sheet() {
  const { move, kinds } = mine();
  boxes = [];
  let n = 0;
  $('#sheet').replaceChildren(...parts.map((p, k) => {
    const head = make('button', { textContent: plan.sections[k].name }), top = make('div', { className: 'part-head' }, head);
    head.onclick = () => start(plan.sections[k].from);
    if (song.shapes && p.words && mine().order !== 'album') {
      const all = p.words.flat(), sel = make('select', { ariaLabel: `What ${plan.sections[k].name} is` }, ...Object.entries(NAMES).map(([v, t]) => make('option', { value: v, textContent: t, selected: v === p.kind, disabled: v !== p.kind && !shapeAs(song.shapes, v, all) })));
      sel.onchange = () => { kinds[p.src] = sel.value; for (const m in move) if (m.startsWith(p.src + '-')) delete move[m]; save(); map(); };
      top.append(sel);
    }
    return make('div', { className: 'part' }, top, ...p.lines.map((l, r) => {
      const id = p.src + '-' + ((p.row || 0) + r), words = p.words ? p.words[r] : [], count = words.length, row = make('div', { className: 'line' });
      // Where each chord lands. If this line has another number of words than the charts, keep the same place along it.
      let min = 0;
      const land = l.on.map(([, , w], i) => (min = Math.max(min, Math.min(count, move[id]?.[i] ?? (count === l.words || l.words < 2 ? w : Math.round(1 + (w - 1) * (count - 1) / (l.words - 1)))))));
      const say = (from, to) => make('p', {}, ...words.slice(from, to).flatMap((w, i) => { const x = make('span', { textContent: w }); x.onclick = () => drop(id, land, from + i + 1); return [x, ' ']; }));
      let pre = null;
      if (count && land[0] > 1) row.append(pre = make('div', { className: 'k pre' }, make('small', { textContent: n ? `still ${plan.slots[n - 1].chord}` : '\u00a0' }), say(0, land[0] - 1)));   // sung while the chord before still holds
      l.on.forEach(([, long], i) => {
        const s = n++, name = make('button', {}, make('b', { textContent: plan.slots[s].chord }), make('span', { className: 'got' }));
        const dots = make('i', { ariaHidden: 'true' }, ...Array.from({ length: long }, (_, d) => make('u', { className: d % song.beats ? '' : 'one' }))), box = make('div', { className: 'k' }, name);
        if (count) box.append(say(land[i] - 1, i + 1 < land.length ? land[i + 1] - 1 : count));
        box.append(dots);
        row.append(box);
        name.onclick = () => (edit ? count && choose(id, i, name) : start(plan.slots[s].at));
        boxes.push({ box, row, name, dots: [...dots.children], pre: i ? null : pre });
      });
      return row;
    }));
  }));
  tools();
}
function tools() {
  const words = !!song.shapes && parts.some(p => p.words);
  if (!words) edit = false;
  $('#song-move').hidden = !words;
  $('#song-move').ariaPressed = String(edit);
  $('#song-move').textContent = edit ? 'Finish moving' : 'Move a chord';
  $('#sheet').classList.toggle('edit', edit);
  document.querySelector('#sheet .pick-me')?.classList.remove('pick-me');
  $('#song-hint').textContent = edit ? 'Tap a chord, then the word it should land on.' : 'Tap a heading or a chord to start from there.';
}
function choose(id, i, name) {
  document.querySelector('#sheet .pick-me')?.classList.remove('pick-me');
  name.classList.add('pick-me');
  pick = { id, i };
  $('#song-hint').textContent = 'Now tap the word it should land on.';
}
function drop(id, land, word) {
  if (!edit || pick?.id !== id) return;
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
  run = { spb, per, loop, start: start_, end, skip: from - start_, long: end - start_, t0: ear.now + 0.35 + per * spb, bar: (from - start_) / per, stroke: 0, band, watch: null, seen: new Map(), all: [], shown: '', row: null, tick: -99, hush: 0, probe: null };
  setOut(saved.songOut === 'spk' || (who === 'jojo' && saved.songOut === 'spk'));
  boxes.forEach(clear);
  $('#song-sum').hidden = true;
  $('#song-bar').hidden = false;
  document.body.classList.add('playing');
  document.documentElement.style.scrollPaddingBottom = $('#song-bar').offsetHeight + 'px';
  // Count one bar in. With it comes a piano chord: if the mic hears that, the band isn't in earphones.
  for (let b = 0; b < per; b++) ear.click(run.t0 + (b - per) * spb, !b, band.master);
  say('', 'Get ready');
  if (ear.on && who === 'you') {
    listen();
    if (saved.songOut === 'ear') { run.probe = run.t0 - per * spb; band.hello(plan.bars[(start_ + run.skip) / per].chords[0][0], run.probe); }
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
  boxes.forEach(b => { b.box.classList.remove('on'); b.row.classList.remove('now'); b.pre?.classList.remove('sing'); b.dots.forEach(d => d.classList.remove('p')); });
  if (ask || was.over) sum(was);
}

// Everything is booked a moment ahead on the audio clock, so it never stutters.
function book() {
  const { spb, per, band } = run, ahead = since(ear.now + 0.5);
  while (run.bar * per < ahead) {
    const beat = run.bar * per, time = run.t0 + (beat - run.skip) * spb;
    if (!run.loop && beat >= run.long) {       // come to rest on the last chord
      if (beat === run.long) { const c = plan.bars.at(-1).chords.at(-1)[0]; band.bar(Math.max(time, ear.now), spb, { chords: [[song.shapes ? plan.slots[0].chord : c, per]], beats: per, level: 0 }); }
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
    const c = Math.floor(now - first + run.per) + 1;
    if (c !== run.tick && c > 0) { run.tick = c; say('', String(c), run.leak ? LEAK : 'Get ready'); }
  } else if (run.tick > -99) {
    run.tick = -99;
    if (run.leak) say('', 'I can hear the band', LEAK); else rest();
    run.hush = ear.now + (run.leak ? 6 : 0);
  }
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

// Light the chord that is on, and keep its line in the middle of the screen.
function follow(now) {
  if (!run.loop && now >= run.long) return;
  const beat = at(now), i = slotAt(beat), s = plan.slots[i], b = boxes[i];
  if (run.shown !== i) {
    boxes[run.shown]?.box.classList.remove('on');
    boxes[run.shown]?.dots.forEach(d => d.classList.remove('p'));
    boxes[run.shown]?.pre?.classList.remove('sing');
    run.shown = i;
    b.box.classList.add('on');
    b.pre?.classList.remove('sing');
    if (!run.seen.get(turn(now, i))) clear(b);
    if (b.row !== run.row) {
      run.row?.classList.remove('now');
      run.row = b.row;
      b.row.classList.add('now');
      b.row.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    }
    hands(beat);
  }
  b.dots.forEach((d, k) => d.classList.toggle('p', beat - s.at >= k));
  // Words sung just before the next chord.
  const next = plan.slots[i + 1];
  if (next && next.at - beat <= (s.long > 3 ? 3 : 2)) boxes[i + 1].pre?.classList.add('sing');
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
