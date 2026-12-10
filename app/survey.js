// Survey questions, defaults, the example profile, and profile normalization.
// Pure module: no DOM, no platform calls, so it runs under `node --test`.

import { BED_OPTIONS, HOME_TYPES, MUST_HAVES } from "./listings.js";

export const MOVE_IN = {
  soon: "Within a month",
  season: "One to three months",
  later: "Later / flexible",
};

export const INDUSTRIES = {
  tech: "Tech & software",
  finance: "Finance & insurance",
  healthcare: "Healthcare & life sciences",
  education: "Education & research",
  government: "Government, defense & policy",
  manufacturing: "Manufacturing & engineering",
  hospitality: "Hospitality, retail & arts",
  energy: "Energy & natural resources",
};

export const SENIORITY = { entry: "Entry level", mid: "Mid level", senior: "Senior", lead: "Lead / manager", exec: "Executive" };
export const WORK_MODES = { remote: "Fully remote", hybrid: "Hybrid", onsite: "On-site" };

export const REGIONS = ["West", "Mountain", "Southwest", "Midwest", "South", "Southeast", "Northeast"];

export const HAZARDS = {
  heat: "Extreme heat", cold: "Harsh cold", hurricane: "Hurricanes", flood: "Flooding",
  wildfire: "Wildfire & smoke", earthquake: "Earthquakes", tornado: "Tornadoes", drought: "Drought",
};

export const HOBBIES = {
  hiking: { label: "Hiking & camping", group: "outdoors" },
  skiing: { label: "Skiing & snowboarding", group: "outdoors" },
  beach: { label: "Beach days", group: "outdoors" },
  water: { label: "Boating, surfing & paddling", group: "outdoors" },
  cycling: { label: "Cycling & running", group: "outdoors" },
  live_music: { label: "Live music", group: "lifestyle" },
  arts: { label: "Museums, theater & arts", group: "lifestyle" },
  dining: { label: "Restaurants & food scene", group: "lifestyle" },
  nightlife: { label: "Bars & nightlife", group: "lifestyle" },
  sports: { label: "Pro sports", group: "lifestyle" },
};

// Importance sliders, 0 = ignore .. 3 = essential. Order is display order.
export const FACTORS = {
  affordability: "Affordability",
  career: "Career fit",
  climate: "Climate",
  lifestyle: "Hobbies & culture",
  outdoors: "Outdoor access",
  getting_around: "Getting around",
  community: "Political climate",
  hazards: "Natural hazard risk",
  size: "City size",
  taxes: "State income tax",
  travel: "Airport access",
};

// Each question: id, section, label, type, options (value -> label), help.
export const METRO_QUESTIONS = [
  { id: "rent_budget", section: "Money", label: "Most you'd pay for a 1-bedroom", type: "number", unit: "$/mo", min: 600, max: 6000, step: 50 },
  { id: "housing", section: "Money", label: "Within five years, do you plan to", type: "choice", options: { rent: "Keep renting", buy: "Buy a home" } },
  { id: "work_mode", section: "Work", label: "How you'll work", type: "choice", options: WORK_MODES, help: "Remote workers can live almost anywhere; on-site work needs local jobs in your industry." },
  { id: "industry", section: "Work", label: "Your industry", type: "select", options: INDUSTRIES },
  { id: "temperature", section: "Climate", label: "Weather you like best", type: "choice", options: { warm: "Warm all year", mild: "Mild, never extreme", seasons: "Four real seasons", cold: "Cool or cold" } },
  { id: "snow", section: "Climate", label: "Snow", type: "choice", options: { avoid: "Avoid it", ok: "Some is fine", love: "Bring it on" } },
  { id: "sun", section: "Climate", label: "Gray skies", type: "choice", options: { need_sun: "I need sunshine", neutral: "Don't mind clouds" } },
  { id: "hobbies", section: "Lifestyle", label: "What you do for fun", type: "multi", options: Object.fromEntries(Object.entries(HOBBIES).map(([k, v]) => [k, v.label])) },
  { id: "transport", section: "Lifestyle", label: "Getting around", type: "choice", options: { car_free: "Live without a car", some: "Drive sometimes", car: "Drive everywhere" } },
  { id: "city_size", section: "Lifestyle", label: "City size", type: "choice", options: { small: "Small city (under 500K)", mid: "Mid-size (0.5–2.5M)", large: "Big metro (2.5M+)", any: "No preference" } },
  { id: "coast", section: "Lifestyle", label: "Near the coast", type: "choice", options: { must: "Must be coastal", nice: "Nice to have", any: "Doesn't matter" }, help: "Ocean, Gulf or Great Lakes shoreline." },
  { id: "politics", section: "Community", label: "Local political climate", type: "choice", options: { any: "No preference", "-2": "Strongly progressive", "-1": "Leans progressive", "0": "Mixed", "1": "Leans conservative", "2": "Strongly conservative" } },
  { id: "hazards", section: "Risks", label: "Hazards you'd rather avoid", type: "multi", options: HAZARDS },
  { id: "exclude_regions", section: "Dealbreakers", label: "Regions to rule out", type: "multi", options: Object.fromEntries(REGIONS.map((r) => [r, r])) },
  { id: "notes", section: "Dealbreakers", label: "Anything else — preferences and non-negotiables", type: "text", placeholder: "e.g. must be within a 3-hour flight of Chicago for family, need a real dog park, no snow shoveling, partner needs a biotech job", help: "Write it however you like. Claude can turn this into answers below, and it's used when explaining your top 3." },
  { id: "strict_budget", section: "Dealbreakers", label: "Budget is a hard limit", type: "toggle", help: "Rules out metros where typical 1-bedroom rent is more than 10% over your budget." },
];

export const DISTRICT_FACTORS = {
  budget: "Rent within budget",
  safety: "Safety",
  walkability: "Walkability",
  transit: "Transit",
  energy: "Lively vs quiet",
  family: "Family friendly",
  green: "Parks & green space",
  dining: "Dining",
  commute: "Short commute",
  vibe: "Vibe match",
};

export const DISTRICT_TAGS = {
  artsy: "Artsy", beach: "Beach", diverse: "Diverse", family: "Family", foodie: "Foodie",
  government: "Government", historic: "Historic", lgbtq: "LGBTQ+", nightlife: "Nightlife",
  outdoorsy: "Outdoorsy", student: "Student", suburban: "Suburban", tech: "Tech",
  upscale: "Upscale", young_professional: "Young professional",
};

export const DISTRICT_QUESTIONS = [
  { id: "beds", section: "Home", label: "Size of place", type: "choice", options: BED_OPTIONS },
  { id: "rent_budget", section: "Home", label: "Most you'd pay in rent", type: "number", unit: "$/mo", min: 600, max: 6000, step: 50 },
  { id: "home_type", section: "Home", label: "Kind of building", type: "choice", options: HOME_TYPES },
  { id: "must_haves", section: "Home", label: "Must have", type: "multi", options: MUST_HAVES },
  { id: "move_in", section: "Home", label: "When you'd move", type: "choice", options: MOVE_IN },
  { id: "pace", section: "Home", label: "Street energy", type: "choice", options: { lively: "Lively, stuff open late", balanced: "Somewhere in between", quiet: "Quiet and residential" } },
  { id: "commute", section: "Home", label: "Commute to the main job center", type: "choice", options: { short: "Under 20 minutes", ok: "Up to 35 minutes", any: "Doesn't matter / remote" } },
  { id: "vibe", section: "Home", label: "Neighborhood vibe", type: "multi", options: DISTRICT_TAGS },
];

export function defaultWeights() {
  return { affordability: 3, career: 2, climate: 2, lifestyle: 2, outdoors: 1, getting_around: 1, community: 0, hazards: 1, size: 1, taxes: 1, travel: 1 };
}

export function defaultDistrictWeights() {
  return { budget: 3, safety: 2, walkability: 2, transit: 1, energy: 2, family: 0, green: 1, dining: 1, commute: 1, vibe: 2 };
}

export const BLANK_PROFILE = { headline: "", industry: "tech", seniority: "mid", work_mode: "hybrid", skills: [], summary: "" };

export function defaultSurvey(profile = BLANK_PROFILE) {
  return {
    rent_budget: 2200,
    housing: "rent",
    work_mode: profile.work_mode ?? "hybrid",
    industry: profile.industry ?? "tech",
    temperature: "mild",
    snow: "ok",
    sun: "need_sun",
    hobbies: ["hiking", "dining", "live_music"],
    transport: "some",
    city_size: "any",
    coast: "nice",
    politics: "any",
    hazards: ["wildfire", "hurricane"],
    exclude_regions: [],
    strict_budget: false,
    notes: "",
    weights: defaultWeights(),
  };
}

export function defaultDistrictSurvey(metroSurvey) {
  return {
    beds: "one",
    home_type: "any",
    must_haves: [],
    move_in: "soon",
    rent_budget: metroSurvey?.rent_budget ?? 2200,
    pace: "balanced",
    commute: metroSurvey?.work_mode === "remote" ? "any" : "ok",
    vibe: ["foodie", "outdoorsy"],
    weights: defaultDistrictWeights(),
  };
}

const pick = (value, allowed, fallback) => (Object.hasOwn(allowed, value) ? value : fallback);
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Turns whatever Claude returned into a safe, complete profile.
export function normalizeProfile(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const skills = Array.isArray(r.skills) ? r.skills.map((s) => text(s, 40)).filter(Boolean).slice(0, 8) : [];
  const industry = typeof r.industry === "string" ? r.industry.toLowerCase() : "";
  const seniority = typeof r.seniority === "string" ? r.seniority.toLowerCase() : "";
  const workMode = typeof r.work_mode === "string" ? r.work_mode.toLowerCase().replace(/[\s-]+/g, "") : "";
  return {
    headline: text(r.headline, 90) || "Your profile",
    industry: pick(industry, INDUSTRIES, "tech"),
    seniority: pick(seniority, SENIORITY, "mid"),
    work_mode: pick(workMode === "onsite" || workMode === "inperson" ? "onsite" : workMode, WORK_MODES, "hybrid"),
    skills,
    summary: text(r.summary, 280),
  };
}

// Fills gaps in a saved survey (older saves, partial writes) from defaults.
export function mergeSurvey(saved, defaults) {
  if (!saved || typeof saved !== "object") return defaults;
  return { ...defaults, ...saved, weights: { ...defaults.weights, ...(saved.weights ?? {}) } };
}

export function profilePrompt(resumeText) {
  return `Read this resume and describe the person's career as JSON.

Reply with only one JSON object with exactly these fields:
{
  "headline": "short role summary, max 10 words, e.g. \\"Senior data engineer, fintech\\"",
  "industry": one of ${Object.keys(INDUSTRIES).map((k) => `"${k}"`).join(", ")},
  "seniority": one of ${Object.keys(SENIORITY).map((k) => `"${k}"`).join(", ")},
  "work_mode": one of "remote", "hybrid", "onsite" — how location-flexible this kind of role usually is, judged from the resume,
  "skills": up to 8 short skill names,
  "summary": one sentence (max 30 words) on what matters about their career when choosing where to live
}

Use only what the resume says. Do not include names, contact details or employers' addresses.

RESUME:
${resumeText.slice(0, 20000)}`;
}

// The guided flow: one short step at a time instead of one long form.
export const STEPS = [
  { id: "work", short: "Your work", title: "Start with your work", intro: "Your job decides which cities have the right opportunities.", resume: true, qs: ["work_mode", "industry"] },
  { id: "money", short: "Budget", title: "What you can spend", intro: "Housing is usually the biggest difference between cities.", qs: ["rent_budget", "housing", "strict_budget"] },
  { id: "climate", short: "Weather", title: "Weather you want", intro: "Think about how you want January and July to feel.", qs: ["temperature", "snow", "sun"] },
  { id: "life", short: "Daily life", title: "How you want to live", intro: "Day-to-day life: what you do for fun and how you get around.", qs: ["hobbies", "transport", "city_size", "coast"] },
  { id: "filters", short: "Rule-outs", title: "Anything to rule out", intro: "Optional. Skip whatever you don't care about.", qs: ["politics", "hazards", "exclude_regions", "notes"] },
  { id: "priorities", short: "What matters most", title: "What matters most", intro: "Pick up to three. Everything else still counts, just less.", priorities: true, qs: [] },
];

export const MAX_PRIORITIES = 3;

// Priorities are the friendly face of the weights: chosen = High, rest = Low.
export function weightsFromPriorities(picked) {
  const weights = {};
  for (const key of Object.keys(FACTORS)) weights[key] = picked.includes(key) ? 3 : 1;
  return weights;
}

export function prioritiesFromWeights(weights) {
  return Object.keys(FACTORS).filter((k) => (weights?.[k] ?? 0) >= 3).slice(0, MAX_PRIORITIES);
}

// One-line summary of a section's answers, for the review list.
export function summarize(step, survey) {
  const q = (id) => METRO_QUESTIONS.find((x) => x.id === id);
  const label = (id) => q(id)?.options?.[String(survey[id])] ?? String(survey[id]);
  const list = (id, all) => (survey[id]?.length ? survey[id].map((v) => q(id).options[v]).join(", ") : all);
  switch (step.id) {
    case "work": return `${INDUSTRIES[survey.industry]} · ${WORK_MODES[survey.work_mode]}`;
    case "money": return `Up to $${survey.rent_budget.toLocaleString("en-US")}/mo · ${label("housing")}${survey.strict_budget ? " · hard limit" : ""}`;
    case "climate": return `${label("temperature")} · snow: ${label("snow").toLowerCase()}`;
    case "life": return `${list("hobbies", "No hobbies picked")} · ${label("transport")}`;
    case "filters": {
      const bits = [];
      if (survey.politics !== "any") bits.push(label("politics"));
      if (survey.hazards?.length) bits.push(`avoiding ${survey.hazards.length} hazards`);
      if (survey.exclude_regions?.length) bits.push(`${survey.exclude_regions.join(", ")} ruled out`);
      if (survey.notes?.trim()) bits.push(`"${survey.notes.trim().slice(0, 60)}${survey.notes.trim().length > 60 ? "…" : ""}"`);
      return bits.join(" · ") || "Nothing ruled out";
    }
    case "priorities": {
      const picked = prioritiesFromWeights(survey.weights);
      return picked.length ? picked.map((k) => FACTORS[k]).join(", ") : "Everything weighted evenly";
    }
  }
  return "";
}

// What Claude may change when reading the free-text box, and the values it may use.
const SETTABLE = {
  rent_budget: (v) => (Number.isFinite(+v) && +v >= 600 && +v <= 6000 ? +v : null),
  housing: (v) => pickOne(v, ["rent", "buy"]),
  work_mode: (v) => pickOne(v, Object.keys(WORK_MODES)),
  industry: (v) => pickOne(v, Object.keys(INDUSTRIES)),
  temperature: (v) => pickOne(v, ["warm", "mild", "seasons", "cold"]),
  snow: (v) => pickOne(v, ["avoid", "ok", "love"]),
  sun: (v) => pickOne(v, ["need_sun", "neutral"]),
  transport: (v) => pickOne(v, ["car_free", "some", "car"]),
  city_size: (v) => pickOne(v, ["small", "mid", "large", "any"]),
  coast: (v) => pickOne(v, ["must", "nice", "any"]),
  politics: (v) => pickOne(String(v), ["any", "-2", "-1", "0", "1", "2"]),
  strict_budget: (v) => (typeof v === "boolean" ? v : null),
  hobbies: (v) => pickMany(v, Object.keys(HOBBIES)),
  hazards: (v) => pickMany(v, Object.keys(HAZARDS)),
  exclude_regions: (v) => pickMany(v, REGIONS),
  priorities: (v) => pickMany(v, Object.keys(FACTORS))?.slice(0, MAX_PRIORITIES) ?? null,
};

const pickOne = (v, allowed) => (allowed.includes(String(v)) ? String(v) : null);
const pickMany = (v, allowed) => (Array.isArray(v) ? v.map(String).filter((x) => allowed.includes(x)) : null);

const READABLE = { ...INDUSTRIES, ...WORK_MODES, ...HAZARDS, ...FACTORS, ...Object.fromEntries(Object.entries(HOBBIES).map(([k, v]) => [k, v.label])) };
const readable = (v) => (Array.isArray(v) ? v.map((x) => READABLE[x] ?? x).join(", ") : READABLE[v] ?? String(v));

export function notesPrompt(notes, survey) {
  return `Someone is choosing a US city to move to. Turn their note into answers for a preference form.

Their note:
"""
${String(notes).slice(0, 4000)}
"""

Reply with only a JSON object. Include ONLY fields the note clearly implies — leave everything else out. Allowed fields and values:
{
  "rent_budget": number 600-6000 (max monthly 1-bedroom rent),
  "housing": "rent" | "buy",
  "work_mode": "remote" | "hybrid" | "onsite",
  "industry": ${Object.keys(INDUSTRIES).map((k) => `"${k}"`).join(" | ")},
  "temperature": "warm" | "mild" | "seasons" | "cold",
  "snow": "avoid" | "ok" | "love",
  "sun": "need_sun" | "neutral",
  "transport": "car_free" | "some" | "car",
  "city_size": "small" | "mid" | "large" | "any",
  "coast": "must" | "nice" | "any",
  "politics": "any" | "-2" | "-1" | "0" | "1" | "2" (negative = progressive),
  "strict_budget": true | false,
  "hobbies": array of ${Object.keys(HOBBIES).map((k) => `"${k}"`).join(", ")},
  "hazards": array of ${Object.keys(HAZARDS).map((k) => `"${k}"`).join(", ")} (things to avoid),
  "exclude_regions": array of ${REGIONS.map((r) => `"${r}"`).join(", ")},
  "priorities": array of up to 3 of ${Object.keys(FACTORS).map((k) => `"${k}"`).join(", ")},
  "unhandled": array of short strings — anything in the note this form cannot capture
}

Current answers, so you only return changes: ${JSON.stringify({ ...survey, weights: undefined, notes: undefined })}`;
}

// Applies only valid, actually-different values. Returns the new survey and a plain-English list of changes.
export function applyNotes(raw, survey) {
  const next = { ...survey, weights: { ...survey.weights } };
  const changes = [];
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  for (const [key, clean] of Object.entries(SETTABLE)) {
    if (!(key in r)) continue;
    const value = clean(r[key]);
    if (value === null || (Array.isArray(value) && !value.length)) continue;
    if (key === "priorities") {
      if (JSON.stringify(prioritiesFromWeights(next.weights)) === JSON.stringify(value)) continue;
      next.weights = weightsFromPriorities(value);
      changes.push(`Priorities: ${readable(value)}`);
      continue;
    }
    if (JSON.stringify(next[key]) === JSON.stringify(value)) continue;
    next[key] = value;
    const q = METRO_QUESTIONS.find((x) => x.id === key);
    const shown = q?.options && !Array.isArray(value) ? q.options[String(value)] : readable(value);
    changes.push(`${q?.label ?? key}: ${shown}`);
  }
  const unhandled = Array.isArray(r.unhandled) ? r.unhandled.map((u) => String(u).slice(0, 80)).slice(0, 4) : [];
  return { survey: next, changes, unhandled };
}

/* ---------- Roommate finder ---------- */

export const ROOMMATE_QUESTIONS = [
  { id: "handle", label: "Name or handle others will see", type: "line", maxlength: 40, placeholder: "Sam R." },
  { id: "budget", label: "Your share of the rent", type: "number", unit: "$/mo", min: 300, max: 5000, step: 50 },
  { id: "move_month", label: "Move-in month", type: "month" },
  { id: "districts", label: "Neighborhoods you'd consider", type: "districts" },
  { id: "pets", label: "Pets", type: "choice", options: { has: "I have pets", fine: "No pets, fine with them", none: "No pets, please" } },
  { id: "smoking", label: "Smoking", type: "choice", options: { no: "None indoors or out", outside: "Outside is fine", yes: "I smoke" } },
  { id: "schedule", label: "Your hours", type: "choice", options: { early: "Early riser", night: "Night owl", varies: "It varies" } },
  { id: "tidiness", label: "Tidiness", type: "choice", options: { neat: "Very tidy", average: "Reasonably tidy", relaxed: "Relaxed" } },
  { id: "guests", label: "Guests over", type: "choice", options: { rare: "Rarely", sometimes: "Sometimes", often: "Often" } },
  { id: "contact", label: "How to reach you (optional)", type: "line", maxlength: 80, placeholder: "email, Slack handle — leave blank for now", help: "Everyone who can open this page can read this. Leave it blank and add it when you want replies." },
  { id: "note", label: "Anything else (optional)", type: "line", maxlength: 140, placeholder: "e.g. two-bedroom, moving with my dog" },
];

export function blankListing(metroSurvey) {
  const now = new Date();
  return {
    handle: "", budget: Math.round((metroSurvey?.rent_budget ?? 2000) * 0.6 / 50) * 50,
    move_month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
    districts: [], pets: "fine", smoking: "no", schedule: "varies", tidiness: "average", guests: "sometimes",
    contact: "", note: "",
  };
}

const ONE_OF = {
  pets: ["has", "fine", "none"], smoking: ["no", "outside", "yes"], schedule: ["early", "night", "varies"],
  tidiness: ["neat", "average", "relaxed"], guests: ["rare", "sometimes", "often"],
};

// Shared data is written by other viewers: never trust it, always clean it before use.
export function cleanListing(raw, districtIds = []) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
  const budget = Number(r.budget);
  return {
    handle: str(r.handle, 40) || "Someone",
    budget: Number.isFinite(budget) ? Math.min(5000, Math.max(300, Math.round(budget))) : 1500,
    move_month: /^\d{4}-\d{2}$/.test(r.move_month) ? r.move_month : "",
    districts: Array.isArray(r.districts) ? r.districts.filter((d) => districtIds.includes(d)).slice(0, 12) : [],
    pets: ONE_OF.pets.includes(r.pets) ? r.pets : "fine",
    smoking: ONE_OF.smoking.includes(r.smoking) ? r.smoking : "no",
    schedule: ONE_OF.schedule.includes(r.schedule) ? r.schedule : "varies",
    tidiness: ONE_OF.tidiness.includes(r.tidiness) ? r.tidiness : "average",
    guests: ONE_OF.guests.includes(r.guests) ? r.guests : "sometimes",
    contact: str(r.contact, 80),
    note: str(r.note, 140),
  };
}

export function listingErrors(listing) {
  const errors = [];
  if (!listing.handle.trim()) errors.push("Add a name or handle.");
  if (!listing.districts.length) errors.push("Pick at least one neighborhood.");
  if (!/^\d{4}-\d{2}$/.test(listing.move_month)) errors.push("Pick a move-in month.");
  return errors;
}
