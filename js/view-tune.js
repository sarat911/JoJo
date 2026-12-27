import { Needle, StringEar, median, midiToHz, noteName } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { $, ear, make, note, saved, state, tint } from './state.js';

const GOOD = 5, STILL_GOOD = 7;    // cents: once in tune, a small wobble doesn't undo it
let listener, needle = new Needle(), lock = null, panes = [], done = new Set(), logged = {};
let steady = 0, lastRead = 0, lastShown = 0, trail = [];
export const looks = { clear: 0, unclear: 0 };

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
    else if (ear.level > ear.floor * 3) looks.unclear++;
    const now = needle.update(heard, t);
    if (now) show(now, t);
    else if (lastShown && t - lastShown > 2.5) idle();
  });
}

export function resetTune() {
  const { strings } = INSTRUMENTS[saved.instrument];
  lock = null;
  done = new Set();
  logged = {};
  listener?.setStrings(strings);
  needle.reset();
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
  lastShown = 0; steady = 0; trail = [];
  const { strings } = INSTRUMENTS[saved.instrument];
  const pane = $('#tune-pane');
  pane.classList.remove('lit', 'live');
  pane.style.removeProperty('--pane');
  $('#tune-letter').textContent = lock === null ? '' : strings[lock].note;
  $('#tune-string').textContent = '';
  $('#tune-word').textContent = lock !== null ? `Pluck string ${strings[lock].number}` : done.size === strings.length ? 'All strings in tune' : 'Pluck any string';
  if (lock !== null) tint(pane, strings[lock].note);
  $('#tune-cents').textContent = '';
}

function show({ index, cents, db, score }, t) {
  const { strings } = INSTRUMENTS[saved.instrument], s = strings[index];
  if (trail.index !== index) { trail = []; trail.index = index; steady = 0; }
  trail.push(cents);
  if (trail.length > 12) trail.shift();
  lastShown = t;
  const pane = tint($('#tune-pane'), s.note), off = Math.round(cents), good = Math.abs(cents) <= (steady >= 4 ? STILL_GOOD : GOOD);
  steady = good ? steady + 1 : 0;
  pane.classList.add('live');
  pane.classList.toggle('lit', steady >= 4);
  $('#tune-letter').textContent = s.note;
  $('#tune-string').textContent = `String ${s.number}${index === 0 ? ', nearest your face' : s.number === 1 ? ', nearest the floor' : ''}`;
  $('#needle').style.left = 50 + Math.max(-46, Math.min(46, cents * 0.92)) + '%';
  $('#tune-word').textContent = good ? 'In tune' : cents < 0 ? 'Too low. Tighten it.' : 'Too high. Loosen it.';
  $('#tune-cents').textContent = good ? '' : Math.abs(off) < 95
    ? `${Math.abs(off)} cents ${off < 0 ? 'low' : 'high'}`
    : `Sounding ${noteName(s.midi + cents / 100)}, needs ${s.note}`;
  if (steady === 6) { done.add(index); panes[index].classList.add('lit'); }
  // For the report: each string as heard, once it has settled, in tune or not.
  if (trail.length === 12) {
    const mid = median(trail), key = s.note + s.number, was = logged[key];
    if (was === undefined || Math.abs(was - mid) > 4) {
      logged[key] = mid;
      note('tuner', {
        on: saved.instrument, string: key, hz: +midiToHz(s.midi + mid / 100).toFixed(2), cents: Math.round(mid),
        wobble: +median(trail.map(c => Math.abs(c - mid))).toFixed(1), db: Math.round(db), score: +score.toFixed(2), lock: lock !== null,
      });
    }
  }
}
