// Links out to the rental sites, and what a neighborhood's rent looks like for the
// size of place you want. Pure functions, no DOM. Tested in tests/listings.test.mjs.
//
// Nothing here scrapes: every link opens that site's own search in a new tab, with
// the filters they accept in a URL. The sites block automated browsing, which is
// their right, so the app sends you there rather than copying their listings.

export const BED_OPTIONS = {
  studio: "Studio",
  one: "1 bedroom",
  two: "2 bedrooms",
  three: "3+ bedrooms",
};

// The dataset holds one typical 1-bedroom asking rent per neighborhood. These are my
// rough national multipliers for the other sizes — good enough to compare places with,
// not a quote. Shown as "about" everywhere, and the data panel says so.
export const BED_FACTOR = { studio: 0.82, one: 1, two: 1.33, three: 1.72 };
const BED_COUNT = { studio: 0, one: 1, two: 2, three: 3 };

export const HOME_TYPES = {
  any: "Anything",
  apartment: "Apartment building",
  house: "House or townhouse",
  condo: "Condo",
};

export const MUST_HAVES = {
  laundry: "In-unit laundry",
  parking: "Parking",
  pets: "Pet friendly",
  ac: "Air conditioning",
  dishwasher: "Dishwasher",
  gym: "Gym",
  outdoor: "Balcony or yard",
  furnished: "Furnished",
};

/** Typical asking rent for the size wanted, rounded to the nearest $25. */
export function rentFor(district, beds = "one") {
  const factor = BED_FACTOR[beds] ?? 1;
  return Math.round((district.rent_1br * factor) / 25) * 25;
}

export const slug = (s) =>
  String(s)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * The part of a neighborhood name a rental site is likely to know.
 * "Greenwood / Phinney Ridge" -> "greenwood"; "Shaw (U Street)" -> "shaw".
 */
export const placeSlug = (name) => slug(String(name).split("/")[0].replace(/\(.*?\)/g, ""));

// Metro names are the principal city, which is what these sites key on.
const citySlug = (metro) => slug(metro.name.split(/[–—-]/)[0]);

/**
 * Where to look for a place to rent here. Each entry opens the site's own search.
 * `filters` says which of the answers that site accepted in its URL, so the UI can
 * be honest about what still has to be set by hand.
 */
export function searchLinks(metro, district, survey = {}) {
  const beds = BED_OPTIONS[survey.beds] ? survey.beds : "one";
  const n = BED_COUNT[beds];
  const max = Math.round(Number(survey.rent_budget) || rentFor(district, beds) * 1.1);
  const area = `${placeSlug(district.name)}-${citySlug(metro)}-${slug(metro.state)}`;

  // Apartments.com reads the size and a price ceiling straight out of the path.
  const bedPath = beds === "studio" ? "studios" : `${n}-bedrooms`;
  const apartments = `https://www.apartments.com/${area}/${bedPath}-under-${max}/`;

  // Zillow's region pages are the stable part of its URLs; its rental filters live
  // in a query-state blob, so size and budget are set on the page, not guessed here.
  const zillow = `https://www.zillow.com/${area}/rentals/`;

  const hotpads = `https://hotpads.com/${area}/apartments-for-rent?${new URLSearchParams({
    beds: String(n),
    price: `0-${max}`,
  })}`;

  return [
    { site: "Apartments.com", url: apartments, filters: ["size", "budget"] },
    { site: "Zillow", url: zillow, filters: [] },
    { site: "HotPads", url: hotpads, filters: ["size", "budget"] },
  ];
}

/** The things a URL can't carry, spelled out so they can be ticked off on the site. */
export function stillToFilter(survey = {}) {
  const wants = (survey.must_haves ?? []).filter((k) => MUST_HAVES[k]).map((k) => MUST_HAVES[k]);
  if (survey.home_type && survey.home_type !== "any" && HOME_TYPES[survey.home_type]) {
    wants.unshift(HOME_TYPES[survey.home_type]);
  }
  return wants;
}
