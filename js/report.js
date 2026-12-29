// A plain-text record of what this device heard, for tuning the listening.

import { toWav } from './audio.js';
import { toDb } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { $, VERSION, clearLog, ear, make, saved } from './state.js';
import { looks, standing } from './view-tune.js';

export function mountReport() {
  const draw = () => {
    const has = { Tuner: saved.log.tuner, Chords: saved.log.chords, Strum: saved.log.strum, Song: saved.log.runs };
    $('#report-ticks').replaceChildren(...Object.entries(has).map(([k, v]) => make('li', { className: v.length ? 'lit' : '', textContent: `${k}: ${v.length ? 'done' : 'not tried'}` })));
    $('#report-text').textContent = build();
  };
  document.addEventListener('jojo-log', draw);
  $('.report').addEventListener('toggle', draw);
  $('#report-copy').onclick = async () => {
    draw();
    try { await navigator.clipboard.writeText(build()); $('#report-note').textContent = 'Copied. Paste it in the chat.'; }
    catch { getSelection().selectAllChildren($('#report-text')); $('#report-note').textContent = 'Select the text below and copy it.'; }
  };
  $('#report-clear').onclick = () => { clearLog(); $('#report-note').textContent = 'Results cleared. The delay is kept.'; };
  $('#report-record').onclick = record;
  draw();
}

async function record() {
  const say = t => { $('#report-note').textContent = t; };
  if (!ear.on) return say('Turn on the mic first.');
  const b = $('#report-record');
  b.disabled = true;
  for (let s = 8; s > 0; s--) { say(`Recording, ${s}…`); await new Promise(r => setTimeout(r, 1000)); }
  b.disabled = false;
  if (!ear.on) return say('The mic was turned off.');
  const url = URL.createObjectURL(toWav(ear.latest(8 * ear.rate), ear.rate)), a = make('a', { href: url, download: `jojo-${saved.instrument}-sample.wav` });
  a.click();
  $('#report-audio').src = url;
  $('#report-audio').hidden = false;
  say('Saved to your downloads. Play it back here.');
}

function build() {
  const { log } = saved, set = ear.settings || {}, out = [];
  const yes = v => (v === undefined ? 'unknown' : v ? 'ON' : 'off');
  out.push(`JoJo test report ${VERSION}`, navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''), `Screen ${innerWidth}x${innerHeight}`);
  out.push(ear.on || ear.settings ? `Mic ${ear.rate} Hz, echo cancel ${yes(set.echoCancellation)}, noise cut ${yes(set.noiseSuppression)}, auto gain ${yes(set.autoGainControl)}, room ${Math.round(toDb(ear.rawFloor))} dB, ${Math.round(toDb(ear.floor))} in the strings’ range` : 'Mic not used since the page opened');
  const d = saved.delay;
  out.push(d ? `Delay ${Math.round(d.seconds * 1000)} ms, spread ${(d.spread * 1000).toFixed(1)}, from ${d.heard} ${d.from}, clicks taken for strums ${d.fooled ?? '?'}; browser says out ${Math.round((ear.ctx?.outputLatency || 0) * 1000)}` : 'Delay not measured');
  for (const on of Object.keys(INSTRUMENTS)) {
    const t = log.tuner.filter(x => x.on === on), c = log.chords.filter(x => x.on === on);
    const lost = log.unclear.filter(x => x.on === on), sign = v => (v > 0 ? '+' : '') + v;
    if (t.length || lost.length) {
      out.push('', `${on} tuner (${looks.clear} clear looks, ${looks.unclear} unclear)`);
      if (on === saved.instrument) out.push('strings now: ' + standing());
      out.push(...t.slice(-45).map(x => `${x.when} ${x.string}${x.tapped ? ' tapped' : ''} ${sign(x.first)} to ${sign(x.cents)}, ${x.top} to ${x.db} dB, ${x.seconds} s, said ${x.said || 'nothing'}${x.clipped ? ', TOO LOUD' : ''} | ${x.parts}`));
      if (lost.length) out.push('unclear', ...lost.map(x => `${x.when} ${x.db} dB | ${x.parts}`));
    }
    if (c.length) {
      out.push('', `${on} chords`);
      for (const name of INSTRUMENTS[on].set) {
        const mine = c.filter(x => x.want === name), all = log.tally[`${on} ${name}`] || {};
        if (!mine.length) continue;
        out.push(`${name}: ${Object.entries(all).map(([got, n]) => `${n} ${got}`).join(', ')}`);
        // What the sound was made of, for the strums that weren't right and the newest two.
        out.push(...mine.map((x, i) => `  ${x.when} ${x.got}${x.sounded ? '=' + x.sounded : ''} ${x.slips} ${x.score} vs ${x.rival} [${x.heard}] ${x.db}dB${x.got !== 'right' || i >= mine.length - 2 ? ' | ' + x.parts : ''}`));
      }
    }
  }
  if (log.strum.length) out.push('', 'strum', ...log.strum.map(x => `  ${x.on} ${x.bpm}bpm ${x.pattern ? x.pattern + ' ' + x.chord + ' ' : ''}heard ${x.heard}/${x.of || 16} good ${x.good}${x.extra ? ' extra ' + x.extra : ''} mid ${x.mid} spread ${x.spread} delay ${x.delay}${x.measured ? '' : ' guessed'}${x.leans ? `\n    ways ${x.ways} [${x.leans}]` : ''}`));
  if (log.runs.length) out.push('', 'songs', ...log.runs.map(x => `  ${x.on} ${x.piece} ${x.bpm}bpm every ${x.every}: ${x.full}/${x.n} full, ${x.chord} chord, ${x.heard} heard, mid ${x.mid} spread ${x.spread}\n    ${x.map}`));
  return out.join('\n');
}
