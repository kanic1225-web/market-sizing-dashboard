"""Build the data tabs and the JSON snapshot for the public top-down funnel dashboard.

Reads only local files of the project folder (no network):
  housing_income/sheet_export/data_households.tsv      income step (2023 Housing and Land Survey)
  parking_weight/mlit_2023_mechanical_parking_share.csv parking shares (ministry condo survey)
  charging/mlit_2023_condo_ev_charger_share.csv        own-charger share (same survey)
  parking_weight/at_parking/{spaces,index,lot_buildings}.csv  mechanical lot limits, via
      tools/parking_scraper/export_sheet_rows.py (the same lot rows as the parking sheet)
  charging/site/build_report.txt                       charger reach table (Tokyo 23 wards)
  comparison/kba_porsche_models.csv, comparison/SOURCES.md  comparison method cases and series

Writes:
  topdown/app_data/<tab>.tsv              one tidy table per tab, ready to paste into a Google Sheet
  topdown/site/dist/data/snapshot.json    the same content as one JSON document

Standard library only. Run from the project folder:
    python3 -I tools/topdown_dashboard/build_data.py [--root DIR] [--date YYYY-MM-DD]
"""

from __future__ import annotations

import argparse
import csv
import datetime as _dt
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parent.parent  # the project folder

SCHEMA = 1
TABS = ["settings", "income", "parking_lots", "charger_reach", "steps", "comparison_cases",
        "comparison_series", "sources", "step_figures", "limits"]
# Tabs the Worker and the engine accept as missing (the interface then leaves out what they feed).
OPTIONAL_TABS = ["step_figures", "limits"]

# Columns of every tab, in order. The Worker and the engine require exactly these names
# (extra columns are ignored, missing ones are an error).
COLUMNS = {
    "settings": ["key", "value", "note"],
    "income": ["use", "income_min_yen", "age_group", "tenure", "home_type",
               "households_at_or_above", "source_table"],
    "parking_lots": ["area_group", "building_group", "weight_best_kg", "weight_tightest_kg",
                     "width_best_mm", "length_best_mm", "height_best_mm",
                     "width_tightest_mm", "length_tightest_mm", "height_tightest_mm", "lots"],
    "charger_reach": ["distance_m", "label", "buildings_total", "buildings_with_dealers",
                      "buildings_without_dealers", "share_with_dealers", "share_without_dealers"],
    # "help" (one plain sentence for the step page) and "menu_label" (a shorter sidebar label)
    # are optional for the engine and the Worker
    "steps": ["key", "label", "rate", "low", "high", "strict", "status", "source", "note", "help",
              "menu_label"],
    "comparison_cases": ["key", "label", "market", "role", "electric_sales", "electric_period",
                         "petrol_sales", "petrol_period", "keep_rate", "note", "source"],
    # "used" and "note" are optional for the engine and the Worker (empty used = TRUE)
    "comparison_series": ["key", "group", "market", "model", "fuel", "year", "period", "months",
                          "sales", "source", "used", "note"],
    "sources": ["key", "name", "used_for", "credit_line", "licence", "url", "used_in",
                "terms_name", "terms_url", "commercial_use", "condition", "terms_checked"],
    "step_figures": ["step", "label", "value", "population", "year", "source"],
    "limits": ["method", "order", "title", "text", "effect", "where"],
}

AGE_GROUPS = ["under 25", "25 to 34", "35 to 44", "45 to 54", "55 to 64", "65 or more"]
# Default: every age group ticked. The top-down number is an upper limit, and age does not
# stop anyone from buying.
DEFAULT_AGES = list(AGE_GROUPS)
STEP_YEN = [0, 1_000_000, 1_500_000, 2_000_000, 3_000_000, 4_000_000, 5_000_000,
            7_000_000, 10_000_000, 15_000_000, 20_000_000]
RENTER_STEP_YEN = [0, 3_000_000, 5_000_000, 7_000_000, 10_000_000]
ALPHA_ABOVE_TOP = 2.8354637077730165   # ln(305,000 / 162,000) / ln(25 / 20), tax agency table 16
END_CASES_CHANCE = 0.9   # chance that the car lands between the low and high case (our assumption)

CHARGER_DISTANCES = [("100 m", 100), ("250 m", 250), ("500 m", 500), ("750 m", 750),
                     ("1 km", 1000), ("1.5 km", 1500), ("2 km", 2000), ("3 km", 3000)]

BUILDING_GROUP = {   # building type of the parking sheet (column K) -> published group
    "Apartment building": "housing",
    "Housing with shop or workshop": "housing",
    "House": "housing",
    "Office": "not_housing",
    "Shops or hotel": "not_housing",
    "Public or other": "not_housing",
    "Parking or transport building": "not_housing",
    "No label in the building data": "no_label",
    "No building found": "no_label",
}

STEPS = [
    {"key": "has_car", "label": "Already has a car", "menu_label": "Already has a car",
     "rate": 0.769, "low": None, "high": 0.967, "strict": None, "status": "data",
     "source": "Share of households with income of 12 million yen or more that own a passenger "
               "car: 76.9% (Consumer Confidence Survey, March 2026, the newest figure). High: "
               "96.7%, employee households with income of 20 million yen or more (2014 National "
               "Survey of Family Income and Expenditure, table 41, small sample of 128). The same "
               "2014 table gives 87.6% for all households with income of 20 million yen or more.",
     "note": "The newest survey has no band for 20 million yen or more. The last survey that "
             "had one is from 2014 (87.6%).",
     "help": "Share of households that already have a car. The car is usually bought as a "
             "second car, so these are the households that count."},
]

# The sources. Their used_in column ("route#element; ...") is built from USED_IN below.
SOURCES = [
    {"key": "housing_survey", "name": "2023 Housing and Land Survey (Statistics Bureau of Japan)",
     "used_for": "Households by income, age of main earner, "
     "owner or renter, and house or apartment",
     "credit_line": "「令和5年住宅・土地統計調査」（総務省統計局）を加工して作成",
     "licence": "e-Stat terms of use (compatible with CC BY 4.0)",
     "url": "https://www.e-stat.go.jp/stat-search/files?tstat=000001207800"},
    {"key": "tax_agency_salary", "name": "2023 Statistical Survey of Private Salaries (National Tax Agency)",
     "used_for": "How fast incomes thin out above 20,000,000 yen "
     "(alpha from 305,000 people over 20M and 162,000 over 25M, table 16)",
     "credit_line": "「令和5年分 民間給与実態統計調査」（国税庁）を加工して作成",
     "licence": "公共データ利用規約（第1.0版）(PDL1.0)",
     "url": "https://www.nta.go.jp/publication/statistics/kokuzeicho/minkan2023/pdf/R05_001.pdf"},
    {"key": "condo_survey", "name": "2023 Condominium Survey (Ministry of Land, Infrastructure, Transport and Tourism)",
     "used_for": "Condos with parking, mechanical share of parking "
     "spaces, condos with their own charger",
     "credit_line": "「令和5年度マンション総合調査」（国土交通省）を加工して作成",
     "licence": "公共データ利用規約（第1.0版）(PDL1.0)",
     "url": "https://www.mlit.go.jp/jutakukentiku/house/content/001750163.pdf"},
    {"key": "parking_listings", "name": "Parking limits we collected from public listings",
     "used_for": "Weight and size limits of mechanical parking lots "
     "for monthly rent (Tokyo 23 wards, Osaka, Nagoya, Yokohama). We collected them ourselves "
     "from public listings and publish only anonymous counts, so there is no link to a table.",
     "credit_line": "at-parking.jp の掲載情報を集計",
     "licence": "No terms of use published by the site; used as totals and shares only",
     "url": None},
    {"key": "plateau", "name": "PLATEAU building data (Ministry of Land, Infrastructure, Transport and Tourism), via Flateau",
     "used_for": "Building use around each parking lot; apartment "
     "buildings for the charger distance",
     "credit_line": "出典：国土交通省 PLATEAU（Pacific Spatial Solutions「Flateau」経由）を加工して作成",
     "licence": "CC BY 4.0 (Flateau) and 公共データ利用規約（第1.0版）",
     "url": "https://www.mlit.go.jp/plateau/site-policy/"},
    {"key": "tokyo_chargers", "name": "Public charging sites in Tokyo, March 2021 (Tokyo Metropolitan Government)",
     "used_for": "Public charging sites in Tokyo (end of March 2021)",
     "credit_line": "東京都「EV用充電設備の設置状況データ」(2021年3月末時点)を加工して作成, CC BY",
     "licence": "CC BY",
     "url": "https://www.opendata.metro.tokyo.lg.jp/kankyo/evcharge/evcharge_data_202103.csv"},
    {"key": "census_boundaries", "name": "2020 Census boundary data (Statistics Bureau of Japan)",
     "used_for": "Ward borders of the map (2020 Census boundary "
     "data, Tokyo)",
     "credit_line": "「令和2年国勢調査」（総務省統計局）を加工して作成",
     "licence": "e-Stat terms of use (compatible with CC BY 4.0)",
     "url": "https://www.e-stat.go.jp/gis/statmap-search/data?dlserveyId=A002005212020&code=13"
            "&coordSys=1&format=shape&downloadType=5&datum=2000"},
    {"key": "family_income_survey_2014", "name": "2014 National Survey of Family Income and Expenditure, table 41 (Statistics Bureau of Japan)",
     "used_for": "Households that own a car, by yearly income (step: already has a car, high "
     "value and reference figures)",
     "credit_line": "出典：総務省統計局「平成26年全国消費実態調査」（e-Stat）を加工して作成",
     "licence": "e-Stat terms of use (compatible with CC BY 4.0)",
     "url": "https://www.e-stat.go.jp/stat-search/files?stat_infid=000030780035"},
    {"key": "consumer_confidence_2026", "name": "Consumer Confidence Survey, March 2026 (Cabinet Office)",
     "used_for": "Households with income of 12 million yen or more that own a passenger car "
     "(step: already has a car, start value)",
     "credit_line": "出典：内閣府「消費動向調査」令和8年3月調査（e-Stat）",
     "licence": "Public Data License 1.0",
     "url": "https://www.e-stat.go.jp/stat-search/files?stat_infid=000040443725"},
    {"key": "jama_market_trends_2025", "name": "Passenger Car Market Trends survey, fiscal 2025 (Japan Automobile Manufacturers Association)",
     "used_for": "Households in Tokyo's 23 wards that own a car (step: already has a car, "
     "reference figure)",
     "credit_line": "出典：一般社団法人日本自動車工業会「2025年度乗用車市場動向調査」（2026年3月）",
     "licence": "Survey report, quoted with source",
     "url": "https://www.jama.or.jp/release/docs/release/2026/20260414_2025PassengerCars.pdf.pdf"},
    {"key": "kba_fz10", "name": "New car registrations in Germany, FZ 10 (Kraftfahrt-Bundesamt)",
     "used_for": "New car registrations in Germany by model, 2022 to "
     "October 2026",
     "credit_line": "Datenquelle: Kraftfahrt-Bundesamt, FZ 10, abgerufen am 24.11.2026; "
     "Datenlizenz by-2-0 (dl-de/by-2-0, https://www.govdata.de/dl-de/by-2-0). Data edited: "
     "rows selected, and \"not electric\" worked out as all registrations minus electric.",
     "licence": "Datenlizenz Deutschland - Namensnennung - Version 2.0",
     "url": "https://www.kba.de/DE/Statistik/Fahrzeuge/Neuzulassungen/MonatlicheNeuzulassungen/monatl_neuzulassungen_node.html"},
    {"key": "japan_deliveries",
     "name": "Deliveries in Japan by model, 2017 to 2020 (car maker's annual reports)",
     "used_for": "Yearly deliveries in Japan of the petrol model the car replaces, 2016 to 2020 "
     "(the starting number of the comparison method)",
     "credit_line": "Porsche AG, Annual and Sustainability Reports 2017, 2018, 2019 and 2020 "
     "(deliveries in Japan by model)",
     "licence": "Annual reports, quoted with source",
     "url": "https://newsroom.porsche.com/dam/jcr:1bd57eb7-5be6-42c1-b7e8-39be8efb6a8c/"
            "Annual%20and%20Sustainability%20Report%202020%20Porsche%20AG.pdf"},
    # Supplied by the car maker for this page (the owner decided it may be shown). No link and
    # no published terms: the url is empty and the Sources page shows no link.
    {"key": "japan_sales_2024_2025",
     "name": "Sales in Japan by model, 2024 and 2025 (Porsche)",
     "used_for": "Yearly sales in Japan of the petrol model the car replaces and of the Macan, "
     "petrol and electric. Used for the starting number and the base case (the keep rate in "
     "Japan).",
     "credit_line": "Porsche",
     "licence": "No published terms of use",
     "url": None},
    {"key": "deliveries", "name": "Worldwide deliveries by model, press releases 2023 to 2025",
     "used_for": "Worldwide deliveries by model, 2021 to 2025",
     "credit_line": "Porsche AG, press releases on worldwide deliveries (2023, 2024, 2025)",
     "licence": "Press releases, quoted with source",
     "url": "https://newsroom.porsche.com/en/2026/company/porsche-deliveries-2025-41516.html"},
    {"key": "press_abarth", "name": "Abarth registrations in Europe (press report)",
     "used_for": "Abarth registrations in Europe, first half of 2024 "
     "and 2025",
     "credit_line": "Dataforce figures reported by Automotive News Europe, via Italpassion "
     "(28 July 2025)",
     "licence": "Press report, quoted with source",
     "url": "https://www.italpassion.fr/en/abarth/dabarths-100-electric-strategy-is-a-failure-the-figures-prove-it/"},
    {"key": "press_dodge_sales", "name": "Dodge sales in the United States (press reports)",
     "used_for": "Dodge Charger and Challenger sales in the "
     "United States, 2023 and 2025",
     "credit_line": "Carscoops (January 2026) and other press and sales-tracking reports",
     "licence": "Press report, quoted with source",
     "url": "https://www.carscoops.com/2026/01/dodge-sales-collapse-2025-charger-daytona-hornet-decline/"},
    {"key": "press_dodge_2026", "name": "Electric Dodge Charger sales, 2025 and 2026 (press report)",
     "used_for": "Electric Dodge Charger sales in the United States, "
     "January to September 2025 and 2026",
     "credit_line": "InsideEVs (7 October 2026)",
     "licence": "Press report, quoted with source",
     "url": "https://insideevs.com/news/811029/dodge-charger-daytona-ev-sales-q3-2026-us-crater/"},
]

# Terms of use of each source, as we read them on the date given (terms_checked). Shown on the
# Sources page under "Terms of use". commercial_use is one of COMMERCIAL_USE:
#   Allowed              the terms say commercial use is allowed
#   Not addressed        terms exist but say nothing about it, or no terms are published
#   Quoted figures only  press and survey reports: we quote single published figures with the
#                        source named and copy no tables or charts
COMMERCIAL_USE = ["Allowed", "Not addressed", "Quoted figures only"]
_ESTAT = {"terms_name": "e-Stat terms of use (compatible with CC BY 4.0)",
          "terms_url": "https://www.e-stat.go.jp/terms-of-use", "commercial_use": "Allowed",
          "condition": "Name the source and say that we edited the data."}
_PRESS = {"terms_name": "No reuse licence (press report)", "terms_url": None,
          "commercial_use": "Quoted figures only",
          "condition": "We quote single published figures with the source named. No tables or "
                       "charts are copied.", "terms_checked": "2026-11-28"}
# The car maker's newsroom (press releases and annual reports): its terms say the content is
# meant for journalists and not for commercial use.
_NEWSROOM = {"terms_name": "Porsche Newsroom terms and conditions", "terms_url": None,
             "commercial_use": "Quoted figures only",
             "condition": "The site says its content is meant for journalists and not for "
                          "commercial use. We quote only published figures and name the source.",
             "terms_checked": "2026-11-28"}
SOURCE_TERMS = {
    "housing_survey": {**_ESTAT, "terms_checked": "2026-11-20"},
    "tax_agency_salary": {
        "terms_name": "Public Data License 1.0 (National Tax Agency website terms)",
        "terms_url": "https://www.nta.go.jp/chuijiko/copy.htm", "commercial_use": "Allowed",
        "condition": "Name the source and say that we edited the data.",
        "terms_checked": "2026-11-28"},
    "condo_survey": {
        "terms_name": "Public Data License 1.0 (ministry website terms)",
        "terms_url": "https://www.mlit.go.jp/link.html", "commercial_use": "Allowed",
        "condition": "Name the source and say that we edited the data.",
        "terms_checked": "2026-11-28"},
    "parking_listings": {
        "terms_name": "No terms of use published", "terms_url": None,
        "commercial_use": "Not addressed",
        "condition": "We follow the site's robots.txt and publish only totals and shares, never "
                     "listings, names or addresses.", "terms_checked": "2026-11-18"},
    "plateau": {
        "terms_name": "CC BY 4.0 (Flateau) and the PLATEAU site policy (Public Data License 1.0)",
        "terms_url": "https://www.mlit.go.jp/plateau/site-policy/", "commercial_use": "Allowed",
        "condition": "Name the source and say that we edited the data.",
        "terms_checked": "2026-11-28"},
    "tokyo_chargers": {
        "terms_name": "CC BY (shown on the Tokyo open data API page)",
        "terms_url": "https://spec.api.metro.tokyo.lg.jp/spec/"
                     "t000009d0000000010-2c9ca173f584beea49974f5df63b9b3b-0",
        "commercial_use": "Allowed",
        "condition": "Name the source and the licence, and say that we edited the data (we "
                     "worked out distances to apartment buildings and left out site names).",
        "terms_checked": "2026-11-28"},
    "census_boundaries": {**_ESTAT, "terms_checked": "2026-11-21"},
    "family_income_survey_2014": {**_ESTAT, "terms_checked": "2026-11-28"},
    "consumer_confidence_2026": {
        "terms_name": "Cabinet Office site rules (Public Data License 1.0)",
        "terms_url": "https://www.cao.go.jp/notice/rule.html", "commercial_use": "Allowed",
        "condition": "Name the source.", "terms_checked": "2026-11-28"},
    "jama_market_trends_2025": {
        "terms_name": "No reuse terms published; the report has no reuse notice",
        "terms_url": None, "commercial_use": "Quoted figures only",
        "condition": "We quote single published figures with the source named. No tables or "
                     "charts are copied.", "terms_checked": "2026-11-28"},
    "kba_fz10": {
        "terms_name": "Datenlizenz Deutschland - Namensnennung - Version 2.0",
        "terms_url": "https://www.govdata.de/dl-de/by-2-0", "commercial_use": "Allowed",
        "condition": "Name the source and the licence, and mark our changes.",
        "terms_checked": "2026-11-28"},
    "deliveries": dict(_NEWSROOM),
    "japan_deliveries": dict(_NEWSROOM),
    "japan_sales_2024_2025": {
        "terms_name": "No published terms of use", "terms_url": None,
        "commercial_use": "Not addressed",
        "condition": "We show the figures with the credit Porsche.",
        "terms_checked": "2026-12-03"},
    "press_abarth": dict(_PRESS),
    "press_dodge_sales": dict(_PRESS),
    "press_dodge_2026": dict(_PRESS),
}


# Where each source is used: one row per element of the interface ("route#element", see
# topdown/site/dist/js/registry.js) with the sources whose data it shows. The sources tab's
# used_in column is built from this table. An element that shows one step's data is claimed
# by that step's sources. A result that sums up the whole funnel (the waterfall, the result,
# the overview funnel) is claimed by the household counts it starts from; the other sources
# lead to it through their own steps. ui.test.mjs checks that the targets exist and that
# every element of the registry is claimed.
_INCOME = ["housing_survey", "tax_agency_salary"]
_PARK = ["condo_survey", "parking_listings", "plateau"]
_CHARGE = ["condo_survey", "plateau", "tokyo_chargers"]
_RANGE = ["kba_fz10", "press_abarth"]
_START = ["japan_deliveries", "japan_sales_2024_2025"]   # the comparison method's starting number
_BASE = ["japan_sales_2024_2025"]   # the base case: the keep rate in Japan
# Sources of each rate step's rate (the steps tab). Its page, its row in the step table and
# its filter are claimed by these; its reference figures by the sources of its figures.
STEP_SOURCES = {"has_car": ["family_income_survey_2014", "consumer_confidence_2026",
                            "jama_market_trends_2025"]}
USED_IN = [
    ("overview#range-chart", ["housing_survey"] + _RANGE + _START + _BASE),
    ("overview#td-result", ["housing_survey"]),
    ("overview#cmp-result", _RANGE + _START + _BASE),
    ("top-down/overview#result", ["housing_survey"]),
    ("top-down/overview#waterfall", ["housing_survey"]),
    ("top-down/overview#all-households", ["housing_survey"]),
    ("top-down/overview#kpi-age", ["housing_survey"]),
    ("top-down/overview#step-age", ["housing_survey"]),
    ("top-down/overview#kpi-income", _INCOME),
    ("top-down/overview#step-income", _INCOME),
    ("top-down/overview#step-apt_parking", ["housing_survey", "condo_survey"]),
    ("top-down/overview#step-apt_parking_fits", ["housing_survey"] + _PARK),
    ("top-down/overview#step-apt_charging", ["housing_survey"] + _CHARGE),
    ("top-down/overview#step-houses_pass", ["housing_survey"]),
    ("top-down/overview#kpi-park-charge", ["housing_survey"] + _PARK + ["tokyo_chargers"]),
    ("top-down/overview#branches", ["housing_survey"] + _PARK + ["tokyo_chargers"]),
    ("top-down/income#income-total", _INCOME),
    ("top-down/income#histogram", ["housing_survey"]),
    ("top-down/income#income-equation", _INCOME),
    ("top-down/income#by-age", _INCOME),
    ("top-down/income#home-split", _INCOME),
    ("top-down/income#filter-income", _INCOME),
    ("top-down/income#filter-ages", ["housing_survey"]),
    ("top-down/parking#apt-parking-share", ["condo_survey"]),
    ("top-down/parking#mech-share", ["condo_survey"]),
    ("top-down/parking#lot-fail", ["parking_listings", "plateau"]),
    ("top-down/parking#curve-weight", ["parking_listings", "plateau"]),
    ("top-down/parking#curve-width", ["parking_listings", "plateau"]),
    ("top-down/parking#filter-rule", ["parking_listings"]),
    ("top-down/charging#charger-share", ["plateau", "tokyo_chargers"]),
    ("top-down/charging#apt-can-charge", ["housing_survey"] + _CHARGE),
    ("top-down/charging#map", ["plateau", "tokyo_chargers", "census_boundaries"]),
    ("top-down/charging#reach-chart", ["plateau", "tokyo_chargers"]),
    ("top-down/charging#filter-distance", ["plateau", "tokyo_chargers"]),
    ("top-down/charging#filter-dealers", ["tokyo_chargers"]),
    ("comparison/overview#result", _RANGE + _START + _BASE),
    ("comparison/overview#start-chart", _START),
    ("comparison/overview#start-average", _START),
    ("comparison/overview#keep-range", _RANGE + _BASE + ["press_dodge_sales"]),
    ("comparison/low#keep-rate", ["press_abarth"]),
    ("comparison/low#chart", ["press_abarth"]),
    ("comparison/base#keep-rate", _BASE),
    ("comparison/base#chart", _BASE),
    # supporting evidence on the base case page (the reference case, never in the range)
    ("comparison/base#world-keep-rate", ["deliveries"]),
    ("comparison/base#world-chart", ["deliveries"]),
    ("comparison/high#keep-rate", ["kba_fz10"]),
    ("comparison/high#chart", ["kba_fz10"]),
    ("comparison/warning#keep-rate", ["press_dodge_sales"]),
    ("comparison/warning#chart", ["press_dodge_sales"]),
    ("comparison/warning#after-return", ["press_dodge_2026"]),
    ("comparison/after-launch#chart", ["kba_fz10"]),
]


def step_route(key: str) -> str:
    """The page of a rate step: has_car -> top-down/has-car (registry.js uses the same rule)."""
    return "top-down/" + key.replace("_", "-")


def step_used_in() -> list[tuple[str, list[str]]]:
    """USED_IN rows of the rate steps, built from STEPS, STEP_SOURCES and STEP_FIGURES."""
    out = []
    for st in STEPS:
        k = st["key"]
        src = STEP_SOURCES.get(k)
        if not src:
            raise BuildError(f"step {k}: no sources in STEP_SOURCES")
        figs = []
        for f in STEP_FIGURES:
            if f["step"] == k and f["source"] not in figs:
                figs.append(f["source"])
        route, slug = step_route(k), k.replace("_", "-")
        out += [(f"top-down/overview#step-{k}", src), (f"{route}#rate", src),
                (f"{route}#filter-{slug}", src), (f"{route}#after", ["housing_survey"] + src)]
        if figs:
            out.append((f"{route}#figures", figs))
    return out


def all_used_in() -> list[tuple[str, list[str]]]:
    return USED_IN + step_used_in()


def used_in(key: str) -> str:
    return "; ".join(target for target, keys in all_used_in() if key in keys)


def sources_rows() -> list[dict]:
    """The sources tab: SOURCES with their terms of use (SOURCE_TERMS) and where they are
    used (USED_IN) added."""
    known = {s["key"] for s in SOURCES}
    for target, keys in all_used_in():
        for k in keys:
            if k not in known:
                raise BuildError(f"USED_IN {target}: unknown source {k}")
    out = []
    for s in SOURCES:
        s = {**s, "used_in": used_in(s["key"])}
        if not s["used_in"]:
            raise BuildError(f"source {s['key']}: used nowhere")
        t = SOURCE_TERMS.get(s["key"])
        if t is None:
            raise BuildError(f"source {s['key']}: no terms of use recorded in SOURCE_TERMS")
        if t["commercial_use"] not in COMMERCIAL_USE:
            raise BuildError(f"source {s['key']}: commercial_use {t['commercial_use']!r}")
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", t["terms_checked"]):
            raise BuildError(f"source {s['key']}: terms_checked {t['terms_checked']!r}")
        out.append({**s, **t})
    return out


# Reference figures shown on the rate step pages (one bar chart per step).
# value = share; source = key in SOURCES.
STEP_FIGURES = [
    {"step": "has_car", "label": "Income of 20 million yen or more",
     "value": 0.876, "population": "All households", "year": "2014", "source": "family_income_survey_2014"},
    {"step": "has_car", "label": "Income of 15 to 20 million yen",
     "value": 0.854, "population": "All households", "year": "2014", "source": "family_income_survey_2014"},
    {"step": "has_car", "label": "Income of 12.5 to 15 million yen",
     "value": 0.880, "population": "All households", "year": "2014", "source": "family_income_survey_2014"},
    {"step": "has_car", "label": "Income of 10 to 12.5 million yen",
     "value": 0.914, "population": "All households", "year": "2014", "source": "family_income_survey_2014"},
    {"step": "has_car", "label": "All incomes",
     "value": 0.728, "population": "All households", "year": "2014", "source": "family_income_survey_2014"},
    {"step": "has_car", "label": "Income of 20 million yen or more, employee households (sample of 128)",
     "value": 0.967, "population": "Employee households", "year": "2014", "source": "family_income_survey_2014"},
    {"step": "has_car", "label": "Income of 12 million yen or more, passenger cars",
     "value": 0.769, "population": "All households", "year": "March 2026", "source": "consumer_confidence_2026"},
    {"step": "has_car", "label": "Tokyo's 23 wards",
     "value": 0.416, "population": "All households", "year": "Fiscal 2025", "source": "jama_market_trends_2025"},
]


# Weak points of each method, shown on its "Limits" page. effect: too_high, too_low or either.
# where: jump targets in the form of the sources' used_in ("route#element; ..."). The text may
# hold {setting_key}: the interface puts in that setting's value, so the text cannot go stale.
LIMITS = [
    ("top-down", "It counts who could buy, not who will",
     "The steps check whether a household is able to buy. Wanting a sports car, choosing this "
     "car over others, and buying in a given year have no step yet.",
     "too_high", "top-down/overview#result"),
    ("top-down", "The steps may count the same people twice",
     "Each step should be measured only among the households that passed the steps before it. "
     "Some of our rates come from wider groups. For example, the share that already has a car "
     "is measured among all households in Japan with income of 12 million yen or more, not "
     "among those that already "
     "passed the parking and charging steps.",
     "either", "top-down/overview#step-has_car; top-down/overview#kpi-park-charge"),
    ("top-down", "The years a buyer keeps a car is our own assumption",
     "To put the levels in one unit we turn cars a year into households that own one: cars a "
     "year \u00d7 the years a buyer keeps a car. Our {years_buyer_keeps_car} years is our own "
     "assumption, not a survey figure. Sports car buyers may keep their cars longer or shorter.",
     "either", "overview#range-chart; overview#filter-years"),
    ("top-down", "One household is treated as one car",
     "A household may buy two cars over the years, or none at all. The count has no way to "
     "show that.",
     "either", "top-down/overview#result"),
    ("top-down", "Income is not wealth",
     "We filter by yearly income. Households with large savings but a lower income are left "
     "out, and the highest incomes are estimated with a curve, not counted. About 3.2 million "
     "households with no recorded income or age are also left out.",
     "too_low", "top-down/income#income-equation; top-down/income#income-total"),
    ("top-down", "Charger data is from Tokyo in 2021",
     "The share of apartments near a public charger is measured in Tokyo's 23 wards with a "
     "list from March 2021, then used for all of Japan. Chargers have grown since then, but "
     "most of Japan has fewer than Tokyo.",
     "either", "top-down/charging#map; top-down/charging#reach-chart"),
    ("top-down", "Home charging is treated as a must",
     "An apartment with no charger nearby is removed. A car driven mostly at weekends could "
     "rely on public charging.",
     "too_low", "top-down/overview#step-apt_charging"),
    ("top-down", "Every house is assumed to pass",
     "All houses are counted as able to park and charge the car. Some have no space or cannot "
     "add a charger.",
     "too_high", "top-down/overview#step-houses_pass"),
    ("top-down", "Parking limits come from rental listings in big cities",
     "Weight and size limits of mechanical parking come from monthly rental listings in Tokyo, "
     "Osaka, Nagoya and Yokohama. Owned apartment buildings and other regions may differ, and "
     "flat spaces are assumed to take any car.",
     "either", "top-down/parking#curve-weight; top-down/parking#lot-fail"),
    ("top-down", "The age filter is our choice",
     "By default all ages are counted, because age does not stop anyone from buying. Ticking "
     "only some age groups shows a target group, not an upper limit. For example, only 14% of "
     "the households that can afford the car have a main earner under 45.",
     "either", "top-down/income#filter-ages; top-down/overview#step-age"),
    ("top-down", "'Already has a car' is not the same as room for a second car",
     "The car is usually bought as a second car, so we keep households that already have a "
     "car. This does not check that they have a second parking space. A household with one car "
     "and one space is counted. A household with no car that would buy the car as its only car "
     "is left out.",
     "either", "top-down/has-car#rate; top-down/has-car#figures"),
    ("top-down", "The car ownership figure covers all of Japan and a wider income group",
     "The 76.9% is for households with income of 12 million yen or more, in all of Japan "
     "(March 2026). The last survey that asked households with 20 million yen or more was in "
     "2014 and gave 87.6%. In Tokyo's 23 wards only 41.6% of all households have a car (2025), "
     "so the share for high-income households there is probably lower.",
     "either", "top-down/has-car#figures"),
    ("comparison", "Each end of the range rests on one case",
     "Three cases set the result: low, base and high. Each is a single case, and they are very "
     "different cars: a small sports brand and a large SUV. That is why the range from the low "
     "to the high case is wide.",
     "either", "comparison/overview#keep-range"),
    ("comparison", "The low and high cases are from Europe",
     "Electric cars sell far better in Germany and Europe than in Japan, helped by tax rules "
     "there. The base case is from Japan, but it is measured in one year only, while the petrol "
     "version was still on sale.",
     "either", "comparison/high#keep-rate; comparison/low#keep-rate; comparison/base#keep-rate"),
    ("comparison", "The starting number mixes two kinds of figure",
     "It is the average of 2017 to 2020 and 2024. The first four are deliveries from the car "
     "maker's annual reports, 2024 is sales from the car maker, and the two are counted a little "
     "differently. 2021 to 2023 are not known. 2025 is left out because it was probably raised "
     "by buyers before petrol production ended.",
     "either", "comparison/overview#start-chart"),
    ("comparison", "Two cases use press figures",
     "The low case and the warning case come from press reports, not official tables. The low "
     "case covers half a year and a whole brand, including leftover petrol cars.",
     "either", "comparison/low#chart; comparison/warning#chart"),
    ("comparison", "First years run high",
     "New electric models often sell best at the start and slow down later. A keep rate taken "
     "from the first year may not last.",
     "too_high", "comparison/after-launch#chart"),
    ("comparison", "Price and supply are not held equal",
     "The electric versions usually cost more than the petrol cars they replaced, and supply "
     "was limited in some years. The keep rate mixes these effects with buyers' taste.",
     "either", "comparison/overview#keep-range"),
    ("comparison", "It only counts buyers of the old model",
     "The method starts from people who bought the petrol model. Buyers the electric car might "
     "newly attract are not counted.",
     "too_low", "comparison/overview#result"),
    ("comparison", "Registrations include dealers' own cars",
     "The German figures count every new registration, including cars registered by dealers.",
     "too_high", "comparison/high#chart"),
    ("comparison", "The base case is an SUV, not a sports car",
     "It is the only case measured in Japan, but it is a larger car. Sports car buyers may care "
     "more about the engine and switch less. And Japan buys more sports cars than most "
     "countries: in 2017 to 2020 the petrol model it replaces was about one car in five the "
     "maker sold in Japan, twice its share worldwide.",
     "too_high", "comparison/base#keep-rate; comparison/overview#start-chart"),
    ("comparison", "The likely range rests on three assumptions",
     "We assume a bell curve, centred on the base case, with the low and high cases at the "
     "edges that hold 9 chances in 10. None of the three is measured. Even if they hold, there "
     "is about a 1 in 3 chance that the real number falls outside the likely range.",
     "either", "comparison/overview#keep-range; comparison/overview#result; overview#cmp-result"),
]
LIMIT_EFFECTS = ["too_high", "too_low", "either"]


def limits_rows() -> list[dict]:
    out, order = [], Counter()
    for method, title, text, effect, where in LIMITS:
        if effect not in LIMIT_EFFECTS:
            raise BuildError(f"limit {title!r}: effect {effect!r}")
        order[method] += 1
        out.append({"method": method, "order": order[method], "title": title, "text": text,
                    "effect": effect, "where": where})
    return out


class BuildError(Exception):
    pass


# ---------------------------------------------------------------- cell conversion
# The same rule is used by the Worker's CSV parser (topdown/site/src/sheet_data.js), so a tab
# pasted into a Google Sheet and read back as CSV gives the same values as the snapshot.

_NUM = re.compile(r"^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?%?$|^[+-]?\.\d+%?$")


def convert_cell(text: str):
    t = text.strip()
    if t == "":
        return None
    if t.upper() in ("TRUE", "FALSE"):
        return t.upper() == "TRUE"
    if _NUM.match(t):
        pct = t.endswith("%")
        v = float(t.rstrip("%").replace(",", ""))
        if pct:
            v = v / 100
        if v.is_integer() and not pct and "." not in t and "e" not in t.lower():
            return int(v)
        return v
    return t


def fmt(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        if v.is_integer() and abs(v) < 1e15:
            return str(int(v))
        return repr(v)
    return str(v)


# ---------------------------------------------------------------- readers

def read_tsv(path: Path) -> list[dict]:
    with open(path, encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh, delimiter="\t"))


def read_csv(path: Path) -> list[dict]:
    with open(path, encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _num(s: str) -> float | None:
    s = (s or "").strip()
    return float(s) if s else None


# ---------------------------------------------------------------- income

def income_rows(root: Path) -> tuple[list[dict], dict]:
    """Rows of the income tab plus a few totals used by settings and the report."""
    rows = read_tsv(root / "housing_income" / "sheet_export" / "data_households.tsv")
    jp = [r for r in rows if r["area_en"] == "Japan"]
    if not jp:
        raise BuildError("data_households.tsv has no Japan rows")

    def bands(table, tenure, age, job, building):
        out = []
        for r in jp:
            if (r["source_table"], r["tenure"], r["age"], r["job"], r["building"]) != \
                    (table, tenure, age, job, building):
                continue
            if r["band_min"] == "":
                continue  # total and unknown rows
            out.append((float(r["band_min"]) * 1_000_000, int(r["households"])))
        if not out:
            raise BuildError(f"no bands for {table}/{tenure}/{age}/{job}/{building}")
        return out

    def total(table, tenure, age, job, building):
        for r in jp:
            if (r["source_table"], r["tenure"], r["age"], r["job"], r["building"],
                    r["income_band"]) == (table, tenure, age, job, building, "total"):
                return int(r["households"])
        raise BuildError(f"no total for {table}/{tenure}/{age}/{job}/{building}")

    def at_or_above(bs, step):
        return sum(n for lo, n in bs if lo >= step - 0.5)

    def check_steps(bs, steps, what):
        got = sorted(round(lo) for lo, _ in bs)
        if got != steps:
            raise BuildError(f"{what}: band edges {got} differ from {steps}")

    out = []
    # 1) counts by age group and tenure (table 45-2, job = all)
    for age in AGE_GROUPS:
        for tenure in ("owner", "renter"):
            bs = bands("45-2", tenure, age, "all", "all")
            check_steps(bs, STEP_YEN, f"45-2 {tenure} {age}")
            for step in STEP_YEN:
                out.append({"use": "count", "income_min_yen": step, "age_group": age,
                            "tenure": tenure, "home_type": "all",
                            "households_at_or_above": at_or_above(bs, step),
                            "source_table": "45-2"})
    # 2) home-type share bases, owners (table 175-1, all ages)
    own = {b: bands("175-1", "owner", "all", "all", b) for b in ("all", "house", "apartment")}
    check_steps(own["all"], STEP_YEN, "175-1 owner")
    for step in STEP_YEN:
        for b in ("all", "house", "apartment"):
            out.append({"use": "share_base", "income_min_yen": step, "age_group": "all",
                        "tenure": "owner", "home_type": b,
                        "households_at_or_above": at_or_above(own[b], step),
                        "source_table": "175-1"})
    # 3) home-type share bases, renters = table 49-1 (all households) minus 175-1 (owners)
    allb = {b: bands("49-1", "all", "all", "all", b) for b in ("all", "house", "apartment")}
    check_steps(allb["all"], RENTER_STEP_YEN, "49-1 all")
    for step in RENTER_STEP_YEN:
        for b in ("all", "house", "apartment"):
            v = at_or_above(allb[b], step) - at_or_above(own[b], step)
            if v < 0:
                raise BuildError(f"implied renters negative at {step} {b}")
            out.append({"use": "share_base", "income_min_yen": step, "age_group": "all",
                        "tenure": "renter", "home_type": b, "households_at_or_above": v,
                        "source_table": "49-1 minus 175-1"})

    totals = {
        "all_households": total("49-1", "all", "all", "all", "all"),
        "all_households_houses": total("49-1", "all", "all", "all", "house"),
    }
    return out, totals


# ---------------------------------------------------------------- ministry condo survey

def condo_shares(root: Path) -> dict:
    park = read_csv(root / "parking_weight" / "mlit_2023_mechanical_parking_share.csv")
    row = next((r for r in park if r["group_type"] == "all"), None)
    if row is None:
        raise BuildError("mlit_2023_mechanical_parking_share.csv has no 'all' row")
    surveyed = int(row["condos_surveyed"])
    with_parking = int(row["condos_with_any_parking"])
    avg_spaces = float(row["avg_parking_spaces_per_condo"])
    avg_mech = float(row["avg_mechanical_spaces_per_condo"])
    chg = read_csv(root / "charging" / "mlit_2023_condo_ev_charger_share.csv")
    crow = next((r for r in chg if r["group_type"] == "all"), None)
    if crow is None:
        raise BuildError("mlit_2023_condo_ev_charger_share.csv has no 'all' row")
    return {
        "surveyed": surveyed, "with_parking": with_parking,
        "share_with_parking": with_parking / surveyed,
        "avg_spaces": avg_spaces, "avg_mech": avg_mech, "mech_share": avg_mech / avg_spaces,
        "charger_answered": int(crow["condos_answered"]),
        "charger_has": int(crow["has_charger"]),
        "charger_pct": float(crow["share_has_charger_pct"]),
    }


# ---------------------------------------------------------------- parking lots

def parking_rows(root: Path) -> tuple[list[dict], dict]:
    """Anonymous limit combinations with a lot count. No ids, names, addresses or positions."""
    scraper = root / "tools" / "parking_scraper"
    if str(scraper) not in sys.path:
        sys.path.insert(0, str(scraper))
    try:
        import export_sheet_rows as esr  # noqa: E402  (the parking sheet's own row builder)
    except ImportError as e:
        raise BuildError(f"cannot import tools/parking_scraper/export_sheet_rows.py: {e}")
    try:
        st = esr.build(root / "parking_weight")
    except esr.ExportError as e:
        raise BuildError(f"parking rows: {e}")
    lots = st["final"]
    combos: Counter = Counter()
    for l in lots:
        bt = l["building_type"]
        if bt not in BUILDING_GROUP:
            raise BuildError(f"unknown building type {bt!r}")
        s = l["sizes"]
        key = (l["area"], BUILDING_GROUP[bt], l["best"], l["tightest"],
               s["best_width_mm"], s["best_length_mm"], s["best_height_mm"],
               s["tightest_width_mm"], s["tightest_length_mm"], s["tightest_height_mm"])
        combos[key] += 1
    area_order = {a: i for i, a in enumerate(esr.AREAS)}
    bg_order = {"housing": 0, "not_housing": 1, "no_label": 2}

    def sk(item):
        k = item[0]
        return (area_order[k[0]], bg_order[k[1]]) + tuple(-1 if v is None else v for v in k[2:])

    out = []
    for k, n in sorted(combos.items(), key=sk):
        out.append(dict(zip(COLUMNS["parking_lots"], list(k) + [n])))
    info = {"lots": len(lots), "combos": len(out),
            "housing_lots": sum(1 for l in lots if BUILDING_GROUP[l["building_type"]] == "housing")}
    return out, info


# ---------------------------------------------------------------- charger reach

def charger_rows(root: Path) -> list[dict]:
    text = (root / "charging" / "site" / "build_report.txt").read_text(encoding="utf-8")
    m = re.search(r"apartment buildings used:\s*([\d,]+)", text)
    if not m:
        raise BuildError("build_report.txt: 'apartment buildings used' not found")
    total = int(m.group(1).replace(",", ""))
    out = []
    for label, metres in CHARGER_DISTANCES:
        # "     500 m           113,188  36.30%  42.31%            52,818  16.94% ..."
        pat = r"^\s*" + re.escape(label) + r"\s+([\d,]+)\s+[\d.]+%\s+[\d.]+%\s+([\d,]+)\s+[\d.]+%"
        mm = re.search(pat, text, re.M)
        if not mm:
            raise BuildError(f"build_report.txt: row {label!r} not found")
        wd = int(mm.group(1).replace(",", ""))
        wo = int(mm.group(2).replace(",", ""))
        out.append({"distance_m": metres, "label": label, "buildings_total": total,
                    "buildings_with_dealers": wd, "buildings_without_dealers": wo,
                    "share_with_dealers": wd / total, "share_without_dealers": wo / total})
    return out


# ---------------------------------------------------------------- comparison method
# Naming rule (public page): cases are named as in the public statistics. The car being sized
# is never named, and no row is marked as "the model it replaces". One worldwide column
# is headed by a model number in the delivery releases. That number is kept out of this
# public code: its label comes from the local, git-ignored private_local.json
# ("world_column_aliases"; format in private_local.example.json).

KBA_MODELS = {   # KBA model row -> published model name
    "911": "911", "BOXSTER": "Boxster", "CAYENNE": "Cayenne", "CAYMAN": "Cayman",
    "MACAN": "Macan", "PANAMERA": "Panamera", "TAYCAN": "Taycan", "SONSTIGE": "Other models",
}
WORLD_COLUMNS = {   # SOURCES.md worldwide table column -> (model, fuel)
    "Total": ("All models", "all"), "911": ("911", "all"),
    "Macan (all)": ("Macan", "all"),
    "Macan Electric": ("Macan", "electric"), "Macan petrol": ("Macan", "petrol"),
    "Cayenne": ("Cayenne", "all"), "Panamera": ("Panamera", "all"), "Taycan": ("Taycan", "all"),
}
PRIVATE_FILE = HERE / "private_local.json"


def world_columns() -> dict[str, tuple[str, str]]:
    """WORLD_COLUMNS plus the aliases in private_local.json (none when the file is missing)."""
    cols = dict(WORLD_COLUMNS)
    if not PRIVATE_FILE.exists():
        return cols
    try:
        aliases = json.loads(PRIVATE_FILE.read_text(encoding="utf-8"))["world_column_aliases"]
        for col, (model, fuel) in aliases.items():
            cols[col] = (str(model), str(fuel))
    except (ValueError, KeyError, TypeError) as e:
        raise BuildError(f"{PRIVATE_FILE.name}: bad 'world_column_aliases' ({e}); "
                         f"see private_local.example.json for the format")
    return cols

# The public comparison_series keeps, for the German and the worldwide tables, only the rows
# the comparison pages need: the Macan and the all-models total.
PUBLIC_MODELS = {"Macan", "All models"}

# Press figures that live only in the prose of comparison/SOURCES.md. Each is checked to
# appear in that file (as written there) when the data is built.
PRESS_SERIES = [
    # key, group, market, model, fuel, year, period, months, sales, source, text in SOURCES.md
    ("us_dodge_charger_petrol_2023", "dodge_us", "United States", "Dodge Charger", "petrol",
     2023, "Jan-Dec", 12, 75920, "press_dodge_sales", "Charger 75,920"),
    ("us_dodge_challenger_petrol_2023", "dodge_us", "United States", "Dodge Challenger",
     "petrol", 2023, "Jan-Dec", 12, 44960, "press_dodge_sales", "Challenger 44,960"),
    ("us_dodge_charger_electric_2025", "dodge_us", "United States", "Dodge Charger", "electric",
     2025, "Jan-Dec", 12, 7421, "press_dodge_sales", "7,421"),
    ("us_dodge_charger_electric_2025_jan_sep", "dodge_us", "United States", "Dodge Charger",
     "electric", 2025, "Jan-Sep", 9, 7057, "press_dodge_2026", "7,057 (Jan-Sep 2025)"),
    ("us_dodge_charger_electric_2026_jan_sep", "dodge_us", "United States", "Dodge Charger",
     "electric", 2026, "Jan-Sep", 9, 767, "press_dodge_2026", "767 (Jan-Sep 2026)"),
    ("eu_abarth_all_2024_h1", "abarth_europe", "Europe", "Abarth", "all", 2024, "Jan-Jun", 6,
     4867, "press_abarth", "4,867 in Jan-Jun 2024"),
    ("eu_abarth_all_2025_h1", "abarth_europe", "Europe", "Abarth", "all", 2025, "Jan-Jun", 6,
     1030, "press_abarth", "1,030 registrations in Jan-Jun 2025"),
    ("eu_abarth_500e_2025_h1", "abarth_europe", "Europe", "Abarth 500e", "electric", 2025,
     "Jan-Jun", 6, 558, "press_abarth", "500e 558"),
    ("eu_abarth_600e_2025_h1", "abarth_europe", "Europe", "Abarth 600e", "electric", 2025,
     "Jan-Jun", 6, 318, "press_abarth", "600e 318"),
    ("eu_abarth_petrol_2025_h1", "abarth_europe", "Europe", "Abarth 595 and 695", "petrol",
     2025, "Jan-Jun", 6, 154, "press_abarth", "petrol 595/695 154"),
]

# Yearly sales in Japan of the petrol model the car replaces. 2016 to 2020: deliveries from the
# car maker's annual reports (comparison/SOURCES.md, last section; each figure is checked to
# appear in that table). 2024 and 2025: sales supplied by the car maker (no file to check).
# 2021 to 2023 are not known: they have no row (a gap, never zero). A row that is not used is
# shown on the chart with its note (the short reason); `why` is the longer reason written into
# the setting's note. The setting petrol_sales_per_year_japan is the average of the used rows.
JAPAN_PETROL = [
    # year, sales, used, note, why (not used), source, text in SOURCES.md (None = not in it)
    (2016, 1533, False, "Older type", "it includes the older type", "japan_deliveries",
     "| 2016 | 6,745 | 1,533 "),
    (2017, 1374, True, None, None, "japan_deliveries", "| 2017 | 6,808 | 1,374 |"),
    (2018, 1266, True, None, None, "japan_deliveries", "| 1,266 |"),
    (2019, 997, True, None, None, "japan_deliveries", "| 2019 | 7,085 | 997 |"),
    (2020, 1416, True, None, None, "japan_deliveries", "| 2020 | 7,141 | 1,416 |"),
    (2024, 1200, True, None, None, "japan_sales_2024_2025", None),
    (2025, 1571, False, "Last year of production",
     "it is the last year of petrol production and is probably raised by buyers who bought "
     "before the end", "japan_sales_2024_2025", None),
]
JAPAN_PETROL_MODEL = "The petrol model it replaces"

# Yearly sales of the Macan in Japan, petrol and electric (supplied by the car maker). The base
# case (comparison_cases, role base) is worked out from these rows: electric sales in the newest
# year ÷ petrol sales in the last year with no electric sales (the petrol-only year, as in the
# other cases).
JAPAN_MACAN = [
    # year, fuel, sales
    (2024, "petrol", 2174), (2025, "petrol", 1518),
    (2024, "electric", 0), (2025, "electric", 1118),
]


def japan_petrol_rows(text: str) -> list[dict]:
    out = []
    for year, n, used, note, _why, src, needle in JAPAN_PETROL:
        if needle is not None and needle not in text:
            raise BuildError(f"comparison/SOURCES.md does not contain {needle!r} ({year} Japan)")
        out.append({"key": f"jp_petrol_model_{year}", "group": "japan_petrol_model",
                    "market": "Japan", "model": JAPAN_PETROL_MODEL, "fuel": "petrol",
                    "year": year, "period": "Jan-Dec", "months": 12, "sales": n,
                    "source": src, "used": used, "note": note})
    return out


def japan_macan_rows() -> list[dict]:
    return [{"key": f"jp_macan_{fuel}_{year}", "group": "japan_macan", "market": "Japan",
             "model": "Macan", "fuel": fuel, "year": year, "period": "Jan-Dec", "months": 12,
             "sales": n, "source": "japan_sales_2024_2025"} for year, fuel, n in JAPAN_MACAN]


def years_text(years: list[int]) -> str:
    """[2017, 2018, 2019, 2020, 2024] -> "2017 to 2020 and 2024" (runs of years joined)."""
    runs: list[list[int]] = []
    for y in sorted(years):
        if runs and y == runs[-1][1] + 1:
            runs[-1][1] = y
        else:
            runs.append([y, y])
    # a run of three or more years is "a to b"; shorter runs are listed one by one
    parts = [p for a, b in runs
             for p in ([f"{a} to {b}"] if b - a >= 2 else [str(a)] if a == b else [str(a), str(b)])]
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]


def petrol_sales_per_year(series: list[dict]) -> tuple[float, list[int]]:
    """Average yearly sales in Japan of the petrol model it replaces (the rows that are used)."""
    rows = [r for r in series if r["group"] == "japan_petrol_model" and r.get("used") is True]
    if not rows:
        raise BuildError("no used rows of japan_petrol_model")
    return sum(r["sales"] for r in rows) / len(rows), sorted(r["year"] for r in rows)


def japan_keep_rate(series: list[dict]) -> tuple[float, dict, dict]:
    """Keep rate of the Macan in Japan from the japan_macan rows: electric sales in the newest
    year with electric sales ÷ petrol sales in the last year with none. -> (rate, electric row,
    petrol row)."""
    rows = [r for r in series if r["group"] == "japan_macan"]
    el = {r["year"]: r for r in rows if r["fuel"] == "electric"}
    pt = {r["year"]: r for r in rows if r["fuel"] == "petrol"}
    with_el = [y for y, r in el.items() if r["sales"] > 0]
    if not with_el:
        raise BuildError("japan_macan: no year with electric sales")
    e_year = max(with_el)
    before = [y for y in pt if y < e_year and el.get(y, {"sales": 0})["sales"] == 0
              and pt[y]["sales"] > 0]
    if not before:
        raise BuildError("japan_macan: no petrol-only year before the electric year")
    p_year = max(before)
    return el[e_year]["sales"] / pt[p_year]["sales"], el[e_year], pt[p_year]


# role: low, base and high set the result (exactly one of each; base is the headline number);
# reference is supporting evidence only and warning a warning: both are shown, never in the range.
# The base case has no typed series keys: "japan_macan" = its figures and periods come from the
# japan_macan rows (japan_keep_rate), and its note is written from them.
COMPARISON_CASES = [
    {"key": "abarth_europe", "label": "Abarth, Europe", "market": "Europe", "role": "low",
     "electric": "eu_abarth_all_2025_h1", "electric_period": "Jan-Jun 2025",
     "petrol": "eu_abarth_all_2024_h1", "petrol_period": "Jan-Jun 2024",
     "note": "Whole brand, half year; the petrol 595 and 695 were dropped at the end of 2024. "
             "Electric models only would be 876 (18%). Press figures, not checked at the "
             "source table.", "source": "press_abarth"},
    {"key": "macan_japan", "label": "Macan, Japan", "market": "Japan", "role": "base",
     "from": "japan_macan", "source": "japan_sales_2024_2025"},
    {"key": "macan_germany", "label": "Macan, Germany", "market": "Germany", "role": "high",
     "electric": "de_macan_electric_2025", "electric_period": "2025",
     "petrol": "de_macan_all_2023", "petrol_period": "2023",
     "note": "The petrol version left the EU in spring 2024, so 2025 had the electric version "
             "only. Home market of the maker, high electric share and company-car tax breaks: "
             "the high end, not a forecast.", "source": "kba_fz10"},
    {"key": "macan_worldwide", "label": "Macan, worldwide", "market": "Worldwide",
     "role": "reference", "electric": "world_macan_electric_2025", "electric_period": "2025",
     "petrol": "world_macan_petrol_2023", "petrol_period": "2023",
     "note": "Supporting evidence only, never in the range. The petrol version was still on sale "
             "in most markets in 2024 and 2025, as in Japan, and the rate is close to the rate "
             "in Japan.",
     "source": "deliveries"},
    {"key": "dodge_charger_us", "label": "Dodge Charger, United States", "market": "United States",
     "role": "warning", "electric": "us_dodge_charger_electric_2025", "electric_period": "2025",
     "petrol": None, "petrol_period": "2023 (Charger 75,920 + Challenger 44,960)",
     "note": "Warning only, never in the range: the petrol version came back, and electric "
             "sales fell from 7,057 (Jan-Sep 2025) to 767 (Jan-Sep 2026).",
     "source": "press_dodge_sales"},
]


def comparison_series(root: Path) -> list[dict]:
    out = []
    # Germany, KBA FZ 10 (year-to-date counts of the December file, or the newest month)
    for r in read_csv(root / "comparison" / "kba_porsche_models.csv"):
        if r["row_type"] not in ("model", "make_total"):
            continue
        if r["row_type"] == "model" and r["model"] not in KBA_MODELS:
            raise BuildError(f"kba_porsche_models.csv: unknown model {r['model']!r}")
        if r["row_type"] == "model" and KBA_MODELS[r["model"]] not in PUBLIC_MODELS:
            continue  # the public series keeps only what the comparison pages show
        year, month = int(r["year"]), int(r["month"])
        period = "Jan-Dec" if month == 12 else f"Jan-{_dt.date(2000, month, 1):%b}"
        if r["row_type"] == "make_total":
            model, mkey = "All models", "all_models"
        else:
            if r["model"] not in KBA_MODELS:
                raise BuildError(f"kba_porsche_models.csv: unknown model {r['model']!r}")
            model = KBA_MODELS[r["model"]]
            mkey = model.lower().replace(" ", "_")
        total = int(r["ytd_count"])
        bev = r["bev_ytd"].strip()
        rows = [("all", total)]
        if bev != "":
            rows += [("electric", int(bev)), ("not_electric", total - int(bev))]
        suffix = "" if month == 12 else f"_jan_{_dt.date(2000, month, 1):%b}".lower()
        for fuel, n in rows:
            out.append({"key": f"de_{mkey}_{fuel}_{year}{suffix}", "group": "germany_registrations",
                        "market": "Germany", "model": model, "fuel": fuel, "year": year,
                        "period": period, "months": month, "sales": n, "source": "kba_fz10"})
    # Worldwide deliveries, the table in comparison/SOURCES.md
    text = (root / "comparison" / "SOURCES.md").read_text(encoding="utf-8")
    m = re.search(r"^## Worldwide deliveries by model[^\n]*\n+(\|.*\n)+", text, re.M)
    if not m:
        raise BuildError("comparison/SOURCES.md: worldwide table not found")
    lines = [l for l in m.group(0).splitlines() if l.startswith("|")]
    head = [c.strip() for c in lines[0].strip("|").split("|")]
    wcols = world_columns()
    for col in wcols:
        if col not in head:
            raise BuildError(f"comparison/SOURCES.md: worldwide column {col!r} missing")
    unmapped = [c for c in head if c != "Year" and c not in wcols]
    if unmapped and not PRIVATE_FILE.exists():
        # the column names are not printed: they may be the model codes kept out of git
        raise BuildError(f"comparison/SOURCES.md: {len(unmapped)} worldwide column(s) have no "
                         f"label. The alias file {PRIVATE_FILE.name} may be missing (copy "
                         f"private_local.example.json and fill in the real values)")
    if unmapped:
        raise BuildError(f"comparison/SOURCES.md: worldwide column(s) {unmapped} have no label; "
                         f"add them to WORLD_COLUMNS or to {PRIVATE_FILE.name}")
    for l in lines[2:]:
        cells = [c.strip() for c in l.strip("|").split("|")]
        row = dict(zip(head, cells))
        year = int(row["Year"])
        for col, (model, fuel) in wcols.items():
            if model not in PUBLIC_MODELS:
                continue
            v = row.get(col, "")
            if v == "":
                continue  # not collected, not zero
            mkey = model.lower().replace(" ", "_")
            out.append({"key": f"world_{mkey}_{fuel}_{year}" if fuel != "all"
                        else f"world_{mkey}_{year}", "group": "worldwide_deliveries",
                        "market": "Worldwide", "model": model, "fuel": fuel, "year": year,
                        "period": "Jan-Dec", "months": 12, "sales": int(v.replace(",", "")),
                        "source": "deliveries"})
    # Press figures
    for (key, group, market, model, fuel, year, period, months, n, src, needle) in PRESS_SERIES:
        if needle not in text:
            raise BuildError(f"comparison/SOURCES.md does not contain {needle!r} for {key}")
        out.append({"key": key, "group": group, "market": market, "model": model, "fuel": fuel,
                    "year": year, "period": period, "months": months, "sales": n,
                    "source": src})
    # Japan, the petrol model it replaces
    out += japan_petrol_rows(text)
    # Japan, the Macan (petrol and electric)
    out += japan_macan_rows()
    keys = [r["key"] for r in out]
    dup = [k for k, c in Counter(keys).items() if c > 1]
    if dup:
        raise BuildError(f"comparison series keys repeat: {dup}")
    return out


def base_case_note(series: list[dict]) -> str:
    """The base case's note, written from the japan_macan rows."""
    _rate, e_row, p_row = japan_keep_rate(series)
    still = [r for r in series if r["group"] == "japan_macan" and r["fuel"] == "petrol"
             and r["year"] == e_row["year"] and r["sales"] > 0]
    return (f"The only case measured in Japan: electric sales in {e_row['year']} ÷ petrol sales "
            f"in {p_row['year']}, the last year with no electric sales."
            + (f" The petrol version was still on sale in {e_row['year']} "
               f"({still[0]['sales']:,} sold)." if still else "")
            + " The middle of the estimate: the car will have no petrol version, which pushes the "
              "rate up, and sports car buyers care more about the engine, which pushes it down.")


def comparison_cases(series: list[dict]) -> list[dict]:
    by = {r["key"]: r["sales"] for r in series}
    out = []
    for c in COMPARISON_CASES:
        if c.get("from") == "japan_macan":
            rate, e_row, p_row = japan_keep_rate(series)
            out.append({"key": c["key"], "label": c["label"], "market": c["market"],
                        "role": c["role"], "electric_sales": e_row["sales"],
                        "electric_period": str(e_row["year"]), "petrol_sales": p_row["sales"],
                        "petrol_period": str(p_row["year"]), "keep_rate": rate,
                        "note": base_case_note(series), "source": c["source"]})
            continue
        e = by.get(c["electric"])
        if e is None:
            raise BuildError(f"comparison case {c['key']}: series {c['electric']} missing")
        if c["petrol"] is None:   # Dodge: Charger + Challenger
            p = by["us_dodge_charger_petrol_2023"] + by["us_dodge_challenger_petrol_2023"]
        else:
            p = by.get(c["petrol"])
            if p is None:
                raise BuildError(f"comparison case {c['key']}: series {c['petrol']} missing")
        out.append({"key": c["key"], "label": c["label"], "market": c["market"],
                    "role": c["role"], "electric_sales": e,
                    "electric_period": c["electric_period"], "petrol_sales": p,
                    "petrol_period": c["petrol_period"], "keep_rate": e / p,
                    "note": c["note"], "source": c["source"]})
    return out


# ---------------------------------------------------------------- settings

def settings_rows(totals: dict, condo: dict, series: list[dict]) -> list[dict]:
    S = []

    def add(key, value, note):
        S.append({"key": key, "value": value, "note": note})

    add("all_households", totals["all_households"],
        "All main households in Japan, 2023 Housing and Land Survey (table 49-1 total).")
    add("all_households_houses", totals["all_households_houses"],
        "Of these, households in a house (table 49-1). Used only when the income step is "
        "switched off.")
    add("share_apartments_with_parking", condo["share_with_parking"],
        f"Condos with any parking: {condo['with_parking']:,} of {condo['surveyed']:,} "
        "(ministry condo survey 2023, table 1-8).")
    add("mech_share", condo["mech_share"],
        f"Share of condo parking spaces that are mechanical: {condo['avg_mech']} of "
        f"{condo['avg_spaces']} spaces per condo on average (same survey, table 1-8(2)).")
    add("own_charger_share", 0.057,
        f"Condos with their own charger: {condo['charger_pct']}% ({condo['charger_has']} of "
        f"{condo['charger_answered']:,}, same survey, table 1-9). Applied to apartments with "
        "parking that have no public charger nearby.")
    add("houses_pass_share", 1.0, "Share of houses that can park and charge at home (assumed).")
    add("flat_spaces_pass_share", 1.0,
        "Share of flat and self-drive parking spaces that take the car (assumed).")
    add("income_alpha_above_top", ALPHA_ABOVE_TOP,
        "Above 20,000,000 yen: households(X) = households(20M) x (20M / X) ^ alpha. "
        "From tax agency salary data: 305,000 people over 20M and 162,000 over 25M.")
    add("default_income_yen", 20_000_000, "Default filter: household income at or above (yen).")
    add("income_slider_max_yen", 50_000_000, "Income line slider: highest value (yen). The "
        "lowest is 0.")
    add("income_slider_step_yen", 500_000, "Income line slider: one step (yen). Every survey "
        "step is a multiple of it, so each can be picked exactly.")
    add("default_age_groups", "|".join(DEFAULT_AGES),
        "Default filter: age groups of the main earner that are ticked (separated by |). "
        "Default: all six groups, because age does not stop anyone from buying. "
        "Groups: " + ", ".join(AGE_GROUPS) + ".")
    add("default_charger_distance_m", 500, "Default filter: public charger within this "
        "straight-line distance (metres).")
    add("default_count_dealers", True, "Default filter: count chargers at car dealers.")
    add("default_parking_rule", "any", "Default filter: lot fails rule. any = Any space "
        "fails; every = Every space fails; every_size = Every space fails (weight or size).")
    add("default_lot_areas", "all", "Default filter: parking areas used (all, or area "
        "groups separated by |).")
    add("default_lot_buildings", "housing", "Default filter: building group of the parking "
        "lots (housing, not_housing, no_label separated by |, or all).")
    add("default_car_weight_kg", 1750, "Example value only, not a real car: weight (kg).")
    add("default_car_width_mm", 1800, "Example value only, not a real car: width (mm).")
    add("default_car_length_mm", 4400, "Example value only, not a real car: length (mm).")
    add("default_car_height_mm", 1300, "Example value only, not a real car: height (mm).")
    avg, years = petrol_sales_per_year(series)
    jp = sorted((r for r in series if r["group"] == "japan_petrol_model"), key=lambda r: r["year"])
    used = [r for r in jp if r.get("used") is True]
    why = {y: w for y, _n, u, _note, w, _s, _t in JAPAN_PETROL if not u}
    left = [r for r in jp if r.get("used") is not True]
    have = {r["year"] for r in jp}
    gap = [y for y in range(jp[0]["year"], jp[-1]["year"] + 1) if y not in have]
    by_src: dict[str, list[int]] = {}
    for r in used:
        by_src.setdefault(r["source"], []).append(r["year"])
    kind = {"japan_deliveries": "deliveries from the car maker's annual reports",
            "japan_sales_2024_2025": "sales from the car maker"}
    add("petrol_sales_per_year_japan", avg, "Comparison: yearly sales in Japan of the petrol "
        f"model the car replaces = average of {len(used)} years, {years_text(years)} ("
        + ", ".join(f"{r['year']}: {r['sales']:,}" for r in used) + "; "
        + "; ".join(f"{years_text(ys)}: {kind.get(s, s)}" for s, ys in by_src.items())
        + "; comparison_series group japan_petrol_model). "
        + " ".join(f"{r['year']} ({r['sales']:,}) is left out: {why.get(r['year']) or 'not used'}."
                   for r in left)
        + (f" {years_text(gap)} are not known (no figure, not zero)." if gap else "")
        + " Empty = not known; then results are shown per 100 petrol cars only.")
    add("supply_cap_per_year", None, "Comparison: most cars that can be supplied to Japan a year. "
        "Empty = no cap.")
    add("end_cases_chance", END_CASES_CHANCE, "Comparison: the chance that the car lands between "
        "the low and the high case (0.9 = 9 chances in 10). Our assumption. It sets the width of "
        "the likely range: a bell curve centred on the base case, with the low and high cases at "
        "the edges that hold this chance; the likely range is one spread each side of the centre "
        "(about 2 chances in 3). A number between 0 and 1; empty = no likely range (the pages show "
        "the low and high cases).")
    add("years_buyer_keeps_car", 5, "Overview: years a buyer keeps a car. It turns cars a year "
        "into households that own one (cars a year x years) and households into cars a year "
        "(households / years). Our assumption.")
    return S


# ---------------------------------------------------------------- assemble and write

def build_tabs(root: Path) -> tuple[dict[str, list[dict]], dict]:
    inc, totals = income_rows(root)
    condo = condo_shares(root)
    lots, pinfo = parking_rows(root)
    series = comparison_series(root)
    tabs = {
        "settings": settings_rows(totals, condo, series),
        "income": inc,
        "parking_lots": lots,
        "charger_reach": charger_rows(root),
        "steps": [dict(s) for s in STEPS],
        "comparison_cases": comparison_cases(series),
        "comparison_series": series,
        "sources": sources_rows(),
        "step_figures": [dict(s) for s in STEP_FIGURES],
        "limits": limits_rows(),
    }
    info = {"totals": totals, "condo": condo, "parking": pinfo}
    return tabs, info


def tab_text(tab: str, rows: list[dict]) -> str:
    cols = COLUMNS[tab]
    lines = ["\t".join(cols)]
    for r in rows:
        cells = [fmt(r.get(c)) for c in cols]
        for c in cells:
            if any(ch in c for ch in "\t\r\n"):
                raise BuildError(f"{tab}: a cell contains a tab or newline: {c!r}")
        lines.append("\t".join(cells))
    return "\n".join(lines) + "\n"


def parse_tab_text(text: str) -> list[dict]:
    """TSV text -> list of row objects with converted cells (the snapshot's shape)."""
    lines = [l for l in text.split("\n") if l != ""]
    head = lines[0].split("\t")
    out = []
    for l in lines[1:]:
        cells = l.split("\t")
        cells += [""] * (len(head) - len(cells))
        out.append({h: convert_cell(c) for h, c in zip(head, cells)})
    return out


def snapshot(texts: dict[str, str], built: str) -> dict:
    return {"schema": SCHEMA, "built_at": built,
            "tabs": {t: parse_tab_text(texts[t]) for t in TABS}}


def write_all(root: Path, built: str, out_root: Path | None = None) -> dict:
    tabs, info = build_tabs(root)
    texts = {t: tab_text(t, tabs[t]) for t in TABS}
    base = out_root or root
    app = base / "topdown" / "app_data"
    dist = base / "topdown" / "site" / "dist" / "data"
    app.mkdir(parents=True, exist_ok=True)
    dist.mkdir(parents=True, exist_ok=True)
    for t in TABS:
        (app / f"{t}.tsv").write_text(texts[t], encoding="utf-8", newline="")
    snap = snapshot(texts, built)
    (dist / "snapshot.json").write_text(
        json.dumps(snap, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return {"tabs": tabs, "info": info, "texts": texts, "snapshot": snap,
            "app_dir": app, "dist_dir": dist}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="project folder")
    ap.add_argument("--out-root", type=Path, default=None,
                    help="write topdown/ under this folder instead of --root (for tests)")
    ap.add_argument("--date", default=_dt.date.today().isoformat(), help="built_at date")
    args = ap.parse_args(argv)
    try:
        res = write_all(args.root, args.date, args.out_root)
    except (BuildError, OSError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    info = res["info"]
    print(f"Wrote {len(TABS)} tabs to {res['app_dir']}")
    for t in TABS:
        print(f"  {t}.tsv: {len(res['tabs'][t])} rows")
    print(f"Wrote {res['dist_dir'] / 'snapshot.json'}")
    print(f"All households: {info['totals']['all_households']:,}")
    c = info["condo"]
    print(f"Apartments with parking: {c['share_with_parking']:.6f}; mechanical share: "
          f"{c['mech_share']:.6f}")
    p = info["parking"]
    print(f"Parking lots: {p['lots']:,} ({p['housing_lots']:,} housing) in {p['combos']:,} "
          "anonymous limit combinations")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
