// Songs. Each sung line lists its chords as [name, beats, word it lands on], written in C. One word past the end
// means after the last word.
// `words` is how many words published charts have on that line. The words of songs still in copyright are not
// here: people paste their own, and those stay in their browser. Old hymns bring their words along in `text`.

import { count, keysFor, move, standIn } from './keys.js';

const L = (words, ...on) => ({ words, on });

// ---------- What a Beautiful Name ----------

const verse1 = [L(7, ['C', 8, 1]), L(7, ['F', 2, 3], ['C', 2, 5], ['G', 4, 7]), L(5, ['C', 8, 1]), L(6, ['F', 2, 2], ['C', 2, 4], ['G', 4, 6])];
const verse2 = [L(6, ['C', 8, 1]), L(6, ['F', 2, 3], ['C', 2, 5], ['G', 4, 6]), L(8, ['C', 8, 1]), L(5, ['F', 2, 3], ['C', 2, 3], ['G', 4, 5])];
const close = [L(6, ['Am', 2, 6]), L(4, ['G', 2, 2], ['F', 4, 4])];
const chorus = [L(6, ['C', 4, 6]), L(6, ['G', 4, 6]), L(7, ['Am', 2, 4], ['G', 2, 5], ['F', 4, 7]), L(6, ['C', 4, 6]), L(4, ['G', 4, 4]), ...close];
const bridge = [[5, 4, 5, 4, 8, 4, 8], [4, 4, 5, 5, 7, 4, 7], [4, 4, 4, 4, 6, 3, 6], [4, 4, 4, 4, 6, 4, 6]]
  .flatMap(([a, f, b, g, c, m, n]) => [L(a, ['F', 4, f]), L(b, ['G', 4, g]), L(c, ['Am', 4, m], ['G', 4, n])]);

// The order of the album recording (5:43), built from the parts that were pasted. null if some are missing.
function album(parts) {
  const of = k => parts.filter(p => p.kind === k), [v1, v2] = of('verse'), ch = of('chorus'), br = of('bridge').find(b => b.lines.length === 12);
  if (!v1 || !v2 || !ch.length || !br) return null;
  const cut = (p, a, b, more = {}) => ({ ...p, lines: p.lines.slice(a, b), words: p.words && p.words.slice(a, b), row: a, ...more });
  const alone = (kind, rows) => ({ kind, words: null, lines: rows.map(r => L(0, ...r.split(' ').map(c => [c, 4, 1]))) });
  const twice = p => (p.lines.length > 7 ? p : { ...p, lines: [...p.lines, ...p.lines.slice(5)], words: p.words && [...p.words, ...p.words.slice(5)] });
  const third = cut(ch[2] || ch.at(-1), 0, 7), end = cut(third, 5, 7, { kind: 'tag' });
  return [
    alone('intro', ['C C']), v1, cut(ch[0], 0, 7), alone('gap', ['C']), v2, twice(ch[1] || ch[0]),
    alone('inst', ['F G Am G', 'F G Am G', 'F G Am G']), br, third, cut(br, 6, 12, { name: 'Bridge, second half' }), third, end, end,
  ];
}

// ---------- Goodness of God ----------

// A quick passing G on the way to A minor is left out: it lasts one beat.
const sing = L(8, ['F', 2, 3], ['G', 2, 6], ['C', 4, 8]);
const good1 = [L(4, ['C', 4, 4]), L(6, ['F', 2, 3], ['C', 2, 5]), L(9, ['G', 2, 1], ['Am', 2, 3], ['F', 2, 6], ['G', 2, 9]), L(7, ['Am', 2, 6], ['F', 2, 8]), L(5, ['C', 2, 5], ['Am', 2, 6]), sing];
const good2 = [L(4, ['C', 4, 4]), L(7, ['F', 2, 3], ['C', 2, 7]), L(9, ['G', 2, 2], ['Am', 2, 3], ['F', 2, 6], ['G', 2, 9]), L(6, ['Am', 2, 6], ['F', 2, 7]), L(6, ['C', 2, 6], ['Am', 2, 7]), sing];
const goodChorus = [L(8, ['F', 4, 2], ['C', 4, 8]), L(10, ['F', 4, 2], ['C', 2, 8], ['G', 2, 10]), L(7, ['F', 4, 1], ['C', 2, 7], ['Am', 2, 8]), sing];
const after = L(9, ['C', 2, 1], ['F', 2, 4], ['G', 2, 7], ['C', 2, 9]);
const goodBridge = [after, after, L(8, ['C', 2, 3], ['F', 2, 7]), L(4, ['G', 2, 2], ['Am', 2, 4]), after];
// Intro, verse, chorus, verse, chorus, bridge twice, chorus twice, and the last line once more.
function goodAlbum(parts) {
  const of = k => parts.filter(p => p.kind === k), [v1, v2] = of('verse'), ch = of('chorus'), br = of('bridge');
  if (!v1 || !v2 || !ch.length || !br.length) return null;
  const cut = (p, a, b, more = {}) => ({ ...p, lines: p.lines.slice(a, b), words: p.words && p.words.slice(a, b), row: a, ...more });
  const alone = (kind, ...on) => ({ kind, words: null, lines: [L(0, ...on.map(([c, n]) => [c, n, 1]))] }), c = i => cut(ch[i] || ch.at(-1), 0, 4), b = i => cut(br[i] || br[0], 0, 5);
  return [alone('intro', ['C', 4], ['F', 4], ['C', 4], ['F', 4]), v1, c(0), v2, c(1), b(0), b(1), alone('gap', ['C', 4]), c(2), alone('gap', ['C', 4]), c(3), cut(c(3), 3, 4, { kind: 'tag', row: 3 })];
}

// ---------- Cornerstone ----------

// The verses are a hymn from 1834, so their words can be here. The chorus is new.
const stone = (words, on1, on2, on3, on4, last = 4) => [L(words[0], ['C', 8, on1]), L(words[1], ['F', 4, on2[0]], ['G', 4, on2[1]]), L(words[2], ['Am', 4, on3[0]], ['Em', 4, on3[1]]), L(words[3], ['F', 2, on4[0]], ['G', 2, on4[1]], ['C', last, on4[2]])];
const stone1 = stone([7, 5, 7, 6], 2, [2, 5], [2, 7], [2, 3, 6]), stone2 = stone([7, 6, 6, 6], 2, [2, 6], [2, 6], [2, 3, 6]), stone3 = stone([7, 8, 5, 6], 2, [2, 8], [1, 5], [1, 3, 6]);
const stoneChorus = [L(3, ['C', 2, 1], ['F', 2, 2], ['Am', 2, 3], ['G', 2, 3]), L(7, ['C', 2, 1], ['F', 2, 3], ['Am', 2, 4], ['G', 2, 7]), L(9, ['C', 2, 1], ['F', 2, 3], ['Am', 2, 4], ['G', 6, 6], ['C', 4, 9])];
const mote = [
  ['My hope is built on nothing less', 'than Jesus’ blood and righteousness;', 'I dare not trust the sweetest frame,', 'but wholly lean on Jesus’ name.'],
  ['When darkness seems to hide His face,', 'I rest on His unchanging grace;', 'in every high and stormy gale', 'my anchor holds within the veil.'],
  ['When He shall come with trumpet sound,', 'O may I then in Him be found,', 'dressed in His righteousness alone,', 'faultless to stand before the throne.'],
].map(v => v.map(l => l.split(' ')));

// ---------- Amazing Grace ----------

const hymn = (first, name, level, rows) => ({ kind: 'verse', name, level, src: first, words: rows.map(r => r[0].split(' ')), lines: rows.map(([t, ...on]) => L(t.split(' ').length, ...on)) });
const grace = [
  hymn(0, 'Verse 1', 1, [
    ['Amazing grace, how sweet the sound,', ['C', 6, 1], ['F', 3, 4], ['C', 3, 6]],
    ['that saved a wretch like me!', ['C', 6, 2], ['G', 6, 6]],
    ['I once was lost, but now am found,', ['C', 6, 2], ['F', 3, 6], ['C', 3, 8]],
    ['was blind, but now I see.', ['Am', 3, 2], ['G', 3, 4], ['C', 6, 6]],
  ]),
  hymn(1, 'Verse 2', 2, [
    ['’Twas grace that taught my heart to fear,', ['C', 6, 2], ['F', 3, 6], ['C', 3, 8]],
    ['and grace my fears relieved;', ['C', 6, 2], ['G', 6, 5]],
    ['how precious did that grace appear', ['C', 6, 2], ['F', 3, 5], ['C', 3, 6]],
    ['the hour I first believed!', ['Am', 3, 2], ['G', 3, 4], ['C', 6, 5]],
  ]),
];

export const SONGS = [
  {
    id: 'beautiful-name', title: 'What a Beautiful Name', by: 'Words and music: Ben Fielding and Brooke Ligertwood. Recorded by Hillsong Worship.',
    link: 'https://www.youtube.com/watch?v=nQWFzMvCfLE', tempo: 68, beats: 4, album,
    shapes: { verse: [verse1, verse2], chorus: [chorus, [...chorus, ...close]], bridge: [bridge, bridge.slice(0, 6), bridge.slice(6)], tag: [close, [...close, ...close]] },
    plain: [['verse', 0], ['chorus', 0], ['verse', 1], ['chorus', 1], ['bridge', 0], ['chorus', 0]],
  },
  {
    id: 'goodness-of-god', title: 'Goodness of God', by: 'Words and music: Ed Cash, Ben Fielding, Jason Ingram, Brian Johnson and Jenn Johnson. Recorded by Bethel Music.',
    link: 'https://www.youtube.com/results?search_query=Goodness+of+God+Bethel+Music+Jenn+Johnson+live', tempo: 63, beats: 4, album: goodAlbum,
    shapes: { verse: [good1, good2], chorus: [goodChorus, [...goodChorus, sing]], bridge: [goodBridge, [after, after], [after]], tag: [[sing], [sing, sing]] },
    plain: [['verse', 0], ['chorus', 0], ['verse', 1], ['chorus', 0], ['bridge', 0], ['chorus', 0]],
  },
  {
    id: 'cornerstone', title: 'Cornerstone', by: 'Verses: Edward Mote, 1834. Chorus and music: Eric Liljero, Jonas Myrin, Reuben Morgan and William Bradbury. Recorded by Hillsong Worship.',
    link: 'https://www.youtube.com/results?search_query=Cornerstone+Hillsong+Worship+live', tempo: 72, beats: 4,
    shapes: { verse: [stone1, stone2, stone3, [...stone2, stone2[3]]], chorus: [stoneChorus], tag: [stoneChorus.slice(2)] },
    plain: [['verse', 0, mote[0]], ['chorus', 0], ['verse', 1, mote[1]], ['chorus', 0], ['verse', 2, mote[2]], ['chorus', 0]],
  },
  { id: 'amazing-grace', title: 'Amazing Grace', by: 'Words: John Newton, 1779.', tempo: 70, beats: 3, parts: grace },
];
export const NAMES = { verse: 'Verse', chorus: 'Chorus', bridge: 'Bridge', tag: 'Ending' };
const QUIET = { intro: 'Intro', gap: 'Break', inst: 'Instrumental' };

// The keys a song can be played in, best first. Songs here are written in C: the ukulele stays there, and the
// guitar moves to G, which has no F to hold.
export const keysOf = (parts, instrument) => keysFor(count(parts), instrument);
export const HOME = { ukulele: 0, guitar: 7 };

// The parts of a song before any words are pasted.
export const plainParts = song => song.parts || song.plain.map(([kind, v, words = null], src) => ({ kind, lines: song.shapes[kind][v], words, src }));

// Puts the parts one after the other: where each one and each chord starts, in beats, and the bars for the band.
// by: how many frets up from the written key. chord is what you play, real is what the band plays.
export function layOut(song, parts, instrument, by = HOME[instrument]) {
  const { beats } = song, slots = [], sections = [], bars = [], seen = {}, many = {};
  parts.forEach(p => { if (!p.name) many[p.kind] = (many[p.kind] || 0) + 1; });
  const lastChorus = parts.map(p => p.kind).lastIndexOf('chorus');
  let at = 0;
  parts.forEach((p, k) => {
    const nth = seen[p.kind] = (seen[p.kind] || 0) + 1, from = at, first = bars.length;
    let room = 0;
    p.lines.forEach((l, line) => l.on.forEach(([c, long], i) => {
      const real = move(c, by), chord = standIn(instrument, real);
      slots.push({ at, long, chord, real, part: k, line, i });
      at += long;
      for (let left = long; left > 0;) {
        if (!room) { bars.push({ beats, chords: [] }); room = beats; }
        const take = Math.min(room, left);
        bars.at(-1).chords.push([real, take]); room -= take; left -= take;
      }
    }));
    const n = bars.length - first;
    // The band grows through the song.
    const level = i => p.level ?? (p.kind === 'verse' ? (nth === 1 && i < n / 2 ? 0 : 1) : p.kind === 'chorus' ? (nth > 2 || (k === lastChorus && nth > 1) ? 3 : 2)
      : p.kind === 'bridge' ? (i < n / 2 ? 2 : 3) : p.kind === 'intro' ? 0 : p.kind === 'inst' ? (i < 4 ? 1 : 2) : 1);
    for (let i = 0; i < n; i++) Object.assign(bars[first + i], { level: level(i), first: !i, last: i === n - 1 && k < parts.length - 1, style: p.kind === 'bridge' || (p.kind === 'inst' && i > 3) ? 'build' : '' });
    sections.push({ from, to: at, name: p.name || (NAMES[p.kind] || QUIET[p.kind]) + (many[p.kind] > 1 ? ' ' + nth : '') });
  });
  return { slots, sections, bars, beats: at };
}

// Which chords a strum at this beat may belong to: the one that is on, then a neighbour if the change is close by.
export function near(slots, beat, reach = 0.5) {
  const i = slots.findIndex(s => beat >= s.at && beat < s.at + s.long);
  if (i < 0) return beat < (slots[0]?.at ?? 0) && beat > slots[0].at - reach ? [0] : [];
  const out = [i];
  if (i && beat - slots[i].at < reach) out.push(i - 1);
  if (slots[i + 1] && slots[i].at + slots[i].long - beat <= reach) out.push(i + 1);
  return out;
}
