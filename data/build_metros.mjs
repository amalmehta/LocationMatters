// Validates data/raw/metros_*.csv and writes data/metros.json.
// Run: node data/build_metros.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const rawDir = join(here, "raw");

const REGIONS = ["West", "Mountain", "Southwest", "Midwest", "South", "Southeast", "Northeast"];
const TAX = ["none", "low", "mid", "high"];
const HAZARDS = [
  "air_quality", "cold", "darkness", "debris_flow", "drought", "dust", "earthquake", "flood",
  "hail", "heat", "hurricane", "lake_snow", "rain", "tornado", "tsunami", "water_infrastructure", "wildfire",
];

// [column, min, max] for numeric fields
const NUM = [
  ["lat", 18, 72], ["lon", -170, -65], ["pop_m", 0.05, 25], ["col_index", 60, 250],
  ["rent_1br", 500, 5000], ["home_k", 100, 2000], ["income_k", 30, 200], ["unemp_pct", 1, 15],
  ["jan_high_f", 0, 90], ["jul_high_f", 55, 115], ["precip_in", 2, 80], ["snow_in", 0, 150],
  ["sunny_days", 90, 320],
];
const RATINGS = [
  "tech", "finance", "healthcare", "education", "government", "manufacturing", "hospitality", "energy",
  "walkability", "transit", "outdoor", "culture", "food", "nightlife", "airport",
];

const errors = [];
const metros = [];
const ids = new Set();

const files = readdirSync(rawDir).filter((f) => /^metros_\d+\.csv$/.test(f)).sort();
for (const file of files) {
  const lines = readFileSync(join(rawDir, file), "utf8").trim().split("\n");
  const header = lines[0].split(",");
  lines.slice(1).forEach((line, i) => {
    const where = `${file}:${i + 2}`;
    const cells = line.split(",");
    if (cells.length !== header.length) {
      errors.push(`${where} has ${cells.length} columns, expected ${header.length}`);
      return;
    }
    const r = Object.fromEntries(header.map((h, j) => [h, cells[j].trim()]));
    const num = (k) => Number(r[k]);

    if (!/^[a-z_]+$/.test(r.id)) errors.push(`${where} bad id "${r.id}"`);
    if (ids.has(r.id)) errors.push(`${where} duplicate id "${r.id}"`);
    ids.add(r.id);
    if (!/^[A-Z]{2}$/.test(r.state)) errors.push(`${where} bad state "${r.state}"`);
    if (!REGIONS.includes(r.region)) errors.push(`${where} bad region "${r.region}"`);
    if (!TAX.includes(r.state_tax)) errors.push(`${where} bad state_tax "${r.state_tax}"`);
    for (const [k, lo, hi] of NUM) {
      if (!Number.isFinite(num(k)) || num(k) < lo || num(k) > hi) errors.push(`${where} ${k}=${r[k]} outside ${lo}..${hi}`);
    }
    for (const k of RATINGS) {
      if (!Number.isInteger(num(k)) || num(k) < 1 || num(k) > 5) errors.push(`${where} ${k}=${r[k]} not a 1-5 rating`);
    }
    if (![-2, -1, 0, 1, 2].includes(num("lean"))) errors.push(`${where} lean=${r.lean} not in -2..2`);
    if (!["0", "1"].includes(r.coastal)) errors.push(`${where} coastal=${r.coastal} not 0/1`);
    const hazards = r.hazards.split("|");
    for (const h of hazards) if (!HAZARDS.includes(h)) errors.push(`${where} unknown hazard "${h}"`);
    if (num("jul_high_f") <= num("jan_high_f")) errors.push(`${where} July high not above January high`);

    metros.push({
      id: r.id,
      name: r.name,
      state: r.state,
      region: r.region,
      location: { lat: num("lat"), lon: num("lon"), coastal: r.coastal === "1" },
      population_m: num("pop_m"),
      cost: {
        col_index: num("col_index"),
        rent_1br: num("rent_1br"),
        median_home_k: num("home_k"),
        state_income_tax: r.state_tax,
      },
      economy: {
        median_household_income_k: num("income_k"),
        unemployment_pct: num("unemp_pct"),
        industries: Object.fromEntries(RATINGS.slice(0, 8).map((k) => [k, num(k)])),
      },
      climate: {
        jan_high_f: num("jan_high_f"),
        jul_high_f: num("jul_high_f"),
        precip_in: num("precip_in"),
        snow_in: num("snow_in"),
        sunny_days: num("sunny_days"),
      },
      lifestyle: Object.fromEntries(RATINGS.slice(8).map((k) => [k, num(k)])),
      political_lean: num("lean"),
      hazards,
      has_districts: false,
    });
  });
}

if (errors.length) {
  console.error(`${errors.length} validation error(s):\n` + errors.join("\n"));
  process.exit(1);
}

metros.sort((a, b) => b.population_m - a.population_m);
const out = {
  version: 1,
  generated: new Date().toISOString().slice(0, 10),
  notes: "Approximate values; see data/SOURCES.md. Ratings are 1-5. political_lean: -2 strong D .. +2 strong R.",
  metros,
};
writeFileSync(join(here, "metros.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`Wrote ${metros.length} metros to data/metros.json`);
