// Packs each metro's neighborhood photos into one sprite sheet, so the artifact
// serves 45 images instead of 590 (it allows at most 512 files per version).
// Run: node data/build_sprites.mjs
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, "..", "app");
const outDir = join(appDir, "photos", "_sprites");
const TILE_W = 500;
const TILE_H = 333;
const COLS = 6;

mkdirSync(outDir, { recursive: true });
const credits = JSON.parse(readFileSync(join(here, "photo_credits.json"), "utf8"));
const index = {};

for (const f of readdirSync(join(here, "districts")).filter((f) => f.endsWith(".json")).sort()) {
  const { metro_id, districts } = JSON.parse(readFileSync(join(here, "districts", f), "utf8"));
  const tiles = [];
  for (const d of districts) {
    const src = join(appDir, "photos", metro_id, `${d.id}.jpg`);
    if (credits[`${metro_id}/${d.id}`] && existsSync(src)) tiles.push({ id: d.id, src });
  }
  if (!tiles.length) continue;
  const rows = Math.ceil(tiles.length / COLS);
  const sheet = join(outDir, `${metro_id}.jpg`);
  execFileSync("montage", [
    ...tiles.map((t) => t.src),
    "-tile", `${COLS}x${rows}`,
    "-geometry", `${TILE_W}x${TILE_H}+0+0!`,
    "-background", "none",
    "-quality", "72",
    sheet,
  ]);
  index[metro_id] = {
    sheet: `photos/_sprites/${metro_id}.jpg`,
    cols: COLS,
    rows,
    tile: [TILE_W, TILE_H],
    at: Object.fromEntries(tiles.map((t, i) => [t.id, i])),
  };
}

writeFileSync(join(here, "sprites.json"), JSON.stringify(index) + "\n");
const total = Object.values(index).reduce((a, s) => a + Object.keys(s.at).length, 0);
const bytes = Object.values(index).reduce((a, s) => a + readFileSync(join(appDir, s.sheet)).length, 0);
console.log(`Packed ${total} photos into ${Object.keys(index).length} sprite sheets (${(bytes / 1e6).toFixed(1)} MB total)`);
