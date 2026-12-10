import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeProfile, mergeSurvey, defaultSurvey, profilePrompt, applyNotes, prioritiesFromWeights, notesPrompt, INDUSTRIES, SENIORITY, WORK_MODES } from "../app/survey.js";

test("keeps a well-formed profile", () => {
  const p = normalizeProfile({
    headline: "Staff data engineer, fintech", industry: "finance", seniority: "senior",
    work_mode: "remote", skills: ["Python", "Spark"], summary: "Can work remotely.",
  });
  assert.deepEqual(p, {
    headline: "Staff data engineer, fintech", industry: "finance", seniority: "senior",
    work_mode: "remote", skills: ["Python", "Spark"], summary: "Can work remotely.",
  });
});

test("repairs messy or invalid model output", () => {
  const p = normalizeProfile({ industry: "Tech", seniority: "SENIOR", work_mode: "On-site", skills: ["a", "", 3, "b"], headline: 42 });
  assert.equal(p.industry, "tech");
  assert.equal(p.seniority, "senior");
  assert.equal(p.work_mode, "onsite");
  assert.deepEqual(p.skills, ["a", "b"]);
  assert.equal(p.headline, "Your profile");
});

test("falls back to valid values for garbage", () => {
  for (const raw of [null, undefined, "text", [], { industry: "astrology", seniority: "wizard", work_mode: "moon" }]) {
    const p = normalizeProfile(raw);
    assert.ok(INDUSTRIES[p.industry] && SENIORITY[p.seniority] && WORK_MODES[p.work_mode]);
    assert.ok(Array.isArray(p.skills));
  }
});

test("caps skill count and field length", () => {
  const p = normalizeProfile({ skills: Array.from({ length: 20 }, (_, i) => "skill " + i), summary: "x".repeat(1000) });
  assert.equal(p.skills.length, 8);
  assert.equal(p.summary.length, 280);
});

test("mergeSurvey fills gaps from defaults without losing saved answers", () => {
  const defaults = defaultSurvey();
  const merged = mergeSurvey({ rent_budget: 1500, weights: { climate: 0 } }, defaults);
  assert.equal(merged.rent_budget, 1500);
  assert.equal(merged.weights.climate, 0);
  assert.equal(merged.weights.affordability, defaults.weights.affordability);
  assert.equal(merged.temperature, defaults.temperature);
  assert.equal(mergeSurvey(null, defaults), defaults);
});

test("profile prompt lists allowed values and truncates long resumes", () => {
  const prompt = profilePrompt("r".repeat(50000));
  for (const k of Object.keys(INDUSTRIES)) assert.ok(prompt.includes(`"${k}"`));
  assert.ok(prompt.length < 22000);
});

test("free-text notes only change valid fields, and say what changed", () => {
  const base = defaultSurvey();
  const { survey, changes, unhandled } = applyNotes({
    temperature: "warm", snow: "avoid", city_size: "mid", coast: "must",
    hazards: ["cold", "not-a-hazard"], exclude_regions: ["Midwest", "Atlantis"],
    rent_budget: 99999, politics: "-1", priorities: ["affordability", "climate", "career", "taxes"],
    industry: "wizardry", unhandled: ["within 3 hours of Chicago"],
  }, base);
  assert.equal(survey.temperature, "warm");
  assert.equal(survey.city_size, "mid");
  assert.equal(survey.coast, "must");
  assert.deepEqual(survey.hazards, ["cold"]);
  assert.deepEqual(survey.exclude_regions, ["Midwest"]);
  assert.equal(survey.rent_budget, base.rent_budget, "out-of-range budget ignored");
  assert.equal(survey.industry, base.industry, "unknown industry ignored");
  assert.deepEqual(prioritiesFromWeights(survey.weights), ["affordability", "career", "climate"]);
  assert.ok(changes.length >= 5 && changes.every((c) => typeof c === "string"));
  assert.deepEqual(unhandled, ["within 3 hours of Chicago"]);
});

test("notes with nothing usable leave the survey alone", () => {
  const base = defaultSurvey();
  for (const raw of [null, "text", {}, { bogus: 1 }, { hazards: [] }]) {
    const { survey, changes } = applyNotes(raw, base);
    assert.deepEqual(survey, { ...base, weights: { ...base.weights } });
    assert.deepEqual(changes, []);
  }
});
