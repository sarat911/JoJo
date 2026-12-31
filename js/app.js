// Puts the four screens together: mic, instrument, tabs.

import { $, ear, save, saved, state } from './state.js';
import { mountTune, resetTune } from './view-tune.js';
import { closeChord, mountChord, openChord, resetChord } from './view-chord.js';
import { mountStrum, openStrum, resetStrum, stopStrum } from './view-strum.js';
import { mountSongs, openSongs, resetSongs, stopSong } from './view-songs.js';
import { mountReport } from './report.js';

// ---------- Mic ----------

async function micOn() {
  const go = $('#gate-go'), text = $('#gate-text');
  go.disabled = true;
  try {
    await ear.start();
    document.body.dataset.mic = 'on';
    ear.stream.getAudioTracks()[0].addEventListener('ended', micOff);
    openView();
  } catch (e) {
    text.textContent = e.message === 'insecure'
      ? 'Browsers only allow the mic on a secure page. Open JoJo through its https address, or through localhost on your own computer.'
      : e.name === 'NotFoundError' ? 'No microphone was found on this device.'
        : e.name === 'NotAllowedError' ? 'The mic is blocked for this page. Tap the icon to the left of the address, open Permissions, allow the microphone, then try again.'
          : `The mic didn’t start (${e.name}). Close other apps that use it and try again.`;
  }
  go.disabled = false;
  showMic();
}
function micOff() {
  stopStrum(); stopSong(); closeChord();
  ear.stop();
  document.body.dataset.mic = 'off';
  showMic();
}
function showMic() {
  $('#mic').ariaPressed = String(ear.on);
  $('#mic-word').textContent = ear.on ? 'Mic on' : 'Mic off';
}
$('#gate-go').onclick = micOn;
$('#mic').onclick = () => (ear.on ? micOff() : micOn());
// Stop listening when JoJo is out of sight, and pick up again on return.
let paused = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ear.on) { paused = true; micOff(); }
  else if (!document.hidden && paused) { paused = false; micOn(); }
});
(function meter() {
  const db = 20 * Math.log10(Math.max(ear.level, 1e-5));
  $('.mic-bar i').style.transform = `scaleX(${ear.on ? Math.max(0, Math.min(1, (db + 66) / 56)) : 0})`;
  requestAnimationFrame(meter);
})();

// ---------- Tabs ----------

const VIEWS = ['tune', 'chord', 'strum', 'songs'];
function go(view) {
  if (view === 'play') view = 'songs';         // an older address
  if (!VIEWS.includes(view)) view = 'tune';
  stopStrum(); stopSong(); closeChord();
  state.view = view;
  document.body.dataset.view = view;
  for (const v of VIEWS) $('#view-' + v).hidden = v !== view;
  document.querySelectorAll('[data-go]').forEach(b => { if (b.dataset.go === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
  openView();
}
function openView() {
  if (state.view === 'chord') openChord();
  if (state.view === 'strum') openStrum();
  if (state.view === 'songs') openSongs();
}
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(b.dataset.go); });
addEventListener('hashchange', () => go(location.hash.slice(1)));

// ---------- Instrument ----------

function instrument(name) {
  saved.instrument = name;
  save();
  document.querySelectorAll('[data-instrument]').forEach(b => { b.ariaChecked = String(b.dataset.instrument === name); });
  stopStrum();
  resetTune(); resetChord(); resetStrum(); resetSongs();
  openView();
}
document.querySelectorAll('[data-instrument]').forEach(b => { b.onclick = () => instrument(b.dataset.instrument); });

// ---------- Tempo ----------

document.querySelectorAll('.stepper').forEach(box => {
  const key = box.dataset.for + 'Bpm', [less, more] = box.querySelectorAll('button'), out = box.querySelector('output');
  const show = () => { out.textContent = saved[key]; };
  const change = d => { if (document.body.classList.contains('playing')) return; saved[key] = Math.max(40, Math.min(140, saved[key] + d)); save(); show(); };
  less.onclick = () => change(-5);
  more.onclick = () => change(5);
  show();
});

mountTune(); mountChord(); mountStrum(); mountSongs(); mountReport();
instrument(saved.instrument);
go(location.hash.slice(1));
