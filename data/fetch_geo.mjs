// Pulls real city outlines and neighborhood boundaries from OpenStreetMap (Overpass),
// simplifies them, and writes one file per metro: app/geo/<metro>.js
// OSM data is ODbL — the app credits "© OpenStreetMap contributors".
// Run: node data/fetch_geo.mjs [--only seattle,miami] [--force]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "app", "geo");
const UA = "LocationMatters/0.1 (personal relocation-planning project)";
const ENDPOINTS = [
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.osm.jp/api/interpreter",
];

const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1].split(",")) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const metros = JSON.parse(readFileSync(join(here, "metros.json"), "utf8")).metros;
const metroById = Object.fromEntries(metros.map((m) => [m.id, m]));
const coords = JSON.parse(readFileSync(join(here, "coords.json"), "utf8"));

async function overpass(query) {
  for (let attempt = 0; attempt < ENDPOINTS.length * 3; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    const res = await fetch(url, {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: query }),
    });
    if (res.ok) return res.json();
    const wait = res.status === 429 || res.status === 504 ? 25_000 : 6000;
    console.log(`  … overpass ${res.status}, waiting ${wait / 1000}s`);
    await sleep(wait);
  }
  throw new Error("overpass unavailable");
}

// Douglas-Peucker on lon/lat, tolerance in degrees.
function simplify(points, tol) {
  if (points.length < 3) return points;
  const sqTol = tol * tol;
  const sqDist = (p, a, b) => {
    let [x, y] = a;
    let dx = b[0] - x;
    let dy = b[1] - y;
    if (dx || dy) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) [x, y] = b;
      else if (t > 0) { x += dx * t; y += dy * t; }
    }
    dx = p[0] - x; dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let index = -1;
    let maxSq = sqTol;
    for (let i = first + 1; i < last; i++) {
      const sq = sqDist(points[i], points[first], points[last]);
      if (sq > maxSq) { index = i; maxSq = sq; }
    }
    if (index > 0) { keep[index] = true; stack.push([first, index], [index, last]); }
  }
  return points.filter((_, i) => keep[i]);
}

const round = (ring) => ring.map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))]);
const ringFromGeometry = (geometry) => geometry.filter((p) => p && p.lat != null).map((p) => [p.lon, p.lat]);

// An OSM relation's outer ways arrive in pieces; stitch them into closed rings.
function ringsFromRelation(el) {
  const outers = (el.members ?? []).filter((m) => m.type === "way" && m.role !== "inner" && m.geometry?.length);
  const segments = outers.map((m) => ringFromGeometry(m.geometry));
  const rings = [];
  let current = segments.shift();
  const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  while (current) {
    let joined = true;
    while (joined && segments.length) {
      joined = false;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (near(current.at(-1), seg[0])) { current = current.concat(seg.slice(1)); segments.splice(i, 1); joined = true; break; }
        if (near(current.at(-1), seg.at(-1))) { current = current.concat([...seg].reverse().slice(1)); segments.splice(i, 1); joined = true; break; }
        if (near(current[0], seg.at(-1))) { current = seg.concat(current.slice(1)); segments.splice(i, 1); joined = true; break; }
        if (near(current[0], seg[0])) { current = [...seg].reverse().concat(current.slice(1)); segments.splice(i, 1); joined = true; break; }
      }
    }
    if (current.length > 3) rings.push(current);
    current = segments.shift();
  }
  return rings;
}

const normalize = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\b(district|neighborhood|neighbourhood|the|of|city)\b/g, " ").replace(/\s+/g, " ").trim();

mkdirSync(outDir, { recursive: true });
const summary = [];

for (const f of readdirSync(join(here, "districts")).filter((f) => f.endsWith(".json")).sort()) {
  const { metro_id, districts } = JSON.parse(readFileSync(join(here, "districts", f), "utf8"));
  if (only && !only.has(metro_id)) continue;
  const outFile = join(outDir, `${metro_id}.js`);
  const prior = existsSync(outFile)
    ? (() => { const t = readFileSync(outFile, "utf8"); return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); })()
    : { hoods: {}, source: "" };
  if (!force && prior.city) { summary.push(`${metro_id}: kept`); continue; }

  const metro = metroById[metro_id];
  for (const d of districts) d.coords ??= coords[`${metro_id}/${d.id}`];
  const located = districts.filter((d) => d.coords);
  if (located.length < 4) { summary.push(`${metro_id}: too few coordinates`); continue; }
  const lats = located.map((d) => d.coords.lat);
  const lons = located.map((d) => d.coords.lon);
  const pad = 0.06;
  const bbox = `${(Math.min(...lats) - pad).toFixed(3)},${(Math.min(...lons) - pad).toFixed(3)},${(Math.max(...lats) + pad).toFixed(3)},${(Math.max(...lons) + pad).toFixed(3)}`;
  const cityName = metro.name.split("–")[0].replace(/\s*\(.*\)/, "").trim();

  const query = `[out:json][timeout:90];
(
  relation["boundary"="administrative"]["admin_level"~"^(8|6)$"]["name"="${cityName}"](${bbox});
  relation["place"~"^(suburb|neighbourhood|quarter|borough|city_district)$"](${bbox});
  way["place"~"^(suburb|neighbourhood|quarter|borough|city_district)$"](${bbox});
  relation["boundary"="administrative"]["admin_level"~"^(9|10)$"](${bbox});
  way["natural"="water"](${bbox});
  relation["natural"="water"](${bbox});
  way["natural"="coastline"](${bbox});
);
out geom;`;

  try {
    const data = await overpass(query);
    const cityCandidates = [];
    const hoodShapes = new Map(); // normalized name -> rings
    const water = [];
    const coast = [];

    for (const el of data.elements ?? []) {
      if (el.tags?.natural === "coastline" && el.geometry?.length > 2) {
        coast.push(round(simplify(ringFromGeometry(el.geometry), 0.0006)));
        continue;
      }
      if (el.tags?.natural === "water") {
        const rings = el.type === "relation" ? ringsFromRelation(el) : el.geometry ? [ringFromGeometry(el.geometry)] : [];
        for (const r of rings) if (r.length > 12) water.push({ size: r.length, ring: round(simplify(r, 0.0007)) });
        continue;
      }
      const name = el.tags?.name;
      if (!name) continue;
      const rings = el.type === "relation" ? ringsFromRelation(el) : el.geometry ? [ringFromGeometry(el.geometry)] : [];
      const usable = rings.filter((r) => r.length > 3);
      if (!usable.length) continue;
      const isCity = el.tags.boundary === "administrative" && ["6", "8"].includes(el.tags.admin_level) && name === cityName;
      if (isCity) { cityCandidates.push(usable); continue; }
      const key = normalize(name);
      const area = usable[0].length;
      if (!hoodShapes.has(key) || hoodShapes.get(key)[0].length < area) hoodShapes.set(key, usable);
    }

    const matched = {};
    for (const d of districts) {
      for (const candidate of [d.name, d.name.split(" / ")[0], d.name.replace(/\s*\(.*\)/, "")]) {
        const rings = hoodShapes.get(normalize(candidate));
        if (rings) { matched[d.id] = rings.map((r) => round(simplify(r, 0.00035))); break; }
      }
    }

    const city = cityCandidates.sort((a, b) => b[0].length - a[0].length)[0];
    const geo = {
      ...prior,
      city: city ? city.map((r) => round(simplify(r, 0.0006))) : prior.city ?? null,
      hoods: { ...(prior.hoods ?? {}), ...matched },
      // the biggest lakes, rivers and bays, plus any coastline through the view
      water: water.sort((a, b) => b.size - a.size).slice(0, 14).map((w) => w.ring),
      coast: coast.filter((c) => c.length > 4).slice(0, 30),
    };
    const js = `// Generated by data/fetch_geo.mjs from OpenStreetMap (ODbL). Do not edit.\nexport default ${JSON.stringify(geo)};\n`;
    writeFileSync(outFile, js);
    summary.push(`${metro_id}: ${Object.keys(matched).length}/${districts.length} boundaries${city ? " + outline" : ", no outline"}, ${geo.water.length} water, ${geo.coast.length} coast (${(js.length / 1024).toFixed(0)} KB)`);
    console.log(summary.at(-1));
  } catch (e) {
    summary.push(`${metro_id}: failed — ${e.message}`);
    console.log(summary.at(-1));
  }
  await sleep(4000);
}

console.log("\n" + summary.join("\n"));
