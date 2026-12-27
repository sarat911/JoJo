// One chord per bar. The words are split bar by bar; `pickup` is sung just before bar 1.
// Chords follow the usual published 3/4 version: G G C G, G G D D, G G C G, Em D G G.

export const SONGS = [
  {
    id: 'amazing-grace',
    title: 'Amazing Grace',
    credit: 'John Newton, 1779',
    beatsPerBar: 3,
    tempo: 70,
    chords: {
      guitar: 'G G C G  G G D D  G G C G  Em D G G',
      ukulele: 'C C F C  C C G G  C C F C  Am G C C',
    },
    verses: [
      {
        pickup: 'A-',
        bars: ['ma-zing', 'grace, how', 'sweet the', 'sound, that', 'saved a', 'wretch like', 'me!', 'I',
          'once was', 'lost, but', 'now am', 'found, was', 'blind, but', 'now I', 'see.', ''],
      },
      {
        pickup: '’Twas',
        bars: ['grace that', 'taught my', 'heart to', 'fear, and', 'grace my', 'fears re-', 'lieved;', 'How',
          'pre-cious', 'did that', 'grace ap-', 'pear the', 'hour I', 'first be-', 'lieved!', ''],
      },
    ],
  },
];

export const barsOf = (song, instrument) => song.chords[instrument].trim().split(/\s+/);
