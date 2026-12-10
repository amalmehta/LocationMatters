# Location Matters

Ranks 150 US metros, then 590 neighborhoods across 45 of them, against a
person's resume and survey answers. The ranking is plain, explainable code; a
model only reads the resume and explains the result. It runs as a claude.ai
Artifact (https://claude.ai/artifact/4R7KznY12RWafEDc7GK9nY, private to its
owner's organization), from any static server, or as a Mac app.

![Results for a remote tech worker: the top ten metros on a US map, with Seattle first](docs/screenshot.png)

- [Instructions](docs/INSTRUCTIONS.md): set up, run and use it
- [System design](docs/SYSTEM-DESIGN.md): architecture, flows, where data lives, limits
- [File structure](docs/FILE-STRUCTURE.md): what's where
- [Spec](location_matters.md): goals, constraints, decisions and changelog

## Layout

The main files; every file is in [docs/FILE-STRUCTURE.md](docs/FILE-STRUCTURE.md).

```
data/raw/*.csv          editable source data (metros_*.csv, districts*.csv)
data/build_metros.mjs   validates metro CSVs  -> data/metros.json
data/build_districts.mjs validates districts  -> data/districts/<metro>.json
data/bundle.mjs         bundles both          -> app/data.js
data/SOURCES.md         field units, sources, precision
data/photo_sources.json Wikipedia article or pinned Commons file per neighborhood
data/fetch_photos.mjs   downloads + crops photos -> app/photos/, data/photo_credits.json
app/index.html          page markup + styles
app/app.js              UI, resume reading, saving, feedback
app/survey.js           questions, defaults, profile normalization (pure)
app/scoring.js          deterministic metro + district ranking (pure)
app/geomap.js           map projection, Voronoi, labels (pure)
app/listings.js         rent by size, rental-site search links (pure)
tests/                  node:test suites (44 tests)
desktop/                the Mac app (Electron)
samples/resume_sample.txt fictional resume for trying the flow
```

## Common tasks

Rebuild data after editing a CSV:

```bash
npm run data
```

Refetch one neighborhood's photo after changing data/photo_sources.json, then
rebuild that city's sprite sheet and rebundle:

```bash
node data/fetch_photos.mjs --force --only miami/wynwood && node data/build_sprites.mjs && node data/bundle.mjs
```

Run tests:

```bash
npm test
```

Preview locally (resume reading and saving are off outside claude.ai):

```bash
python3 -m http.server 8791 --directory app
```

To republish, ask Claude Code to republish `app/index.html` to the artifact URL
above with `app.js`, `scoring.js`, `survey.js`, `geomap.js`, `listings.js`,
`data.js`, `districts/`, `geo/`, `photos/_sprites/` and `photos/_metros/` as
supporting files. Keep the declared capabilities as they are.

## Runtime capabilities

- `sample`: reads resumes and writes the "Why these three" explanation. Runs on
  the viewer's own Claude usage and asks for consent on first use.
- `db` + `user`: each viewer's profile and survey answers are saved at
  `data/users/<id>/profile`, which only that viewer can read. Feedback goes to
  `feedback/<id>/entries`, readable only by the owner.

## Mac app

`desktop/` wraps the same UI in an Electron app.

```bash
cd desktop
npm install          # once
npm start            # run it
npm run dmg          # build dist/Location Matters-1.0.0.dmg
npx electron smoke-test.mjs   # 21 checks against the synced UI
```

`sync-renderer.mjs` copies `app/` into `desktop/renderer`, so rebuild the web
data first (`npm run data` in the project root) and then run any desktop script.

Differences from the web version:

- Answers save to `~/Library/Application Support/Location Matters/answers.json`
  instead of the viewer's account. The app menu reveals the file.
- Resume reading and "Why #N?" need an Anthropic API key, set from the app
  menu (stored in that same folder) or read from `ANTHROPIC_API_KEY`. It calls
  `claude-opus-5-5` directly.
- The roommate finder is hidden: listings are shared data and need the web version.
- Unsigned: first launch needs right-click → Open.

## Licence

Code: [MIT](LICENSE). Photos keep their own Creative Commons or public-domain
licences, credited in `data/photo_credits.json` and
`data/metro_photo_credits.json`. Map geometry © OpenStreetMap contributors (ODbL).
