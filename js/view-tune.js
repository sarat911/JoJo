import { PitchFinder, StringTuner, hzToMidi, median, noteName } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { $, ear, make, note, saved, state, tint } from './state.js';

const GOOD = 5;            // cents either side that count as in tune
let finder, tuner, panes = [], done = new Set(), steady = 0, lastRead = 0, lastShown = 0, trail = [];

export function mountTune() {
  ear.listen((samples, frame, deaf) => {
    if (state.view !== 'tune' || deaf) return;
    const t = ear.end / ear.rate;
    if (t - lastRead < 0.04) return;
    lastRead = t;
    if (!finder || finder.fs !== ear.rate) finder = new PitchFinder(ear.rate, ear.rate > 60000 ? 8192 : 4096);
    const reading = finder.find(ear.latest(finder.size));
    const heard = reading.rms > Math.max(ear.floor * 2.2, 2e-4) ? tuner.update(reading, t) : null;
    if (heard) show(heard, t);
    else if (t - lastShown > 2.5 && lastShown) idle();
  });
}

export function resetTune() {
  const { strings } = INSTRUMENTS[saved.instrument];
  tuner = new StringTuner(strings);
  done = new Set();
  $('#tune-strings').style.setProperty('--count', strings.length);
  panes = strings.map((s, i) => {
    const b = tint(make('button', { ariaPressed: 'false' }), s.note);
    b.append(make('b', { textContent: s.note }), make('span', { textContent: s.number }));
    b.ariaLabel = `String ${s.number}, ${s.note}`;
    b.onclick = () => lock(tuner.lock === i ? null : i);
    return b;
  });
  $('#tune-strings').replaceChildren(...panes);
  idle();
}

function lock(i) {
  tuner.lock = i;
  tuner.reset();
  panes.forEach((p, k) => { p.ariaPressed = String(k === i); });
  idle();
}

function idle() {
  lastShown = 0; steady = 0; trail = [];
  const { strings } = INSTRUMENTS[saved.instrument];
  const pane = $('#tune-pane'), i = tuner.lock;
  pane.classList.remove('lit', 'live');
  pane.style.removeProperty('--pane');
  $('#tune-letter').textContent = i === null ? '' : strings[i].note;
  $('#tune-string').textContent = '';
  $('#tune-word').textContent = i !== null ? `Pluck string ${strings[i].number}` : done.size === strings.length ? 'All strings in tune' : 'Pluck any string';
  $('#tune-cents').textContent = '';
}

function show({ index, cents, hz }, t) {
  const { strings } = INSTRUMENTS[saved.instrument], s = strings[index];
  if (trail.index !== index) { trail = []; trail.index = index; steady = 0; }
  trail.push(cents);
  if (trail.length > 12) trail.shift();
  lastShown = t;
  const pane = tint($('#tune-pane'), s.note), off = Math.round(cents), good = Math.abs(cents) <= GOOD;
  steady = good ? steady + 1 : 0;
  pane.classList.add('live');
  pane.classList.toggle('lit', steady >= 4);
  $('#tune-letter').textContent = s.note;
  $('#tune-string').textContent = `String ${s.number}${index === 0 ? ', nearest your face' : s.number === 1 ? ', nearest the floor' : ''}`;
  $('#needle').style.left = 50 + Math.max(-46, Math.min(46, cents * 0.92)) + '%';
  $('#tune-word').textContent = good ? 'In tune' : cents < 0 ? 'Too low. Tighten it.' : 'Too high. Loosen it.';
  $('#tune-cents').textContent = good ? '' : Math.abs(off) < 95
    ? `${Math.abs(off)} cents ${off < 0 ? 'low' : 'high'}`
    : `Sounding ${noteName(hzToMidi(hz))}, needs ${s.note}`;
  if (steady === 6) {
    done.add(index);
    panes[index].classList.add('lit');
    const mid = median(trail);
    note('tuner', { on: saved.instrument, string: s.note + s.number, hz: +hz.toFixed(2), wobble: +median(trail.map(c => Math.abs(c - mid))).toFixed(1) });
  }
}
