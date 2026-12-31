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
      Am: { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0] },
      A: { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0] },
      E: { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0] },
      Dm: { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1] },
    },
    set: ['G', 'C', 'D', 'Em', 'Am', 'A', 'E', 'Dm'],
    // How far each chord leans when up and down are told apart, in ms a string (see strumWay). On G and E they can't be.
    leans: { C: 3.3, D: 1.5, Em: 3.2, Am: 2.8, A: 4.7, Dm: 0.6 },
    clearest: 'D or Am',
    strumChord: 'Em',
    // Four bars each, for the Chord screen.
    loops: [
      ['Easiest', 'Em Am Em Am'], ['One finger moves', 'Am C Am C'], ['Ring finger glides', 'G D G D'], ['Hardest', 'C G C G'],
      ['Song loop', 'G D Em C'], ['Song loop', 'C G Am Em'], ['Song loop', 'Am C G D'],
      ['With A', 'D A D A'], ['With A', 'D A Em G'], ['With E', 'Am E Am E'], ['With D minor', 'Am Dm Am Dm'],
    ],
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
      Em: { frets: [0, 4, 3, 2], fingers: [0, 3, 2, 1] },
      Dm: { frets: [2, 2, 1, 0], fingers: [2, 3, 1, 0] },
      D: { frets: [2, 2, 2, 0], fingers: [1, 2, 3, 0] },
      A: { frets: [2, 1, 0, 0], fingers: [2, 1, 0, 0] },
    },
    set: ['C', 'F', 'G', 'Am', 'Em', 'Dm', 'D', 'A'],
    leans: { C: 1.5, F: -3.5, G: 0, Am: -4.8, Em: 1, D: -3.4, A: -5.7 },
    clearest: 'G or Em',
    strumChord: 'C',
    loops: [
      ['Easiest', 'Am F Am F'], ['One finger each', 'C Am C Am'], ['Hardest', 'C G C G'],
      ['Song loop', 'C G Am F'], ['Song loop', 'C Am F G'], ['Song loop', 'F C G C'],
      ['G and F', 'G F G F'], ['With E minor', 'Am Em Am Em'], ['With E minor', 'C Em F G'], ['With D minor', 'F Dm F Dm'], ['With D minor', 'C Am Dm G'], ['With D', 'G D G D'], ['With D', 'G D Em C'],
    ],
  },
};

// The notes a chord shape sounds, one per string, null where a string is left out.
export function chordNotes(instrument, name) {
  const { strings, chords } = INSTRUMENTS[instrument];
  return chords[name].frets.map((f, i) => (f < 0 ? null : strings[i].midi + f));
}
