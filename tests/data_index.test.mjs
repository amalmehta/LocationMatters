import { test } from "node:test";
import assert from "node:assert/strict";
import { METROS, DISTRICT_INDEX, DATA_STATS } from "../app/data.js";
import { DISTRICTS } from "./districts.mjs";

// The app shows counts, shortlist names and coverage figures without loading any
// city's neighborhoods. If the index drifts from the files, it shows lies.
test("the district index matches the per-city files exactly", () => {
  assert.deepEqual(Object.keys(DISTRICT_INDEX).sort(), Object.keys(DISTRICTS).sort());
  for (const [metro, list] of Object.entries(DISTRICTS)) {
    const entry = DISTRICT_INDEX[metro];
    assert.equal(entry.count, list.length, `${metro} count`);
    assert.deepEqual(entry.names, Object.fromEntries(list.map((d) => [d.id, d.name])), `${metro} names`);
  }
});

test("coverage stats are the real totals", () => {
  const all = Object.values(DISTRICTS).flat();
  assert.deepEqual(DATA_STATS, {
    metros_with_districts: Object.keys(DISTRICTS).length,
    districts: all.length,
    with_photo: all.filter((d) => d.photo).length,
    located: all.filter((d) => d.coords).length,
  });
});

test("every city the metro list links to has a district file", () => {
  for (const m of METROS.filter((m) => m.has_districts)) {
    assert.ok(DISTRICTS[m.id]?.length, `${m.id} has neighborhoods`);
  }
  // and nothing claims neighborhoods it does not have
  for (const m of METROS.filter((m) => !m.has_districts)) {
    assert.equal(DISTRICT_INDEX[m.id], undefined, m.id);
  }
});
