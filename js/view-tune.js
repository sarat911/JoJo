import { Needle, StringEar, median, noteName, toDb } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { $, ear, make, note, noted, saved, state, tint } from './state.js';

const GOOD = 5, STILL_GOOD = 7;    // cents: once in tune, a small wobble doesn't undo it
const HARD = 22;                   // cents a string sinks after a hard pluck
const FAR = 120;                   // cents: further out than this, don't guess which string it is
const HELP = 'Pluck one string at a time and let it ring. Tap a string above to listen for only that one.';
let listener, needle = new Needle(), lock = null, panes = [], done = new Set(), pluck = null;
let steady = 0, lastRead = 0, lastShown = 0, lastNoted = 0, lastUnclear = 0, trail = [];
export const looks = { clear: 0, unclear: 0 };

// For the report: the strongest parts of the sound, as Hz:dB. In brackets, what was ringing already.
const parts = () => listener.seen.slice(0, 7).map(q => (q.amp ? `${Math.round(q.hz)}:${Math.round(toDb(q.amp))}` : `(${Math.round(q.hz)}:${Math.round(toDb(q.rang))})`)).join(' ');
const clock = () => new Date().toTimeString().slice(0, 8);

export function mountTune() {
  ear.listen((samples, frame, deaf) => {
    if (state.view !== 'tune' || deaf) return;
    const t = ear.end / ear.rate, { strings } = INSTRUMENTS[saved.instrument];
    if (t - lastRead < 0.042) return;
    if (!listener || listener.fs !== ear.rate) listener = new StringEar(ear.rate, strings);
    if (listener.strings !== strings) listener.setStrings(strings);
    if (t < lastRead || t - lastRead > 0.5) { listener.reset(); needle.reset(); }
    lastRead = t;
    if (ear.end - ear.first < listener.length) return;
    listener.lock = lock;
    const heard = listener.hear(ear.latest(listener.length));
    if (heard) looks.clear++;
    else if (ear.level > ear.floor * 3) {
      looks.unclear++;
      // For the report: what was in a loud sound that no string could be made of.
      if (listener.seen.length && Math.abs(t - lastUnclear) > 0.7) {
        lastUnclear = t;
        note('unclear', { on: saved.instrument, when: clock(), db: Math.round(toDb(ear.level)), lock: lock === null ? '' : strings[lock].note + strings[lock].number, parts: parts() }, 10);
      }
    }
    const now = needle.update(heard, t);
    if (now) { show(now, t); jot(now, t); }
    else if (lastShown && t - lastShown > 2.5) idle();
  });
}

export function resetTune() {
  const { strings } = INSTRUMENTS[saved.instrument];
  lock = null;
  done = new Set();
  pluck = null;
  listener?.setStrings(strings);
  needle.forget();
  $('#tune-strings').style.setProperty('--count', strings.length);
  panes = strings.map((s, i) => {
    const b = tint(make('button', { ariaPressed: 'false' }), s.note);
    b.append(make('b', { textContent: s.note }), make('span', { textContent: s.number }));
    b.ariaLabel = `String ${s.number}, ${s.note}`;
    b.onclick = () => only(lock === i ? null : i);
    return b;
  });
  $('#tune-strings').replaceChildren(...panes);
  idle();
}

function only(i) {
  lock = i;
  listener?.reset();
  needle.reset();
  panes.forEach((p, k) => { p.ariaPressed = String(k === i); });
  idle();
}

function idle() {
  lastShown = 0;
  const { strings } = INSTRUMENTS[saved.instrument];
  // A string that was picked and is now in tune doesn't need picking any more.
  if (lock !== null && steady >= 6) return only(null);
  steady = 0; trail = [];
  blank();
  if (lock !== null) { $('#tune-letter').textContent = strings[lock].note; tint($('#tune-pane'), strings[lock].note); }
  $('#tune-word').textContent = lock !== null ? `Pluck string ${strings[lock].number}` : done.size === strings.length ? 'All strings in tune' : 'Pluck any string';
}
function blank(word = '', more = '') {
  const pane = $('#tune-pane');
  pane.classList.remove('lit', 'live');
  pane.style.removeProperty('--pane');
  $('#tune-letter').textContent = $('#tune-string').textContent = '';
  $('#tune-word').textContent = word;
  $('#tune-cents').textContent = more;
  $('#tune-help').textContent = HELP;
}

function show({ index, cents, slide, began }, t) {
  const { strings } = INSTRUMENTS[saved.instrument], s = strings[index];
  if (trail.index !== index) { trail = []; trail.index = index; steady = 0; }
  trail.push(cents);
  if (trail.length > 12) trail.shift();
  lastShown = t;
  const off = Math.round(cents), good = Math.abs(cents) <= (steady >= 4 ? STILL_GOOD : GOOD);
  steady = good ? steady + 1 : 0;
  // Turning the wrong peg can snap a string, so ask when it isn't clear which one was plucked.
  if (Math.abs(cents) > FAR && lock === null) return blank('Which string is this?', `It sounds like ${noteName(s.midi + cents / 100)}. Tap the string you plucked.`);
  const other = Math.abs(cents) > 320 ? strings.find(q => q !== s && Math.abs(s.midi + cents / 100 - q.midi) < 1) : null;
  if (other) return blank(`That sounds like string ${other.number}`, `Pluck string ${s.number}, or tap ${s.note} to stop listening for only that one.`);
  const pane = tint($('#tune-pane'), s.note);
  pane.classList.add('live');
  pane.classList.toggle('lit', steady >= 4);
  $('#tune-letter').textContent = s.note;
  $('#tune-string').textContent = `String ${s.number}${index === 0 ? ', nearest your face' : s.number === 1 ? ', nearest the floor' : ''}`;
  $('#needle').style.left = 50 + Math.max(-46, Math.min(46, cents * 0.92)) + '%';
  // Say what to do only once the string is certain.
  const sure = trail.length > 4;
  $('#tune-word').textContent = !sure ? '' : good ? 'In tune' : cents < 0 ? 'Too low. Tighten it.' : 'Too high. Loosen it.';
  $('#tune-cents').textContent = !sure || good ? '' : Math.abs(off) < 95
    ? `${Math.abs(off)} cents ${off < 0 ? 'low' : 'high'}`
    : `Sounding ${noteName(s.midi + cents / 100)}, needs ${s.note}`;
  if (steady === 6) { done.add(index); panes[index].classList.add('lit'); }
  $('#tune-help').textContent = t - ear.clipped < 1.5 ? 'That was too loud for the mic. Move this device a little further away.'
    : slide > HARD && t - began > 0.7 ? 'Pluck a little softer. After a hard pluck, a string rings sharp at first.' : HELP;
}

// For the report: one entry per pluck, kept up to date while the string rings.
function jot({ index, cents, now, slide, began, db, score }, t) {
  const { strings } = INSTRUMENTS[saved.instrument], string = strings[index].note + strings[index].number;
  if (pluck?.began !== began || pluck.string !== string) {
    pluck = { on: saved.instrument, when: clock(), string, began, first: Math.round(now), top: Math.round(db), lock: lock !== null, parts: '' };
    pluck.shown = [];
  }
  const shown = pluck.shown;
  shown.push(cents);
  if (shown.length === 5) pluck.parts = parts();
  pluck.top = Math.max(pluck.top, Math.round(db));
  if (t - ear.clipped < 0.5) pluck.clipped = true;
  if (shown.length < 6 || t - lastNoted < 0.3) return;
  lastNoted = t;
  const last = shown.slice(-12), mid = median(last);
  Object.assign(pluck, { cents: Math.round(cents), now: Math.round(now), slide: Math.round(slide), db: Math.round(db), seconds: +(t - began).toFixed(1), wobble: +median(last.map(c => Math.abs(c - mid))).toFixed(1), score: +score.toFixed(2) });
  if (pluck.kept) noted();
  else { pluck.kept = true; note('tuner', pluck, 80); }
}
