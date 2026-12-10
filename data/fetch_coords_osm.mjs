// Fills in coordinates Wikipedia didn't have, using OpenStreetMap's Nominatim
// (1 request/second, as its usage policy requires).
// Run: node data/fetch_coords_osm.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const UA = "LocationMatters/0.1 (personal relocation-planning project)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const metros = JSON.parse(readFileSync(join(here, "metros.json"), "utf8")).metros;
const metroById = Object.fromEntries(metros.map((m) => [m.id, m]));
const coordsPath = join(here, "coords.json");
const coords = existsSync(coordsPath) ? JSON.parse(readFileSync(coordsPath, "utf8")) : {};

// Must sit near its metro, or we matched the wrong place.
const near = (metro, lat, lon) =>
  Math.hypot(lat - metro.location.lat, (lon - metro.location.lon) * Math.cos((metro.location.lat * Math.PI) / 180)) < 0.9;

let found = 0;
const failed = [];
for (const f of readdirSync(join(here, "districts")).filter((f) => f.endsWith(".json")).sort()) {
  const { metro_id, districts } = JSON.parse(readFileSync(join(here, "districts", f), "utf8"));
  const metro = metroById[metro_id];
  const city = metro.name.split("–")[0].replace(/\s*\(.*\)/, "").trim();
  for (const d of districts) {
    const key = `${metro_id}/${d.id}`;
    if (coords[key]) continue;
    const name = d.name.split(" / ")[0].replace(/\s*\(.*\)/, "").trim();
    const q = `${name}, ${city}, ${metro.state === "DC" ? "Washington, DC" : metro.state}, USA`;
    try {
      const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", limit: "3", countrycodes: "us" });
      const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const hits = await res.json();
      const hit = hits.map((h) => ({ lat: Number(h.lat), lon: Number(h.lon) })).find((h) => near(metro, h.lat, h.lon));
      if (!hit) throw new Error("no nearby match");
      coords[key] = { lat: Number(hit.lat.toFixed(4)), lon: Number(hit.lon.toFixed(4)) };
      found++;
      console.log(`✓ ${key}  ${coords[key].lat}, ${coords[key].lon}`);
      writeFileSync(coordsPath, JSON.stringify(coords, null, 0) + "\n");
    } catch (e) {
      failed.push(`${key}: ${e.message}`);
      console.log(`✗ ${key}  ${e.message}`);
    }
    await sleep(1100);
  }
}
console.log(`\n+${found} coordinates, ${failed.length} still missing, ${Object.keys(coords).length} total`);
