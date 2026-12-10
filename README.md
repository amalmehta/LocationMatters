# Location Matters

Ranks 150 US metros, then neighborhoods in 10 of them, against a person's
resume and survey answers. It runs as a claude.ai Artifact:
https://claude.ai/artifact/4R7KznY12RWafEDc7GK9nY

The spec lives in `location_matters.md`.

## Layout

```
data/raw/*.csv          editable source data (metros_1-3.csv, districts.csv)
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
tests/                  node:test suites for scoring and profiles
samples/resume_sample.txt fictional resume for trying the flow
```

## Common tasks

Rebuild data after editing a CSV:

```bash
npm run data
```

Refetch one neighborhood's photo after changing data/photo_sources.json, then rebundle:

```bash
node data/fetch_photos.mjs --force --only miami/wynwood && node data/bundle.mjs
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
above with `app.js`, `scoring.js`, `survey.js`, `data.js` and every file under
`photos/` as supporting files. Keep the declared capabilities as they are.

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
npx electron smoke-test.mjs   # 13 checks against the packaged UI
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
