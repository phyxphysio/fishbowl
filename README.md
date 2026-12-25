# Fishbowl

The party game also known as Salad Bowl: everyone writes a few slips, then teams guess the same slips over three rounds (describe it, act it out, one word). One phone, passed around.

- Plain HTML, CSS and JavaScript. No build step, no accounts, no tracking.
- Large text, high contrast, dark by default, big buttons, VoiceOver-friendly.
- Built-in turn timer. Names, slips and scores stay on the phone.
- Works offline after the first visit.

## Files

- `game.js`: the rules. `app.js`: the screens. `words.js`: suggestions for "Give me an idea".
- `sw.js`: offline cache. Bump the version in `CACHE` whenever any file changes.

## Local testing

Run `node --test` for the rules. Run `python3 -m http.server` and open http://localhost:8000 to play.
