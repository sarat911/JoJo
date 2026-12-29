// Walks someone through tuning, one string at a time, and decides what to say about each peg.
// No screen in here, so the tests can play whole tuning sessions through it.

import { StringEar, likely, median, noteName } from './dsp.js';

const GOOD = 5, STILL_GOOD = 10;  // cents: once in tune, a small wobble doesn't undo it
const NEAR = 20;                  // cents: from here on, only a small turn is needed
const FAR = 150;                  // cents: further out than this, a string we didn't ask for could be any
const SETTLE = 0.9, SHARP = 45;   // seconds, cents: a string can ring this sharp at first, then it sinks
const SINKING = 0.8, WAIT = 3;  // cents in half a second, seconds: a slightly high string may still come right by itself
const SHIFTS = 25;                // cents: turning one peg this much moves the other strings a little
const HARD = 22;                  // cents a string sinks after a hard pluck
const ENJOY = 1.2;                // seconds to see 'In tune' before the next string is asked for

export class Tuner {
  constructor(rate, strings) {
    this.ear = new StringEar(rate, strings);
    this.ear.odds = (i, off) => this.odds(i, off);
    this.length = this.ear.length;
    this.setStrings(strings);
  }
  setStrings(strings) {
    this.strings = strings;
    this.done = new Set();                   // in tune, and nothing has moved them since
    this.last = strings.map(() => null);     // the newest settled reading of each string, in cents
    this.loudest = -99;
    this.busy = 0;                           // when there was last something to show
    this.way = 1;                            // which way they work through the strings
    this.ear.setStrings(strings);
    this.want(0);
  }
  // Go to this string: the one to pluck next, or the one the player says they are plucking.
  want(index, sure = false) {
    this.wanted = index;
    this.sure = sure;                        // they told us, so don't ask again
    this.tries = [];
    this.reset();
  }
  reset() {
    this.ear.reset();
    this.pluck = this.other = this.resting = null;
    this.busy = 0;
  }

  // How likely is it that string i was plucked and is this far out, in semitones? Mostly it's the
  // string we asked for. Most strings are nearly in tune, some have slipped a long way, and one
  // that was read a moment ago is still close to that.
  odds(i, off) {
    if (off > 3.2 || off < -9) return 0;     // no string can be wound much tighter than that
    const was = this.last[i], near = (m, w) => likely(off - m, w) / w;
    const any = 0.6 * near(0, 0.5) + 0.4 * near(0, 1.8), all = was === null ? any : 0.8 * near(was / 100, 0.4) + 0.2 * any;
    return i === this.wanted ? all + (this.sure ? 0.05 : 0) : all * (this.sure ? 0.03 : 0.15);
  }

  // samples: the newest this.length samples; t: the time in seconds.
  // Returns what to show, or null to leave the screen as it is.
  look(samples, t) {
    const out = this.follow(samples, t), lit = this.pluck?.lit;
    if (lit ? t - lit > ENJOY && t - this.pluck.began > 0.6 : !out && this.busy && t - this.busy > 2.5) { this.busy = 0; return this.next(); }
    if (out) this.busy = t;
    return out;
  }

  follow(samples, t) {
    const heard = this.heard = this.ear.hear(samples);
    this.loudest -= 0.02;                    // about half a dB a second
    if (!heard) return null;
    // The string before is still fading. Leave it, unless it is plucked again.
    const old = this.resting;
    if (old && heard.index === old.index) {
      if (heard.db < old.db + 6) { old.db = Math.min(old.db, heard.db); return null; }
      this.resting = null;
    }
    const cents = heard.off * 100;
    let p = this.pluck;
    if (p && t - p.seen > 1.2) p = this.pluck = null;
    if (!p || heard.index !== p.index) {
      // Far quieter than the plucks so far: a voice, a chair, another string stirring.
      if (heard.db < this.loudest - 24) return null;
      // It takes a few looks in a row to believe it is another string.
      let o = this.other;
      if (o?.index === heard.index && t - o.seen < 0.2) { o.seen = t; o.trace.push(cents); }
      else o = this.other = { index: heard.index, began: t, seen: t, trace: [cents] };
      if (o.trace.length < 3) return null;
      const mid = median(o.trace);
      p = this.pluck = { index: o.index, began: o.began, seen: t, trace: o.trace, top: heard.db, first: mid, start: this.last[o.index], stray: [], sank: null, steady: 0, looks: 0, lit: 0 };
      this.other = null;
    } else {
      this.other = null;
      // The same string plucked again. (Two strings beating together swell too, but not as loud.)
      if (heard.since < 4 && heard.db > p.top - 12) {
        if (p.first !== null) this.tries.push(p.cents);
        p.began = p.seen = t; p.top = -99; p.stray = []; p.first = p.sank = null;
        return null;
      }
      // The last of a fading note is mostly noise. Keep the reading from when it was clear.
      if (heard.db < p.top - 24) return null;
      // A peg moves the pitch smoothly, so a jump is a slip of the ear, unless it stays.
      if (Math.abs(cents - median(p.trace.slice(-5))) > 40) {
        p.stray.push(cents);
        if (p.stray.length > 5) p.stray.shift();
        if (p.stray.length < 5 || Math.max(...p.stray) - Math.min(...p.stray) > 40) return null;
        p.trace = p.stray;
      } else p.trace.push(cents);
      p.stray = [];
      if (p.trace.length > 12) p.trace.shift();
      p.first ??= cents;
    }
    p.path = [...(p.path || []).filter(q => q.t > t - 0.7 && q.t >= p.began), { t, cents }];
    p.seen = t;
    p.db = heard.db;
    p.top = Math.max(p.top, heard.db);
    this.loudest = Math.max(this.loudest, heard.db);
    return this.say(p, t);
  }

  say(p, t) {
    const { index } = p, s = this.strings[index], cents = p.cents = median(p.trace.slice(-5)), size = Math.abs(cents), rung = t - p.began;
    p.looks++;
    p.said = '';
    // Nothing to show until the string is certain. A voice glides about; a string holds its note,
    // and even a peg turned quickly moves it no more than this.
    const lately = p.trace.slice(-5);
    if (p.looks < 4 || Math.max(...lately) - Math.min(...lately) > 25) return null;
    if (index !== this.wanted) {
      // Turning the wrong peg can snap a string, so ask when it isn't clear which one was plucked:
      // it is far from every note, or the string we asked for could have slipped down to this one.
      const pitch = s.midi + cents / 100, w = this.strings[this.wanted], was = this.last[this.wanted] ?? -200;
      const slipped = w && pitch - w.midi > -3.2 && pitch < w.midi && was < -100 && Math.abs(index - this.latest) !== 1;
      if (size > FAR || slipped) return { say: 'ask', word: p.said = 'Which string is this?', more: `It sounds like ${slipped ? `string ${s.number}` : noteName(pitch)}. Tap the string you plucked.` };
      // They have gone to another string. Follow them, and go on from there the way they are going.
      if (Math.abs(index - this.latest) === 1) this.way = index - this.latest;
      this.wanted = index;
      this.sure = false;
      this.tries = [];
    }
    this.latest = index;
    const past = p.trace.slice(-7), still = past.length === 7 && Math.max(...past) - Math.min(...past) < 2.5;
    const settled = rung > SETTLE || (rung > 0.45 && still);
    // Has it sunk in the last half second? (Loosening the peg looks the same, and does no harm.)
    const then = p.path.filter(q => q.t < t - 0.45), at = list => median(list.map(q => q.cents)), sinking = !then.length || at(then) - at(p.path.slice(-5)) > SINKING;
    // Once is enough: if the pluck before this one stayed high as well, it is high.
    const wait = cents > -NEAR && cents < SHARP && (!settled || (sinking && cents > GOOD && cents < NEAR && rung < WAIT && !(this.tries.at(-1) > GOOD)));
    if (settled) {
      this.last[index] = cents;
      p.start ??= cents;
      p.sank ??= p.first - cents;
      if (size > 10) this.done.delete(index);
    }
    // Plucked again soon after being called in tune: it still is, until it has rung long enough to say.
    const good = settled ? size <= (p.steady >= 4 ? STILL_GOOD : GOOD) : p.steady >= 4 && cents > -NEAR && cents < SHARP;
    p.steady = good ? p.steady + (settled ? 1 : 0) : 0;
    if (p.steady >= 4) this.finish(p, t);
    else p.lit = 0;
    const low = cents < 0, togo = `${Math.round(size)} cents to go`;
    // Three plucks and no change: they may be turning another string's peg, and could snap it.
    const before = this.tries.at(-3), stuck = before !== undefined && Math.abs(before - cents) < 8;
    const [say, word, more] = p.lit ? ['good', 'In tune', '']
      : wait ? ['wait', 'Let it ring', '']
        : size <= GOOD ? ['good', 'In tune', '']
          : size <= NEAR ? [low ? 'low' : 'high', low ? 'Slightly low' : 'Slightly high', `${low ? 'Tighten' : 'Loosen'} it a little, ${togo}.`]
            : [low ? 'low' : 'high', low ? 'Too low. Tighten it.' : 'Too high. Loosen it.',
              stuck ? `It isn’t changing. Is that the peg for string ${s.number}?` : size < 95 ? togo : `Sounding ${noteName(s.midi + cents / 100)}, needs ${s.note}`];
    p.said = word;
    return { index, cents, lit: p.lit > 0, near: size <= NEAR, hard: p.sank > HARD, say, word, more };
  }

  // This string is in tune. If its peg was turned a good way, the others need another look.
  finish(p, t) {
    p.lit ||= t;
    if (Math.abs(p.start - p.cents) > SHIFTS) { this.done.clear(); p.start = p.cents; }
    this.done.add(p.index);
  }
  // What to ask for next. Also the screen to go back to when nothing has been plucked for a while.
  next() {
    const { strings, done, pluck: p } = this, n = strings.length, from = this.latest ?? -1;
    let index = null;
    if (this.wanted !== null && !done.has(this.wanted)) index = this.wanted;
    else for (let k = 1; k <= n && index === null; k++) { const i = (((from + this.way * k) % n) + n) % n; if (!done.has(i)) index = i; }
    if (p) this.resting = { index: p.index, db: p.db };
    if (index !== this.wanted) { this.sure = false; this.tries = []; }
    this.wanted = index;
    this.pluck = this.other = null;
    if (index === null) return { say: 'done', word: 'All strings in tune', more: 'Pluck any string to check it again.' };
    const near = this.last[index] !== null && Math.abs(this.last[index]) <= 10;
    return { say: 'next', next: index, word: `Pluck string ${strings[index].number}`, more: near ? 'Once more. Tuning the others can shift it.' : '' };
  }
}
