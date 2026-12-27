# JoJo

Guitar and ukulele practice in the browser. It listens through the mic and tells you what it heard.

**Open it:** https://sarat911.github.io/JoJo/

This is step 1, the mic test: a tuner, a chord check, a strum check and one song (Amazing Grace).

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
| `js/judge.js` | Right, nearly or wrong, with a tip; early, late or missed |
| `js/instruments.js` | Strings and chord shapes |
| `js/songs.js` | Songs: one chord per bar, words split by bar |
| `js/audio.js` | Mic, click, plucked-string sound, delay measurement |
| `js/view-*.js` | The four screens |

`npm test` checks the listening against made-up string sounds. `node tools/stamp.mjs` before a push makes phones load the new version at once.

Sound never leaves the device. Settings and results are kept in the browser's own storage.

Fonts: Besley and Atkinson Hyperlegible Next, both under the SIL Open Font License (see `fonts/`).
