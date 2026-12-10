// Finds each city's official neighborhood boundary layer (ArcGIS Hub / city open data),
// matches it to our neighborhoods by name, and merges the real polygons into app/geo/<metro>.js.
// Run: node data/fetch_hoods.mjs [--only seattle,chicago] [--force]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const geoDir = join(here, "..", "app", "geo");
const UA = "LocationMatters/0.1 (personal relocation-planning project)";
const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1].split(",")) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const metros = JSON.parse(readFileSync(join(here, "metros.json"), "utf8")).metros;
const metroById = Object.fromEntries(metros.map((m) => [m.id, m]));

const normalize = (s) => String(s).toLowerCase()
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\b(district|neighborhood|neighbourhood|area|the|of|city)\b/g, " ")
  .replace(/\s+/g, " ").trim();

function simplify(points, tol) {
  if (points.length < 4) return points;
  const sqTol = tol * tol;
  const sqDist = (p, a, b) => {
    let [x, y] = a;
    let dx = b[0] - x, dy = b[1] - y;
    if (dx || dy) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) [x, y] = b; else if (t > 0) { x += dx * t; y += dy * t; }
    }
    dx = p[0] - x; dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let index = -1, maxSq = sqTol;
    for (let i = first + 1; i < last; i++) {
      const sq = sqDist(points[i], points[first], points[last]);
      if (sq > maxSq) { index = i; maxSq = sq; }
    }
    if (index > 0) { keep[index] = true; stack.push([first, index], [index, last]); }
  }
  return points.filter((_, i) => keep[i]);
}
const round = (ring) => ring.map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))]);

async function hubSearch(query) {
  const url = `https://hub.arcgis.com/api/v3/datasets?q=${encodeURIComponent(query)}&filter%5Btype%5D=Feature%20Layer&page%5Bsize%5D=12`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.data ?? [])
    .map((x) => ({ name: x.attributes?.name ?? "", owner: x.attributes?.owner ?? "", url: x.attributes?.url ?? x.attributes?.serviceUrl }))
    .filter((x) => x.url
      && /neighborhood|neighbourhood|nta|planning area|community area|borough/i.test(x.name)
      && !/park|bike|crime|school|tract|zip|police|fire|tree|bus|trail|zoning|permit|311|covid|election|precinct|survey/i.test(x.name));
}

async function layerFeatures(url) {
  const res = await fetch(`${url}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson&resultRecordCount=1500`, { headers: { "User-Agent": UA } });
  const text = await res.text();
  if (!text.startsWith("{")) return null;
  const data = JSON.parse(text);
  if (data.error || !Array.isArray(data.features)) return null;
  return data.features.filter((f) => /Polygon/.test(f.geometry?.type ?? ""));
}

// A feature's rings, flattened from Polygon or MultiPolygon.
const ringsOf = (f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0]));

function matchDistricts(features, districts) {
  const byName = new Map();
  for (const f of features) {
    for (const [key, value] of Object.entries(f.properties ?? {})) {
      if (typeof value !== "string" || value.length < 2 || value.length > 60) continue;
      if (!/name|hood|nbhd|nta|label|area|district/i.test(key)) continue;
      const k = normalize(value);
      if (!k) continue;
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(f);
    }
  }
  const matched = {};
  for (const d of districts) {
    const tries = [d.name, d.name.split(" / ")[0], d.name.split(" / ")[1], d.name.replace(/\s*\(.*\)/, "")].filter(Boolean);
    const hits = [];
    for (const t of tries) {
      const found = byName.get(normalize(t));
      if (found) hits.push(...found);
    }
    if (!hits.length) continue;
    const rings = [...new Set(hits)].flatMap(ringsOf).filter((r) => r.length > 3).map((r) => round(simplify(r, 0.00025)));
    if (rings.length) matched[d.id] = rings.slice(0, 6);
  }
  return matched;
}

const summary = [];
mkdirSync(geoDir, { recursive: true });

for (const f of readdirSync(join(here, "districts")).filter((f) => f.endsWith(".json")).sort()) {
  const { metro_id, districts } = JSON.parse(readFileSync(join(here, "districts", f), "utf8"));
  if (only && !only.has(metro_id)) continue;
  const geoFile = join(geoDir, `${metro_id}.js`);
  const existing = existsSync(geoFile)
    ? JSON.parse(readFileSync(geoFile, "utf8").slice(readFileSync(geoFile, "utf8").indexOf("{"), readFileSync(geoFile, "utf8").lastIndexOf("}") + 1))
    : { city: null, hoods: {}, water: [], coast: [] };
  if (!force && Object.keys(existing.hoods ?? {}).length > districts.length * 0.5) { summary.push(`${metro_id}: kept`); continue; }

  const city = metroById[metro_id].name.split("–")[0].replace(/\s*\(.*\)/, "").trim();
  let best = { count: 0, hoods: {}, source: "" };
  try {
    const queries = [`${city} neighborhoods`, `${city} neighborhood boundaries`, `${city} community areas`];
    const seen = new Set();
    const candidates = [];
    for (const q of queries) {
      for (const c of await hubSearch(q)) if (!seen.has(c.url)) { seen.add(c.url); candidates.push(c); }
      await sleep(700);
      if (candidates.length >= 10) break;
    }
    for (const c of candidates.slice(0, 8)) {
      try {
        const features = await layerFeatures(c.url);
        await sleep(900);
        if (!features?.length) continue;
        const hoods = matchDistricts(features, districts);
        const count = Object.keys(hoods).length;
        if (count > best.count) best = { count, hoods, source: `${c.name} (${c.owner})` };
        if (count >= districts.length * 0.8) break;
      } catch {}
    }
  } catch (e) {
    summary.push(`${metro_id}: search failed — ${e.message}`);
    continue;
  }

  const merged = { ...existing, hoods: { ...(existing.hoods ?? {}), ...best.hoods } };
  merged.source = best.source || existing.source || "";
  writeFileSync(geoFile, `// Generated by data/fetch_geo.mjs + fetch_hoods.mjs. OSM (ODbL) + city open data.\nexport default ${JSON.stringify(merged)};\n`);
  const size = (readFileSync(geoFile).length / 1024).toFixed(0);
  summary.push(`${metro_id}: ${Object.keys(merged.hoods).length}/${districts.length} real boundaries ${best.source ? `from ${best.source}` : "(none found)"} — ${size} KB`);
  console.log(summary.at(-1));
  await sleep(1200);
}

console.log("\n" + summary.join("\n"));
