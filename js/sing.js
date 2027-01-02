// When each word is sung. The charts only say which word a chord lands on, so the words in between are an estimate:
// longer words get more time, a line keeps the pace of the lines around it, and words before a chord lead up to it.

export function syllables(word) {
  const w = word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (!/[a-z]/.test(w)) return Math.max(1, (w.match(/\p{L}/gu) || []).length);
  const bare = w.replace(/[^a-z]/g, '').replace(/(?:[^laeiouy]es|[^tdaeiouy]ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  return Math.max(1, (bare.match(/[aeiouy]{1,2}/g) || []).length);
}
const sum = words => words.reduce((n, w) => n + w.syl, 0);
const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];

// lines: [{ words, land, at, part }], where chord i starts at beat at[i] on word land[i] (one past the end: after the last word).
// Gives every word { t, long, to, line, i }: the beat it starts on, how long it takes, and the beat of the chord it
// leads up to, or its own beat.
export function timeWords(lines, end, per = 4) {
  // Cut the song at every chord. Each piece holds the words sung while that chord is on.
  const pieces = [{ a: null, line: -1, words: [] }], all = [];
  const cut = (a, line, sung) => { Object.assign(pieces.at(-1), { b: a, into: line }); pieces.push({ a, line, sung, words: [] }); };
  lines.forEach(({ words, land, at, part }, line) => {
    const n = words.length;
    for (let i = 0; i <= n; i++) {
      land.forEach((w, k) => { if (w === i + 1 && (i === n || land[k - 1] !== w)) cut(at[k], line, i < n); });
      if (i < n) { const w = { line, i, part, syl: syllables(words[i]) }; all.push(w); pieces.at(-1).words.push(w); }
    }
  });
  Object.assign(pieces.at(-1), { b: end, into: -1 });
  if (pieces[0].b !== undefined) pieces[0].a = pieces[0].b - per;             // words before the first chord fall in the count-in

  // The pace, in beats for a syllable, comes from words between two chords of one line.
  const inside = p => p.sung && p.line === p.into, paces = {}, every = [];
  for (const p of pieces) if (inside(p) && p.words.length) { const v = (p.b - p.a) / sum(p.words); (paces[p.words[0].part] ??= []).push(v); every.push(v); }
  const pace = part => Math.max(0.4, Math.min(per === 3 ? 1.4 : 1, middle(paces[part] || every) || 0.6));

  for (const p of pieces) {
    if (!p.words.length) continue;
    const { a, b } = p, groups = [];
    for (const w of p.words) if (groups.at(-1)?.[0].line === w.line) groups.at(-1).push(w); else groups.push([w]);
    const put = (words, t, step, to) => { for (const w of words) { w.t = t; w.long = w.syl * step; w.to = to ?? t; t += w.long; } };
    if (inside(p)) { put(p.words, a, Math.min(2, (b - a) / sum(p.words))); continue; }
    const leads = groups.at(-1)[0].line === p.into, gaps = groups.length - leads + !p.sung, want = groups.map(g => pace(g[0].part) * sum(g));
    // Sing at the usual pace and rest in between. If that doesn't fit, hurry, but keep a breath at each gap.
    const total = want.reduce((x, y) => x + y, 0), squeeze = Math.min(1, (b - a) / (total + gaps * 0.6)), rest = (b - a - squeeze * total) / gaps;
    let t = p.sung ? a : a + rest, last = -Infinity;
    groups.forEach((g, k) => {
      const n = sum(g), step = want[k] * squeeze / n, lead = leads && k === groups.length - 1, near = Math.round(t * 2) / 2;
      // Come in on a beat, or halfway between two, where there is room.
      const s = near >= last + 0.25 && near >= a && near <= t + step * n - 0.25 * n ? near : t;
      put(g, s, lead ? (b - s) / n : step, lead ? b : undefined);
      last = g.at(-1).t;
      t += step * n + rest;
    });
  }
  return all;
}

// What to show, in order: { t, w } lights word w, { t, w, n } counts n ticks down to it, { t } lights nothing.
// before: the last word sung ahead of these, if there is one. Numbers fall on the beat, where the drums are, and
// are left out where the line before is still being sung.
export function cues(words, before = null) {
  const out = [];
  words.forEach((w, k) => {
    const was = words[k - 1] || before, free = was ? was.t + Math.max(0.75, was.long) : -Infinity;
    if (!k || was.line !== w.line || was.i > w.i) {
      const one = Math.floor(w.t - 0.5 + 1e-6), from = [2, 1, 0].map(n => one - n).filter(t => t >= free - 1e-6);
      if (was && k) { const off = Math.min(was.t + was.long + 1, from[0] ?? w.t); if (off < (from[0] ?? w.t)) out.push({ t: off }); }
      from.forEach(t => out.push({ t, w, n: one - t + 1 }));
    }
    out.push({ t: w.t, w });
  });
  if (words.length) out.push({ t: words.at(-1).t + words.at(-1).long + 1 });
  return out;
}
