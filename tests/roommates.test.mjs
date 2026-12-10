import { test } from "node:test";
import assert from "node:assert/strict";
import { blankListing, cleanListing, listingErrors } from "../app/survey.js";
import { matchScore, rankRoommates, ROOMMATE_FACTORS } from "../app/scoring.js";
import { DISTRICTS } from "./districts.mjs";

const ids = DISTRICTS.seattle.map((d) => d.id);
const listing = (patch = {}) => ({ ...blankListing({ rent_budget: 2000 }), districts: ["ballard", "fremont"], move_month: "2026-06", ...patch });

test("an identical listing scores 100 and the breakdown adds up", () => {
  const me = listing();
  const { score, factors } = matchScore(me, me);
  assert.equal(Math.round(score), 100);
  for (const f of factors) assert.ok(ROOMMATE_FACTORS[f.key] && f.reason);
  assert.ok(Math.abs(factors.reduce((a, f) => a + f.points, 0) - score) < 1e-9);
});

test("clashing habits, budgets and areas score lower than close ones", () => {
  const me = listing();
  const close = listing({ districts: ["ballard"], budget: me.budget + 50, move_month: "2026-06" });
  const clash = listing({ districts: ["bellevue"], budget: me.budget * 2, move_month: "2027-06", smoking: "yes", pets: "none", tidiness: "relaxed", guests: "often" });
  assert.ok(matchScore(me, close).score > matchScore(me, clash).score + 25);
  assert.match(matchScore(me, clash).factors.find((f) => f.key === "lifestyle").reason, /Differs on/);
  assert.equal(matchScore(me, clash).factors.find((f) => f.key === "area").reason, "No neighborhoods in common");
});

test("pets: having pets and wanting none is the worst case", () => {
  const me = listing({ pets: "has" });
  assert.ok(matchScore(me, listing({ pets: "none" })).score < matchScore(me, listing({ pets: "fine" })).score);
});

test("ranking sorts by score, and without a listing of your own shows everyone unscored", () => {
  const me = listing();
  const others = [
    { id: "a", listing: listing({ districts: ["bellevue"], budget: 3000, handle: "A" }) },
    { id: "b", listing: listing({ handle: "B" }) },
  ];
  const ranked = rankRoommates(others, me);
  assert.deepEqual(ranked.map((r) => r.id), ["b", "a"]);
  assert.ok(ranked[0].score > ranked[1].score);
  const anon = rankRoommates(others, null);
  assert.ok(anon.every((r) => r.score === null));
});

test("listings from other people are cleaned before use", () => {
  const dirty = cleanListing({
    handle: "x".repeat(200), budget: 999999, move_month: "whenever", districts: ["ballard", "evil", 7],
    pets: "dragons", smoking: true, contact: "a@b.c", note: "n".repeat(500), extra: "<script>",
  }, ids);
  assert.equal(dirty.handle.length, 40);
  assert.equal(dirty.budget, 5000);
  assert.equal(dirty.move_month, "");
  assert.deepEqual(dirty.districts, ["ballard"]);
  assert.equal(dirty.pets, "fine");
  assert.equal(dirty.smoking, "no");
  assert.equal(dirty.note.length, 140);
  assert.equal(dirty.extra, undefined);
  assert.equal(cleanListing(null, ids).handle, "Someone");
});

test("a listing needs a name, a neighborhood and a month", () => {
  assert.deepEqual(listingErrors(listing({ handle: "Sam" })), []);
  assert.deepEqual(listingErrors({ ...listing(), handle: "  " }), ["Add a name or handle."]);
  // cleanListing gives other people's rows a fallback name, so only the other two apply
  assert.deepEqual(listingErrors(cleanListing({}, ids)), ["Pick at least one neighborhood.", "Pick a move-in month."]);
});
