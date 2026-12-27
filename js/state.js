// What is on screen now, and what this device remembers.

import { Ear } from './audio.js';

export const VERSION = document.querySelector('script[src*="app.js"]')?.src.split('v=')[1] || 'dev';
export const $ = s => document.querySelector(s);
export const ear = new Ear();
export const state = { view: 'tune' };

const KEY = 'jojo.v1';
const blank = () => ({ tuner: [], unclear: [], chords: [], strum: [], runs: [] });
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
export const saved = { instrument: 'guitar', delay: null, strumBpm: 70, playBpm: 70, every: 3, log: blank(), ...load() };
saved.log = { ...blank(), ...saved.log };
for (const k of ['tuner', 'unclear']) saved.log[k] = saved.log[k].filter(x => 'parts' in x);   // drop entries from earlier tuners
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(saved, (k, v) => (k === 'shown' ? undefined : v))); } catch { /* private mode: nothing is kept, all else works */ }
}
export function note(kind, entry, keep = 60) {
  saved.log[kind].push(entry);
  if (saved.log[kind].length > keep) saved.log[kind].shift();
  noted();
}
// Call after changing an entry that is already in the log.
export function noted() {
  save();
  document.dispatchEvent(new Event('jojo-log'));
}
export function clearLog() {
  saved.log = blank();
  noted();
}

// How far behind the click a perfectly timed strum arrives, in seconds.
export const delay = () => saved.delay?.seconds ?? 0.15;

// Colour an element by note name: C, D, Em and so on.
export function tint(el, name) {
  el.style.setProperty('--pane', `var(--n-${name[0]})`);
  el.style.setProperty('--on', `var(--on-${name[0]})`);
  return el;
}
export function make(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
}
