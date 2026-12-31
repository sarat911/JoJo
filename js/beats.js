// How long each chord lasts, from taps at the chord changes.

export const seqOf = part => part.lines.map(l => l.on.map(o => o[0]).join(' ')).join(' ').replace(/\s+/g, ' ').trim();
const PRIOR = 74;                              // songs people learn on are mostly near this tempo

// gaps: seconds from each chord to the next. known: the tempo, if a sheet or earlier taps told it.
export function countBeats(gaps, per = 4, known = 0) {
  const held = gaps.filter(g => g > 0.25);
  if (!held.length) return null;
  const odd = per === 4 ? k => (k % 4 === 0 ? 0 : k % 2 === 0 ? 0.12 : 0.7) : k => (k % 3 === 0 ? 0 : 0.6);
  let best = null;
  for (let bpm = 46; bpm <= 140; bpm += 0.5) {
    const spb = 60 / bpm;
    let cost = 0;
    for (const g of held) { const k = Math.max(1, Math.round(g / spb)); cost += Math.min(1.5, ((g - k * spb) / 0.13) ** 2) + odd(k); }
    cost = cost / held.length + (known ? Math.min(3, ((bpm - known) / 4) ** 2 * 0.5) : (Math.log2(bpm / PRIOR) / 0.55) ** 2 * 0.35);
    if (!best || cost < best.cost) best = { bpm, cost };
  }
  // Settle the tempo on what the taps say together.
  const spb = 60 / best.bpm;
  let top = 0, low = 0;
  for (const g of held) { const k = Math.max(1, Math.round(g / spb)); if (Math.abs(g - k * spb) < 0.3 * spb) { top += g * k; low += k * k; } }
  const bpm = low ? 60 / (top / low) : best.bpm;
  return { bpm: Math.round(bpm), beats: gaps.map(g => Math.max(1, Math.round(g * bpm / 60))) };
}

// Fill the last bar of a part, so the next one starts on a bar line.
export function whole(beats, per) {
  const out = [...beats], over = out.reduce((a, b) => a + b, 0) % per;
  if (!over || !out.length) return out;
  const last = out.length - 1;
  if (over === 1 && out[last] > 1) out[last] -= 1;           // one beat too many is more likely a late tap
  else out[last] += per - over;
  return out;
}

// runs: [{ first, taps }], where the taps are for the chords from number `first` on, and each one also ends the chord before.
// Gives beats by chord sequence, so verse 2 has what verse 1 was given. A 0 means it wasn't tapped.
export function fromTaps(parts, runs, per, known) {
  const flat = parts.flatMap((p, k) => { let i = 0; return p.lines.flatMap(l => l.on.map(() => ({ k, i: i++ }))); });
  const held = runs.flatMap(({ first, taps }) => taps.slice(1).map((t, j) => ({ at: first + j, gap: t - taps[j] }))).filter(h => flat[h.at]);
  const got = countBeats(held.map(h => h.gap), per, known);
  if (!got) return null;
  const heard = {};
  held.forEach(({ at }, j) => {
    // The last chord of a part may run into music that isn't on the sheet: four bars at most.
    const f = flat[at], next = flat[at + 1], long = Math.min(got.beats[j], next && next.k === f.k ? 32 : 4 * per);
    ((heard[seqOf(parts[f.k])] ??= [])[f.i] ??= []).push(long);
  });
  const set = {};
  for (const seq in heard) set[seq] = Array.from({ length: seq.split(' ').length }, (_, i) => { const l = heard[seq][i]?.sort((a, b) => a - b); return l ? l[l.length >> 1] : 0; });
  return { bpm: got.bpm, set };
}

// The parts with their own beats in place.
export function withBeats(parts, set, per) {
  return parts.map(p => {
    const own = set[seqOf(p)] || [], plain = p.lines.flatMap(l => l.on.map(o => o[1])), beats = whole(plain.map((b, i) => own[i] || b), per);
    let i = 0;
    return { ...p, lines: p.lines.map(l => ({ ...l, on: l.on.map(([c, , w]) => [c, beats[i++], w]) })) };
  });
}
