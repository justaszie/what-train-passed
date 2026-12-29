# What just passed?

A train goes by, hidden by fog, darkness, a bad signal or sheer speed. Name the model before the picture clears.

It is a static site: HTML, CSS and plain JavaScript, with no build step, server or dependencies. To play locally, open `index.html`.

## Put it online

**Vercel, from the command line:** run `npx vercel --prod` in this folder. Accept the defaults; the framework is "Other" and there is no build command.

**Vercel, from GitHub:** push this folder to a repository, then import it at vercel.com/new with the same settings.

Netlify, Cloudflare Pages and GitHub Pages work too. Publish this folder as it is.

## Rules

| Level | Choices | Clock | Score |
|---|---|---|---|
| Day tripper (easy) | 4, famous trains | 25 s | ×1 |
| Commuter (medium) | 4, trickier | 20 s | ×1.5 |
| Spotter (hard) | 6 lookalikes | 16 s | ×2 |
| Driver (expert) | type the name | 32 s | ×3 |

- **Games:** Ten trains, Last train (three misses and a shrinking clock) and Daily eight (the same for everyone, once a day).
- **Points:** a picture is worth 1,000 at the start and 200 at the end. Each right answer in a row adds 10%, up to double.
- **Tickets:** halve the choices, get a clue or hold the clock. One of each per game, and five in a row wins a used one back.
- **Logbook:** each train you name is underlined. A first sighting is worth 250 points, except in the daily.
- **Keys:** 1 to 6 to answer, Enter for the next train.

Progress is kept in the browser's local storage, so there are no accounts and no shared leaderboard.

## Change things

- `js/game.js`: levels, times, points and ranks are all at the top.
- `js/lang/`: all wording, one file per language.
- `js/trains.js`: all 355 trains, in English. Copy an entry to add one; the comment at the top explains each field.
- `js/disguises.js`: the six ways a photo is hidden.
- `css/style.css`: each level's colours are near the top.

Changing the trains, levels or disguises also changes which eight come up in the daily.

## Languages

The game comes in English and French. It starts in the browser's language if it can, and remembers what the player picks from the menu. The daily eight are the same in every language.

To add one, German for example:

1. Copy `js/lang/fr.js` to `js/lang/de.js`. In the copy, change `LANGUAGES.fr` to `LANGUAGES.de`, and set `name` and `locale`.
2. Translate it. Anything you leave out appears in English, so you can do it in stages.
3. Add `<script src="js/lang/de.js"></script>` next to the other two in `index.html`.

The menu picks it up by itself. A new train needs its French fact in `js/lang/fr.js`, or it shows the English one.

## Photos

The 701 photos load straight from Wikimedia Commons. If the site gets busy, host them yourself:

```
node scripts/fetch-photos.mjs
```

That saves about 250 MB into `photos/` and switches the game over to them.

All photos are free to reuse, and most licences require a credit. The game shows it on every reveal, and `CREDITS.md` lists them all. Keep both if you change the design.

The Archivo typeface is under the SIL Open Font License (`fonts/OFL-LICENSE.txt`).
