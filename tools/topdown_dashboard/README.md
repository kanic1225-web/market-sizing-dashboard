# Market sizing dashboard: data, engine, Worker (stage 1) and interface (stage 2)

The public dashboard: the data tabs, the calculation engine, the Worker that serves
`/api/data`, and the interface in `topdown/site/dist/` (see "Interface" below).
Sections: Overview, Top-down, Bottom-up (not done yet), Comparison, Sources. Top-down and
Comparison each end with a "Limits" page (the method's weak points, from the `limits` tab).
The three methods are three levels of one market funnel, in households: Top-down = TAM
("Could buy"), Bottom-up = SAM ("We target", not counted yet), Comparison = SOM ("Expected to
buy" = cars a year x the years a buyer keeps a car). The top-level Overview draws them as nested
circles.

The page is public. Nothing in `topdown/site/dist/` or `topdown/app_data/` names the car
being sized, a person, the university or the project. The car is "the car"; the model it
replaces is "the petrol model it replaces". Comparison cases are named as in the public
statistics they come from (Macan, Abarth, Dodge Charger, the model rows of the German
table), and only in the `comparison_cases`, `comparison_series` and `sources` tabs. The yearly sales in Japan of the petrol model it replaces are
the series `japan_petrol_model` (model "The petrol model it replaces"); the maker's name appears
only in the sources tab (the credit lines, and the name of the 2024 and 2025 sales source), never
in a source key, a series row of that model, the settings or the limits. The interface code names
none of them: case names on screen come from the data. The tests check this.

## Files

| Path | What |
|---|---|
| `tools/topdown_dashboard/build_data.py` | Builds the tabs and the snapshot from local files (stdlib only) |
| `tools/topdown_dashboard/copy_map.py` | Copies the charger map's data into `topdown/site/dist/map/` (stdlib only) |
| `tools/topdown_dashboard/print_funnel.mjs` | Prints the funnel table (default filters, or JSON filters as argument) |
| `tools/topdown_dashboard/tests/` | `test_build_data.py`, `test_sources_terms.py` (unittest); `engine.test.mjs`, `engine_steps.test.mjs`, `methods.test.mjs`, `provenance.test.mjs`, `search.test.mjs`, `worker.test.mjs`, `ui.test.mjs`, `funnel.test.mjs` (node --test) |
| `topdown/app_data/<tab>.tsv` | One tidy table per tab, ready to paste into a Google Sheet |
| `topdown/site/dist/data/snapshot.json` | The same tabs as one JSON document (fallback) |
| `topdown/site/dist/js/engine.js` | Calculation engine, ES module, no dependencies, no DOM |
| `topdown/site/src/sheet_data.js` | CSV parser and sheet loader (used by the Worker and tests) |
| `topdown/site/src/worker.js` | Worker `market-sizing`: static files + `GET /api/data` (exports only the handler) |
| `topdown/site/src/api.js` | The `/api/data` logic (`apiData`, cache), imported by the Worker and the tests |
| `topdown/site/dist/index.html`, `css/`, `js/` | The interface (stage 2), see below |
| `topdown/site/dist/map/` | `map_data.json` and `buildings.bin`, copied by `copy_map.py` |
| `topdown/site/wrangler.jsonc` | Worker config (main script + static assets) |

## Build and test

From the project folder:

```
python3 -I tools/topdown_dashboard/build_data.py            # about 1 s
node tools/topdown_dashboard/print_funnel.mjs               # default funnel table
python3 -I tools/topdown_dashboard/copy_map.py              # map data for the Charging page
node --test tools/topdown_dashboard/tests/*.test.mjs        # 128 Node tests
cd tools/topdown_dashboard && python3 -I -m unittest discover -s tests -p "test_*.py"   # 44 tests, about 6 s
cd topdown/site && npx -y wrangler@4 dev                    # run it locally
```

(`node --test <folder>` does not pick up `.mjs` files on Node 26; pass the glob.)

`build_data.py` options: `--root DIR` (project folder), `--out-root DIR` (write `topdown/`
under another folder, used by the tests), `--date YYYY-MM-DD` (the snapshot's `built_at`).
The build is deterministic apart from `built_at`.

Inputs read (never changed): `housing_income/sheet_export/data_households.tsv`,
`parking_weight/mlit_2023_mechanical_parking_share.csv`,
`charging/mlit_2023_condo_ev_charger_share.csv`, `parking_weight/at_parking/{spaces,index,lot_buildings}.csv`
(through `tools/parking_scraper/export_sheet_rows.py`, so the lots are exactly the rows of the
parking sheet), `charging/site/build_report.txt`, `comparison/kba_porsche_models.csv`,
`comparison/SOURCES.md` (the worldwide table, and a text check for every press figure).

One more local file: `tools/topdown_dashboard/private_local.json`. It is not in git. It holds the
words and model codes that must never appear in the public files (the tests read their block
list from it) and one column label the build needs. `private_local.example.json` shows the
format. Without the file the build stops with a clear message and the two private-word tests
are skipped.

Worker check without deploying: `cd topdown/site && npx -y wrangler@4 deploy --dry-run --outdir <tmp>`.
Deploy (not done in stage 1): `cd topdown/site && npx -y wrangler@4 deploy`.

## Data contract

The snapshot and `/api/data` have this shape:

```
{ "schema": 1, "built_at": "2026-11-28",       // built_at only in the snapshot
  "tabs": { "<tab>": [ { "<column>": value, ... }, ... ], ... },
  "source": "snapshot" | "sheet",               // added by the Worker
  "reason": "...",                              // only with source = snapshot
  "fetched_at": "2026-11-28T00:00:00.000Z" }    // only with source = sheet
```

Cell values: empty = `null`; `TRUE`/`FALSE` = boolean; numbers (thousands separators and a
trailing `%` allowed: `"1,800"` = 1800, `"36.30%"` = 0.363) = number; anything else = text.
The same rule is used by `build_data.py` (`convert_cell`) and the Worker (`convertCell`).

`step_figures` and `limits` are optional: the Worker reads each when the sheet has it and
leaves it out on its own (not an error) when it is missing, has a missing column or a bad value;
the step pages then show no reference figures, the Limits pages show "No limits are listed".
Optional columns of required tabs: `steps.help`, `steps.menu_label`, `comparison_series.used`,
`comparison_series.note` (missing = empty). Every other tab must have all its columns (extra columns are ignored, empty header cells are
dropped). The Worker rejects the sheet (and serves the snapshot) if a tab is missing, a
column is missing, or `dataFromTabs` finds a required value missing or not a number.

When the tabs are kept in a Google Sheet: keep the tab names and header row as they are;
format the share cells as plain numbers with all decimals (the CSV export sends the
displayed text, so a cell shown as `0.91` is read as 0.91); percent display is fine
(`36.30%` is read as 0.363, but then only the shown decimals survive).

### settings (key, value, note)

| key | default | unit / meaning |
|---|---|---|
| all_households | 55,665,000 | all main households in Japan (table 49-1 total) |
| all_households_houses | 29,319,400 | households in a house; used only when the income step is off |
| share_apartments_with_parking | 1450/1589 = 0.91252 | condos with any parking |
| mech_share | 19.9/65.7 = 0.30289 | mechanical share of condo parking spaces |
| own_charger_share | 0.057 | condos with their own charger (90/1,589 = 5.66%, typed as 5.7% like the sheet) |
| houses_pass_share | 1 | houses that can park and charge |
| flat_spaces_pass_share | 1 | flat and self-drive spaces that take the car |
| income_alpha_above_top | 2.8354637077730165 | curve exponent above 20,000,000 yen |
| default_income_yen | 20,000,000 | viewer default |
| default_age_groups | `under 25\|25 to 34\|35 to 44\|45 to 54\|55 to 64\|65 or more` | `\|`-separated age groups; all six by default (the top-down number is an upper limit, and age does not stop anyone from buying) |
| default_charger_distance_m | 500 | metres |
| default_count_dealers | TRUE | |
| default_parking_rule | any | `any`, `every`, `every_size` (labels also accepted) |
| default_lot_areas | all | `all` or `\|`-separated area groups |
| default_lot_buildings | housing | `all` or `\|`-separated: housing, not_housing, no_label |
| default_car_weight_kg / width_mm / length_mm / height_mm | 1750 / 1800 / 4400 / 1300 | example values, not a real car |
| petrol_sales_per_year_japan | 1,250.6 | yearly sales in Japan of the petrol model the car replaces: the average of the `japan_petrol_model` rows that are used, five years: 2017 to 2020 and 2024 (1,374, 1,266, 997, 1,416, 1,200), worked out by `build_data.py`, never typed. The note names the years and figures and why 2016 and 2025 are left out; 2021 to 2023 are not known. Empty = Comparison shows per 100 petrol cars only (no viewer input) |
| supply_cap_per_year | empty | cars a year; empty = no cap |
| end_cases_chance | 0.9 | the chance that the car lands between the low and the high case (0.9 = 9 chances in 10); our assumption. It sets the width of the likely range (see "Comparison" under the engine). A number between 0 and 1 (not 0 or 1; anything else is a `DataError`, so a bad sheet falls back to the snapshot); empty = no likely range (the pages show the end cases). The "one spread each side" band (about 2 chances in 3) is fixed, not a setting |
| years_buyer_keeps_car | 5 | our assumption (no source). On the Overview it turns cars a year into households that own one (SOM: cars a year x years) and households into cars a year (TAM's second line: households / years). Viewer default of the panel's "years" box (URL `yk`) |

No months setting: the comparison method is per year only. There is no keep-rate setting: the
old `japan_keep_rate` (the "Japan adjustment" of the high case) was removed; the keep rate in
Japan is now the base case's row of `comparison_cases`. A sheet that still has the row is fine
(extra settings are ignored).

All keys are required (the comparison ones may be empty).

### income (use, income_min_yen, age_group, tenure, home_type, households_at_or_above, source_table)

Japan only, 2023 Housing and Land Survey. `households_at_or_above` = households whose
income is at or above `income_min_yen` (income not reported is never counted).

- `use = count`: table 45-2 (job = all), one row per age group (6) x tenure (owner, renter)
  x step (0, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20 million yen); `home_type = all`.
- `use = share_base`, `tenure = owner`: table 175-1 (owners, all ages), home_type all /
  house / apartment, the same 11 steps. Used only as share bases.
- `use = share_base`, `tenure = renter`: table 49-1 minus table 175-1 (implied renters,
  all ages), steps 0, 3, 5, 7, 10 million yen.

### parking_lots (area_group, building_group, weight_best_kg, weight_tightest_kg, width_best_mm, length_best_mm, height_best_mm, width_tightest_mm, length_tightest_mm, height_tightest_mm, lots)

Anonymous: one row per distinct combination of limits, with the number of mechanical lots
(4,932 lots, 2,429 rows). No ids, names, addresses, positions or links. "best" = the widest /
heaviest limit among the lot's spaces, "tightest" = the narrowest / lightest (the parking
sheet's columns F, G and P to U). Empty = the site gives no such limit. `area_group`: Tokyo 6
central wards, Tokyo other 17 wards, Osaka, Nagoya, Yokohama. `building_group` (from PLATEAU
building use, the sheet's column K): housing (apartment building, housing with shop or
workshop, house), not_housing, no_label (includes all of Yokohama and lots with no building
found). A few site typos (weights above 3,500 kg, a width of 19,520 mm) are kept, as the
sheet keeps them.

### charger_reach (distance_m, label, buildings_total, buildings_with_dealers, buildings_without_dealers, share_with_dealers, share_without_dealers)

Apartment buildings in Tokyo's 23 wards with a public charger within the straight-line
distance (100 m to 3 km), from `charging/site/build_report.txt`. The engine uses the two
share columns (count of buildings / 311,791), not the floor-space shares.

### steps (key, label, rate, low, high, strict, status, source, note, help, menu_label)

The rate steps of the funnel, after the fixed steps (age, income, apartment parking, parking
fit, apartment charging, houses), applied one after the other in tab order. Each row gives a
step: its rate (start), optional low / high / strict marks, its page `top-down/<key with ->`,
its row in the step table, its rate filter in the panel (address parameter = the key), its
question mark and its reference-figure chart (`step_figures`). Renaming a step is a change of
`label` (and `menu_label`); adding one is a new row (plus its sources in `STEP_SOURCES` of
`build_data.py`). Keys are snake_case and may not repeat a fixed step's key.

Today one row: `has_car` "Already has a car" (sidebar "Already has a car"): 0.769 (high
0.967, no low). The start is the newest survey (households with income of 12M yen or more, March
2026); the 2014 figure for 20M yen or more (0.876) stays a reference figure only. The car is
usually bought as a second car, so the households that count are the ones that already have a
car. `help` = one plain sentence for the step page and its question
mark; `menu_label` = a shorter sidebar label. `status` `placeholder` would make the Overview flag
the top-down result. The steps "Open to an electric car" (whether buyers accept an electric car
is what the comparison method measures), "Owns a car" and "Keeps two or more cars" were removed;
links that still carry their parameters (`ev`, `owns`, `two_cars`, `off=open_to_ev`,
`off=owns_car`, `off=two_cars`) load and ignore them. The key is `has_car`, not the old
`owns_car`, so old links of the removed step stay ignored.

### comparison_cases (key, label, market, role, electric_sales, electric_period, petrol_sales, petrol_period, keep_rate, note, source)

| key | role | electric / petrol | keep rate |
|---|---|---|---|
| abarth_europe | low | 1,030 (Jan-Jun 2025) / 4,867 (Jan-Jun 2024) | 21.2% |
| macan_japan | base | 1,118 (2025) / 2,174 (2024) | 51.4% |
| macan_germany | high | 6,245 (2025) / 7,275 (2023) | 85.8% |
| macan_worldwide | reference | 45,367 (2025) / 87,355 (2023) | 51.9% |
| dodge_charger_us | warning | 7,421 (2025) / 120,880 (2023, Charger + Challenger) | 6.1% |

`role`: three measured cases set the result, nothing is derived or scaled: `low` and `high` the
range, `base` the middle and the headline number (exactly one of each is required; a missing or
doubled one is a `DataError`, and the Worker then serves the snapshot). `reference` is supporting
evidence only and `warning` a warning: both are shown, never in the range (`context` is also
accepted for future rows). Any other role (the old `adjust` too) is a `DataError`.
- Base, Macan in Japan: the only case measured in Japan. Electric sales 2025 ÷ petrol sales 2024
  (the last year with no electric sales; the petrol version stayed on sale in 2025). Its figures,
  periods, keep rate and note are written by `build_data.py` from the `japan_macan` rows
  (`japan_keep_rate`, `base_case_note`), never typed. It is the middle case because two things
  pull the car away from it in opposite directions: the car will have no petrol version (pushes
  the rate up, as in Germany), and sports car buyers care more about the engine (pushes it down,
  as with Abarth); we cannot say which wins. The outer range is not narrowed by it.
- High, Macan in Germany: as measured (no Japan adjustment any more).
- Reference, Macan worldwide: shows that Japan behaves like the rest of the world (51.4% against
  51.9%) and that petrol staying on sale holds the rate near 52%. Shown on the Base case page only.

The engine recomputes the keep rate from the two sales cells when both are numbers and uses
`keep_rate` only when one is empty. The JAIA Abarth-in-Japan figures are not used.

### comparison_series (key, group, market, model, fuel, year, period, months, sales, source)

The tables behind the detail views, cut to what the comparison pages need. `group`:
- `germany_registrations`: KBA FZ 10, the Macan rows and the make total ("All models") only,
  2022 to 2025 (Jan-Dec) and 2026 (Jan-Oct, `months` = 10); fuel all / electric (BEV
  column) / not_electric (all minus electric).
- `worldwide_deliveries`: the delivery table in `comparison/SOURCES.md`, the Macan columns and
  the total only (2021 to 2025, blank cells left out, not zero).
- `dodge_us`, `abarth_europe`: the press figures (each checked to appear in SOURCES.md).
- `japan_petrol_model`: yearly sales in Japan of the petrol model it replaces. 2016 to 2020:
  deliveries from the car maker's annual reports (the last section of `comparison/SOURCES.md`; each
  figure checked there; source `japan_deliveries`). 2024 (1,200) and 2025 (1,571): sales supplied by
  the car maker (source `japan_sales_2024_2025`, no file to check). 2021 to 2023 are not known and
  have no row (a gap, never zero). Column `used` = FALSE for 2016 (`note` "Older type": it includes
  the older type) and 2025 (`note` "Last year of production": it is probably raised by buyers who
  bought before petrol production ended; our reading). The setting `petrol_sales_per_year_japan`
  is the average of the used rows (2017 to 2020 and 2024). Keys `jp_petrol_model_<year>`.
- `japan_macan`: yearly sales of the Macan in Japan (source `japan_sales_2024_2025`): petrol 2,174
  (2024) and 1,518 (2025), electric 0 (2024) and 1,118 (2025). The base case (`macan_japan` in
  `comparison_cases`) is worked out from these rows. Keys `jp_macan_<fuel>_<year>`. Market "Japan" is shared with
  `japan_petrol_model`, so the pages pick these rows by `group`.

Optional columns `used` (empty = TRUE) and `note`. Keys look like `de_macan_electric_2025`, `de_macan_all_2026_jan_oct`,
`world_macan_petrol_2023`, `us_dodge_charger_electric_2026_jan_sep`, `eu_abarth_all_2025_h1`.

### sources (key, name, used_for, credit_line, licence, url, used_in, terms_name, terms_url, commercial_use, condition, terms_checked)

Credit lines as required by the SOURCES.md files (housing survey, condo survey, PLATEAU,
Tokyo chargers, census boundaries of the map, KBA with "data edited"), plus the tax agency
salary table, the parking listings, the delivery releases, the Abarth and Dodge press reports,
the car maker's annual reports (deliveries in Japan), the car maker's sales in Japan for 2024 and
2025 (credit line "Porsche", the owner's wording), and the three sources of the has-a-car
step (2014 family income survey, consumer confidence survey, JAMA report; credit lines in
Japanese, kept exactly).
- `name`: plain English name shown on the Sources page.
- `url`: from the SOURCES.md files (the step sources: the two e-Stat tables and the JAMA report).
  Empty when there is no public link (the parking limits we collected ourselves, and the sales in
  Japan for 2024 and 2025 supplied by the car maker). The Sources page then shows "No public link"
  and the source's `used_for` instead of a link; no link is made up.
- `used_in`: where the interface uses the source, `route#element; route#element`, for example
  `top-down/income#histogram; top-down/overview#step-income`. Routes and element keys are
  listed in `topdown/site/dist/js/registry.js`. The column is built from the `USED_IN` table in
  `build_data.py` (one row per element with the sources whose data it shows; a result that sums
  up the whole funnel is claimed by the household counts it starts from, the other sources lead
  to it through their own steps). `ui.test.mjs` checks that every target exists and that every
  data-driven element is claimed by at least one source. Filters in the panel are claimed on
  the page whose panel shows them (for example `top-down/has-car#filter-has-car`). The rows of
  the rate steps are built from `STEPS`, `STEP_SOURCES` and `STEP_FIGURES` (`step_used_in`).

Terms of use (shown in the "Terms of use" table of the Sources page; in `build_data.py`
`SOURCE_TERMS`, every source must have a row):
- `terms_name`: the licence or terms that apply; `terms_url`: link to them (empty when none are published).
- `commercial_use`: exactly one of `Allowed` (the terms say so), `Not addressed` (terms exist but are
  silent, or none are published), `Quoted figures only` (press and survey reports: single published
  figures quoted with the source named, no tables or charts copied). Anything else is a `DataError`
  (the Worker then serves the snapshot).
- `condition`: what we do to follow the terms; `terms_checked`: `YYYY-MM-DD`, the day we read them.
- The two rows from the car maker's newsroom (worldwide deliveries, deliveries in Japan): terms
  "Porsche Newsroom terms and conditions", `Quoted figures only`, condition "The site says its
  content is meant for journalists and not for commercial use. We quote only published figures
  and name the source."
- `japan_sales_2024_2025` (sales in Japan, 2024 and 2025, supplied by the car maker; the owner
  decided they may be shown): licence and terms "No published terms of use", no terms link,
  `Not addressed`, condition "We show the figures with the credit Porsche.", checked 2026-12-03.

### step_figures (step, label, value, population, year, source) — optional

Reference figures of each rate step's page, drawn as a small bar chart in our own design with
the step's low / start / high marks. `value` is a share; `source` is a key of the sources tab.
- `has_car`: households that own a car, by yearly income (2014 survey, table 41, all
  households): 20M yen or more 87.6%, 15 to 20M 85.4%, 12.5 to 15M 88.0%, 10 to 12.5M 91.4%, all
  incomes 72.8%; employee households at 20M yen or more 96.7% (sample of 128); 12M yen or more,
  passenger cars, 76.9% (Consumer Confidence Survey, March 2026); all households in Tokyo's 23
  wards 41.6% (JAMA fiscal 2025).

### limits (method, order, title, text, effect, where) — optional

The weak points of each method, shown on its Limits page (Top-down 12 rows, Comparison 10;
Bottom-up none). `method`: `top-down` or `comparison`. `effect`: `too_high`, `too_low` or
`either` (tag "Makes the result too high", "Makes the result too low", "Could go either way").
`where`: zero or more jump targets in the form of the sources' `used_in` (`route#element; ...`),
shown as "See it" links that jump and highlight like the Sources page; `ui.test.mjs` checks every
target exists. `text` may hold `{setting_key}` (today `{years_buyer_keeps_car}`): the page puts
in that setting's value, so the text cannot go stale. Other numbers in a limit's text are typed;
the share of under-45 households in "The age filter is our choice" (14% = 61,900 of 442,800 at 20M
yen) is checked against the income tab by `test_build_data.py`. "The likely range rests on three assumptions" (comparison, last row) types
"9 chances in 10" and "1 in 3": update it by hand if `end_cases_chance` changes.

## Worker

`src/worker.js` exports only the fetch handler: `wrangler dev` refuses a main module with other
named exports, so the logic and its exports for the tests live in `src/api.js`.

`wrangler.jsonc`: `main` = `src/worker.js`, `assets.directory` = `./dist`,
`assets.binding` = `ASSETS`, `assets.run_worker_first` = `["/api/*"]` (checked against the
Cloudflare static-assets binding docs; a wrangler 4.169 dry run accepts it). `SHEET_ID` is a Cloudflare secret, not a var in this
file (see "The live sheet" below).

`GET /api/data`:
- `SHEET_ID` not set: the snapshot, `source: "snapshot"`, reason "SHEET_ID is not set".
- `SHEET_ID` set: every tab from
  `https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:csv&headers=1&sheet=<tab>`
  (`headers=1` added so gviz never merges rows into the header). Parsed, checked, cached per
  isolate for 300 s, `source: "sheet"`, `fetched_at`. The sheet must be shared as "anyone
  with the link can view".
- Any failure (network, HTTP error, a web page instead of CSV = not public, missing tab,
  missing column, bad number): the snapshot with `source: "snapshot"` and a short `reason`;
  the sheet is retried after 60 s. gviz answers an unknown tab name with the first tab, so a
  missing tab is caught by the column check.
- Other `/api/*` paths: 404; non-GET on `/api/data`: 405. Everything else: static files.
- Response `Cache-Control: public, max-age=60`. `dist/_headers` gives `/data/*` 300 s.
- The sheet id is never sent to a browser: every response body is scrubbed of it.

## The live sheet

The page reads its tables from one Google Sheet with one tab per table. The sheet is shared as
"anyone with the link can view", but its id is kept out of this repository and out of every
response, because the sheet shows who owns it. The id lives only in the Cloudflare secret
`SHEET_ID` (set once with `npx wrangler secret put SHEET_ID`; secrets stay across deploys). For
a local run, put `SHEET_ID=...` in `topdown/site/.dev.vars` (git-ignored).

Every cell in the sheet is plain text. Google's CSV export picks one type per column and blanks
the cells of the other type, and the `settings` tab mixes numbers and words in one column. The
Worker turns the text back into numbers, the same way the build does. Keep new cells as plain
text (Format > Number > Plain text).

| Path | What |
|---|---|
| `tools/topdown_dashboard/make_sheet_xlsx.py` | Builds one `.xlsx` with a tab per `topdown/app_data/*.tsv`, all cells as text: `python3 -I tools/topdown_dashboard/make_sheet_xlsx.py --out <file>`. Uploading it to Google Drive gives a new sheet |
| `tools/topdown_dashboard/check_sheet.mjs` | Compares the live sheet with `snapshot.json`, row by row: `SHEET_ID=... node tools/topdown_dashboard/check_sheet.mjs` (exit 0 = same) |

Which one wins: the sheet. A change typed into the sheet shows on the page within about five
minutes. `build_data.py` rewrites the TSVs and the snapshot but does not touch the sheet, so
after a rebuild the sheet has to be updated too, or the page keeps showing the sheet's older
numbers. `check_sheet.mjs` shows whether the two differ.

## Engine (`topdown/site/dist/js/engine.js`)

All numbers are full precision. Use `roundTo100(x)` for display only. The sheet shows a
step's change as the difference of the two rounded totals (`roundTo100(after) -
roundTo100(before)`); the engine's `change` is the exact difference.

Constants: `SCHEMA`, `TAB_COLUMNS`, `OPTIONAL_TAB_COLUMNS` (`step_figures`, `limits`), `REQUIRED_SETTINGS`, `AGE_GROUPS`, `PARKING_RULES`
(`{any, every, every_size}` -> label), `BASE_STEPS` (the fixed steps, `[{key, label, branch}]`),
`LIMIT_METHODS`, `LIMIT_EFFECTS` (effect -> tag text), `DataError`.
`funnelSteps(data)` -> every step in order (`BASE_STEPS` then the steps tab, each with `rateStep`);
`rateStepKeys(data)` -> the steps tab's keys.

### Loading

- `validateTabs(input)` -> tabs; throws `DataError`.
- `dataFromTabs(input)` -> `data`. `input` = the snapshot / API JSON or its `tabs` object.
  Throws `DataError` with a short reason when anything required is missing or not a number.
- `defaultFilters(data)` -> filters object (below), from the settings tab.
- `parseRule(ruleOrLabel)` -> `"any" | "every" | "every_size"`.
- `parseUsedIn(text)` -> `[{ route, element }]` (the sources tab's `used_in`); `data.sources[i].usedIn`.
- `stepFigures(data, step)` -> the `step_figures` rows of one step (`[]` when the tab is missing).
- `limitsOf(data, method)` -> the `limits` rows of one method, in order: `{ method, order, title,
  text, effect, where: [{ route, element }] }` (`[]` when the tab is missing).

### Top-down

`computeFunnel(data, filters)`; every field optional (missing = default):

```
{ incomeYen: 20000000, ages: ["under 25", ...] | "all",
  car: { weightKg, widthMm, lengthMm, heightMm },
  parkingRule: "any" | "every" | "every_size",
  lotAreas: "all" | [area_group...], lotBuildings: "all" | [building_group...],
  chargerDistanceM: 500, countDealers: true,
  steps: { age, income, apt_parking, apt_parking_fits, apt_charging, houses_pass, <rate step keys>: boolean },
         // "afford" (the old key of the income step) is still accepted; unknown keys are ignored
  rates: { <rate step key>: number | "rate" | "low" | "high" | "strict" },
  overrides: { shareApartmentsWithParking, mechShare, ownChargerShare, housesPassShare, flatSpacesPassShare } }
```

Returns:

```
{ start: { key: "all", label, households },
  steps: [ { key, label, branch: "all"|"apartment"|"house", rateStep, on, before, after, change,
             shareKept, rate, status } ],            // order = funnelSteps(data)
  result: { key: <last step key>, label, households },
  branches: { houses: { afford, pass },
              apartments: { afford, withParking, parkingFits, publicCharger, ownCharger, pass },
              canParkCharge },
  income: householdsAtOrAbove(...) result | null (age and income steps both off),
  gap: { households, step: "age" | "income" | null },  // income or age not recorded
  params: { shareApartmentsWithParking, mechShare, ownChargerShare, housesPassShare,
            flatSpacesPassShare, stepRates: { <key>: rate }, parkingRule,
            lotFail: { share, failLots, baseLots } | null, chargerShare: number | null },
  filters }                                           // the filters actually used
```

Each step's `before` is the previous step's `after` (the waterfall). `rate` is the share the
step applies (null when off); for `apt_parking_fits` it is `mech x (1 - lotFail) + (1 - mech)
x flat`, for `apt_charging` `charger + (1 - charger) x own`.

Helpers for the detail tabs:

- `householdsAtOrAbove(data, incomeYen, { ages, alphaTop })` -> `{ incomeYen, ages, owners,
  renters, total, houses, apartments, other, byAge: { [age]: { owners, renters, total,
  houses, apartments, other } } }`.
- `incomeEquation(data, incomeYen, { ages, alphaTop })` -> the variables of
  `households at or above X = households at the step below x (step below / X) ^ alpha`:
  `{ incomeYen, ages, case: "step"|"between"|"first"|"top", below, above (each { yen, owners,
  renters, total } or null), owners / renters: { value, method, alpha }, total: { value, alpha
  (effective, for the summed series) }, alphaTop: { value, fromSettings, note } }`. "step" = read
  from the survey (no curve); "first" = below the first step above 0 (straight line); "top" =
  above the last step (alpha from the settings tab). Its total equals `householdsAtOrAbove`.
- Age and income steps: age = the ticked groups at any income (the income line 0); income =
  of those, the households at or above the line. Age off = all six groups; income off = line 0;
  both off = all households pass (split by table 49-1). `gap.households` = all households minus
  the households with a known income and age (3,235,400); they drop at the first of the two
  steps that is on (`gap.step`). Defaults (all ages, example car 1,750 kg): 55,665,000 ->
  52,429,600 with an age recorded (the age step drops only the 3,235,400 gap) -> 442,800 at the
  income line -> 427,300 with parking -> 414,300 parking takes the car (425 of 1,591 lots fail)
  -> 325,300 can park and charge -> 250,128.4 already have a car (shown 250,100). With only the
  three youngest groups ticked: 13,025,600 -> 61,900 -> 59,100 -> 56,800 -> 40,800 -> 31,356.8.
- `incomeDistribution(data, { ages })` -> `{ bands: [{ minYen, maxYen|null, owners, renters,
  households }], alphas: [{ fromYen, toYen|null, alpha }], total }`.
- `lotFailShare(data, car, rule, { areas, buildings })` -> `{ share, failLots, baseLots }`
  (defaults: all areas, housing).
- `lotPassCurve(data, { by: "weight"|"width", values, car, rule, areas, buildings })` ->
  `[{ value, passShare, failShare, baseLots }]` (defaults: weights 1,000 to 3,000 by 50 with
  rule any; widths 1,600 to 2,200 by 10 with rule every_size).
- `lotGroups(data)` -> `{ areas: {name: lots}, buildings: {name: lots} }`.
- `chargerShare(data, distanceM, countDealers)` -> share; `chargerTable(data)` -> rows.

### Comparison

`computeComparison(data, { petrolSalesPerYear, supplyCapPerYear, endCasesChance })`
(defaults from settings; null / empty = not known; `endCasesChance` outside (0, 1) is a
`DataError`; other keys, such as the old `japanKeepRate`, are ignored) returns:

```
{ cases: [ { key, label, market, role, electricSales, electricPeriod, petrolSales,
             petrolPeriod, keepRate, note, source, setsRange } ],   // setsRange: low, base, high
  low:  { key, label, market, keepRate, source },
  base: { key, label, market, keepRate, source },   // the headline number
  high: { key, label, market, keepRate, source },
  reference: [ { key, label, market, keepRate, source, note } ],   // never in the range
  range: { low, high, swapped, baseOutside },  // min and max of the low and high cases
  warning: [ { key, label, keepRate, note, afterReturn: { before, after, period, change } } ],
  afterLaunch: { perMonthFirst, perMonthSecond, firstPeriod, secondPeriod, change },
  per100: { perYear: { low, base, high } },     // per 100 petrol cars a year
  cars: null | { petrolSalesPerYear, supplyCapPerYear, perYear: { low, base, high },
                 uncapped: { perYear: { low, base, high } }, capped: { low, base, high } },
  endCasesChance,                               // the setting (or option); null = empty
  likely: null | { endCasesChance, z, chance,   // chance: one spread each side, 0.6827
                   spread: { low, high }, keepRate: { low, high }, per100: { low, high },
                   cars: null | { perYear: { low, high }, uncapped: { low, high },
                                  capped: { low, high } } },
  unit: "cars per 100 petrol cars a year" | "cars a year", status: "per_100" | "cars" }
```

The likely range (the figure shown beside the base case). The rule, in the words the page uses:
1. a bell curve centred on the base case (Macan, Japan);
2. the low and high cases mark the edges that hold 9 chances in 10 (`end_cases_chance`);
3. the likely range is one spread each side of the centre, which holds about 2 chances in 3 (68%).
In numbers: `z = endCasesZ(endCasesChance)` (the standard normal quantile of `(1 + chance) / 2`;
1.6449 for 0.9, 1.9600 for 0.95); each side has its own spread, `spreadLow = (base - low) / z`,
`spreadHigh = (high - base) / z`; `likelyLow = base - spreadLow`, `likelyHigh = base + spreadHigh`
(a standard deviation each side, but the page never says so). Cars a year = starting number x
the likely keep rates, each held to the supply cap with its own `capped` flag. No likely range
(`likely: null`) when `endCasesChance` is empty, the cases are swapped (`range.swapped`) or the
base case lies outside the range (`range.baseOutside`): the pages then show the end cases, as
before. Defaults: keep rates 33.0% to 72.3% (spreads 18.4 and 20.9 points), 413.0 to 904.8 cars
a year (shown "likely 413 to 905"). With 0.95: 36.0% to 69.0%. The halfway points between the
base and the end cases (36.3% and 68.6%) belong to two spreads, a chance of about 0.9545.
Helpers: `normalQuantile(p)` (Acklam's approximation, about 1e-9), `endCasesZ(chance)`,
`LIKELY_RANGE_CHANCE` (0.6827).

Per year only (no `window`, no `monthsCounted`). `low` and `high` of `per100` and `cars` are the
range (min / max; `swapped` = the low case is above the high case). The base case is never
reordered: when its keep rate lies outside the range it stays the base and `range.baseOutside` is
true (the Comparison Overview then says so). The supply cap holds all three, each with its own
`capped` flag. A missing or doubled low, base or high case is a `DataError` (also checked here,
for data built by hand). Defaults give 21.2, 51.4 and 85.8 per 100 petrol cars a year (shown 21,
51 and 86) and, with the starting number 1,250.6 from the settings, 264.7, 643.1 and 1,073.6 cars a
year (shown 643, range 265 to 1,074); with sales of 600 a year, 309 (127 to 515); a cap of 300
holds the base and the high end. `startingNumber(data)` -> `{ rows: [{ key, year, sales, used, note, source }], average,
years: [first, last] used, usedYears, yearsText ("2017 to 2020 and 2024"), missingYears (years
between the first and last row with no row: [2021, 2022, 2023]), value }` (the `japan_petrol_model`
series behind the setting). `yearsText(years)` puts years in words (runs of three or more as "a to
b"; `build_data.py` `years_text` is the same). `japanKeepRateBasis(data)` -> `{ rows, electric,
petrol, keepRate, model }` (the `japan_macan` rows behind the base case, same rule as the build; drawn
on the Base case page) or null. `RANGE_ROLES` = low, base, high; `CASE_ROLES` = those plus
reference, warning, context. `comparisonSeries(data, { group, market, model, fuel })` filters the series;
`defaultComparisonInputs(data)` gives the inputs from settings.

### Overview: the market levels (circles)

`computeMarketLevels(data, { topDown: filters, comparison: inputs, yearsBuyerKeepsCar })`
(`yearsBuyerKeepsCar` default: the setting; `null` = not known; `defaultYearsBuyerKeepsCar(data)`)
-> `{ yearsBuyerKeepsCar, unit: "households", levels: [tam, sam, som], share }`, in funnel order,
full precision (no rounding):

- `tam` (Could buy, method `top_down`): `status: "ok"`, `households: { value }` (the funnel
  result; needs no years), `carsPerYear: { status: "ok"|"needs_years", value }` (households /
  years; `null` without years).
- `sam` (We target, method `bottom_up`): `status: "not counted yet"`, `households: { value: null }`,
  `carsPerYear: { value: null }`, `bounds: { low, high }` = where the count must land: between the
  SOM likely high end (the figure the Overview shows; the high case when there is no likely
  range; `null` when SOM is not known) and TAM. A plain count once the target customer
  profiles are set (no conversion rate).
- `som` (Expected to buy, method `comparison`): `status: "ok"|"needs_years"|"needs_sales"`,
  `households: { low, base, high }` = cars a year x years (`null` unless `"ok"`; base = the main
  figure), `carsPerYear: { status: "cars"|"needs_sales", low, base, high, capped: { low, base, high },
  supplyCap, per100: { low, base, high }, petrolSalesPerYear }` (the comparison result, held to the
  supply cap; per 100 petrol cars when the petrol sales are missing), `likely: null | { per100:
  { low, high }, carsPerYear: null | { low, high, capped: { low, high } }, households: null | { low,
  high } }` (the likely range; households need the years).
- `share`: SOM households / TAM households, `{ low, base, high, likely: null | { low, high } }`
  (`null` when either is missing).

Defaults: TAM 250,128.4 households (shown 250,100), 50,026 cars a year; SOM 643.1 cars a year,
likely 413.0 to 904.8 (end cases 264.7 to 1,073.6), x 5 = 3,215.6 households, likely 2,065.2 to
4,524.0 (end cases 1,323.3 to 5,367.8). Shown: "about 3,200 households (2,100 to 4,500)" and "about
643 cars a year (413 to 905)"; share 1.29%, likely 0.83% to 1.81% (end cases 0.53% to 2.15%), shown
"Expected to buy is about 1.3% of the households that could buy (0.8% to 1.8%): about 1 in 78."
(`somTexts` in `pages_misc.js`; `fmtSmallPct`, `fmtOneIn` in `format.js`). The SOM row and the share
line show the likely range; without one they show the end cases, as before. SAM must land between
about 4,500 (the SOM likely high end) and 250,100.

The Overview page (`pages_misc.js`, drawing in `charts_overview.js`: `circleNodes`) is one block,
"Market size" ("Households · circle areas to scale"): nested circles and a list of the three
levels. Each row of the list: tag (TAM / SAM / SOM, with a question mark), plain name, method
link, households (`fmtHH`) and cars a year as the second line; under the block, SOM as a share
of TAM and one formula line. One SVG lies over the block. The circles' AREAS are to scale: radius
= R x sqrt(households / TAM households), no log scale and no inset (`circleRadii`). All circles
touch the same bottom point: TAM (lavender), SAM inside it, SOM inside that as three nested
circles: the likely high end (lightest blue), the base case (mid blue) and the likely low end (navy;
the high and low cases when there is no likely range, `somEnds`). The SOM row
shows the base case first ("about 3,200 households", "about 643 cars a year") with the likely range
beside it; the share line likewise. The SOM question mark says the range is the likely range (2
chances in 3) and that the Comparison page also shows the low and high cases. SAM without a count is a dashed, empty
circle halfway between SOM's outer circle and TAM (not to scale); once the engine returns a value it
is a true-scale circle like the others. Layout by the block's width (`circleLayout`): 560 px or
more = circles left (TAM diameter 40% of the width, 200 to 340 px), list right, a thin leader
line from each circle's edge (SOM: the outermost circle, the likely high end) to its row's tag; below 560 = circles on top,
centred (diameter up to 340 px, the width less 24), list below, no leader lines, a small colour
key on each row. States: no petrol sales (SOM shows the per-100 figures and a waiting message, no
SOM circle), no years (TAM households and circle stay; TAM cars a year and SOM households ask for
the years, no SOM circle), supply cap reached ("held to the supply cap"). Circles change size
smoothly and fade in when they appear (no motion with reduced motion). Hover sources: the TAM
circle as the TAM households, the SOM circles as the SOM households.
The Bottom-up page ("Who we target") draws where the count must land (`landNodes`): one line of
households from 0 to TAM at true scale with the dashed zone from the SOM likely high end (the
figure the Overview shows, "Expected to buy (SOM), likely high end: 4,500") to TAM.

## Rules chosen where the brief left a choice

Income:
- Counts: owners + renters of table 45-2 for the ticked age groups (the sheet's
  data_byTenure). This reproduces 442,800 (the 45-2 "all ages" row says 443,600) and 3,178,300.
- House / apartment: `houses = owners x ownerHouseShare(X) + renters x renterHouseShare(X)`,
  same for apartments; other = total - houses - apartments. Owner shares from table 175-1 at
  its 11 steps; renter shares from 49-1 minus 175-1 at 0, 3, 5, 7, 10 million yen. Shares are
  national (all ages); age matters only through the owner / renter mix. This reproduces
  every house / apartment check value exactly.
- Shares between steps: straight line in yen between the two nearest share steps; at or
  above the last step: that step's share (20M for owners, 10M for renters).
- Counts between steps: the power curve is applied to the owner series and the renter
  series separately, each summed over the ticked ages. Below 1M: straight line between 0
  and 1M. If a step count is 0: straight line. Above 20M: `N(20M) x (20M/X)^alpha`.
  `byAge` curves each age alone, so between steps its sum can differ slightly from the total.
- Income step off: all 55,665,000 households pass (ages ignored), split by table 49-1
  (29,319,400 in houses, the rest counted with apartments).

Parking:
- A limit equal to the car's value passes (the sheet's `highest < W` fails). This is what the
  sheet export and its check counts use; the "above 1,700 kg" figures on the old slides used
  the stricter reading.
- any: base = lots with a weight limit; fails if the tightest weight < car weight.
- every: same base; fails if the best weight < car weight.
- every_size: base = lots with a weight limit and a width, length and height limit; fails
  unless best weight >= weight and best width >= width and best length >= length and best
  height >= height (per-lot best limits, as in the sheet export's size check; this matches
  its counts: 284 of 1,586 housing lots for its first test car). Tightest sizes are published
  but not used by any rule.
- Lots with no weight limit are left out of the share. Default lots: housing, all areas.

Charging: exact at table distances, straight line between them, from 0 at 0 m below 100 m,
the 3 km value beyond 3 km. Building-count shares, Tokyo's 23 wards, used for all of Japan.

Funnel order: main earner's age (`age`), income (`income`), apartment parking, parking fit,
apartment charging, houses, then the rate steps of the steps tab (today: already has a
car). Switching a step off makes it pass everyone (`after = before`);
`flat_spaces_pass_share` is part of the parking-fit step.

Comparison: supply cap is in cars a year and holds the low, base and high figures and the two
likely ends alike, each with its own flag. If the
high case falls below the low case the range is reported as min / max with `range.swapped =
true`; a base case outside the range keeps its role and value, with `range.baseOutside = true`.

## Check values (engine, from local data)

| check | target | engine (full precision -> shown) |
|---|---|---|
| 20M, all ages: afford | 442,800 | 442,800 |
| houses | 266,100 | 266,077.2 -> 266,100 |
| apartments + other | 176,700 | 176,722.8 -> 176,700 |
| 20M, youngest three: afford | 61,900 | 61,900 |
| houses / apartments | 30,100 / 30,400 | 30,138.7 / 30,429.9 -> 30,100 / 30,400 |
| other | 1,400 | 1,331.3 -> 1,300 (the sheet's 1,400 = 61,900 - 30,100 - 30,400 of rounded values) |
| 23.5M, all ages | about 280,300 | 280,296.6 -> 280,300 |
| bands 15-20M / 20M+ / 10-15M | 664,600 / 442,800 / 3,178,300 | same |
| parking loss, youngest three, any rule, test weight 1,800 kg | about 2,300 | 2,361.6 exact; 59,100 -> 56,800 shown = 2,300; lotFail 428/1,591 = 0.2690 |
| comparison keep rates, low / base / high | 21% / 51% / 86% | 21.16% / 51.43% (1,118 / 2,174) / 85.84% |
| reference case (worldwide, never in the range) | 52% | 51.93% |
| per 100 petrol cars a year | 51 (21 to 86) | 51.4 (21.2 to 85.8) |
| starting number (average of 2017 to 2020 and 2024) | 1,251 | 1,250.6 |
| comparison, cars a year | 643 (265 to 1,074) | 643.1 (264.7 to 1,073.6) |
| likely range (end cases hold 9 chances in 10; one spread each side) | 33% to 72%; 413 to 905 cars a year | 33.03% to 72.35% (z 1.6449; spreads 18.40 and 20.92 points); 413.0 to 904.8 |
| SOM households, likely range | about 2,100 to 4,500; 0.8% to 1.8% of TAM | 2,065.2 to 4,524.0; 0.83% to 1.81% |
| top-down result (default filters: all ages, car 1,750 kg) | about 250,100 | 250,128.4 -> 250,100; / 5 years = 50,026 cars a year |
| SOM households (comparison x 5 years) | about 3,200 (1,300 to 5,400) | 3,215.6 (1,323.3 to 5,367.8) -> 3,200 (1,300 to 5,400); 1.29% (0.53% to 2.15%) of TAM (1 in 78; 1 in 189 to 1 in 47) |
| top-down result, youngest three, car 1,750 kg | about 31,400 | 31,356.8 -> 31,400 |
| default parking fit (1,750 kg) | any / every / every_size | 425 of 1,591 (26.7%) / 348 of 1,591 (21.9%) / 400 of 1,586 (25.2%) lots fail |

## Interface (stage 2)

Static files in `topdown/site/dist/`: plain HTML, CSS and JavaScript modules, no build step,
no frameworks, no external requests (the page's Content-Security-Policy allows only its own
origin). Charts are SVG written by `js/charts.js`; a small keyed patcher (`js/dom.js`) moves
bars and lines smoothly when the numbers change (off with "reduce motion").

| File | What |
|---|---|
| `index.html`, `css/app.css` | Shell: sidebar (left), page, filters panel (right); a top bar only where it holds something (the menu, the name, Reset all and Filters on phones; Filters at middle widths); a full-width navy line at the top. "Reset all" sits beside the name in the sidebar head (and in the top bar on phones, up to 900 px, where the sidebar is a drawer) |
| `js/app.js` | Data loading, address, sidebar, page mounting, highlight of jump targets |
| `js/registry.js` | Menu, routes and the data-driven element keys of every page (no DOM code) |
| `js/state.js` | Viewer state and the address (no DOM code); `resetAllState` for Reset all |
| `js/format.js` | Number formats and input parsing (no DOM code) |
| `js/filters.js`, `js/controls.js` | Filters panel (`PANEL_BY_ROUTE`: which filters each page shows; `resetPage`: the panel's Reset) and shared controls |
| `js/nav.js` | Sidebar (compact, on white): top-level rows with small two-tone filled icons and slate labels; groups open and close with an animated height and a rotating chevron; sub-pages are text only beside a thin guide line (a comparison case's name is in the tooltip); the current page on a soft light-grey rounded rectangle with navy semibold text. All greys are mixed from the page navy; no black |
| `js/search.js` | Sidebar search, no DOM code: `buildIndex(data)` (pages, with the extra `words` of their menu entry, such as TAM / SAM / SOM, every registered element, the steps, the filters, the sources, the Limits rows), `search(index, query)` (case-insensitive, any part of a word, every word must match, word forms through a rough stem; pages and sections rank above body text) |
| `js/searchbox.js` | The search field: results replace the page list while a query is typed; Up / Down / Enter / Escape; "/" or Cmd/Ctrl+K focuses it. Choosing a result uses the jump-and-highlight of the Sources links (a filter opens the panel, a source or limit row is highlighted on its page). The query is never stored, written to the address or sent |
| `js/provenance.js` | Where a value comes from, no DOM code: `resolveProv(spec, data, state)` for the specs `el:route#element` (the sources tab's used_in, or a worked-out value: `derivedSpec`), `src:key,...` (a data row's own source), `funnel:<step>|end` (the sources of every step that is on, up to that step, plus our assumptions in them: `STEP_ASSUMPTIONS`), `cars` (TAM cars a year), `cmp` (comparison cars a year), `som` (SOM households: `cmp` and the years), `methods` (the Overview funnel and the share) and `as:<assumption>` (`ASSUMPTIONS`: years kept, the example car, every house passes, flat spaces take any car) |
| `js/provcard.js` | The source card: hovering a value (300 ms), focusing a value box (each page's `data-el` boxes are tab stops; values holding a control show it when the control is focused; Tab goes into the card's links) or tapping it shows "Source" / "Sources" / "Worked out from" / "Our assumption" / "Example value", the first three items and "+ N more", each source with "See in Sources" (jump and highlight its row). Chart parts carry `data-prov` (reference-figure bars, case and series bars, starting-number bars, keep-rate pins, waterfall bars, the Overview funnel bars and inset, the Bottom-up marks); the map's own tooltip carries its source line instead. Not on the Sources and Limits pages |
| `js/help.js` | Question-mark explanations next to hard labels (texts with numbers from the data); the same popover on hover or keyboard focus of a plain button with `data-tip` (Reset all) |
| `js/pages_topdown.js`, `js/pages_comparison.js`, `js/pages_misc.js`, `js/pages.js` | The pages (a rate step's page is `stepPage(key)`, added for each steps-tab row by `addStepPages`; the Limits pages are `limitsPage(method)` in `pages_misc.js`) |
| `js/map.js` | The Tokyo map (ported from `tools/charger_reach/template.html`, restyled) |

Data: `fetch("/api/data")` then `dataFromTabs`; on failure `data/snapshot.json`. No data status is
shown on the page (where the data came from is kept in `app.meta`).

Address: `#/<route>?inc=&ages=&rule=&dist=&dealers=&<rate step key>=&off=&yk=&hl=` (only values
that differ from the defaults; today the rate parameter is `has_car`; `yk` = years a buyer
keeps a car, state key `yearsKept`). Parameters and `off` keys of removed steps are ignored. `hl=<element>`
highlights that element when the page opens; the Sources page's "used in" links use it (an
element in the filters panel opens the drawer on a phone). Privacy: the car's weight and size
stay in memory only (never in the address, storage, cookies or a request; inputs have
autocomplete off). The comparison values are not viewer inputs: they come from the settings tab.

Filters panel: it shows only the filters that change the current page. Top-down > Overview:
all Top-down filters (income line, age groups, car weight and size, parking rule, charger
distance, count dealers, every rate step's rate); Income: income line and age groups; Parking:
car and rule; Charging: distance and dealers; a rate step's page: that step's rate; top-level
Overview: years a buyer keeps a car. Other pages (Bottom-up, Comparison, Limits, Sources) have no panel
(it collapses). Reset (panel head, `resetPage`)
puts back only what the panel shows (on Top-down > Overview also every step switch). Reset all
(sidebar head; top bar on phones) puts every value a viewer can change back to the defaults
from the data, on every page: income line, age groups, the car's weight and size (memory
only), parking rule, lot areas and building groups, charger distance, count dealers, every step
switch and rate, years kept (`resetAllState`, the same as a fresh load). The viewer stays on
the page, the address loses its filter and highlight parts, the label reads "Done" for about a
second and a polite live region says "All filters are back to standard.". The search index has
no entries for buttons, so neither Reset is in it. The income
line is a slider from 0 to `income_slider_max_yen` in steps of `income_slider_step_yen`
(settings tab; the survey steps are marked under the track). Hard labels carry a question mark
with a short explanation (`js/help.js`).

Motion: the page content rises in lightly staggered on load and on page change; numbers count
to new values (`tweenText`), changed texts fade in (`swap`), chart parts glide (keyed SVG patch
in `js/dom.js`); sidebar groups open with an animated height and a rotating chevron. With "reduce motion" there is no
movement.

Rate steps: `registry.registerSteps(data)` (called by `app.js` once the data is in) adds each
steps-tab row's page, element keys (`step-<key>` on Top-down > Overview; `rate`, `filter-<slug>`,
`after`, `figures` on its page) and panel filter; `filters.js`, `help.js` and `state.js` read the
same rows. The sidebar icon of a step is `ICONS[route]` in `nav.js` (a plain step icon otherwise).

Limits pages: title "Limits of this method", one message line, a count of the rows by effect,
then a numbered list (title, text, effect tag, "See it" links). No filters.

Comparison sidebar: Overview, Low case, Base case, High case, Warning case, After launch, Limits.
The old address `#/comparison/adjust` (the removed "Japan adjustment" page) loads the Base case page
(`ROUTE_ALIASES` in `registry.js`, read by `applyHash`); links written from it use the new address.

Comparison > Overview: the headline is the base case (`result`: big "643" electric cars a year,
"likely 413 to 905" beside it, and in the small line "1,251 petrol cars a year × keep rate, that is
51 per 100; end cases 265 to 1,074"; the keep-rate box "51%" with "likely 33% to 72%" and the small
line "Base: Macan, Japan. End cases: 21% (Abarth, Europe) to 86% (Macan, Germany)"; texts from
`cmpHeadline`, case labels from the cases tab). The lead sentence: "Similar models kept 21% to 86%
of their petrol sales after going electric. The base case, Macan, Japan, kept 51%; the likely range
is 33% to 72%." The keep-rate range chart (`keep-range`, `rangeNodes`) has a light band between
the end cases, a darker band for the likely range inside it with the small label "likely range:
33% to 72%", the low, base and high pins and the warning pin; the base pin is the widest, navy,
with the strongest label; no reference pin. Each pin's hover source is its own case; the light
band's the low and high cases; the likely band's and its label's the low, base and high cases.
One question mark next to the chart title (help key `likely`, hidden when there is no likely
range) explains the three-step rule in plain words. Without a likely range (base case outside the
range, cases swapped, or `end_cases_chance` empty) the page shows the end cases beside the figures
as before, with the "outside the range" notice.

Comparison > Overview also has "Where the starting number comes from" (with a question mark that
names the years averaged, the years left out and why, and the unknown years): the yearly sales in
Japan of the petrol model it replaces (`start-chart`, built by `startNodes` in
`pages_comparison.js`, no DOM) and the average used (`start-average`); the line and the figure
name the used years from the data ("2017 to 2020 and 2024"). Used years are navy; years not used
(2016, 2025) are grey with "not used:" and their note under the year. Years with no row (2021 to
2023) get one empty slot: no bar, no value, a break in the axis and "2021–2023 / not known" under
it. The dashed average is drawn over each run of used years only (2017 to 2020, and 2024), never
across the gap. The chart is up to 720 px wide.

Comparison > Base case ("Base case: Macan, Japan", the label from the cases tab) shows the keep
rate in Japan (`keep-rate`, "1,118 electric (2025) ÷ 2,174 petrol (2024)", with a question mark:
how it is measured and why it is the middle case, help key `base`), the yearly sales in Japan of
the same model, petrol and electric (`chart`, `japanNodes`, bracket "51% kept"), and as supporting
evidence the reference case: "Worldwide, with petrol also still on sale" 51.9% (`world-keep-rate`,
with a question mark, help key `reference`) and its yearly sales (`world-chart`). The Japan
figures are claimed by the sales in Japan source, the worldwide ones by the worldwide deliveries
(which feed nothing else).

Map: `copy_map.py` copies the map data of `charging/site/dist/index.html` (without the charger
site names) and `buildings.bin` into `dist/map/`; the Charging page fetches them only when it
is opened. Its distance and "count dealers" are the dashboard's filters (table distances).
At the table distances the map's building counts equal the `charger_reach` table.
