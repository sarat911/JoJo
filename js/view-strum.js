import { chordSvg } from './diagram.js';
import { median, struckNear, strumLevel, strumWay } from './dsp.js';
import { INSTRUMENTS, chordNotes } from './instruments.js';
import { hearChord } from './judge.js';
import { COUNTS, PATTERNS, PatternRun } from './patterns.js';
import { $, delay, ear, make, note, save, saved, state, tint } from './state.js';
import { STRUM_VIEWS, makeStrumHand } from './strum-hand.js';
import { StrumWatch } from './strums.js';

const BAR = 8, LEAD = 8;                       // half beats in a bar, and in the count-in
const CHECKS = { time: ['Timing', 'early, late or missed'], way: ['Up or down', 'a hint, not always sure'], loud: ['Loud and soft', 'lean on the underlined strokes'], chord: ['Right chord', 'the chord you hold'] };

let run = null, who = 'you', at = 0, watch, cells = [], hand = null, loading = null, flat = false, frame = 0, drawn = '', chord = 'Em';

export function mountStrum() {
  $('#strum-go').onclick = () => (run ? stopStrum() : start());
  $('#delay-go').onclick = measure;
  $('#strum-scrub').oninput = e => { stopStrum(); at = +e.target.value; };
  $('#strum-pattern').replaceChildren(...Object.entries(PATTERNS).map(([k, p]) => make('option', { value: k, textContent: p.name, selected: k === saved.pattern })));
  $('#strum-pattern').onchange = e => { stopStrum(); saved.pattern = e.target.value; save(); lay(); };
  $('#strum-chord').onchange = e => { stopStrum(); saved.strumChord[saved.instrument] = e.target.value; save(); lay(); };
  document.querySelectorAll('[data-strummer]').forEach(b => {
    b.onclick = () => {
      stopStrum();
      who = b.dataset.strummer;
      document.querySelectorAll('[data-strummer]').forEach(o => { o.ariaChecked = String(o === b); });
      invite();
    };
  });
  const holds = document.querySelectorAll('[data-hold]'), show = () => holds.forEach(b => { b.ariaChecked = String(b.dataset.hold === saved.strumHold); });
  holds.forEach(b => { b.onclick = () => { saved.strumHold = b.dataset.hold; save(); show(); drawn = ''; }; });
  show();
  $('#strum-views').replaceChildren(...STRUM_VIEWS.map((v, i) => {
    const b = make('button', { textContent: v, ariaPressed: String(i === saved.strumView) });
    b.onclick = () => { saved.strumView = i; save(); [...$('#strum-views').children].forEach((o, k) => { o.ariaPressed = String(k === i); }); hand?.setView(i); };
    return b;
  }));
  $('#strum-checks').replaceChildren(...Object.entries(CHECKS).map(([k, [name, what]]) => {
    const box = make('input', { type: 'checkbox', id: 'check-' + k, checked: !!saved.checks[k] });
    box.onchange = () => { saved.checks[k] = box.checked; save(); cells.forEach(clear); lay(false); };
    return make('label', { htmlFor: box.id }, box, make('b', { textContent: name }), make('span', { textContent: what }));
  }));
  showDelay();
}
export function resetStrum() {
  const { chords, strumChord } = INSTRUMENTS[saved.instrument];
  stopStrum();
  if (!chords[saved.strumChord[saved.instrument]]) saved.strumChord[saved.instrument] = strumChord;
  $('#strum-chord').replaceChildren(...Object.keys(chords).map(c => make('option', { textContent: c, selected: c === saved.strumChord[saved.instrument] })));
  $('#strum-hold').hidden = saved.instrument === 'ukulele';     // a ukulele is strummed with the index finger
  lay();
}
export function openStrum() {
  if (!run) invite();
  else if (who === 'you' && ear.on && !watch) watch = new StrumWatch(ear, saved.instrument, strum);
  hands();
  if (!frame) frame = requestAnimationFrame(tick);
}
async function hands() {
  if (flat) return;
  try {
    hand ||= await (loading ||= makeStrumHand($('#strum-hand')));
    hand.setInstrument(saved.instrument);
    hand.setChord(chord);
    hand.setView(saved.strumView);
    drawn = '';
  } catch (e) { console.warn(e); flat = true; $('#strum-flat').hidden = false; }
}
const pattern = () => PATTERNS[saved.pattern] || PATTERNS.pop;
const plays = k => pattern().strokes[((k % BAR) + BAR) % BAR] !== '.';

function lay(fresh = true) {
  chord = saved.strumChord[saved.instrument];
  const { strokes, loud } = pattern();
  if (fresh) {
    cells = [...strokes].map((s, i) => {
      const c = make('div', { className: 'cell' + (s === '.' ? ' rest' : '') }, make('span', { textContent: COUNTS[i] }), make('b', { textContent: s === 'D' ? '↓' : s === 'U' ? '↑' : '·' }), make('em', { textContent: '\u00a0' }));
      c.setAttribute('aria-label', `${COUNTS[i] === '&' ? 'and' : COUNTS[i]}: ${s === 'D' ? 'down' : s === 'U' ? 'up' : 'miss the strings'}`);
      return c;
    });
    $('#strum-cells').replaceChildren(...cells);
    tint($('#strum-pic'), chord).innerHTML = chordSvg(saved.instrument, chord, { numbers: false });
    if (hand && state.view === 'strum') { hand.setInstrument(saved.instrument); hand.setChord(chord); }
    drawn = '';
  }
  cells.forEach((c, i) => c.classList.toggle('strong', loud.includes(i) && saved.checks.loud));
  $('#strum-note').textContent = saved.checks.way && INSTRUMENTS[saved.instrument].leans[chord] === undefined
    ? `JoJo can’t tell up from down on ${chord}. Hold ${INSTRUMENTS[saved.instrument].clearest} for that.` : 'Turn on only what helps. One at a time is easier to follow.';
  if (fresh && !run) invite();
}

export function showDelay() {
  const d = saved.delay, card = $('#delay-card');
  card.classList.toggle('set', !!d);
  card.querySelector('h2').textContent = d ? `This device’s delay: ${Math.round(d.seconds * 1000)} ms` : 'Set this device’s delay first';
  $('#delay-text').textContent = d
    ? 'JoJo takes this off before it judges your timing. Measure again if you switch between speaker and earphones.'
    : 'Sound takes a moment to leave the speaker and come back through the mic. Unplug earphones, turn the volume up, and stay quiet. JoJo plays 8 clicks and times them.';
  $('#delay-go').textContent = d ? 'Measure again' : 'Measure';
  $('#delay-go').className = d ? '' : 'main';
}

async function measure() {
  if (!ear.on) return say('', 'Turn on the mic first');
  stopStrum();
  const go = $('#delay-go');
  go.disabled = true;
  const r = await ear.measureDelay((i, n) => { go.textContent = `${i} of ${n}`; });
  go.disabled = false;
  if (r.ok) {
    saved.delay = { seconds: r.seconds, spread: r.spread, heard: r.heard, leak: r.leak, fooled: r.fooled, from: 'clicks' };
    save();
    showDelay();
    document.dispatchEvent(new Event('jojo-log'));
  } else {
    showDelay();
    $('#delay-text').textContent = `JoJo heard ${r.heard} of 8 clicks clearly. Turn the media volume up, unplug earphones and try again. With earphones, press Start above and strum along instead; JoJo works the delay out from that.`;
  }
}

// ---------- Playing ----------

function say(cls, word, tip = '') {
  $('#strum-verdict').className = 'verdict ' + cls;
  $('#strum-word').textContent = word;
  $('#strum-tip').textContent = tip;
}
function invite() {
  if (who === 'jojo') say('', 'JoJo strums', run ? 'Watch the hand and listen.' : 'Press Start, then watch and listen.');
  else if (!ear.on) say('', 'Mic off', 'Press Start to follow the hand, or turn the mic on to be heard.');
  else say('', 'Strum along', 'The hand never stops: down on the beat, up on the “and”. On a dot it swings past without touching.');
}
function clear(c) { c.classList.remove('right', 'nearly', 'wrong'); c.querySelector('em').textContent = '\u00a0'; }
function mark(k, cls, text) {
  const c = cells[k % BAR];
  clear(c);
  if (cls) c.classList.add(cls);
  c.querySelector('em').textContent = text || '\u00a0';
}

async function start() {
  ear.openContext();
  await ear.ctx.resume();
  if (run) return;
  const step = 30 / saved.patternBpm;
  run = { step, t0: ear.now + 0.25 + LEAD * step, sent: -LEAD, bus: new GainNode(ear.ctx), judge: new PatternRun(pattern(), step), hush: 0, chord, seen: { chord: [], way: [], loud: [], leans: [] } };
  run.bus.connect(ear.out);
  cells.forEach(clear);
  $('#strum-sum').hidden = true;
  $('#strum-go').textContent = 'Stop';
  say('', 'Get ready', '');
  if (who === 'you' && ear.on) watch = new StrumWatch(ear, saved.instrument, strum);
}
export function stopStrum() {
  if (!run) return;
  const was = run;
  run = null;
  was.bus.disconnect();
  watch?.close(); watch = null;
  ear.lastStrum?.gain.setTargetAtTime(0, ear.now, 0.05);
  at = 0;
  $('#strum-go').textContent = 'Start';
  if (who === 'you') sum(was); else invite();
}

// A stroke nobody heard may have been a soft one: look again at the moment it was due.
function closer(k) {
  const { t0, step, judge, chord: c } = run, fs = ear.rate;
  const got = struckNear(ear, (t0 + k * step + delay()) * fs, chordNotes(saved.instrument, c), Math.round(judge.good * fs));
  if (got.much < 0.4) return null;
  if (saved.checks.time) mark(k, 'right', 'Good');
  return got.index / fs - delay() - t0;
}

// Clicks, or JoJo's own strums, are booked a moment ahead so they never stutter.
function book() {
  while (run.t0 + run.sent * run.step < ear.now + 0.16) {
    const k = run.sent++, time = Math.max(ear.now, run.t0 + k * run.step), beat = ((k % BAR) + BAR) % BAR;
    if (k >= 0 && who === 'jojo') {
      if (!plays(k)) continue;
      ear.deafen(run.step * 4 + 1);
      ear.strumAt(chordNotes(saved.instrument, chord), time, { up: run.judge.way(k) === 'up', gain: run.judge.isLoud(k) ? 0.34 : 0.2 });
    } else if (beat % 2 === 0) ear.click(time, beat === 0, run.bus);
  }
}

function tick() {
  frame = 0;
  if (state.view !== 'strum' || document.hidden) {
    stopStrum();
    return void document.addEventListener('visibilitychange', () => { if (!document.hidden && state.view === 'strum' && !frame) frame = requestAnimationFrame(tick); }, { once: true });
  }
  if (run) {
    book();
    at = (ear.now - Math.min(ear.ctx.outputLatency || 0, 0.3) - run.t0) / run.step;
    if (watch) for (const k of run.judge.missedBy(ear.now - delay() - 0.3 - run.t0, closer)) if (saved.checks.time) { mark(k, 'wrong', 'Missed'); say('wrong', 'Missed one', `No strum heard on ${where(k)}.`); }
    if (at < 0) say('', String((Math.floor(at / 2 + 4) % 4) + 1), 'Get ready');
    else if (!run.begun) { run.begun = true; invite(); if (who === 'you' && ear.on) say('', 'Go', ''); }
  }
  const k = Math.round(at), on = plays(k) && at > -0.5, down = ((k % 2) + 2) % 2 === 0;
  cells.forEach((c, i) => {
    const now = i === ((k % BAR) + BAR) % BAR && at > -0.5;
    if (now && run && !plays(i) && !c.classList.contains('now')) clear(c);
    c.classList.toggle('now', now);
  });
  $('#strum-way').textContent = down ? 'Down' : 'Up';
  $('#strum-phase').textContent = on ? 'Brush the strings' : 'Swing past, don’t touch';
  if (run) $('#strum-scrub').value = Math.max(0, at) % BAR;
  else if (document.activeElement !== $('#strum-scrub')) $('#strum-scrub').value = at;
  const key = [at, hand?.turned()].join();
  if (hand && key !== drawn) {
    drawn = key;
    hand.draw({ at, plays: i => (!run || i >= 0) && plays(i), hold: saved.instrument === 'ukulele' ? 'index' : saved.strumHold, skip: INSTRUMENTS[saved.instrument].chords[chord].frets.map(f => f < 0), moving: !!run });
  }
  frame = requestAnimationFrame(tick);
}
const where = k => { const i = k % BAR; return i % 2 ? `the “and” after ${COUNTS[i - 1]}` : `beat ${COUNTS[i]}`; };

// ---------- What was heard ----------

function strum(hit) {
  if (!run) return;
  const mine = run, j = run.judge, it = j.hit(hit.time - delay() - run.t0, hit.sure);
  if (!it) return;
  const { checks } = saved;
  if (it.extra) {
    if (checks.time) { mark(it.k, 'nearly', 'Extra'); say('nearly', 'One too many', `On ${where(it.k)} the hand swings past without touching.`); }
    return;
  }
  const { k } = it, wantChord = checks.chord, middle = INSTRUMENTS[saved.instrument].leans[mine.chord];
  const tell = heard => {
    if (run !== mine) return;
    const soft = j.weigh(k, strumLevel(ear, hit.index)), talk = [];                           // what to say, the most useful first
    const c = heard && hearChord(heard, saved.instrument, mine.chord);
    if (wantChord && c) {
      if (c.score >= 0.5 || c.rivalScore >= 0.6) {
        mine.seen.chord.push(c.verdict);
        if (c.verdict !== 'right') talk.push([c.verdict, c.verdict === 'nearly' ? `Nearly ${mine.chord}` : `Not ${mine.chord}`, c.tip, c.verdict === 'nearly' ? 'Nearly' : 'Chord']);
      }
    }
    if (checks.time && it.state !== 'on') talk.push(['nearly', it.state === 'early' ? 'Early' : 'Late', `${Math.round(Math.abs(it.off) * 1000)} ms ${it.state} on ${where(k)}.`, it.state === 'early' ? 'Early' : 'Late']);
    if (middle !== undefined && c && c.verdict !== 'wrong') {   // up and down are read from the notes of the chord
      const w = strumWay(ear, hit.index, chordNotes(saved.instrument, mine.chord), middle);
      mine.seen.leans.push(j.way(k)[0] + w.lean.toFixed(0));
      if (w.way) mine.seen.way.push(w.way === j.way(k));
      if (checks.way && w.way && w.way !== j.way(k)) talk.push(['nearly', `That sounded ${w.way}`, `Beats go down and “ands” go up. This one is ${j.way(k)}.`, w.way === 'up' ? 'Up?' : 'Down?']);
    }
    if (soft) mine.seen.loud.push(soft === 'ok');
    if (checks.loud && soft === 'soft') talk.push(['nearly', 'Lean on it', `Make ${where(k)} louder than the rest.`, 'Louder']);
    else if (checks.loud && soft === 'loud') talk.push(['nearly', 'A little softer', `Keep ${where(k)} light.`, 'Softer']);
    if (!Object.values(checks).some(Boolean)) return;
    const [cls, word, tip, short] = talk[0] || ['right', 'Good', '', 'Good'];
    mark(k, cls, short);
    say(cls, word, tip);
  };
  // Wait until enough has rung to judge it, but not into the next stroke.
  watch.hear(hit, Math.max(0.12, Math.min(0.25, mine.step * 0.85 - 0.06)), tell);
}

function sum({ judge, seen, step }) {
  const all = [...judge.done.values()], heard = all.filter(h => h.off !== null), box = $('#strum-sum');
  if (all.length < 5 || !ear.on) return invite();
  if (heard.length < 3) return say('', 'I heard no strums', 'Strum a little harder, or bring the device closer to the sound hole.');
  const offs = heard.map(h => h.off), on = heard.filter(h => h.state === 'on').length, mid = median(offs), spread = median(offs.map(o => Math.abs(o - mid))), ms = v => Math.round(Math.abs(v) * 1000), of = l => `${l.filter(v => v === true || v === 'right').length} of ${l.length}`;
  note('strum', { on: saved.instrument, bpm: saved.patternBpm, heard: heard.length, of: all.length, pattern: saved.pattern, chord, good: on, extra: judge.extra, mid: Math.round(mid * 1000), spread: Math.round(spread * 1000), delay: Math.round(delay() * 1000), measured: !!saved.delay, ways: seen.way.length ? of(seen.way) : '', leans: seen.leans.slice(-24).join(' ') }, 20);
  say('', `${on} of ${all.length} on time`, ms(mid) < 20 ? 'Right on the click overall.' : `You were ${ms(mid)} ms ${mid > 0 ? 'late' : 'early'} on average.`);
  const lines = [];
  if (saved.checks.way && seen.way.length) lines.push(`Up and down matched on ${of(seen.way)} strums JoJo could tell.`);
  if (saved.checks.loud && seen.loud.length) lines.push(`Loud and soft were right on ${of(seen.loud)}.`);
  if (saved.checks.chord && seen.chord.length) lines.push(`${chord} rang right on ${of(seen.chord)}.`);
  if (saved.checks.time && judge.extra) lines.push(`${judge.extra} extra strum${judge.extra > 1 ? 's' : ''} where the hand should swing past.`);
  box.replaceChildren(...lines.map(t => make('p', { textContent: t })));
  if (ms(mid) > 45 && spread < 0.04) {
    const b = make('button', { textContent: 'Take that off as delay' });
    b.onclick = () => {
      saved.delay = { seconds: Math.max(0, delay() + mid), spread, heard: heard.length, from: 'strumming' };
      save(); showDelay(); box.hidden = true; say('', 'Delay changed', 'Try again.');
    };
    box.append(make('p', { textContent: 'You’re very steady, so this could be the device and not you.' }), b);
  }
  box.hidden = !box.children.length;
}
