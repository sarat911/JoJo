// Reads a whole pasted song and finds its verses, choruses and bridge, with or without headings.
const CHORD = /^[([]?[A-G][#b♯♭]?(maj|min|m|sus|add|dim|aug)?\d*(sus\d?|add\d)?(\/[A-G][#b♯♭]?)?[)\]]?$/;
const HEAD = /^[\s[({*#-]*(?:\d+(?:st|nd|rd|th)?\s*(?:half\s*(?:of\s*)?)?)?(verse|pre-?chorus|chorus|refrain|bridge|tag|ending|outro|intro|instrumental|interlude|turnaround)\b[\s\w.:&,()\/-]{0,24}[\])}*:\s]*$/i;
export const KIND = { verse: 'verse', chorus: 'chorus', refrain: 'chorus', bridge: 'bridge', tag: 'tag', ending: 'tag', outro: 'tag' };
export const JUNK = /©|\(c\)\s*\d{4}|copyright|ccli|publishing|all rights|written by|songwriters?|writer\(s\)|lyrics\b.*\b(by|video)|^https?:|^(key|capo|tempo|bpm|time)\b\s*[:=]/i;

// Lines of words, with headings and gaps noted on the line that follows them.
export function read(text) {
  const out = []; let head = null, gap = false, times = 0;
  const bare = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    let line = raw.replace(/\u00a0/g, ' ').replace(/\[([A-G][^\]\s]{0,8})\]/g, (all, c) => (CHORD.test(c) ? '' : all)).replace(/[({\[]?\s*(?:x\s*\d|\d\s*x)\s*[)}\]]?/gi, ' ').trim();
    if (!line) { gap = true; continue; }
    const h = line.match(HEAD);
    // A heading is short, and not a sung line that happens to start with such a word.
    if (h && line.split(/\s+/).length <= 5) { if (head && head.kind) bare.push([out.length, head.kind]); head = { kind: KIND[h[1].toLowerCase()] || null }; gap = true; continue; }
    if (JUNK.test(line)) { gap = true; continue; }
    const words = line.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
    if (!words.length || line.split(/\s+/).every(w => CHORD.test(w) || /^[|\-–/.]+$/.test(w))) continue;
    out.push({ words, gap, head }); head = null; gap = false;
  }
  if (head && head.kind) bare.push([out.length, head.kind]);
  return { lines: out, bare };                 // bare: headings with nothing under them, meaning "again"
}

// Fit words onto the lines of a shape. Breaks prefer to fall where the person's own lines break.
function fit(lines, shape) {
  const words = [], breaks = new Set();
  for (const l of lines) { words.push(...l.words); breaks.add(words.length); }
  const n = words.length, R = shape.length, want = shape.reduce((a, l) => a + l.words, 0);
  if (n < want * 0.55 || n > want * 1.6) return null;
  let best = new Map([[0, { cost: 0, cuts: [] }]]);
  for (let r = 0; r < R; r++) {
    const next = new Map(), w = shape[r].words;
    for (const [at, b] of best) for (let len = Math.max(1, w - 4); len <= w + 5 && at + len <= n; len++) {
      const to = at + len, cost = b.cost + (len - w) ** 2 * 0.7 + (breaks.has(to) ? 0 : 1.6);
      if (!next.has(to) || next.get(to).cost > cost) next.set(to, { cost, cuts: [...b.cuts, to] });
    }
    best = next;
  }
  const done = best.get(n);
  if (!done) return null;
  // Their own line breaks that we had to sing through count a little too.
  const missed = [...breaks].filter(b => b < n && !done.cuts.includes(b)).length;
  return { cost: done.cost + missed * 0.8, rows: done.cuts.map((c, i) => words.slice(i ? done.cuts[i - 1] : 0, c)) };
}
export function shapeAs(shapes, kind, words) {
  const all = shapes[kind].map(shape => ({ shape, f: fit([{ words }], shape) })).filter(x => x.f).sort((a, b) => a.f.cost - b.f.cost)[0];
  return all && { kind, lines: all.shape, words: all.f.rows };
}

// shapes: what the parts of this song look like, from songs.js
export function mapSong(text, shapes) {
  const { lines, bare } = read(text), n = lines.length, gaps = lines.filter(l => l.gap).length > 1;
  const best = Array(n + 1).fill(null);
  best[0] = { cost: 0, from: 0, part: null };
  for (let i = 0; i < n; i++) {
    if (!best[i]) continue;
    const put = (j, cost, part) => { if (!best[j] || best[j].cost > cost) best[j] = { cost, from: i, part }; };
    put(i + 1, best[i].cost + 9 + lines[i].words.length * 0.5, null);          // leave this line out
    // A heading rules until the next one.
    let kind = null, k = i; while (k >= 0 && !lines[k].head) k--;
    if (k >= 0) kind = lines[k].head.kind;
    for (let j = i + 1; j <= Math.min(n, i + 40); j++) {
      if (j - 1 > i && lines[j - 1].head) break;                                // never run past a heading
      const part = lines.slice(i, j), inner = part.slice(1).filter(l => l.gap).length;
      for (const type in shapes) {
        if (kind && type !== kind && !(kind === 'chorus' && type === 'tag') && !(kind === 'tag' && type === 'chorus')) continue;
        for (const shape of shapes[type]) {
          const f = fit(part, shape);
          if (f) put(j, best[i].cost + 3 + f.cost + inner * 0.7 + (gaps && !lines[i].gap && i ? 2.5 : 0) + (type === 'tag' ? 2 : 0), { kind: type, lines: shape, words: f.rows, at: i });
        }
      }
    }
  }
  const sections = []; let left = 0;
  for (let j = n; j > 0;) { const b = best[j]; if (b.part) sections.unshift(b.part); else left++; j = b.from; }
  // "Chorus" with nothing under it: sing the last one again.
  for (const [at, kind] of [...bare].reverse()) {
    const before = sections.filter(s => s.at < at && s.kind === kind).at(-1);
    if (before) { const i = sections.findIndex(s => s.at >= at); sections.splice(i < 0 ? sections.length : i, 0, { ...before, at: at - 0.5 }); }
  }
  return { sections, left, lines: n };
}
