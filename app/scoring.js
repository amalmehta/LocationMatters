// Deterministic ranking for metros and districts. No model calls, no DOM.
// Every factor returns a fit in 0..1 plus a short reason; the score is the
// importance-weighted average of fits, scaled to 0..100. A factor with no
// signal (e.g. no hobbies in its group) returns null and is left out.

import { BED_OPTIONS, rentFor } from "./listings.js";
import { FACTORS, DISTRICT_FACTORS, HOBBIES, INDUSTRIES } from "./survey.js";

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const rating = (r) => (r - 1) / 4; // 1..5 -> 0..1
const band = (value, lo, hi, falloff) =>
  value < lo ? clamp(1 - (lo - value) / falloff) : value > hi ? clamp(1 - (value - hi) / falloff) : 1;
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");

const TEMPERATURE = {
  // [jan high lo, hi], [jul high lo, hi] in °F
  warm: [[62, 85], [84, 96]],
  mild: [[50, 68], [72, 88]],
  seasons: [[28, 45], [78, 90]],
  cold: [[10, 36], [68, 82]],
};
const SIZE_BANDS = { small: [0, 0.5], mid: [0.5, 2.5], large: [2.5, 100] };
const TAX_FIT = { none: 1, low: 0.75, mid: 0.45, high: 0.15 };

function hobbyFit(hobby, m) {
  const { lifestyle: l, climate: c, location } = m;
  switch (hobby) {
    case "hiking": return rating(l.outdoor);
    case "skiing": return c.snow_in >= 40 && l.outdoor >= 4 ? 1 : c.snow_in >= 40 || (m.region === "Mountain" && l.outdoor >= 4) ? 0.6 : 0.05;
    case "beach": return location.coastal ? (c.jan_high_f >= 60 ? 1 : c.jul_high_f >= 78 ? 0.7 : 0.45) : 0;
    case "water": return location.coastal ? 1 : rating(l.outdoor) * 0.5;
    case "cycling": return avg([rating(l.walkability), rating(l.outdoor)]);
    case "live_music": return avg([rating(l.culture), rating(l.nightlife)]);
    case "arts": return rating(l.culture);
    case "dining": return rating(l.food);
    case "nightlife": return rating(l.nightlife);
    case "sports": return m.population_m >= 2 ? 1 : m.population_m >= 1 ? 0.6 : 0.2;
    default: return 0;
  }
}

export const METRO_FACTOR_FNS = {
  affordability(m, s) {
    const rent = m.cost.rent_1br;
    const rentFit = rent <= s.rent_budget ? 1 : clamp(1 - ((rent - s.rent_budget) / s.rent_budget) * 2.5);
    if (s.housing === "buy") {
      const ratio = m.cost.median_home_k / m.economy.median_household_income_k;
      const buyFit = clamp(1 - (ratio - 3) / 6);
      return { fit: 0.5 * rentFit + 0.5 * buyFit, reason: `1BR ~${money(rent)}/mo; homes ~${ratio.toFixed(1)}× local income` };
    }
    return { fit: rentFit, reason: `1BR ~${money(rent)}/mo vs your ${money(s.rent_budget)}` };
  },
  career(m, s) {
    const industry = m.economy.industries[s.industry] ?? 3;
    const unemp = clamp(1 - (m.economy.unemployment_pct - 2.5) / 5);
    const income = clamp((m.economy.median_household_income_k - 50) / 70);
    const local = 0.65 * rating(industry) + 0.2 * income + 0.15 * unemp;
    const share = { remote: 0.25, hybrid: 0.75, onsite: 1 }[s.work_mode] ?? 0.75;
    return { fit: share * local + (1 - share) * 0.9, reason: `${INDUSTRIES[s.industry] ?? s.industry} jobs ${industry}/5, unemployment ${m.economy.unemployment_pct}%` };
  },
  climate(m, s) {
    const c = m.climate;
    const [jan, jul] = TEMPERATURE[s.temperature] ?? TEMPERATURE.mild;
    const temp = avg([band(c.jan_high_f, jan[0], jan[1], 20), band(c.jul_high_f, jul[0], jul[1], 12)]);
    const snow = { avoid: clamp(1 - c.snow_in / 30), ok: clamp(1 - Math.max(0, c.snow_in - 50) / 50), love: clamp(c.snow_in / 60) }[s.snow] ?? 1;
    const parts = [temp * 2, snow];
    if (s.sun === "need_sun") parts.push(clamp((c.sunny_days - 140) / 140));
    return { fit: parts.reduce((a, b) => a + b, 0) / (parts.length + 1), reason: `Jan ${c.jan_high_f}°F / Jul ${c.jul_high_f}°F, ${c.snow_in}" snow, ${c.sunny_days} sunny days` };
  },
  lifestyle(m, s) {
    const picks = (s.hobbies ?? []).filter((h) => HOBBIES[h]?.group === "lifestyle");
    if (!picks.length) return null;
    const fits = picks.map((h) => hobbyFit(h, m));
    const best = picks[fits.indexOf(Math.max(...fits))];
    return { fit: avg(fits), reason: `Strongest for ${HOBBIES[best].label.toLowerCase()}` };
  },
  outdoors(m, s) {
    const picks = (s.hobbies ?? []).filter((h) => HOBBIES[h]?.group === "outdoors");
    const parts = picks.map((h) => hobbyFit(h, m));
    if (s.coast === "nice") parts.push(m.location.coastal ? 1 : 0.3);
    if (!parts.length) return { fit: rating(m.lifestyle.outdoor), reason: `Outdoor access ${m.lifestyle.outdoor}/5` };
    return { fit: avg(parts), reason: `Outdoor access ${m.lifestyle.outdoor}/5${m.location.coastal ? ", coastal" : ""}` };
  },
  getting_around(m, s) {
    const { walkability: w, transit: t } = m.lifestyle;
    if (s.transport === "car") return null;
    const fit = s.transport === "car_free" ? avg([rating(w), rating(t), rating(t)]) : avg([rating(w), rating(t)]);
    return { fit, reason: `Walkability ${w}/5, transit ${t}/5` };
  },
  community(m, s) {
    if (s.politics === "any" || s.politics === undefined) return null;
    const lean = Number(s.politics);
    const label = ["strongly progressive", "leans progressive", "mixed", "leans conservative", "strongly conservative"][m.political_lean + 2];
    return { fit: 1 - Math.abs(m.political_lean - lean) / 4, reason: `Local politics ${label}` };
  },
  hazards(m, s) {
    const concerns = s.hazards ?? [];
    if (!concerns.length) return null;
    const hits = m.hazards.filter((h) => concerns.includes(h) || (h === "air_quality" && concerns.includes("wildfire")));
    return { fit: clamp(1 - hits.length * 0.4), reason: hits.length ? `Exposed to ${hits.map((h) => h.replace("_", " ")).join(", ")}` : "None of your flagged hazards" };
  },
  size(m, s) {
    if (s.city_size === "any" || !SIZE_BANDS[s.city_size]) return null;
    const [lo, hi] = SIZE_BANDS[s.city_size];
    const p = m.population_m;
    const fit = p >= lo && p < hi ? 1 : clamp(1 - (p < lo ? Math.log(lo / p) : Math.log(p / hi)) / Math.log(6));
    return { fit, reason: `Metro population ${p >= 1 ? p.toFixed(1) + "M" : Math.round(p * 1000) + "K"}` };
  },
  taxes(m) {
    return { fit: TAX_FIT[m.cost.state_income_tax], reason: `${m.state} income tax: ${m.cost.state_income_tax}` };
  },
  travel(m) {
    return { fit: rating(m.lifestyle.airport), reason: `Airport access ${m.lifestyle.airport}/5` };
  },
};

// Hard filters. Returns the reason a metro is ruled out, or null.
export function metroDealbreaker(m, s) {
  if ((s.exclude_regions ?? []).includes(m.region)) return `${m.region} ruled out`;
  if (s.strict_budget && m.cost.rent_1br > s.rent_budget * 1.1) return `Rent over budget`;
  if (s.coast === "must" && !m.location.coastal) return "Not coastal";
  return null;
}

function combine(fns, keys, item, answers, weights) {
  const factors = [];
  let total = 0;
  let weightSum = 0;
  for (const key of keys) {
    const w = weights?.[key] ?? 0;
    if (w <= 0) continue;
    const r = fns[key](item, answers);
    if (!r) continue;
    const fit = clamp(r.fit);
    factors.push({ key, weight: w, fit, reason: r.reason });
    total += w * fit;
    weightSum += w;
  }
  const score = weightSum ? (100 * total) / weightSum : 0;
  // points: how much each factor added to the 0..100 score
  for (const f of factors) f.points = weightSum ? (100 * f.weight * f.fit) / weightSum : 0;
  return { score, factors };
}

export function rankMetros(metros, survey) {
  const keys = Object.keys(FACTORS);
  const ranked = [];
  const excluded = [];
  for (const m of metros) {
    const reason = metroDealbreaker(m, survey);
    if (reason) { excluded.push({ metro: m, reason }); continue; }
    ranked.push({ metro: m, ...combine(METRO_FACTOR_FNS, keys, m, survey, survey.weights) });
  }
  ranked.sort((a, b) => b.score - a.score || b.metro.population_m - a.metro.population_m);
  ranked.forEach((r, i) => (r.rank = i + 1));
  return { ranked, excluded };
}

const VIBE_BONUS_TAGS = { lively: ["nightlife", "young_professional"], quiet: ["family", "suburban"] };

export const DISTRICT_FACTOR_FNS = {
  budget(d, s) {
    // Compare the budget against the size of place wanted, not always a 1-bedroom.
    const rent = rentFor(d, s.beds);
    const fit = rent <= s.rent_budget ? 1 : clamp(1 - ((rent - s.rent_budget) / s.rent_budget) * 3);
    const label = BED_OPTIONS[s.beds] && s.beds !== "one" ? BED_OPTIONS[s.beds] : "1BR";
    return { fit, reason: `${label} ~${money(rent)}/mo` };
  },
  safety: (d) => ({ fit: rating(d.ratings.safety), reason: `Safety ${d.ratings.safety}/5` }),
  walkability: (d) => ({ fit: rating(d.ratings.walkability), reason: `Walkability ${d.ratings.walkability}/5` }),
  transit: (d) => ({ fit: rating(d.ratings.transit), reason: `Transit ${d.ratings.transit}/5` }),
  energy(d, s) {
    const lively = avg([rating(d.ratings.nightlife), 1 - rating(d.ratings.quiet)]);
    const fit = { lively, quiet: 1 - lively, balanced: 1 - Math.abs(lively - 0.5) * 2 }[s.pace] ?? 0.5;
    const tagBonus = (VIBE_BONUS_TAGS[s.pace] ?? []).some((t) => d.tags.includes(t)) ? 0.1 : 0;
    return { fit: clamp(fit + tagBonus), reason: `Nightlife ${d.ratings.nightlife}/5, quiet ${d.ratings.quiet}/5` };
  },
  family: (d) => ({ fit: rating(d.ratings.family), reason: `Family friendly ${d.ratings.family}/5` }),
  green: (d) => ({ fit: rating(d.ratings.green), reason: `Green space ${d.ratings.green}/5` }),
  dining: (d) => ({ fit: rating(d.ratings.dining), reason: `Dining ${d.ratings.dining}/5` }),
  commute(d, s) {
    if (s.commute === "any") return null;
    const limit = s.commute === "short" ? 20 : 35;
    return { fit: d.commute_min <= limit ? 1 : clamp(1 - (d.commute_min - limit) / 25), reason: `~${d.commute_min} min to the job center` };
  },
  vibe(d, s) {
    const wanted = s.vibe ?? [];
    if (!wanted.length) return null;
    const hits = wanted.filter((t) => d.tags.includes(t));
    return { fit: hits.length / Math.min(wanted.length, 3), reason: hits.length ? `Matches ${hits.length} of your vibes` : "None of your vibe picks" };
  },
};

export function rankDistricts(districts, survey) {
  const keys = Object.keys(DISTRICT_FACTORS);
  return districts
    .map((d) => ({ district: d, ...combine(DISTRICT_FACTOR_FNS, keys, d, survey, survey.weights) }))
    .sort((a, b) => b.score - a.score || a.district.rent_1br - b.district.rent_1br)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/* ---------- Roommate matching ---------- */

const SCALE = { tidiness: ["neat", "average", "relaxed"], guests: ["rare", "sometimes", "often"] };
const scaleFit = (key, a, b) => 1 - Math.abs(SCALE[key].indexOf(a) - SCALE[key].indexOf(b)) / 2;

function petsFit(a, b) {
  if (a === b) return 1;
  if ((a === "has" && b === "none") || (a === "none" && b === "has")) return 0;
  return 0.6;
}
function smokingFit(a, b) {
  const rank = { no: 0, outside: 1, yes: 2 };
  return 1 - Math.abs(rank[a] - rank[b]) / 2;
}
function monthsApart(a, b) {
  if (!a || !b) return null;
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return Math.abs((ay - by) * 12 + (am - bm));
}

export const ROOMMATE_FACTORS = {
  area: "Same neighborhoods",
  budget: "Similar budget",
  timing: "Move-in timing",
  lifestyle: "Day-to-day habits",
};

export function matchScore(mine, theirs) {
  const shared = mine.districts.filter((d) => theirs.districts.includes(d));
  const areaFit = mine.districts.length && theirs.districts.length ? shared.length / Math.min(mine.districts.length, theirs.districts.length) : 0.5;
  const budgetFit = clamp(1 - Math.abs(mine.budget - theirs.budget) / Math.max(mine.budget, theirs.budget, 1) * 2);
  const gap = monthsApart(mine.move_month, theirs.move_month);
  const timingFit = gap === null ? 0.5 : clamp(1 - gap / 3);
  const habits = [
    petsFit(mine.pets, theirs.pets),
    smokingFit(mine.smoking, theirs.smoking),
    mine.schedule === theirs.schedule || mine.schedule === "varies" || theirs.schedule === "varies" ? 1 : 0.4,
    scaleFit("tidiness", mine.tidiness, theirs.tidiness),
    scaleFit("guests", mine.guests, theirs.guests),
  ];
  const parts = [
    { key: "area", weight: 2, fit: areaFit, reason: shared.length ? `${shared.length} neighborhood${shared.length > 1 ? "s" : ""} in common` : "No neighborhoods in common" },
    { key: "budget", weight: 2, fit: budgetFit, reason: `${money(theirs.budget)}/mo vs your ${money(mine.budget)}` },
    { key: "timing", weight: 1.5, fit: timingFit, reason: gap === null ? "No move date given" : gap === 0 ? "Same month" : `${gap} month${gap > 1 ? "s" : ""} apart` },
    { key: "lifestyle", weight: 2.5, fit: avg(habits), reason: habitSummary(mine, theirs) },
  ];
  const weightSum = parts.reduce((a, p) => a + p.weight, 0);
  const score = (100 * parts.reduce((a, p) => a + p.weight * clamp(p.fit), 0)) / weightSum;
  for (const p of parts) p.points = (100 * p.weight * clamp(p.fit)) / weightSum;
  return { score, factors: parts, shared };
}

function habitSummary(mine, theirs) {
  const clashes = [];
  if (petsFit(mine.pets, theirs.pets) === 0) clashes.push("pets");
  if (smokingFit(mine.smoking, theirs.smoking) < 0.6) clashes.push("smoking");
  if (scaleFit("tidiness", mine.tidiness, theirs.tidiness) < 0.6) clashes.push("tidiness");
  if (scaleFit("guests", mine.guests, theirs.guests) < 0.6) clashes.push("guests");
  return clashes.length ? `Differs on ${clashes.join(", ")}` : "Habits line up";
}

export function rankRoommates(listings, mine) {
  if (!mine) return listings.map((l) => ({ ...l, score: null, factors: [] }));
  return listings
    .map((l) => ({ ...l, ...matchScore(mine, l.listing) }))
    .sort((a, b) => b.score - a.score || a.listing.handle.localeCompare(b.listing.handle));
}

// Find a named metro anywhere in the results — including ones ruled out, with the reason.
export function searchMetros(result, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (q.length < 2) return null;
  const match = (m) => m.name.toLowerCase().includes(q) || m.state.toLowerCase() === q || `${m.name}, ${m.state}`.toLowerCase().includes(q);
  return {
    query: q,
    ranked: result.ranked.filter((r) => match(r.metro)).slice(0, 20),
    excluded: result.excluded.filter((e) => match(e.metro)).slice(0, 20),
  };
}

// The numbers people actually compare cities on, in one place.
export const COMPARE_ROWS = [
  { label: "Match score", get: (r) => r.score.toFixed(0), best: "high" },
  { label: "1BR rent", get: (r) => "$" + r.metro.cost.rent_1br.toLocaleString("en-US"), raw: (r) => r.metro.cost.rent_1br, best: "low" },
  { label: "Median home", get: (r) => "$" + (r.metro.cost.median_home_k * 1000).toLocaleString("en-US"), raw: (r) => r.metro.cost.median_home_k, best: "low" },
  { label: "Cost of living", get: (r) => r.metro.cost.col_index, raw: (r) => r.metro.cost.col_index, best: "low" },
  { label: "State income tax", get: (r) => r.metro.cost.state_income_tax },
  { label: "Median income", get: (r) => "$" + (r.metro.economy.median_household_income_k * 1000).toLocaleString("en-US"), raw: (r) => r.metro.economy.median_household_income_k, best: "high" },
  { label: "Unemployment", get: (r) => r.metro.economy.unemployment_pct + "%", raw: (r) => r.metro.economy.unemployment_pct, best: "low" },
  { label: "Jan / Jul high", get: (r) => `${r.metro.climate.jan_high_f}° / ${r.metro.climate.jul_high_f}°F` },
  { label: "Snow", get: (r) => r.metro.climate.snow_in + '"', raw: (r) => r.metro.climate.snow_in },
  { label: "Sunny days", get: (r) => r.metro.climate.sunny_days, raw: (r) => r.metro.climate.sunny_days, best: "high" },
  { label: "Walk / transit", get: (r) => `${r.metro.lifestyle.walkability} / ${r.metro.lifestyle.transit}`, raw: (r) => r.metro.lifestyle.walkability + r.metro.lifestyle.transit, best: "high" },
  { label: "Outdoors", get: (r) => r.metro.lifestyle.outdoor + "/5", raw: (r) => r.metro.lifestyle.outdoor, best: "high" },
  { label: "Population", get: (r) => (r.metro.population_m >= 1 ? r.metro.population_m.toFixed(1) + "M" : Math.round(r.metro.population_m * 1000) + "K") },
  { label: "Hazards", get: (r) => r.metro.hazards.map((h) => h.replace(/_/g, " ")).join(", ") },
  { label: "Neighborhoods", get: (r) => (r.metro.has_districts ? "yes" : "—") },
];
