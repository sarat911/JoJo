// The tuner screen. What to say is decided in tuner.js; this shows it and keeps notes for the report.

import { toDb } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { $, ear, make, note, noted, saved, state, tint } from './state.js';
import { Tuner } from './tuner.js';

const HELP = 'JoJo asks for one string at a time. To go to another one, tap its letter.';
let tuner, panes = [], entry = null, current = null, lastRead = 0, lastNoted = 0, lastUnclear = 0;
export const looks = { clear: 0, unclear: 0 };

const strings = () => INSTRUMENTS[saved.instrument].strings;
const clock = () => new Date().toTimeString().slice(0, 8);
const nameOf = s => s.note + s.number;
// For the report: the strongest parts of the sound, as Hz:dB. In brackets, what was ringing already.
const parts = () => tuner.ear.seen.slice(0, 7).map(q => (q.amp ? `${Math.round(q.hz)}:${Math.round(toDb(q.amp))}` : `(${Math.round(q.hz)}:${Math.round(toDb(q.rang))})`)).join(' ');
// For the report: where every string stood when it was last heard to the end.
export const standing = () => (tuner ? strings() : []).map((s, i) => `${nameOf(s)} ${tuner.last[i] === null ? '?' : (tuner.last[i] > 0 ? '+' : '') + Math.round(tuner.last[i])}${tuner.done.has(i) ? ' ok' : ''}`).join(', ');

export function mountTune() {
  ear.listen((samples, frame, deaf) => {
    if (state.view !== 'tune' || deaf) return;
    const t = ear.end / ear.rate;
    if (t - lastRead < 0.042 && t >= lastRead) return;
    if (tuner.ear.fs !== ear.rate) { tuner = new Tuner(ear.rate, strings()); show(tuner.next(), t); }
    if (t < lastRead || t - lastRead > 0.5) tuner.reset();
    lastRead = t;
    if (ear.end - ear.first < tuner.length) return;
    const now = tuner.look(ear.latest(tuner.length), t);
    if (tuner.heard) looks.clear++;
    else if (ear.level > ear.floor * 3) {
      looks.unclear++;
      // For the report: what was in a loud sound that no string could be made of.
      if (tuner.ear.seen.length && Math.abs(t - lastUnclear) > 0.7) {
        lastUnclear = t;
        note('unclear', { on: saved.instrument, when: clock(), db: Math.round(toDb(ear.level)), parts: parts() }, 10);
      }
    }
    if (now) show(now, t);
    if (tuner.pluck) jot(tuner.pluck, now, t);
  });
}

export function resetTune() {
  tuner = new Tuner(ear.rate || 48000, strings());
  $('#tune-strings').style.setProperty('--count', strings().length);
  panes = strings().map((s, i) => {
    const b = tint(make('button', { ariaPressed: 'false' }), s.note);
    b.append(make('b', { textContent: s.note }), make('span', { textContent: s.number }));
    b.ariaLabel = `String ${s.number}, ${s.note}`;
    b.onclick = () => { tuner.want(i, true); show({ next: i, word: `Pluck string ${s.number}`, more: '' }); };
    return b;
  });
  $('#tune-strings').replaceChildren(...panes);
  show(tuner.next());
}

function where(i, n) {
  const top = i < n / 2, k = top ? i : n - 1 - i;
  return `${['', 'second ', 'third '][k]}${k ? 'from' : 'nearest'} ${top ? 'your face' : 'the floor'}`;
}

function show(s, t = 0) {
  const all = strings(), i = s.index ?? s.next, string = all[i], pane = $('#tune-pane'), live = s.index !== undefined;
  pane.classList.toggle('live', live);
  pane.classList.toggle('lit', Boolean(s.lit));
  if (string) tint(pane, string.note); else pane.style.removeProperty('--pane');
  $('#tune-letter').textContent = string ? string.note : '';
  $('#tune-string').textContent = string ? `String ${string.number}, ${where(i, all.length)}` : '';
  if (live) $('#needle').style.left = 50 + Math.max(-46, Math.min(46, s.cents * 0.92)) + '%';
  $('#tune-word').textContent = s.word;
  $('#tune-cents').textContent = s.more;
  $('#tune-help').textContent = t - ear.clipped < 1.5 ? 'That was too loud for the mic. Move this device a little further away.'
    : s.hard ? 'Pluck a little softer. After a hard pluck, a string rings sharp at first.' : HELP;
  panes.forEach((b, k) => { b.classList.toggle('lit', tuner.done.has(k)); b.ariaPressed = String(k === tuner.wanted); });
}

// For the report: one entry per pluck, kept up to date while the string rings.
function jot(p, now, t) {
  if (p.looks < 5) return;
  if (current !== p || entry.began !== p.began) {
    if (t - p.began < 0.15) return;
    current = p;
    entry = { on: saved.instrument, when: clock(), string: nameOf(strings()[p.index]), began: p.began, tapped: tuner.sure, parts: parts(), said: '' };
  }
  if (t - ear.clipped < 0.5) entry.clipped = true;
  if (now && !entry.said.endsWith(now.say)) entry.said += (entry.said && ', ') + now.say;
  if (t - lastNoted < 0.3) return;
  lastNoted = t;
  Object.assign(entry, { first: Math.round(p.first ?? p.cents), cents: Math.round(p.cents), top: Math.round(p.top), db: Math.round(p.db), seconds: +(p.seen - p.began).toFixed(1) });
  if (saved.log.tuner.at(-1) === entry) noted();
  else note('tuner', entry, 80);
}
