// Strings are listed from the one nearest your face to the one nearest the floor.
// frets: -1 means don't play that string, 0 means open. fingers: 1 index to 4 little.
// range: lowest and highest note in first position, which the chord listener looks between.

export const INSTRUMENTS = {
  guitar: {
    label: 'Guitar',
    range: [40, 69],
    strings: [
      { midi: 40, note: 'E', number: 6 },
      { midi: 45, note: 'A', number: 5 },
      { midi: 50, note: 'D', number: 4 },
      { midi: 55, note: 'G', number: 3 },
      { midi: 59, note: 'B', number: 2 },
      { midi: 64, note: 'E', number: 1 },
    ],
    chords: {
      G: { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3] },
      C: { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0] },
      D: { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2] },
      Em: { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0] },
    },
    set: ['G', 'C', 'D', 'Em'],
  },
  ukulele: {
    label: 'Ukulele',
    range: [60, 74],
    strings: [
      { midi: 67, note: 'G', number: 4 },
      { midi: 60, note: 'C', number: 3 },
      { midi: 64, note: 'E', number: 2 },
      { midi: 69, note: 'A', number: 1 },
    ],
    chords: {
      C: { frets: [0, 0, 0, 3], fingers: [0, 0, 0, 3] },
      F: { frets: [2, 0, 1, 0], fingers: [2, 0, 1, 0] },
      G: { frets: [0, 2, 3, 2], fingers: [0, 1, 3, 2] },
      Am: { frets: [2, 0, 0, 0], fingers: [2, 0, 0, 0] },
    },
    set: ['C', 'F', 'G', 'Am'],
  },
};

// The notes a chord shape sounds, one per string, null where a string is left out.
export function chordNotes(instrument, name) {
  const { strings, chords } = INSTRUMENTS[instrument];
  return chords[name].frets.map((f, i) => (f < 0 ? null : strings[i].midi + f));
}
