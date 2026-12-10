// Fetches district coordinates (for the in-city maps) and one photo per metro (city hero).
// Coordinates come from each district's Wikipedia article — the same article the photo came from.
// Run: node data/fetch_places.mjs [--coords] [--metro-photos]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const UA = "LocationMatters/0.1 (personal relocation-planning project)";
const args = process.argv.slice(2);
const doCoords = args.includes("--coords") || !args.length;
const doMetroPhotos = args.includes("--metro-photos") || !args.length;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA } });
    if (res.status !== 429 && res.status < 500) return res;
    const wait = Number(res.headers.get("retry-after")) * 1000 || 5000 * 2 ** i;
    console.log(`  … ${res.status}, waiting ${Math.round(wait / 1000)}s`);
    await sleep(wait);
  }
  throw new Error("rate limited");
}
async function api(host, params) {
  const res = await get(`https://${host}/w/api.php?` + new URLSearchParams({ format: "json", formatversion: "2", maxlag: "5", ...params }));
  if (!res.ok) throw new Error(`${host} ${res.status}`);
  return res.json();
}
const stripHtml = (s = "") => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

const metros = JSON.parse(readFileSync(join(here, "metros.json"), "utf8")).metros;
const metroById = Object.fromEntries(metros.map((m) => [m.id, m]));
const credits = JSON.parse(readFileSync(join(here, "photo_credits.json"), "utf8"));
const overrides = JSON.parse(readFileSync(join(here, "photo_sources.json"), "utf8"));

const districtsByMetro = {};
for (const f of readdirSync(join(here, "districts")).filter((f) => f.endsWith(".json")).sort()) {
  const d = JSON.parse(readFileSync(join(here, "districts", f), "utf8"));
  districtsByMetro[d.metro_id] = d.districts;
}

/* ---- district coordinates ---- */

const coordsPath = join(here, "coords.json");
const coords = existsSync(coordsPath) ? JSON.parse(readFileSync(coordsPath, "utf8")) : {};

// A coordinate must be near its metro, or we have the wrong article.
function plausible(metro, lat, lon) {
  const dLat = Math.abs(lat - metro.location.lat);
  const dLon = Math.abs(lon - metro.location.lon) * Math.cos((metro.location.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLon * 1.0) < 0.9; // ~60 miles
}

async function titlesFor(metroId, district) {
  const key = `${metroId}/${district.id}`;
  const fromCredit = credits[key]?.source_article;
  if (fromCredit) return [fromCredit];
  const metro = metroById[metroId];
  const plain = district.name.split(" / ")[0].replace(/\s*\(.*\)/, "").trim();
  const city = metro.name.split("–")[0].replace(/\s*\(.*\)/, "").trim();
  return [`${plain}, ${city}`, `${plain}, ${metro.state}`, plain];
}

if (doCoords) {
  let found = 0;
  let missing = [];
  for (const [metroId, districts] of Object.entries(districtsByMetro)) {
    const metro = metroById[metroId];
    const todo = districts.filter((d) => !coords[`${metroId}/${d.id}`]);
    for (const batch of chunk(todo, 20)) {
      const titleMap = new Map();
      for (const d of batch) for (const t of await titlesFor(metroId, d)) titleMap.set(t, d);
      const titles = [...titleMap.keys()].slice(0, 50);
      if (!titles.length) continue;
      const data = await api("en.wikipedia.org", { action: "query", titles: titles.join("|"), prop: "coordinates", redirects: "1" });
      const norm = Object.fromEntries((data.query?.normalized ?? []).map((n) => [n.to, n.from]));
      const redir = Object.fromEntries((data.query?.redirects ?? []).map((r) => [r.to, r.from]));
      for (const page of data.query?.pages ?? []) {
        const c = page.coordinates?.[0];
        if (!c) continue;
        const original = norm[redir[page.title] ?? page.title] ?? redir[page.title] ?? page.title;
        const d = titleMap.get(original) ?? titleMap.get(page.title);
        if (!d) continue;
        const key = `${metroId}/${d.id}`;
        if (coords[key]) continue;
        if (!plausible(metro, c.lat, c.lon)) continue;
        coords[key] = { lat: Number(c.lat.toFixed(4)), lon: Number(c.lon.toFixed(4)) };
        found++;
      }
      writeFileSync(coordsPath, JSON.stringify(coords, null, 0) + "\n");
      await sleep(900);
    }
    missing = missing.concat(districts.filter((d) => !coords[`${metroId}/${d.id}`]).map((d) => `${metroId}/${d.id}`));
  }
  console.log(`Coordinates: +${found} this run, ${Object.keys(coords).length} total, ${missing.length} still missing`);
  if (missing.length) console.log(missing.join(" "));
}

function* chunk(list, size) {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

/* ---- one photo per metro ---- */

const FREE = /^(cc[ -]?by(-sa)?( \d\.\d)?|cc0|public domain|pd\b|cc[ -]?zero)/i;
const SKIP = /(map|locator|logo|wordmark|seal|flag|crest|badge|poster|diagram|chart|icon|\.svg$|\.tif)/i;
const WIDTH = 1200;
const H = 400; // 3:1 banner

if (doMetroPhotos) {
  const metroCreditsPath = join(here, "metro_photo_credits.json");
  const metroCredits = existsSync(metroCreditsPath) ? JSON.parse(readFileSync(metroCreditsPath, "utf8")) : {};
  const outDir = join(here, "..", "app", "photos", "_metros");
  mkdirSync(outDir, { recursive: true });
  let ok = 0;
  const failed = [];
  for (const metroId of Object.keys(districtsByMetro)) {
    if (metroCredits[metroId] && existsSync(join(outDir, `${metroId}.jpg`))) { ok++; continue; }
    const metro = metroById[metroId];
    const article = overrides[`_metro/${metroId}`]?.article ?? `${metro.name.split("–")[0].trim()}, ${metro.state === "DC" ? "D.C." : metro.state}`;
    try {
      const page = await api("en.wikipedia.org", { action: "query", titles: article, prop: "pageimages|images", piprop: "name", imlimit: "30", redirects: "1" });
      const p = page.query?.pages?.[0];
      const names = [p?.pageimage ? `File:${p.pageimage}` : null, ...(p?.images ?? []).map((i) => i.title)].filter(Boolean).filter((t) => !SKIP.test(t)).slice(0, 20);
      if (!names.length) throw new Error("no images on article");
      await sleep(700);
      const info = await api("commons.wikimedia.org", { action: "query", titles: names.join("|"), prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiurlwidth: String(WIDTH) });
      const norm = Object.fromEntries((info.query?.normalized ?? []).map((n) => [n.to, n.from]));
      const byTitle = Object.fromEntries((info.query?.pages ?? []).map((pg) => [norm[pg.title] ?? pg.title, pg]));
      const chosen = names.map((t) => byTitle[t]).map((pg) => {
        const ii = pg?.imageinfo?.[0];
        if (!ii || !/^image\/(jpeg|png)$/.test(ii.mime)) return null;
        if (ii.width < 1400 || ii.width / ii.height < 1.5) return null; // wide skyline shots only
        if (!FREE.test(stripHtml(ii.extmetadata?.LicenseShortName?.value))) return null;
        return { pg, ii };
      }).find(Boolean);
      if (!chosen) throw new Error("no wide free photo");
      const { pg, ii } = chosen;
      const step = [1280, 1920, 2560].find((w) => w >= Math.ceil((ii.width / ii.height) * (H + 10))) ?? 2560;
      const url = step < ii.width ? ii.thumburl.replace(/\/\d+px-/, `/${step}px-`) : ii.url;
      let res = await get(url);
      if (!res.ok) res = await get(ii.url);
      if (!res.ok) throw new Error(`download ${res.status}`);
      const out = join(outDir, `${metroId}.jpg`);
      const tmp = out + ".src";
      writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
      const wide = ii.width / ii.height > WIDTH / H;
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "75", ...(wide ? ["--resampleHeight", String(H)] : ["--resampleWidth", String(WIDTH)]), tmp, "--out", out], { stdio: "ignore" });
      execFileSync("sips", ["--cropToHeightWidth", String(H), String(WIDTH), out], { stdio: "ignore" });
      execFileSync("rm", [tmp]);
      metroCredits[metroId] = {
        file: pg.title, page: ii.descriptionurl, artist: stripHtml(ii.extmetadata?.Artist?.value).slice(0, 120) || "Unknown",
        license: stripHtml(ii.extmetadata?.LicenseShortName?.value), license_url: ii.extmetadata?.LicenseUrl?.value ?? "", source_article: article,
      };
      writeFileSync(metroCreditsPath, JSON.stringify(metroCredits, null, 2) + "\n");
      ok++;
      console.log(`✓ ${metroId}  ${pg.title}  [${metroCredits[metroId].license}]`);
    } catch (e) {
      failed.push(`${metroId}: ${e.message}`);
      console.log(`✗ ${metroId}  ${e.message}`);
    }
    await sleep(1200);
  }
  console.log(`\nMetro photos: ${ok} ok, ${failed.length} failed`);
  if (failed.length) console.log(failed.join("\n"));
}
