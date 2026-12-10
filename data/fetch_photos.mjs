// Downloads one freely licensed photo per district from Wikimedia Commons.
// Source per district: data/photo_sources.json ({article} lead image, or a pinned {file}).
// Writes app/photos/<metro>/<id>.jpg and data/photo_credits.json.
// Run: node data/fetch_photos.mjs [--only metro/id,...] [--force]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const photosDir = join(here, "..", "app", "photos");
const creditsPath = join(here, "photo_credits.json");
const UA = "LocationMatters/0.1 (personal relocation-planning project)";
const WIDTH = 800;
const FREE = /^(cc[ -]?by(-sa)?( \d\.\d)?|cc0|public domain|pd\b|cc[ -]?zero)/i;
const SKIP_NAME = /(map|locator|logo|wordmark|seal|flag|crest|badge|poster|coat[_ ]of[_ ]arms|diagram|chart|icon|\.svg$|\.tif)/i;

const args = process.argv.slice(2);
const force = args.includes("--force");
const onlyArg = args[args.indexOf("--only") + 1];
const only = args.includes("--only") && onlyArg ? new Set(onlyArg.split(",")) : null;

const metrosJson = JSON.parse(readFileSync(join(here, "metros.json"), "utf8")).metros;
const metroNames = Object.fromEntries(metrosJson.map((m) => [m.id, m.name]));
const metroStates = Object.fromEntries(metrosJson.map((m) => [m.id, m.state]));
const STATE_NAMES = {
  AL: "Alabama", AZ: "Arizona", CA: "California", CO: "Colorado", CT: "Connecticut", DC: "Washington, D.C.",
  FL: "Florida", GA: "Georgia", IL: "Illinois", MA: "Massachusetts", MD: "Maryland", MN: "Minnesota",
  MO: "Missouri", NC: "North Carolina", NJ: "New Jersey", NY: "New York", OH: "Ohio", OR: "Oregon",
  PA: "Pennsylvania", TN: "Tennessee", TX: "Texas", UT: "Utah", VA: "Virginia", WA: "Washington",
};
const overrides = JSON.parse(readFileSync(join(here, "photo_sources.json"), "utf8"));

// Work list: every district in data/districts, using an override when there is one.
const sources = {};
for (const f of readdirSync(join(here, "districts")).filter((f) => f.endsWith(".json")).sort()) {
  const d = JSON.parse(readFileSync(join(here, "districts", f), "utf8"));
  const metroName = metroNames[d.metro_id] ?? d.metro_id;
  for (const district of d.districts) {
    const key = `${d.metro_id}/${district.id}`;
    const plain = district.name.split(" / ")[0].replace(/\s*\(.*\)/, "").trim();
    const city = metroName.split("–")[0].replace(/\s*\(.*\)/, "").trim();
    sources[key] = overrides[key] ?? { name: plain, city, state: STATE_NAMES[metroStates[d.metro_id]] ?? "" };
  }
}
const credits = existsSync(creditsPath) ? JSON.parse(readFileSync(creditsPath, "utf8")) : {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA } });
    if (res.status !== 429 && res.status < 500) return res;
    const wait = Number(res.headers.get("retry-after")) * 1000 || 5000 * 2 ** attempt;
    console.log(`  … ${res.status}, waiting ${Math.round(wait / 1000)}s`);
    await sleep(wait);
  }
  throw new Error("rate limited, gave up");
}
async function api(host, params) {
  const res = await get(`https://${host}/w/api.php?` + new URLSearchParams({ format: "json", formatversion: "2", maxlag: "5", ...params }));
  if (!res.ok) throw new Error(`${host} ${res.status}`);
  return res.json();
}
const stripHtml = (s = "") => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

async function commonsInfos(fileTitles) {
  const data = await api("commons.wikimedia.org", {
    action: "query", titles: fileTitles.join("|"), prop: "imageinfo", iiprop: "url|mime|extmetadata|size", iiurlwidth: String(WIDTH),
  });
  const norm = Object.fromEntries((data.query.normalized ?? []).map((n) => [n.to, n.from]));
  const byTitle = Object.fromEntries(data.query.pages.map((p) => [norm[p.title] ?? p.title, p]));
  return fileTitles.map((t) => toInfo(byTitle[t]));
}

function toInfo(page) {
  if (!page || page.missing || !page.imageinfo) return null; // not on Commons (e.g. local non-free file)
  const ii = page.imageinfo[0];
  const meta = ii.extmetadata ?? {};
  return {
    file: page.title,
    mime: ii.mime,
    width: ii.width,
    height: ii.height,
    thumb: ii.thumburl,
    url: ii.url,
    page: ii.descriptionurl,
    license: stripHtml(meta.LicenseShortName?.value),
    license_url: meta.LicenseUrl?.value ?? "",
    artist: stripHtml(meta.Artist?.value) || "Unknown",
  };
}

async function candidates(src) {
  if (src.file) return [src.file.startsWith("File:") ? src.file : `File:${src.file}`];
  if (!src.article) {
    src.article = await findArticle(src);
    if (!src.article) return [];
    await sleep(500);
  }
  const out = [];
  // Lead image first, then other images used in the article as fallbacks.
  const data = await api("en.wikipedia.org", { action: "query", titles: src.article, prop: "pageimages|images", piprop: "name", imlimit: "40", redirects: "1" });
  const page = data.query.pages[0];
  if (page?.pageimage) out.push(`File:${page.pageimage}`);
  for (const im of page?.images ?? []) if (!out.includes(im.title)) out.push(im.title);
  return out;
}

// Exact titles first ("Fishtown, Philadelphia"), then a title-restricted search.
// Never accept an article whose title doesn't contain the district's name.
async function findArticle(src) {
  const { name, city, state } = src;
  const guesses = [`${name}, ${city}`, `${name}, ${state}`, `${name}, ${city}, ${state}`, name];
  const data = await api("en.wikipedia.org", { action: "query", titles: guesses.join("|"), prop: "categories", cllimit: "max", redirects: "1" });
  const byTitle = new Map((data.query?.pages ?? []).map((p) => [p.title.toLowerCase(), p]));
  const normalized = Object.fromEntries((data.query?.normalized ?? []).map((n) => [n.from.toLowerCase(), n.to.toLowerCase()]));
  for (const guess of guesses) {
    const page = byTitle.get(normalized[guess.toLowerCase()] ?? guess.toLowerCase());
    if (!page || page.missing) continue;
    const cats = (page.categories ?? []).map((c) => c.title).join(" ");
    if (/Disambiguation/i.test(cats)) continue;
    return page.title;
  }
  await sleep(400);
  const found = await api("en.wikipedia.org", { action: "query", list: "search", srsearch: `intitle:"${name}" ${city}`, srlimit: "5", srnamespace: "0" });
  const hit = (found.query?.search ?? []).find((r) => r.title.toLowerCase().includes(name.toLowerCase()));
  return hit?.title ?? null;
}

function acceptable(info) {
  if (!info || !/^image\/(jpeg|png)$/.test(info.mime)) return false;
  if (SKIP_NAME.test(info.file)) return false;
  if (info.width < 900 || info.width < info.height) return false; // landscape, large enough to crop cleanly
  return FREE.test(info.license);
}

const results = { ok: [], failed: [] };
for (const [key, src] of Object.entries(sources)) {
  if (key.startsWith("_") || (only && !only.has(key))) continue;
  const [metro, id] = key.split("/");
  const outFile = join(photosDir, metro, `${id}.jpg`);
  if (!force && credits[key] && existsSync(outFile)) { results.ok.push(key); continue; }
  try {
    const titles = (await candidates(src)).filter((t) => !SKIP_NAME.test(t)).slice(0, 25);
    await sleep(1000);
    let chosen = titles.length ? (await commonsInfos(titles)).find(acceptable) ?? null : null;
    if (!chosen && src.name) {
      // Fall back to searching Commons itself for photos of the place.
      await sleep(600);
      const found = await api("commons.wikimedia.org", {
        action: "query", list: "search", srsearch: `"${src.name}" ${src.city} filetype:bitmap`, srlimit: "15", srnamespace: "6",
      });
      const words = src.name.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
      const hits = (found.query?.search ?? []).map((r) => r.title)
        .filter((t) => !SKIP_NAME.test(t) && (!words.length || words.some((w) => t.toLowerCase().includes(w))));
      if (hits.length) {
        await sleep(600);
        chosen = (await commonsInfos(hits)).find(acceptable) ?? null;
      }
    }
    if (!chosen) throw new Error("no free landscape photo found");
    // Wide sources need a larger standard thumbnail step so the height still covers 533px.
    const needW = Math.ceil((chosen.width / chosen.height) * 540);
    const step = [960, 1280, 1920, 2560].find((w) => w >= needW) ?? 2560;
    // A thumbnail wider than the original is rejected, so take the original file in that case.
    const thumbUrl = needW <= WIDTH || chosen.width <= WIDTH ? chosen.thumb
      : step < chosen.width ? chosen.thumb.replace(/\/\d+px-/, `/${step}px-`)
      : chosen.url;
    let res = await get(thumbUrl);
    if (!res.ok && thumbUrl !== chosen.url) res = await get(chosen.url);
    if (!res.ok) throw new Error(`download ${res.status}`);
    mkdirSync(dirname(outFile), { recursive: true });
    const tmp = outFile + ".src";
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
    // Normalize to an 800x533 (3:2) JPEG with macOS sips: scale to cover, then center-crop.
    const h = Math.round((WIDTH * 2) / 3);
    const wide = chosen.width / chosen.height > WIDTH / h;
    const resize = wide ? ["--resampleHeight", String(h)] : ["--resampleWidth", String(WIDTH)];
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "78", ...resize, tmp, "--out", outFile], { stdio: "ignore" });
    execFileSync("sips", ["--cropToHeightWidth", String(h), String(WIDTH), outFile], { stdio: "ignore" });
    execFileSync("rm", [tmp]);
    credits[key] = {
      file: chosen.file, page: chosen.page, artist: chosen.artist.slice(0, 120),
      license: chosen.license, license_url: chosen.license_url, source_article: src.article ?? null, searched: !overrides[key],
    };
    results.ok.push(key);
    console.log(`✓ ${key}  ${chosen.file}  [${chosen.license}]`);
  } catch (e) {
    results.failed.push(`${key}: ${e.message}`);
    console.log(`✗ ${key}  ${e.message}`);
  }
  writeFileSync(creditsPath, JSON.stringify(credits, null, 2) + "\n");
  await sleep(1500);
}
console.log(`\n${results.ok.length} ok, ${results.failed.length} failed`);
if (results.failed.length) console.log(results.failed.join("\n"));
