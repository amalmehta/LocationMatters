import { test } from "node:test";
import assert from "node:assert/strict";
import { METROS } from "../app/data.js";
import { DISTRICTS } from "./districts.mjs";
import { rankMetros, rankDistricts, searchMetros, COMPARE_ROWS } from "../app/scoring.js";
import { defaultSurvey, defaultDistrictSurvey, FACTORS, DISTRICT_FACTORS } from "../app/survey.js";

const survey = (patch = {}) => {
  const base = defaultSurvey();
  return { ...base, ...patch, weights: { ...base.weights, ...(patch.weights ?? {}) } };
};
const rankOf = (result, id) => result.ranked.find((r) => r.metro.id === id)?.rank;

test("ranks every metro with scores in 0..100 and a breakdown", () => {
  const { ranked, excluded } = rankMetros(METROS, survey());
  assert.equal(ranked.length + excluded.length, 150);
  assert.ok(ranked.length >= 10);
  for (const r of ranked) {
    assert.ok(r.score >= 0 && r.score <= 100, `${r.metro.id} score ${r.score}`);
    assert.ok(r.factors.length > 0);
    for (const f of r.factors) assert.ok(FACTORS[f.key] && typeof f.reason === "string" && f.reason.length);
    const sum = r.factors.reduce((a, f) => a + f.points, 0);
    assert.ok(Math.abs(sum - r.score) < 1e-9, "factor points add up to the score");
  }
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].score >= ranked[i].score);
});

test("is deterministic", () => {
  const a = rankMetros(METROS, survey()).ranked.map((r) => r.metro.id);
  const b = rankMetros(METROS, survey()).ranked.map((r) => r.metro.id);
  assert.deepEqual(a, b);
});

test("raising affordability importance lifts cheap metros over expensive ones", () => {
  const base = { rent_budget: 1200, weights: { affordability: 1 } };
  const low = rankMetros(METROS, survey(base));
  const high = rankMetros(METROS, survey({ ...base, weights: { affordability: 3 } }));
  assert.ok(rankOf(high, "san_francisco") > rankOf(low, "san_francisco"), "SF falls");
  assert.ok(rankOf(high, "wichita") < rankOf(low, "wichita"), "Wichita rises");
});

test("zero importance removes a factor from every breakdown", () => {
  const { ranked } = rankMetros(METROS, survey({ weights: { climate: 0 } }));
  assert.ok(ranked.every((r) => !r.factors.some((f) => f.key === "climate")));
});

test("snow lovers and snow haters get opposite climates", () => {
  const lovers = rankMetros(METROS, survey({ snow: "love", temperature: "cold", weights: { climate: 3 } })).ranked;
  const haters = rankMetros(METROS, survey({ snow: "avoid", temperature: "warm", weights: { climate: 3 } })).ranked;
  assert.ok(rankOf({ ranked: lovers }, "syracuse") < rankOf({ ranked: haters }, "syracuse"));
  assert.ok(rankOf({ ranked: haters }, "miami") < rankOf({ ranked: lovers }, "miami"));
});

test("dealbreakers rule metros out with a reason", () => {
  const { ranked, excluded } = rankMetros(METROS, survey({ exclude_regions: ["Northeast"], coast: "must" }));
  assert.ok(ranked.every((r) => r.metro.region !== "Northeast" && r.metro.location.coastal));
  assert.ok(excluded.every((e) => typeof e.reason === "string"));
  const strict = rankMetros(METROS, survey({ strict_budget: true, rent_budget: 1000 }));
  assert.ok(strict.ranked.every((r) => r.metro.cost.rent_1br <= 1100));
});

test("remote workers care less about local industry than on-site workers", () => {
  const onsite = rankMetros(METROS, survey({ work_mode: "onsite", industry: "energy", weights: { career: 3 } }));
  const remote = rankMetros(METROS, survey({ work_mode: "remote", industry: "energy", weights: { career: 3 } }));
  assert.ok(rankOf(onsite, "houston") < rankOf(remote, "houston"));
});

test("every district set ranks with breakdowns, and pace changes the order", () => {
  const metroSurvey = survey();
  for (const [metro, list] of Object.entries(DISTRICTS)) {
    const ranked = rankDistricts(list, defaultDistrictSurvey(metroSurvey));
    assert.equal(ranked.length, list.length, metro);
    for (const r of ranked) {
      assert.ok(r.score >= 0 && r.score <= 100);
      for (const f of r.factors) assert.ok(DISTRICT_FACTORS[f.key]);
    }
  }
  const base = defaultDistrictSurvey(metroSurvey);
  const lively = rankDistricts(DISTRICTS.new_york, { ...base, pace: "lively", weights: { ...base.weights, energy: 3 } });
  const quiet = rankDistricts(DISTRICTS.new_york, { ...base, pace: "quiet", weights: { ...base.weights, energy: 3 } });
  const pos = (list, id) => list.findIndex((r) => r.district.id === id);
  assert.ok(pos(lively, "east_village") < pos(quiet, "east_village"));
  assert.ok(pos(quiet, "park_slope") < pos(lively, "park_slope"));
});

test("every metro with district data has a full set of neighborhoods", () => {
  const withDistricts = METROS.filter((m) => m.has_districts).map((m) => m.id);
  assert.equal(withDistricts.length, 45);
  for (const id of ["san_francisco", "new_york", "philadelphia", "nashville", "san_jose", "detroit", "new_orleans", "boulder"]) assert.ok(withDistricts.includes(id), id);
  for (const [metro, list] of Object.entries(DISTRICTS)) {
    assert.ok(list.length >= 10, `${metro} has ${list.length} districts`);
    assert.equal(new Set(list.map((d) => d.id)).size, list.length, `${metro} ids are unique`);
  }
  // the ten original metros went deeper
  for (const id of ["san_francisco", "new_york", "chicago", "miami"]) assert.ok(DISTRICTS[id].length >= 24, `${id} depth`);
});

test("search finds a metro anywhere in the results, ruled-out ones included", () => {
  const result = rankMetros(METROS, survey({ exclude_regions: ["Northeast"] }));
  const hit = searchMetros(result, "seattle");
  assert.equal(hit.ranked.length, 1);
  assert.equal(hit.ranked[0].metro.id, "seattle");
  assert.ok(hit.ranked[0].rank >= 1);
  const ruledOut = searchMetros(result, "boston");
  assert.equal(ruledOut.ranked.length, 0);
  assert.equal(ruledOut.excluded[0].metro.id, "boston");
  assert.match(ruledOut.excluded[0].reason, /Northeast/);
  assert.equal(searchMetros(result, "x"), null, "one letter is not a search");
  assert.deepEqual(searchMetros(result, "zzzz"), { query: "zzzz", ranked: [], excluded: [] });
});

test("compare rows render for any metro", () => {
  const { ranked } = rankMetros(METROS, survey());
  for (const r of [ranked[0], ranked.at(-1)]) {
    for (const row of COMPARE_ROWS) {
      const v = row.get(r);
      assert.ok(v !== undefined && v !== null && String(v).length, `${row.label} empty`);
    }
  }
});
