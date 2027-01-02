# JoJo

Guitar and ukulele practice in the browser. It listens through the mic and tells you what it heard.

**Open it:** https://sarat911.github.io/JoJo/

It has a tuner, chords and chord changes with a moving hand, strumming patterns with a moving hand, and songs to play along with JoJo's own band.

## Run it on a Mac

Browsers only allow the mic on https pages and on `localhost`, so opening `index.html` by double-clicking won't work.

```
git clone https://github.com/sarat911/JoJo.git
cd JoJo
python3 -m http.server 8000
```

Then open http://localhost:8000 in Chrome.

## What is where

| File | What it does |
| --- | --- |
| `js/dsp.js` | Listening: pitch, strums and the notes in a chord |
| `js/judge.js` | Right, nearly or wrong, with a tip |
| `js/patterns.js` | Strumming patterns, and matching strums to them |
| `js/instruments.js` | Strings and chord shapes |
| `js/songs.js` | Songs: the chords, how long each lasts and which word it lands on |
| `js/sing.js` | Works out when each word is sung, and the 3, 2, 1 before a line |
| `js/lyrics.js` | Finds the verses, choruses and bridge in pasted words |
| `js/chart.js` | Reads a chord sheet someone pastes for a song of their own |
| `js/beats.js` | Turns taps at the chord changes into a tempo and beats |
| `js/keys.js` | Moves a song to chords JoJo teaches |
| `js/band.js` | The band: drums, bass, piano and pads |
| `js/audio.js` | Mic, click, plucked-string sound, delay measurement |
| `js/hand.js`, `js/strum-hand.js` | The 3D hands: one moves between chord shapes, one strums |
| `js/soft.js` | Drawing tools both hands share |
| `js/view-*.js` | The four screens |

`npm test` checks the listening against made-up string sounds. `node tools/stamp.mjs` before a push makes phones load the new version at once.

The words of songs still in copyright are not in this repository, and must not be added. People paste their own words and chord sheets, and those stay in their browser.

Sound never leaves the device. Settings and results are kept in the browser's own storage.

The hands are drawn with three.js (MIT, see `vendor/`).

Piano and bass samples: see `snd/README.txt` (CC BY 3.0).

Fonts: Besley and Atkinson Hyperlegible Next, both under the SIL Open Font License (see `fonts/`).
