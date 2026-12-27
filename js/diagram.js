// The chord picture: the neck held upright, thickest string on the left, nut at the top.

import { INSTRUMENTS } from './instruments.js';

export function chordSvg(instrument, name, { marks = [], numbers = true } = {}) {
  const { strings, chords } = INSTRUMENTS[instrument];
  const { frets, fingers } = chords[name];
  const n = strings.length, gap = n === 6 ? 32 : 44, left = 30, top = 40, rows = 4, row = 46;
  const width = left * 2 + gap * (n - 1), height = top + rows * row + (numbers ? 34 : 10);
  const x = i => left + i * gap;
  let s = '';
  for (let r = 1; r <= rows; r++) s += `<line x1="${x(0)}" x2="${x(n - 1)}" y1="${top + r * row}" y2="${top + r * row}" class="fret"/>`;
  s += `<rect x="${x(0) - 3}" y="${top - 8}" width="${gap * (n - 1) + 6}" height="8" class="nut"/>`;
  strings.forEach((st, i) => {
    const mark = marks[i] || '';
    const thick = n === 6 ? 5 - i * 0.7 : 3;
    s += `<line x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${top + rows * row}" stroke-width="${thick}" class="string ${mark} ${frets[i] < 0 ? 'skip' : ''}"/>`;
    if (frets[i] < 0) s += `<path d="M${x(i) - 7} ${top - 27}l14 14m0-14l-14 14" class="x"/>`;
    else if (frets[i] === 0) s += `<circle cx="${x(i)}" cy="${top - 20}" r="7" class="open ${mark}"/>`;
    else {
      const y = top + (frets[i] - 0.5) * row;
      s += `<circle cx="${x(i)}" cy="${y}" r="15.5" class="dot ${mark}"/><text x="${x(i)}" y="${y + 6.5}" class="finger">${fingers[i]}</text>`;
    }
    if (numbers) s += `<text x="${x(i)}" y="${height - 8}" class="num ${mark}">${st.number}</text>`;
  });
  const words = frets.map((f, i) => `string ${strings[i].number} ${f < 0 ? 'not played' : f === 0 ? 'open' : 'fret ' + f}`).join(', ');
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${name}: ${words}">${s}</svg>`;
}
