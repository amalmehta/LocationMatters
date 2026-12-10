import { test } from "node:test";
import assert from "node:assert/strict";
import { METROS } from "../app/data.js";
import { DISTRICTS } from "./districts.mjs";
import { rankDistricts } from "../app/scoring.js";
import { defaultDistrictSurvey } from "../app/survey.js";
import { rentFor, placeSlug, slug, searchLinks, stillToFilter, BED_OPTIONS, MUST_HAVES } from "../app/listings.js";

const seattle = METROS.find((m) => m.id === "seattle");
const capitolHill = DISTRICTS.seattle.find((d) => d.id === "capitol_hill");

test("rent scales with the size of place and stays round", () => {
  assert.equal(rentFor(capitolHill, "one"), capitolHill.rent_1br);
  assert.ok(rentFor(capitolHill, "studio") < capitolHill.rent_1br);
  assert.ok(rentFor(capitolHill, "two") > capitolHill.rent_1br);
  assert.ok(rentFor(capitolHill, "three") > rentFor(capitolHill, "two"));
  for (const beds of Object.keys(BED_OPTIONS)) assert.equal(rentFor(capitolHill, beds) % 25, 0, beds);
  assert.equal(rentFor(capitolHill, "nonsense"), capitolHill.rent_1br, "an unknown size is a 1-bed");
});

test("wanting more space can price a neighborhood out", () => {
  const base = { ...defaultDistrictSurvey(), rent_budget: 2300, weights: { budget: 3 } };
  const one = rankDistricts([capitolHill], { ...base, beds: "one" })[0];
  const three = rankDistricts([capitolHill], { ...base, beds: "three" })[0];
  assert.ok(three.score < one.score, `${three.score} < ${one.score}`);
  assert.match(three.factors.find((f) => f.key === "budget").reason, /3\+ bedrooms/);
});

test("slugs survive the awkward neighborhood names", () => {
  assert.equal(placeSlug("Greenwood / Phinney Ridge"), "greenwood");
  assert.equal(placeSlug("Shaw (U Street)"), "shaw");
  assert.equal(placeSlug("Hell's Kitchen"), "hell-s-kitchen");
  assert.equal(slug("Washington DC"), "washington-dc");
});

test("every link is a plain https search URL carrying the answers", () => {
  const survey = { ...defaultDistrictSurvey(), beds: "two", rent_budget: 2500 };
  const links = searchLinks(seattle, capitolHill, survey);
  assert.deepEqual(links.map((l) => l.site), ["Apartments.com", "Zillow", "HotPads"]);
  for (const l of links) {
    const url = new URL(l.url);
    assert.equal(url.protocol, "https:");
    assert.ok(!/undefined|NaN|\[object/.test(l.url), l.url);
  }
  assert.match(links[0].url, /capitol-hill-seattle-wa\/2-bedrooms-under-2500/);
  assert.equal(links[1].url, "https://www.zillow.com/capitol-hill-seattle-wa/rentals/");
  assert.match(links[2].url, /beds=2&price=0-2500/);
});

test("a studio asks for studios, not zero bedrooms", () => {
  const [apartments] = searchLinks(seattle, capitolHill, { beds: "studio", rent_budget: 1800 });
  assert.match(apartments.url, /\/studios-under-1800\//);
});

test("links hold up for every neighborhood in the dataset", () => {
  for (const [metroId, list] of Object.entries(DISTRICTS)) {
    const metro = METROS.find((m) => m.id === metroId);
    for (const d of list) {
      for (const { url } of searchLinks(metro, d, { beds: "one", rent_budget: 2000 })) {
        assert.doesNotThrow(() => new URL(url), `${metroId}/${d.id}`);
        assert.ok(!url.includes("//undefined"), url);
        assert.ok(!/\/-|-\//.test(new URL(url).pathname.replace(/^\/|\/$/g, "")), `empty slug part: ${url}`);
      }
    }
  }
});

test("what a URL cannot carry is listed for the reader", () => {
  const wants = stillToFilter({ home_type: "house", must_haves: ["laundry", "pets", "bogus"] });
  assert.deepEqual(wants, ["House or townhouse", MUST_HAVES.laundry, MUST_HAVES.pets]);
  assert.deepEqual(stillToFilter({ home_type: "any", must_haves: [] }), []);
  assert.deepEqual(stillToFilter({}), []);
});
