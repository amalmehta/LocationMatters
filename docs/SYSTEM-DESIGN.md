# System design

Location Matters ranks 150 US metros, then the neighborhoods inside 45 of them,
against a person's work and the life they want. The ranking is plain code: no
model decides an order or invents a number. A model is used only to read a
resume into a profile, turn free-text notes into survey answers, and explain a
ranking that has already been computed.

It ships two ways from one UI: a claude.ai Artifact (the web version) and a
macOS Electron app that swaps the Artifact platform for local equivalents.

## Architecture

```mermaid
flowchart TB
  subgraph build["Offline data pipeline (Node, run by hand)"]
    raw["data/raw/*.csv<br/>hand-edited source data"]
    bm["build_metros.mjs<br/>validate"]
    bd["build_districts.mjs<br/>validate"]
    fetch["fetch_*.mjs<br/>Wikipedia, Commons, OSM,<br/>city open-data portals"]
    sprites["build_sprites.mjs<br/>pack photos per metro"]
    bundle["bundle.mjs"]
    raw --> bm & bd
    bm --> bundle
    bd --> bundle
    fetch --> sprites --> bundle
  end

  subgraph ui["app/ (plain HTML + ES modules, no build step)"]
    appjs["app.js<br/>UI, routing, rendering"]
    survey["survey.js<br/>questions, profile normalisation"]
    scoring["scoring.js<br/>deterministic ranking"]
    geomap["geomap.js<br/>map maths"]
    listings["listings.js<br/>rent by size, rental links"]
    data["data.js + districts/*.js + geo/*.js<br/>+ photos/_sprites, _metros"]
    appjs --> survey & scoring & geomap & listings
    appjs -->|"import() on demand"| data
  end

  bundle --> data

  subgraph web["Web: claude.ai Artifact"]
    cdb[("db: profile, feedback,<br/>roommate listings")]
    csample["sample: Claude,<br/>viewer's own usage"]
    cuser["user: viewer id"]
  end

  subgraph mac["Mac: desktop/ (Electron)"]
    preload["preload.js<br/>same window.claude.use() shape"]
    main["main.js<br/>answers.json, API key,<br/>Anthropic API"]
    preload --> main
  end

  appjs -->|"window.claude.use('db' | 'user' | 'sample')"| web
  appjs -->|"window.claude.use(...)"| preload
```

## Components

| Component | Job |
|---|---|
| `data/raw/*.csv` | The source of truth for metro and neighborhood figures. Edited by hand, never generated. |
| `data/build_metros.mjs`, `data/build_districts.mjs` | Validate every CSV value (type, range, required fields) and write `data/metros.json` and `data/districts/<metro>.json`. A bad value stops the build. |
| `data/fetch_*.mjs` | One-off fetchers: neighborhood photos and credits (Wikimedia Commons), coordinates (Wikipedia, then OSM Nominatim), city outlines and water (OSM Overpass), official neighborhood boundaries (city open-data portals). Results are committed, so the app never calls these sources. |
| `data/build_sprites.mjs` | Packs each metro's neighborhood photos into one sprite sheet, so the Artifact serves 45 images instead of 590 (it allows at most 512 files a version). |
| `data/bundle.mjs` | Writes `app/data.js` (metros, sprite map, district index, stats) and one `app/districts/<metro>.js` per city. |
| `app/app.js` | Everything with a DOM: the six-step survey, results, US dot map, city pages, shortlist and comparison, roommate tab, feedback tab, resume upload, saving and restoring. |
| `app/survey.js` | Pure: questions, defaults, the prompts sent to the model, and the code that cleans whatever comes back (`normalizeProfile`, `applyNotes`, `cleanListing`). |
| `app/scoring.js` | Pure: ranks metros, neighborhoods and roommate listings. Each factor returns a fit from 0 to 1 and a one-line reason; a score is the importance-weighted average, scaled to 0–100. Dealbreakers remove a metro outright. |
| `app/geomap.js` | Pure: projection, framing, Voronoi cells for neighborhoods without published boundaries, point-in-polygon, label placement, scale bar. |
| `app/listings.js` | Pure: rent for the size of place wanted, and links that open Apartments.com, Zillow and HotPads searches. Nothing is scraped. |
| `desktop/main.js`, `desktop/preload.js` | The Mac app. `preload.js` gives the page the same `window.claude.use()` interface the Artifact host provides; `main.js` backs it with a JSON file and the Anthropic API. |
| `desktop/sync-renderer.mjs` | Copies `app/` into `desktop/renderer/` and wraps it in a full HTML document with a strict Content-Security-Policy. |

## Main flows

**First visit.** `app.js` loads `data.js` (134 KB), asks the platform for `db`,
`user` and `sample`, and renders step 1. Each capability may be missing (a plain
local server has none), and the UI says what is off rather than failing.

**Profile from a resume.** A PDF is read in the browser with pdf.js (loaded
from cdnjs only when needed) or text is pasted. `profilePrompt()` asks the model
for a JSON profile; `normalizeProfile()` keeps only known fields and values. The
person can edit the result. The resume text is never saved.

**Ranking.** Every answer change calls `rankMetros(METROS, survey)`. It is
synchronous and runs on the bundled data, so results redraw in the same frame.
Each result carries its per-factor breakdown, which the UI shows as "what added
to this score".

**"Why these three".** The top three and their breakdowns go to the model with
an instruction to explain, never re-rank. The numbers on screen come from
`scoring.js`, not from the explanation.

**City page.** `#/<metro>` loads `app/districts/<metro>.js` and
`app/geo/<metro>.js` with dynamic `import()`, ranks neighborhoods with
`rankDistricts()` and draws the city map. Back and forward work, and the URL is
shareable.

**Saving.** On the web, the profile and all survey answers are written to
`data/users/<viewer id>/profile` in the Artifact `db`. On the Mac, the same
object is written to `~/Library/Application Support/Location Matters/answers.json`.

**Deleting saved answers.** "What's saved, and deleting it", under the
results, says what is stored and where. Delete asks once more inline, then
`forgetAnswers()` stops any pending or running save (so it can't write the
answers back), deletes the profile document (on the Mac, `answers.json`), and
resets the page to step 1. Nothing is saved again until an answer changes.

**Roommates (web only).** Each viewer has one document at
`roommates/<viewer id>` holding at most one listing per metro, posted only
after a consent tick. Other people's
listings pass through `cleanListing()` before display and are ranked with
`matchScore()`.

## Where data lives

| Data | Where | Who can read it | Kept for |
|---|---|---|---|
| Metro and neighborhood figures | `data/raw/*.csv`, bundled into `app/` | Anyone with the code or the page | Until edited |
| Photos and credits | `app/photos/`, `data/photo_credits.json`, `data/metro_photo_credits.json` | Anyone | Until refetched |
| Profile and survey answers (web) | Artifact `db`, `data/users/<id>/profile` | That viewer only | Until they delete it ("What's saved, and deleting it") |
| Profile and survey answers (Mac) | `answers.json` in the app's support folder | Anyone with access to that Mac account | Until they delete it in the app, or remove the file |
| Anthropic API key (Mac) | `settings.json` in the same folder, or `ANTHROPIC_API_KEY` | Anyone with access to that Mac account | Until replaced |
| Roommate listings (web) | Artifact `db`, `roommates/<id>` | Everyone who can open the artifact; only the author can change or delete | Until the author deletes it |
| Feedback (web) | Artifact `db`, `feedback/<id>/entries` | The artifact owner | Indefinitely |
| Resume text | Memory only, for the one model call | Sent to Claude, never stored | The length of the request |

## Key decisions and trade-offs

- **Rules rank, the model explains.** Rankings must be reproducible and
  explainable, and a model would invent statistics. The cost is that the
  weights are hand-chosen, not learned from real movers (see Known limits).
- **No build step for the app.** Plain ES modules run directly in the Artifact
  host, in Electron and from any static server. Only the data is bundled.
- **Data is committed, not fetched at runtime.** The app works offline once
  loaded, makes no third-party calls besides pdf.js and fonts, and can't break
  when a source changes. The trade-off is staleness: figures are from roughly
  2022–2024 (`data/SOURCES.md`).
- **Per-city files loaded on demand.** Neighborhood data and maps split per
  city cut the first load from 434 KB to 134 KB.
- **Sprite sheets for photos.** Forced by the Artifact's 512-file limit; the
  individual photos stay in the repo as the input to `build_sprites.mjs`.
- **One interface, two platforms.** The Mac app re-implements
  `window.claude.use()` instead of forking the UI, so `app/` stays the only UI.
  Roommates are hidden on the Mac because listings are shared data with no
  shared store there.
- **Rental links, no scraping.** The sites' terms forbid it; the app opens
  their own search with filters in the URL.

## Privacy and security

- The resume is never stored; only the structured profile is.
- On the web, storage is scoped by the Artifact platform to the signed-in
  viewer; the app writes only under its own viewer id.
- Text from other people (roommate listings) is cleaned, range-checked and
  HTML-escaped before display. There are no identity checks on listings, and
  the page says so.
- The Mac app serves the UI from a custom `app://` scheme with a
  Content-Security-Policy that allows scripts only from itself and cdnjs.
- Model calls on the web run on the viewer's own Claude usage and ask for
  consent on first use. On the Mac they use the person's own Anthropic key.

## Testing

- `npm test` runs 44 `node:test` cases over the pure modules and the bundled
  data: scoring direction (raising a weight moves its metros up), dealbreakers,
  profile and notes normalisation, roommate cleaning and matching, map maths,
  rental links, and that every neighborhood has a licensed photo.
- `desktop/smoke-test.mjs` loads the synced UI in Electron and runs 25 checks
  end to end: survey, ranking, city page, map keyboard access, photos, rental
  links, saving, deleting saved answers (cancel keeps them, delete removes them
  and they stay gone) and no console errors.
- `npm run data` rebuilds every generated data file; on an unchanged checkout it
  changes nothing but the `generated` date in `data/metros.json`.

## Known limits

- Figures are approximate public data from roughly 2022–2024, and soft
  qualities (outdoors, culture, safety, vibe) are 1–5 judgements.
- Scoring weights are tested for direction, not calibrated against real moves.
- Studio, 2- and 3-bedroom rents scale the 1-bedroom figure by a national rule
  of thumb (×0.82, ×1.33, ×1.72).
- 22 of 45 cities have published neighborhood boundaries; the rest use Voronoi
  cells around each neighborhood's center.
- Scanned (image-only) PDF resumes can't be read; pasting text is the fallback.
- Deleting saved answers doesn't touch roommate listings (each is deleted from
  its city's Roommates tab) or feedback already sent, and there's no export yet.
- The Mac app stores the API key in a plain JSON file, not the Keychain, and is
  unsigned.
- Rental-site link formats can't be machine-checked because the sites block
  automated browsing.

## What would change at scale

The app holds all 150 metros in memory and ranks them synchronously, which is
instant at this size. Past a few thousand places, ranking would move to a
worker and the metro data would split like the neighborhoods already do.
The roommate tab subscribes to the whole `roommates` collection and filters to
the open metro in the browser; with thousands of viewers that would need
listings stored per metro, or a server-side filter and paging.
