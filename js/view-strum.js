import { median } from './dsp.js';
import { Run } from './judge.js';
import { $, delay, ear, make, note, save, saved, state } from './state.js';
import { StrumWatch } from './strums.js';

const COUNT = 4, BEATS = 16;
let run = null, watch, cells = [];

export function mountStrum() {
  $('#strum-go').onclick = () => (run ? stopStrum('Stopped') : start());
  $('#delay-go').onclick = measure;
  cells = [1, 2, 3, 4].map(n => make('div', { className: 'pane' }, make('b', { textContent: n })));
  cells.forEach((c, i) => c.style.setProperty('--pane', `var(--n-${'GCDE'[i]})`) || c.style.setProperty('--on', `var(--on-${'GCDE'[i]})`));
  $('#strum-beats').replaceChildren(...cells);
  showDelay();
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
  if (!ear.on) return say('Turn on the mic first');
  if (run) stopStrum('');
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
    $('#delay-text').textContent = `JoJo heard ${r.heard} of 8 clicks clearly. Turn the media volume up, unplug earphones and try again. With earphones, press Start below and strum along instead; JoJo works the delay out from that.`;
  }
}

function say(word) { $('#strum-word').textContent = word; }

async function start() {
  if (!ear.on) return say('Turn on the mic first');
  await ear.ctx.resume();
  const step = 60 / saved.strumBpm, t0 = ear.now + 0.3, bus = new GainNode(ear.ctx);
  bus.connect(ear.out);
  for (let i = 0; i < COUNT + BEATS; i++) ear.click(t0 + i * step, i % 4 === 0, bus);
  const beats = Array.from({ length: BEATS }, (_, i) => ({ time: t0 + (COUNT + i) * step, chord: 'x' }));
  run = { t0, step, bus, judge: new Run(beats, step), shown: -1, wide: Math.min(0.2, step * 0.45) };
  run.judge.reach = Math.min(0.45 * step, 0.38);
  $('#plot').replaceChildren();
  $('#strum-sum').hidden = true;
  $('#strum-go').textContent = 'Stop';
  watch = new StrumWatch(ear, saved.instrument, strum);
  tick();
}

export function stopStrum(word) {
  if (!run) return;
  run.bus.disconnect();
  watch?.close();
  run = null;
  cells.forEach(c => { c.className = 'pane'; });
  $('#strum-go').textContent = 'Start';
  if (word !== undefined) say(word || 'Strum down on every click');
}

function strum(hit) {
  if (!run || !hit.sure) return;
  const b = run.judge.hit(hit.time - delay());
  if (!b) return;
  const cell = cells[b.i % 4];
  cell.className = `pane now ${{ on: 'lit', early: 'early', late: 'late' }[b.state]}`;
  say({ on: 'On the beat', early: 'Early', late: 'Late' }[b.state]);
  const dot = make('i', { className: b.state });
  dot.style.left = 50 + Math.max(-1, Math.min(1, b.off / 0.2)) * 48 + '%';
  dot.style.top = ((b.i + 0.5) / BEATS) * 100 + '%';
  $('#plot').append(dot);
}

function tick() {
  if (!run) return;
  if (state.view !== 'strum' || !ear.on) return stopStrum('');
  const lag = Math.min(ear.ctx.outputLatency || 0, delay());
  const at = Math.floor((ear.now - lag - run.t0) / run.step);
  if (at !== run.shown && at >= 0) {
    run.shown = at;
    if (at < COUNT + BEATS) cells.forEach((c, i) => { if (i === at % 4) c.className = 'pane now'; else c.classList.remove('now'); });
    if (at < COUNT) say(`Ready… ${at + 1}`);
    else if (at === COUNT) say('Go');
  }
  run.judge.missedBy(ear.now - delay() - 0.25);
  if (ear.now > run.t0 + (COUNT + BEATS) * run.step + 0.3) return finish();
  requestAnimationFrame(tick);
}

function finish() {
  const s = run.judge.summary(), offs = run.judge.beats.filter(b => b.off !== null).map(b => b.off);
  const on = run.judge.beats.filter(b => b.state === 'on').length, ms = v => Math.round(Math.abs(v) * 1000);
  const mid = median(offs), spread = median(offs.map(o => Math.abs(o - mid)));
  stopStrum(offs.length ? `${on} of ${BEATS} on the beat` : 'No strums heard');
  note('strum', { on: saved.instrument, bpm: saved.strumBpm, heard: s.heard, good: on, mid: Math.round(mid * 1000), spread: Math.round(spread * 1000), delay: Math.round(delay() * 1000), measured: !!saved.delay }, 20);
  const box = $('#strum-sum');
  box.replaceChildren();
  if (offs.length < 6) box.append(make('p', { textContent: 'Strum a little harder, or bring the device closer to the sound hole.' }));
  else {
    box.append(make('p', { textContent: `JoJo heard ${s.heard} of ${BEATS} strums. ${ms(mid) < 15 ? 'Your middle is right on the click' : `You’re ${ms(mid)} ms ${mid > 0 ? 'late' : 'early'} on average`}, and steady to within ${ms(spread)} ms.` }));
    if (ms(mid) > 45 && spread < 0.04) {
      const b = make('button', { textContent: 'Take that off as delay' });
      b.onclick = () => {
        saved.delay = { seconds: Math.max(0, delay() + mid), spread, heard: s.heard, from: 'strumming' };
        save(); showDelay(); box.hidden = true; say('Delay changed. Try again.');
      };
      box.append(make('p', { textContent: 'You’re very steady, so this could be the device and not you.' }), b);
    }
  }
  box.hidden = false;
}
