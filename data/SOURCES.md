# Data sources and precision

`metros.json` is built from `raw/metros_*.csv` by `node data/build_metros.mjs`, which
checks every value before writing. Edit the CSVs, not the JSON.

**Precision warning:** values were compiled from published public figures
(roughly 2022–2024) without live API pulls. Treat them as approximate, good
enough to compare metros but not to quote. Refreshing them from the primary
sources below is a known follow-up.

| Field | Unit | Primary source to refresh from | Precision |
|---|---|---|---|
| `population_m` | millions, metro area (MSA) | Census Bureau population estimates | ±5% |
| `cost.col_index` | US average = 100 | BEA Regional Price Parities / C2ER COLI | ±10 points |
| `cost.rent_1br` | $/month, typical 1-bedroom asking rent | HUD Fair Market Rents, Zillow ZORI | ±15% |
| `cost.median_home_k` | $ thousands, typical home value | Zillow ZHVI, NAR metro prices | ±15% |
| `cost.state_income_tax` | none / low / mid / high | State revenue departments (top marginal rate) | Category |
| `economy.median_household_income_k` | $ thousands | Census ACS 1-year | ±10% |
| `economy.unemployment_pct` | % | BLS LAUS | ±1 point; changes month to month |
| `economy.industries.*` | 1–5 rating of job concentration | BLS QCEW location quotients, judged | Rating |
| `climate.*` | °F, inches, days | NOAA 1991–2020 climate normals | ±3°F / ±15% |
| `lifestyle.walkability`, `transit` | 1–5 | Walk Score / Transit Score for the core city, judged | Rating |
| `lifestyle.outdoor`, `culture`, `food`, `nightlife` | 1–5 | Judged | Subjective rating |
| `lifestyle.airport` | 1–5 (5 = major hub) | FAA passenger boardings | Rating |
| `political_lean` | −2 strong D … +2 strong R | 2020 presidential vote in the principal county/counties | Category |
| `location.coastal` | true/false | Ocean, Gulf or Great Lakes shoreline in the metro | Exact |
| `hazards` | list | FEMA National Risk Index, judged | Main risks only |

`has_districts` is set to `true` once `data/districts/<id>.json` exists (step 2).
