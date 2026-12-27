import { Needle, StringEar, median, midiToHz, noteName, toDb } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { $, ear, make, note, noted, saved, state, tint } from './state.js';

const GOOD = 5, STILL_GOOD = 7;    // cents: once in tune, a small wobble doesn't undo it
const HARD = 22;                   // cents a string sinks after a hard pluck
const HELP = 'Pluck one string at a time and let it ring. Tap a string above to listen for only that one.';
let listener, needle = new Needle(), lock = null, panes = [], done = new Set(), pluck = null;
let steady = 0, lastRead = 0, lastShown = 0, lastNoted = 0, lastUnclear = 0, trail = [];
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
    else if (ear.level > ear.floor * 3) {
      looks.unclear++;
      // For the report: what was in a loud sound that no string could be made of.
      if (listener.seen.length && Math.abs(t - lastUnclear) > 0.7) {
        lastUnclear = t;
        note('unclear', { on: saved.instrument, db: Math.round(toDb(ear.level)), lock: lock === null ? '' : strings[lock].note + strings[lock].number, peaks: listener.seen.slice(0, 6).map(q => `${Math.round(q.hz)}:${Math.round(toDb(q.amp))}`).join(' ') }, 10);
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
  $('#tune-help').textContent = HELP;
}

function show({ index, cents, slide, began }, t) {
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
  $('#tune-help').textContent = slide > HARD && t - began > 0.7 ? 'A hard pluck starts sharp, then sinks. Pluck softer and it settles sooner.' : HELP;
}

// For the report: one entry per pluck, kept up to date while the string rings.
function jot({ index, cents, now, slide, began, db, score }, t) {
  const { strings } = INSTRUMENTS[saved.instrument], s = strings[index], string = s.note + s.number;
  if (pluck?.began !== began || pluck.string !== string) pluck = { on: saved.instrument, string, began, first: Math.round(now), top: Math.round(db), lock: lock !== null };
  pluck.top = Math.max(pluck.top, Math.round(db));
  if (trail.length < 12 || t - lastNoted < 0.3) return;
  lastNoted = t;
  Object.assign(pluck, {
    cents: Math.round(cents), hz: +midiToHz(s.midi + cents / 100).toFixed(2), slide: Math.round(slide), db: Math.round(db), seconds: +(t - began).toFixed(1),
    wobble: +median(trail.map(c => Math.abs(c - median(trail)))).toFixed(1), score: +score.toFixed(2),
  });
  if (pluck.kept) noted();
  else { pluck.kept = true; note('tuner', pluck); }
}
