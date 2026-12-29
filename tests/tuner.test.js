// Whole tuning sessions with made-up strings: someone who does exactly what JoJo says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { midiToHz } from '../js/dsp.js';
import { INSTRUMENTS } from '../js/instruments.js';
import { Tuner } from '../js/tuner.js';

const FS = 48000, STEP = 2048, DT = STEP / FS;
let seed = +process.env.SEED || 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// One pluck of a string that is in tune. Phones hear little below 130 Hz.
function ring(midi, seconds = 3) {
  const x = new Float32Array(seconds * FS), f = midiToHz(midi), place = 0.12 + rand() * 0.25;
  for (let h = 1; h <= 10; h++) {
    const amp = 0.25 * Math.abs(Math.sin(Math.PI * h * place)) / h ** 0.8 * (h * f < 130 ? 0.2 : 1), fall = 1.1 / h ** 0.5, turn = rand() * 6.28;
    for (let i = 0; i < x.length; i++) x[i] += amp * Math.exp(-i / FS / fall) * Math.min(1, i / 60) * Math.sin(2 * Math.PI * f * h * i / FS + turn);
  }
  return x;
}

// A room with strings in it. off: how far each one is out, in cents.
class Room {
  constructor(strings, off, sharp = 12) {
    Object.assign(this, { off, sharp, plucks: [], heard: new Float32Array(16384), sounds: strings.map(s => ring(s.midi)), tuner: new Tuner(FS, strings), t: 0 });
    this.screen = this.tuner.next();
  }
  pluck(i) { this.plucks = this.plucks.filter(p => p.i !== i); this.plucks.push({ i, at: 0, gain: 0.5 + rand() * 0.6 }); }
  step() {
    const { heard } = this, from = heard.length - STEP;
    heard.copyWithin(0, STEP);
    for (let k = from; k < heard.length; k++) heard[k] = (rand() - 0.5) * 0.002;
    for (const p of this.plucks) {
      // A string rings sharp at first.
      const x = this.sounds[p.i], rate = 2 ** ((this.off[p.i] + this.sharp * p.gain * Math.exp(-p.at / FS / 0.5)) / 1200);
      for (let k = from; k < heard.length && p.at + 1 < x.length; k++, p.at += rate) { const j = Math.floor(p.at); heard[k] += p.gain * (x[j] * (1 - p.at + j) + x[j + 1] * (p.at - j)); }
    }
    this.t += DT;
    const now = this.tuner.look(heard.subarray(heard.length - this.tuner.length), this.t);
    if (now) this.screen = now;
    return this.screen;
  }
  run(seconds, each) { for (let k = 0; k < seconds / DT; k++) { this.step(); each?.(this.screen); } return this.screen; }
}

for (const name of Object.keys(INSTRUMENTS)) {
  const { strings } = INSTRUMENTS[name];

  test(`${name}: someone who does what JoJo says ends up in tune, and winds nothing too tight`, () => {
    for (const start of [[-60, 25, -110, -35, -80, -15], [40, -130, -20, -90, -5, -70]]) {
      const off = start.slice(0, strings.length), room = new Room(strings, off), seen = [], high = off.slice();
      let last = -9, string = 0, plucked = false;
      while (room.screen.say !== 'done') {
        assert.ok(room.t < 150, `still not done: ${off.map(Math.round)}`);
        const now = room.screen, s = room.t - last > 0.85 ? seen.at(-9) || {} : {};    // it takes them a moment to look and react
        if (now.next !== undefined && now.next !== string) { string = now.next; last = room.t - 1.4; plucked = false; }
        if (room.t - last > (now.lit ? 3 : 2)) { room.pluck(string); last = room.t; plucked = true; seen.length = 0; }
        else if (plucked && s.index !== undefined && !s.lit) {
          assert.equal(s.index, string, `took string ${strings[string].number} for ${strings[s.index].number}`);
          const turn = { low: 1, high: -1 }[s.say] || 0;
          off[string] += turn * DT * (s.near ? 9 : 30);
          off.forEach((_, i) => { if (i !== string) off[i] -= turn * DT * 0.6; });
          high[string] = Math.max(high[string], off[string]);
        }
        seen.push(room.step());
      }
      off.forEach((c, i) => assert.ok(Math.abs(c) < 13, `string ${strings[i].number} ends ${c.toFixed(1)} cents out`));
      high.forEach((c, i) => assert.ok(c - Math.max(0, start[i]) < 15, `string ${strings[i].number} was wound ${c.toFixed(0)} cents too tight`));
    }
  });

  test(`${name}: JoJo follows when another string is plucked`, () => {
    const room = new Room(strings, strings.map(() => 0)), other = strings.length - 1;
    room.pluck(other);
    let named = null;
    room.run(1.3, s => { if (s.index !== undefined) named = s; });
    assert.equal(named?.index, other);
    assert.equal(named.word, 'In tune');
  });
}

test('a low string missing its odd overtones is taken for itself, not for a higher one', () => {
  // As a tuner app on another phone plays them through its small speaker.
  const { strings } = INSTRUMENTS.guitar;
  for (const i of [0, 1]) {
    const tuner = new Tuner(FS, strings), x = new Float32Array(2 * FS).map(() => (rand() - 0.5) * 0.002);
    for (const [h, a] of [[2, 0.15], [4, 0.08], [6, 0.05]]) for (let k = 0; k + 14400 < x.length; k++) x[k + 14400] += a * Math.exp(-k / FS) * Math.min(1, k / 60) * Math.sin(2 * Math.PI * midiToHz(strings[i].midi) * h * k / FS);
    tuner.want(i);
    let got = null;
    for (let end = tuner.length; end < 1.6 * FS; end += STEP) got = tuner.look(x.subarray(end - tuner.length, end), end / FS) || got;
    assert.equal(got?.index, i);
    assert.equal(got.word, 'In tune');
  }
});

test('a string that sounds like its neighbour is asked about, not wound', () => {
  const { strings } = INSTRUMENTS.ukulele, room = new Room(strings, [0, 0, 0, -185]), words = new Set();
  room.tuner.want(3);
  room.pluck(3);
  room.run(1.5, s => words.add(s.word));
  assert.ok(words.has('Which string is this?'), [...words].join());
  assert.ok(![...words].some(w => /Tighten|Loosen/.test(w)), [...words].join());
  room.tuner.want(3, true);
  room.pluck(3);
  assert.equal(room.run(1).word, 'Too low. Tighten it.');
});

test('turning the wrong peg is noticed', () => {
  const { strings } = INSTRUMENTS.guitar, room = new Room(strings, [-60, 0, 0, 0, 0, 0]);
  let more = '';
  for (let k = 0; k < 5; k++) { room.pluck(0); more = room.run(2, s => { more = s.more || more; }).more || more; }
  assert.match(more, /Is that the peg for string 6/);
});

test('a string that rings sharp and sinks into tune is left alone', () => {
  // As the D string on a real guitar did: 17 cents sharp, and down to 2 after three seconds.
  const { strings } = INSTRUMENTS.guitar, tuner = new Tuner(FS, strings), x = new Float32Array(4 * FS).map(() => (rand() - 0.5) * 0.001), said = [];
  for (let h = 1; h <= 6; h++) for (let k = 0, turn = 0; k + 14400 < x.length; k++) {
    turn += midiToHz(strings[2].midi + (1 + 16 * Math.exp(-k / FS / 1.1)) / 100) * h / FS;
    x[k + 14400] += 0.1 / h * Math.exp(-k / FS / 1.5) * Math.min(1, k / 60) * Math.sin(2 * Math.PI * turn);
  }
  tuner.want(2);
  for (let end = tuner.length; end <= x.length && said.at(-1) !== 'next'; end += STEP) said.push(tuner.look(x.subarray(end - tuner.length, end), end / FS)?.say);
  assert.ok(!said.includes('high'), said.join());
  assert.ok(tuner.done.has(2), said.join());
});

test('a voice gets no orders', () => {
  const { strings } = INSTRUMENTS.guitar, tuner = new Tuner(FS, strings), heard = new Float32Array(16384);
  let orders = 0, turn = 0, n = 0;
  for (let t = 0; t < 25; t += DT) {
    heard.copyWithin(0, STEP);
    for (let k = heard.length - STEP; k < heard.length; k++, n++) {
      const time = n / FS, f = 130 * (1 + 0.25 * Math.sin(time * 5.1) + 0.12 * Math.sin(time * 13.7)), loud = Math.max(0, Math.sin(time * 9)) * 0.05;
      turn += f / FS;
      let v = 0;
      for (let h = 1; h < 10; h++) v += Math.sin(2 * Math.PI * h * turn) / h;
      heard[k] = v * loud + (rand() - 0.5) * 0.002;
    }
    if (['low', 'high'].includes(tuner.look(heard.subarray(heard.length - tuner.length), t)?.say)) orders++;
  }
  assert.ok(orders < 6, `${orders} orders`);
});
