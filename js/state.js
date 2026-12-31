// What is on screen now, and what this device remembers.

import { Ear } from './audio.js';

export const VERSION = document.querySelector('script[src*="app.js"]')?.src.split('v=')[1] || 'dev';
export const $ = s => document.querySelector(s);
export const ear = new Ear();
export const state = { view: 'tune' };

const KEY = 'jojo.v1';
const blank = () => ({ tuner: [], unclear: [], chords: [], tally: {}, strum: [], runs: [] });
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
export const saved = { instrument: 'guitar', delay: null, strumBpm: 70, song: '', songBpm: 68, tempos: {}, songs: {}, mySongs: [], songOut: 'ear', chordBpm: 50, loops: {}, handView: 0,
  patternBpm: 50, pattern: 'pop', strumChord: {}, strumHold: 'pick', strumView: 0, checks: { time: true, way: false, loud: false, chord: false }, log: blank(), ...load() };
saved.log = { ...blank(), ...saved.log };
saved.log.tuner = saved.log.tuner.filter(x => 'said' in x);   // drop entries from earlier tuners
saved.log.unclear = saved.log.unclear.filter(x => 'parts' in x);
saved.log.chords = saved.log.chords.filter(x => 'parts' in x);
saved.log.runs = saved.log.runs.filter(x => 'right' in x);
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode: nothing is kept, all else works */ }
}
// Keeps the newest entries: `keep` in all, or of each sort when `sort` tells them apart.
export function note(kind, entry, keep = 60, sort = () => '') {
  const log = saved.log[kind], same = log.filter(e => sort(e) === sort(entry));
  if (same.length >= keep) log.splice(log.indexOf(same[0]), 1);
  log.push(entry);
  noted();
}
export const clock = () => new Date().toTimeString().slice(0, 8);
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
