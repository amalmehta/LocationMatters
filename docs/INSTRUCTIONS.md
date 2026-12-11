# Instructions

How to set up, run and use Location Matters. Every command below was run on
macOS with Node 24 on 2026-12-10.

## What you need

- **Node.js 22 or newer** for the tests and data scripts (the test glob needs it).
- **Python 3** to serve the web app locally (any static file server works).
- **For the Mac app:** macOS and the npm packages in `desktop/`.
- **Only to refetch photos or rebuild sprite sheets:** macOS `sips` and
  ImageMagick's `montage`.

The root project has no npm dependencies, so there's nothing to install there.

## Run the web app

```bash
git clone https://github.com/amalmehta/LocationMatters.git
cd LocationMatters
python3 -m http.server 8791 --directory app
```

Open http://localhost:8791. Run this way, the page has no Artifact platform,
so resume reading, "Why these three" and saving are off and the page says so.
Everything else works: the survey, rankings, maps, city pages and rental links.

## Use it

1. **Your work.** Pick how you'll work (remote, hybrid, on-site) and your
   industry. With a model available you can paste or upload a resume instead;
   only the profile it produces is kept, never the resume text.
2. **Five more steps:** budget, weather, daily life, rule-outs, and what
   matters most. Each has defaults, so "Next" through all six gives a ranking.
3. **Results.** 150 metros ranked, a map of the top ten, and each metro's score
   broken down by what added to it. Star metros to shortlist and compare them.
4. **Open a city** with neighborhoods ("neighborhoods available"). Answer the
   short neighborhood questions (size of place, rent, building, pace) to rank
   its neighborhoods on a map, each with a photo and links to rental searches.
5. **Roommates** (web Artifact only): post one listing per city, after a
   consent tick, and see others ranked by how well they match you.

To see what's stored about you, or delete it, open "What's saved, and deleting
it" under the results. Delete asks once to confirm, then starts the page over.

`samples/resume_sample.txt` is a made-up resume for trying the resume step.

## Run the tests

```bash
npm test
```

Expect 44 passing tests.

## Change the data

Edit the CSVs in `data/raw/`, never the JSON. Then rebuild:

```bash
npm run data
```

This validates every value, writes `data/metros.json` and
`data/districts/*.json`, and bundles them into `app/data.js` and
`app/districts/`. Field units and sources are in `data/SOURCES.md`.

To refetch one neighborhood's photo after editing `data/photo_sources.json`:

```bash
node data/fetch_photos.mjs --force --only miami/wynwood && node data/build_sprites.mjs && node data/bundle.mjs
```

## Run the Mac app

```bash
cd desktop
npm install
npm start
```

`npm start` first copies `app/` into `desktop/renderer/`, so run
`npm run data` in the root first if you changed any data.

- **Answers** save to `~/Library/Application Support/Location Matters/answers.json`.
  The app menu's "Reveal Saved Answers…" shows the file; "What's saved, and
  deleting it" in the page deletes it.
- **Resume reading and explanations** need an Anthropic API key, set from the
  app menu ("Anthropic API Key…") or the `ANTHROPIC_API_KEY` environment
  variable. Calls are billed to that key.
- **The roommate tab is hidden**: listings are shared and need the web version.

Check the Mac app end to end (expect 25 passing checks):

```bash
cd desktop
npm run sync
npx electron smoke-test.mjs
```

Build a disk image (unsigned, so the first launch needs right-click → Open).
This step wasn't re-run when these instructions were written:

```bash
cd desktop
npm run dmg
```

## Publish it as a claude.ai Artifact

The web version is meant to run as a claude.ai Artifact, which supplies the
`db`, `user` and `sample` capabilities. Publish `app/index.html` as the page,
with `app.js`, `scoring.js`, `survey.js`, `geomap.js`, `listings.js`,
`data.js`, `districts/`, `geo/`, `photos/_sprites/` and `photos/_metros/` as
supporting files, and declare the `db`, `user` and `sample` capabilities.
