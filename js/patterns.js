// Patterns, in half beats: 1 & 2 & 3 & 4 &. D is down, U is up, a dot is a swing that misses the strings.
// loud: the half beats to lean on.
export const PATTERNS = {
  pop: { name: 'Down, down-up, up-down-up', strokes: 'D.DU.UDU', loud: [2, 6] },
  down: { name: 'Down on every beat', strokes: 'D.D.D.D.', loud: [0] },
};
export const COUNTS = ['1', '&', '2', '&', '3', '&', '4', '&'];

// Follows a pattern that goes round and round, and matches what is heard to its strokes.
export class PatternRun {
  constructor(pattern, step) {
    this.strokes = pattern.strokes; this.loud = pattern.loud; this.step = step;
    this.reach = Math.min(0.45 * step, 0.3);
    this.good = Math.min(0.09, 0.28 * step);
    this.done = new Map();                     // half beat -> { off, state, ... }
    this.next = 0;                             // the first half beat not yet given up on
    this.extra = 0;
    this.levels = [];
  }
  plays(k) { return k >= 0 && this.strokes[k % this.strokes.length] !== '.'; }
  way(k) { return this.strokes[k % this.strokes.length] === 'U' ? 'up' : 'down'; }
  isLoud(k) { return this.loud.includes(k % this.strokes.length); }
  // time: seconds since the first beat. sure: the ear is certain it was a strum; a doubtful one counts only close to a stroke.
  hit(time, sure = true) {
    const mid = Math.round(time / this.step);
    let k = -1, best = this.reach;
    for (let i = mid - 1; i <= mid + 1; i++) if (this.plays(i) && !this.done.has(i) && Math.abs(time - i * this.step) <= best) { k = i; best = Math.abs(time - i * this.step); }
    if (k < 0 || (!sure && best > this.good)) {
      if (!sure || time < -this.reach || this.done.has(mid)) return null;
      this.extra++;
      return { extra: true, k: mid };
    }
    const off = time - k * this.step, it = { k, off, state: Math.abs(off) <= this.good ? 'on' : off < 0 ? 'early' : 'late' };
    this.done.set(k, it);
    return it;
  }
  // second(k): a closer look at a stroke nobody heard; gives its time, or null when nothing was struck.
  missedBy(time, second = () => null) {
    const gone = [];
    while (time > this.next * this.step + this.reach) {
      if (this.plays(this.next) && !this.done.has(this.next)) {
        const found = second(this.next);
        if (found === null || !this.hit(found, false)) { this.done.set(this.next, { k: this.next, off: null, state: 'missed' }); gone.push(this.next); }
      }
      this.next++;
    }
    return gone;
  }
  // Is a strum at this level (dB) as strong as it should be? null until there is enough to compare with.
  weigh(k, db) {
    const others = this.levels.filter(l => l.loud !== this.isLoud(k)).slice(-8).map(l => l.db).sort((a, b) => a - b);
    this.levels.push({ loud: this.isLoud(k), db });
    if (others.length < 3) return null;
    const gap = db - others[others.length >> 1];
    return this.isLoud(k) ? (gap >= 2.6 ? 'ok' : 'soft') : gap <= 1 ? 'ok' : 'loud';
  }
}
