// Reads a pasted chord sheet: which chords there are, which word each one lands on, and where the parts begin.
// It takes chords above the words, chords inside the words like [C]this, and sheets that break a line at every chord.

import { ALL_TRIADS } from './dsp.js';
import { JUNK, KIND } from './lyrics.js';

const FLAT = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E', 'E#': 'F', 'B#': 'C' };
const CHORD = /^([A-G])([#b♯♭]?)((?:maj|min|dim|aug|sus|add|no|omit|dom|m|M|-|\+|°|ø|Δ|b|#|♭|♯|\d|\(|\)|,)*)(?:\/([A-G][#b♯♭]?))?\*?$/;
// 'Bm7/A' gives 'Bm'. Only major or minor matters here: that is the hand shape JoJo teaches.
export function chordIn(token) {
  const m = token.replace(/^[([{]+(?=[A-G])/, '').replace(/[\])}:,;.]+$/, x => (token.includes('(') && !/^[([{]/.test(token) ? x : '')).match(CHORD);
  if (!m) return null;
  const root = m[1] + m[2].replace('♯', '#').replace('♭', 'b'), name = FLAT[root] || root, minor = /^(m(?!aj)|min|-|dim|°|ø)/.test(m[3]);
  return ALL_TRIADS.some(t => t.name === name) ? name + (minor ? 'm' : '') : null;
}

const WORD = '(?:(?:first|second|third|last|final|1st|2nd|3rd|\\d)\\s+)?(verse|pre-?\\s?chorus|post-?\\s?chorus|chorus|refrain|bridge|tag|ending|outro|coda|intro|introduction|instrumental|interlude|turnaround|vamp|solo|hook|break|breakdown)';
const HEAD = new RegExp(`^[\\s[({*#-]*${WORD}\\b\\s*(\\d+[a-z]?\\b|[IV]+\\b)?`, 'i');
const KINDS = { ...KIND, coda: 'tag', intro: 'intro', introduction: 'intro', instrumental: 'inst', interlude: 'inst', turnaround: 'inst', vamp: 'inst', solo: 'inst', break: 'gap' };
const NOISE = /^(difficulty|tuning|capo|author|chords|strumming|chorded by|tabbed by|email|video|key|artist|album|song|title|standard tuning|page \d|\d+ of \d+)\b\s*(:|=|-|$)/i;
const TIMES = /[([]?\s*(?:\bx\s?(\d)\b|\b(\d)\s?x\b|\brepeat\s+(\d)\b)(?:\s*times)?\s*[)\]]?/i;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

function heading(line) {
  const m = line.match(HEAD), boxed = line.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
  if (m) {
    let rest = line.slice(m[0].length).replace(/^\s*[\])}:.*-]*/, ''), times = 1;
    const t = rest.match(TIMES);
    if (t && !t.index) { times = +(t[1] || t[2] || t[3]); rest = rest.slice(t[0].length).replace(/^\s*[\])}:.]*/, ''); }
    const tokens = rest.trim().split(/\s+/).filter(Boolean), chords = tokens.filter(chordIn).length, marked = /[\])}:]/.test(line.slice(m[0].length - 1, line.length - rest.length));
    if (chords && chordRow(rest) && (chords > 1 || marked)) return { name: tidy(m), kind: kindOf(m[1]), times, rest };
    if (tokens.length <= 3 && (marked || /^\s*[[({*#]/.test(line) || tokens.length < 3) && !/[,;!?]$/.test(line)) return { name: tidy(m), kind: kindOf(m[1]), times, rest: '' };
    return null;
  }
  if (boxed && !chordIn(boxed[1]) && !boxed[2] && boxed[1].split(/\s+/).length < 6) return { name: cap(boxed[1].trim()), kind: 'other', times: 1, rest: '' };
  return null;
}
const kindOf = w => KINDS[w.toLowerCase().replace(/\s/g, '')] || 'other';
const tidy = m => cap(m[0].replace(/^[\s[({*#-]+/, '').replace(/\s+/g, ' ').trim().toLowerCase());

// A row of nothing but chords, bars and slashes. Gives each chord its column, and its beats if bars say so.
const FILL = /^(\/|\.|%|-+|–|—|n\.?c\.?|\|+:?|:?\|+|:)$/i;
function chordRow(line) {
  const t = line.match(TIMES), body = t ? line.replace(t[0], x => ' '.repeat(x.length)) : line, found = [];
  let any = 0;
  for (const m of body.matchAll(/[|]|[^\s|]+/g)) {
    // C-G or C–G: two chords in one breath
    const bits = /^[A-G][^-–]*[-–][A-G]/.test(m[0]) ? [...m[0].matchAll(/[^-–]+/g)].map(b => [b[0], m.index + b.index]) : [[m[0], m.index]];
    for (const [text, col] of bits) {
      const c = chordIn(text);
      if (!c && !FILL.test(text)) return null;
      if (c) any++;
      found.push({ c, col, text });
    }
  }
  return any ? { found, times: t ? +(t[1] || t[2] || t[3]) : 1 } : null;
}
function timed({ found, times }, per) {
  const out = [], bars = found.some(f => f.text === '|'), slashes = found.some(f => f.text === '/' || f.text === '.');
  if (bars) {
    let cell = [];
    const close = () => {
      if (!cell.length) return;
      if (!cell.some(f => f.c)) { if (out.length) out.at(-1).beats += per; cell = []; return; }
      const got = [];
      for (const f of cell) if (f.c) got.push({ c: f.c, col: f.col, n: 1 }); else if (got.length && /^[/.]$/.test(f.text)) got.at(-1).n++;
      const sum = got.reduce((a, g) => a + g.n, 0);
      if (sum === per) got.forEach(g => { g.beats = g.n; });
      else { const each = Math.max(1, Math.floor(per / got.length)); got.forEach((g, i) => { g.beats = i ? each : Math.max(1, per - each * (got.length - 1)); }); }
      out.push(...got);
      cell = [];
    };
    for (const f of found) if (f.text.includes('|')) close(); else cell.push(f);
    close();
  } else for (const f of found) {
    if (f.c) out.push({ c: f.c, col: f.col, beats: slashes ? 1 : 0 });
    else if (slashes && out.length && /^[/.]$/.test(f.text)) out.at(-1).beats++;
  }
  const once = out.map(o => ({ c: o.c, col: o.col, beats: o.beats || 0 }));
  return Array.from({ length: Math.min(8, times || 1) }, () => once.map(o => ({ ...o }))).flat();
}

// {title: …} and its kin, from ChordPro sheets
function directive(line, info) {
  const m = line.match(/^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i);
  if (!m) return null;
  const [k, v = ''] = [m[1].toLowerCase(), m[2]];
  if (k === 'title' || k === 't') info.title = v;
  else if (k === 'tempo') info.tempo = +v || info.tempo;
  else if (k === 'time') info.beats = /^(3|6)\//.test(v) ? 3 : 4;
  else if (/^(c|comment|ci|cb)$/.test(k)) return heading(v) ? v : '';
  else if (/^(soc|start_of_chorus)$/.test(k)) return v && heading(v) ? v : 'Chorus:';
  else if (/^(sov|start_of_verse)$/.test(k)) return v && heading(v) ? v : 'Verse:';
  else if (/^(sob|start_of_bridge)$/.test(k)) return v && heading(v) ? v : 'Bridge:';
  return '';
}

export function readChart(text, wanted = {}) {
  const info = { title: '', tempo: 0, beats: 4 };
  let rows = text.slice(0, 40000).replace(/\r\n?/g, '\n').split('\n').map(r => r.replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/\t/g, '    ').trimEnd());
  rows = rows.map(r => directive(r, info) ?? r);
  for (const r of rows) {
    const bpm = r.match(/\b(?:tempo|bpm)\b\D{0,4}(\d{2,3})(?!\d)/i) || r.match(/\b(\d{2,3})(?:\.\d)?\s*bpm\b/i), time = r.match(/\btime\b.{0,14}?\b([346])\/[48]\b/i);
    if (bpm && !info.tempo) info.tempo = +bpm[1];
    if (time) info.beats = time[1] === '4' ? 4 : 3;
  }
  const per = wanted.beats || info.beats;
  info.beats = per;
  // Some pages put an empty row after every row.
  const full = rows.filter(r => r.trim()).length, lone = rows.filter((r, i) => r.trim() && (i + 1 >= rows.length || !rows[i + 1].trim())).length;
  if (full > 8 && lone > full * 0.9) rows = rows.filter((r, i) => r.trim() || !(rows[i - 1] || '').trim());
  // Whatever stands before the first part is about the song, or the page.
  const inline = r => [...r.matchAll(/\[([^\]\s]{1,10})\]/g)].some(m => chordIn(m[1]));
  const heads = rows.findIndex(r => heading(r)), from = heads >= 0 ? heads : rows.findIndex(r => inline(r) || chordRow(r));
  if (!info.title) info.title = (rows.slice(0, Math.max(0, from)).find(r => r.trim() && !NOISE.test(r.trim()) && !JUNK.test(r)) || '').trim().replace(/\s*(ukulele|guitar)?\s*(chords|lyrics|tab)\b.*$/i, '').split(/\s+(?:by|-|–|—)\s+/)[0].slice(0, 60);

  const parts = [];
  let part = null, above = null, gap = false;
  const open = (name, kind, times = 1) => { part = { name, kind, times, lines: [] }; parts.push(part); };
  const put = (words, on) => { if (!part || (heads < 0 && gap && part.lines.length)) open(`Part ${parts.length + 1}`, 'other'); part.lines.push({ words, on }); gap = false; };
  const alone = () => { if (above) { put([], above.map(o => [o.c, o.beats, 1])); above = null; } };
  for (let r = Math.max(0, from); r < rows.length; r++) {
    let line = rows[r];
    if (!line.trim()) { alone(); gap = true; continue; }
    const h = heading(line);
    if (h) { alone(); open(h.name, h.kind, h.times); if (h.rest) { const c = chordRow(h.rest); if (c) above = timed(c, per); } continue; }
    if (/^\s*[A-Ga-g]?#?\s*\|?[-\d|hpbx~/\\]*-{3,}/.test(line) || (JUNK.test(line) && !inline(line)) || NOISE.test(line.trim()) || TIMES.exec(line)?.[0].trim() === line.trim()) continue;
    const c = chordRow(line);
    if (c) { alone(); above = timed(c, per); continue; }
    let on = null;
    if (inline(line)) {
      let out = '', at = 0; on = [];
      for (const m of line.matchAll(/\[([^\]\s]{1,10})\]/g)) { const chord = chordIn(m[1]); out += line.slice(at, m.index); at = m.index + m[0].length; if (chord) on.push({ c: chord, col: out.length, beats: 0 }); }
      line = out + line.slice(at);
      alone();
    }
    const words = [...line.matchAll(/\S+/g)].filter(m => /[\p{L}\p{N}]/u.test(m[0])).map(m => ({ w: m[0], a: m.index, b: m.index + m[0].length }));
    if (!words.length) { if (on?.length) put([], on.map(o => [o.c, 0, 1])); continue; }
    on ||= above || []; above = null;
    // The word a chord stands over; if it stands over a space, the next word; past the end, after the last word.
    put(words.map(w => w.w), on.map(({ c, col, beats }) => { const i = words.findIndex(w => col < w.b); return [c, beats, (i < 0 ? words.length : i) + 1]; }));
  }
  alone();
  join(parts);
  return finish(info, parts, per);
}

// A sheet that starts a new row at every chord gets its lines back.
function join(parts) {
  const sung = parts.flatMap(p => p.lines).filter(l => l.words.length), first = sung.filter(l => l.on.length < 2 && (l.on[0]?.[2] ?? 1) === 1);
  if (sung.length < 6 || first.length < sung.length * 0.85 || sung.reduce((n, l) => n + l.words.length, 0) / sung.length > 4.2) return;
  for (const p of parts) {
    const out = [];
    for (const l of p.lines) {
      const to = out.at(-1), n = to?.words.length || 0;
      if (!to || !n || !l.words.length || n >= 9 || (n >= 3 && /^[^\p{L}]*\p{Lu}/u.test(l.words[0]) && !/^(I|God|Lord|Jesus|You|Your|He|His|Him|Christ|King|Name|Father|Spirit)\b/.test(l.words[0]))) { out.push(l); continue; }
      to.on.push(...l.on.map(([c, b, w]) => [c, b, w + n]));
      to.words.push(...l.words);
    }
    p.lines = out;
  }
}

function finish(info, parts, per) {
  const out = [], borrowed = [];
  let chords = 0;
  for (const p of parts) {
    const same = q => q.name === p.name || (p.kind !== 'other' && q.kind === p.kind);
    if (!p.lines.length) {                                   // a heading with nothing under it: again
      const b = out.filter(q => q.name === p.name).at(-1) || out.filter(same).at(-1);
      if (b) for (let k = 0; k < p.times; k++) out.push({ ...b, name: p.name });
      continue;
    }
    const has = p.lines.some(l => l.on.length);
    let lines = [];
    if (!has) {
      // Many sheets give the chords once. Take them from the part of the same kind before it.
      const from = out.filter(same).at(-1), sung = from?.lines || [], last = out.at(-1)?.lines.at(-1)?.on.at(-1)?.[0];
      if (!sung.length && !last) continue;
      if (sung.length) borrowed.push([p.name, from.name]);
      lines = p.lines.map((l, i) => {
        const d = sung[i % sung.length], n = l.words.length, m = d?.words;
        return { words: l.words, on: d ? d.on.map(([c, b, w]) => [c, b, w > m ? n + 1 : m === n || m < 2 ? Math.min(w, n + 1) : Math.round(1 + (w - 1) * (n - 1) / (m - 1))]) : [[last, 0, 1]] };
      });
      sung.slice(p.lines.length % sung.length || sung.length).forEach(d => { if (p.lines.length < sung.length && d.on.length) lines.push({ words: [], on: d.on.map(([c, b]) => [c, b, 1]) }); });
    } else {
      for (const l of p.lines) {
        const before = lines.at(-1);
        if (!l.on.length && before && !before.words.length && before.on.length) { // chords on a row of their own, then their words
          before.words = l.words; before.on = before.on.map(([c, b], i, all) => [c, b, 1 + Math.round(i * l.words.length / all.length)]);
        } else if (l.on.length && lines.length === 1 && !before.on.length) {      // words before the first chord of a part
          const n = before.words.length;
          lines = [{ words: [...before.words, ...l.words], on: l.on.map(([c, b, w]) => [c, b, w + n]) }];
        } else lines.push({ words: [...l.words], on: l.on });
      }
    }
    const made = { name: p.name, kind: p.kind, words: lines.map(l => l.words), lines: lines.map(l => ({ words: l.words.length, on: l.on.map(([c, b, w]) => [c, b || per, w]) })) };
    chords += made.lines.reduce((n, l) => n + l.on.length, 0);
    for (let k = 0; k < p.times; k++) out.push(made);
  }
  return { ...info, parts: out.slice(0, 80).map((p, src) => ({ ...p, src })), borrowed, chords };
}
