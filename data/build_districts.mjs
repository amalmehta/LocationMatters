// Validates data/raw/districts.csv and writes data/districts/<metro_id>.json.
// Run: node data/build_districts.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const DISTRICT_TAGS = [
  "artsy", "beach", "diverse", "family", "foodie", "government", "historic", "lgbtq",
  "nightlife", "outdoorsy", "student", "suburban", "tech", "upscale", "young_professional",
];
const RATINGS = ["safety", "walkability", "transit", "nightlife", "quiet", "family", "green", "dining"];

const { metros } = JSON.parse(readFileSync(join(here, "metros.json"), "utf8"));
const metroIds = new Set(metros.map((m) => m.id));

import { readdirSync } from "node:fs";
const files = readdirSync(join(here, "raw")).filter((f) => /^districts.*\.csv$/.test(f)).sort();
const parts = files.map((f) => readFileSync(join(here, "raw", f), "utf8").trim().split("\n"));
const header = parts[0][0].split(",");
const lines = [parts[0][0], ...parts.flatMap((p) => p.slice(1))];
console.log(`Reading ${files.join(", ")}`);
const fixed = header.length - 1; // every column but the last (blurb) is comma-free
const errors = [];
const byMetro = {};
const seen = new Set();

lines.slice(1).forEach((line, i) => {
  const where = `districts row ${i + 2}`;
  const parts = line.split(",");
  if (parts.length < header.length) return errors.push(`${where} has too few columns`);
  const cells = [...parts.slice(0, fixed), parts.slice(fixed).join(",")];
  const r = Object.fromEntries(header.map((h, j) => [h, cells[j].trim()]));
  const num = (k) => Number(r[k]);

  if (!metroIds.has(r.metro_id)) errors.push(`${where} unknown metro "${r.metro_id}"`);
  const key = `${r.metro_id}/${r.id}`;
  if (!/^[a-z_]+$/.test(r.id)) errors.push(`${where} bad id "${r.id}"`);
  if (seen.has(key)) errors.push(`${where} duplicate district "${key}"`);
  seen.add(key);
  if (!(num("rent_1br") >= 800 && num("rent_1br") <= 6000)) errors.push(`${where} rent_1br=${r.rent_1br} outside 800..6000`);
  if (!(num("commute_min") >= 0 && num("commute_min") <= 90)) errors.push(`${where} commute_min=${r.commute_min} outside 0..90`);
  for (const k of RATINGS) {
    if (!Number.isInteger(num(k)) || num(k) < 1 || num(k) > 5) errors.push(`${where} ${k}=${r[k]} not a 1-5 rating`);
  }
  const tags = r.tags.split("|");
  for (const t of tags) if (!DISTRICT_TAGS.includes(t)) errors.push(`${where} unknown tag "${t}"`);
  if (r.blurb.length < 20) errors.push(`${where} blurb too short`);

  (byMetro[r.metro_id] ??= []).push({
    id: r.id,
    name: r.name,
    rent_1br: num("rent_1br"),
    commute_min: num("commute_min"),
    ratings: Object.fromEntries(RATINGS.map((k) => [k, num(k)])),
    tags,
    blurb: r.blurb,
  });
});

for (const [metro, list] of Object.entries(byMetro)) {
  if (list.length < 6) errors.push(`${metro} has only ${list.length} districts (need 6+)`);
}
if (errors.length) {
  console.error(`${errors.length} validation error(s):\n` + errors.join("\n"));
  process.exit(1);
}

mkdirSync(join(here, "districts"), { recursive: true });
for (const [metro, districts] of Object.entries(byMetro)) {
  const out = { version: 1, metro_id: metro, notes: "Approximate; ratings 1-5 (quiet: 5 = quietest). See data/SOURCES.md.", districts };
  writeFileSync(join(here, "districts", `${metro}.json`), JSON.stringify(out, null, 2) + "\n");
}
console.log(`Wrote ${seen.size} districts across ${Object.keys(byMetro).length} metros to data/districts/`);
