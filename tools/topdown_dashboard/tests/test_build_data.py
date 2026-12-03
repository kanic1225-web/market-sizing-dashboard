"""Tests for build_data.py. Run from tools/topdown_dashboard/:
    python3 -I -m unittest discover -s tests -p "test_*.py"
"""

import csv
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_data as b  # noqa: E402

ROOT = b.DEFAULT_ROOT
YOUNG = ["under 25", "25 to 34", "35 to 44"]


def load_private():
    """The private words and model codes, from the git-ignored private_local.json
    (format: private_local.example.json). None when the file is missing."""
    p = b.PRIVATE_FILE
    if not p.exists():
        return None
    d = json.loads(p.read_text(encoding="utf-8"))
    words, codes = d["forbidden_words"], d["forbidden_model_codes"]
    if not words or not codes or not all(isinstance(x, str) and x for x in words + codes):
        raise ValueError(f"{p.name}: forbidden_words and forbidden_model_codes must be "
                         f"non-empty lists of non-empty strings")
    return words, codes


PRIVATE = load_private()
NO_PRIVATE = ("private_local.json not found: the private word check runs only where that "
              "file exists")


def r100(x):
    return int((x + 50) // 100 * 100)


class BuildOnce:
    res = None
    tmp = None

    @classmethod
    def get(cls):
        if cls.res is None:
            cls.tmp = tempfile.TemporaryDirectory()
            cls.res = b.write_all(ROOT, "2026-11-28", Path(cls.tmp.name))
        return cls.res


class TestConvert(unittest.TestCase):
    def test_cells(self):
        c = b.convert_cell
        self.assertEqual(c("1,800"), 1800)
        self.assertEqual(c("36.30%"), 0.363)
        self.assertEqual(c("0.057"), 0.057)
        self.assertIs(c("TRUE"), True)
        self.assertIsNone(c(" "))
        self.assertEqual(c("under 25|25 to 34"), "under 25|25 to 34")
        self.assertEqual(c("1,2"), "1,2")
        self.assertEqual(c("2026-11-28"), "2026-11-28")

    def test_fmt_round_trip(self):
        for v in [0, 55665000, 0.9125235997482694, 2.8354637077730165, True, None, "x y"]:
            self.assertEqual(b.convert_cell(b.fmt(v)), v)


class TestOutputs(unittest.TestCase):
    def setUp(self):
        self.res = BuildOnce.get()
        self.tabs = self.res["tabs"]

    def test_files_and_columns(self):
        for t in b.TABS:
            p = self.res["app_dir"] / f"{t}.tsv"
            self.assertTrue(p.exists(), t)
            head = p.read_text(encoding="utf-8").split("\n")[0].split("\t")
            self.assertEqual(head, b.COLUMNS[t])
        snap = json.loads((self.res["dist_dir"] / "snapshot.json").read_text(encoding="utf-8"))
        self.assertEqual(snap["schema"], 1)
        self.assertEqual(sorted(snap["tabs"]), sorted(b.TABS))

    def test_snapshot_matches_tsv(self):
        snap = json.loads((self.res["dist_dir"] / "snapshot.json").read_text(encoding="utf-8"))
        for t in b.TABS:
            text = (self.res["app_dir"] / f"{t}.tsv").read_text(encoding="utf-8")
            self.assertEqual(snap["tabs"][t], b.parse_tab_text(text), t)
            self.assertEqual(len(snap["tabs"][t]), len(self.tabs[t]), t)

    def test_deterministic(self):
        with tempfile.TemporaryDirectory() as d:
            again = b.write_all(ROOT, "2026-11-28", Path(d))
            self.assertEqual(again["texts"], self.res["texts"])

    def _count(self, step, ages, tenures=("owner", "renter")):
        return sum(r["households_at_or_above"] for r in self.tabs["income"]
                   if r["use"] == "count" and r["income_min_yen"] == step
                   and r["age_group"] in ages and r["tenure"] in tenures)

    def test_income_check_values(self):
        self.assertEqual(self._count(20_000_000, b.AGE_GROUPS), 442_800)
        self.assertEqual(self._count(20_000_000, YOUNG), 61_900)
        self.assertEqual(self._count(15_000_000, b.AGE_GROUPS) - 442_800, 664_600)
        self.assertEqual(self._count(10_000_000, b.AGE_GROUPS)
                         - self._count(15_000_000, b.AGE_GROUPS), 3_178_300)

    def test_house_split_at_20m(self):
        base = {(r["tenure"], r["home_type"], r["income_min_yen"]): r["households_at_or_above"]
                for r in self.tabs["income"] if r["use"] == "share_base"}
        self.assertEqual(base[("owner", "house", 20_000_000)], 260_300)
        self.assertEqual(base[("renter", "house", 10_000_000)], 73_600)
        self.assertEqual(base[("renter", "all", 10_000_000)], 807_300)

        def split(ages):
            o = self._count(20_000_000, ages, ("owner",))
            rn = self._count(20_000_000, ages, ("renter",))
            h = (o * base[("owner", "house", 20_000_000)] / base[("owner", "all", 20_000_000)]
                 + rn * base[("renter", "house", 10_000_000)] / base[("renter", "all", 10_000_000)])
            a = (o * base[("owner", "apartment", 20_000_000)] / base[("owner", "all", 20_000_000)]
                 + rn * base[("renter", "apartment", 10_000_000)] / base[("renter", "all", 10_000_000)])
            return o + rn, h, a
        t, h, a = split(b.AGE_GROUPS)
        self.assertEqual(r100(h), 266_100)
        self.assertEqual(r100(t - h), 176_700)
        t, h, a = split(YOUNG)
        self.assertEqual((r100(h), r100(a)), (30_100, 30_400))

    def test_settings(self):
        s = {r["key"]: r["value"] for r in self.tabs["settings"]}
        self.assertEqual(s["all_households"], 55_665_000)
        self.assertAlmostEqual(s["share_apartments_with_parking"], 1450 / 1589)
        self.assertAlmostEqual(s["mech_share"], 19.9 / 65.7)
        self.assertEqual(s["own_charger_share"], 0.057)
        self.assertEqual((s["houses_pass_share"], s["flat_spaces_pass_share"]), (1.0, 1.0))
        self.assertEqual(s["income_alpha_above_top"], 2.8354637077730165)
        self.assertEqual(s["default_income_yen"], 20_000_000)
        # all six age groups by default: the top-down number is an upper limit
        self.assertEqual(s["default_age_groups"].split("|"), b.AGE_GROUPS)
        self.assertEqual(len(b.AGE_GROUPS), 6)
        self.assertEqual((s["default_charger_distance_m"], s["default_count_dealers"]), (500, True))
        self.assertEqual(s["default_parking_rule"], "any")
        self.assertEqual([s[f"default_car_{k}"] for k in
                          ("weight_kg", "width_mm", "length_mm", "height_mm")],
                         [1750, 1800, 4400, 1300])
        self.assertNotEqual(s["default_car_weight_kg"], 1800)
        self.assertNotIn("comparison_months_counted", s)
        self.assertEqual(s["years_buyer_keeps_car"], 5)
        note = {r["key"]: r["note"] for r in self.tabs["settings"]}["years_buyer_keeps_car"]
        self.assertIn("assumption", note)
        self.assertIn("households that own one", note)
        for k in ("japan_keep_rate", "supply_cap_per_year"):
            self.assertIsNone(s[k], k)
        # the starting number of the comparison: worked out in the build, not typed
        self.assertEqual(s["petrol_sales_per_year_japan"], (1374 + 1266 + 997 + 1416) / 4)
        note = {r["key"]: r["note"] for r in self.tabs["settings"]}["petrol_sales_per_year_japan"]
        self.assertIn("average", note)
        self.assertIn("2017 to 2020", note)

    def test_parking_counts(self):
        lots = self.tabs["parking_lots"]
        self.assertEqual(sum(r["lots"] for r in lots), 4_932)
        h = [r for r in lots if r["building_group"] == "housing"
             and r["weight_best_kg"] is not None and r["weight_best_kg"] > 0]
        self.assertEqual(sum(r["lots"] for r in h), 1_591)
        self.assertEqual(sum(r["lots"] for r in h if r["weight_tightest_kg"] < 1800), 428)
        self.assertEqual(sum(r["lots"] for r in h if r["weight_best_kg"] < 1700), 206)
        self.assertFalse(any(r["area_group"] == "Yokohama" and r["building_group"] == "housing"
                             for r in lots))

    def test_charger(self):
        c = {r["distance_m"]: r for r in self.tabs["charger_reach"]}
        self.assertEqual(sorted(c), [100, 250, 500, 750, 1000, 1500, 2000, 3000])
        self.assertEqual(c[500]["buildings_with_dealers"], 113_188)
        self.assertEqual(c[500]["buildings_without_dealers"], 52_818)
        self.assertAlmostEqual(c[500]["share_with_dealers"], 0.3630, places=4)

    def test_steps(self):
        s = {r["key"]: r for r in self.tabs["steps"]}
        self.assertEqual((s["has_car"]["rate"], s["has_car"]["low"], s["has_car"]["high"]),
                         (0.769, None, 0.967))
        self.assertEqual(s["has_car"]["label"], "Already has a car")
        self.assertEqual(s["has_car"]["menu_label"], "Already has a car")
        self.assertIsNone(s["has_car"]["strict"])
        # the electric step was removed: whether buyers accept an electric car is what the
        # comparison method measures
        # the two-car step was replaced by the has-a-car step (key has_car, not the older
        # removed owns_car)
        self.assertEqual(list(s), ["has_car"])
        self.assertTrue(s["has_car"]["help"].startswith("Share of households that already have a car."))
        self.assertIn("76.9%", s["has_car"]["source"])
        self.assertIn("87.6%", s["has_car"]["source"])
        self.assertIn("2014", s["has_car"]["note"])
        self.assertTrue(all(r["status"] == "data" for r in s.values()))

    def test_comparison(self):
        c = {r["key"]: r for r in self.tabs["comparison_cases"]}
        self.assertEqual(round(c["macan_germany"]["keep_rate"] * 100), 86)
        self.assertEqual(round(c["abarth_europe"]["keep_rate"] * 100), 21)
        self.assertEqual(round(c["macan_worldwide"]["keep_rate"] * 100), 52)
        self.assertEqual(round(c["dodge_charger_us"]["keep_rate"] * 100), 6)
        self.assertEqual(c["dodge_charger_us"]["petrol_sales"], 120_880)
        self.assertEqual(sorted(r["role"] for r in c.values()), ["adjust", "high", "low", "warning"])
        ser = {r["key"]: r["sales"] for r in self.tabs["comparison_series"]}
        self.assertEqual(ser["de_macan_not_electric_2024"], 4_051)
        self.assertEqual(ser["de_macan_electric_2026_jan_oct"], 4_617)
        self.assertEqual(ser["de_all_models_all_2023"], 32_832)
        self.assertEqual(ser["world_macan_petrol_2023"], 87_355)
        self.assertEqual(ser["us_dodge_charger_electric_2026_jan_sep"], 767)

    def test_public_series_keeps_only_what_the_pages_need(self):
        rows = self.tabs["comparison_series"]
        for g in ("germany_registrations", "worldwide_deliveries"):
            models = {r["model"] for r in rows if r["group"] == g}
            self.assertEqual(models, {"Macan", "All models"}, g)
        keys = {r["key"] for r in rows}
        for k in ("de_macan_electric_2025", "de_macan_all_2023", "world_macan_electric_2025",
                  "world_macan_petrol_2023", "de_all_models_all_2025", "world_all_models_2023"):
            self.assertIn(k, keys)
        for w in ("boxster", "cayman", "taycan", "cayenne", "panamera", "911"):
            self.assertFalse(any(w in r["key"] for r in rows), w)

    def test_step_figures(self):
        rows = self.tabs["step_figures"]
        self.assertEqual(b.COLUMNS["step_figures"], ["step", "label", "value", "population", "year", "source"])
        car = [(r["value"], str(r["year"]), r["source"]) for r in rows if r["step"] == "has_car"]
        J, F, C = "jama_market_trends_2025", "family_income_survey_2014", "consumer_confidence_2026"
        self.assertEqual(car, [(0.876, "2014", F), (0.854, "2014", F), (0.88, "2014", F),
                               (0.914, "2014", F), (0.728, "2014", F), (0.967, "2014", F),
                               (0.769, "March 2026", C), (0.416, "Fiscal 2025", J)])
        self.assertEqual({r["step"] for r in rows}, {"has_car"})
        keys = {s["key"] for s in self.tabs["sources"]}
        self.assertTrue(all(r["source"] in keys for r in rows))
        self.assertIn("step_figures", b.OPTIONAL_TABS)

    def test_sources_links_and_targets(self):
        for s in self.tabs["sources"]:
            self.assertTrue(s["name"], s["key"])
            self.assertTrue(s["used_in"], s["key"])
            for part in s["used_in"].split(";"):
                route, _, el = part.strip().partition("#")
                self.assertTrue(route and el, part)
            if s["key"] == "parking_listings":
                self.assertIsNone(s["url"])      # collected by us: no public link
            else:
                self.assertTrue(str(s["url"]).startswith("https://"), s["key"])
        urls = {s["key"]: s["url"] for s in self.tabs["sources"]}
        # table 41 of the 2014 survey (car ownership by yearly income)
        self.assertEqual(urls["family_income_survey_2014"],
                         "https://www.e-stat.go.jp/stat-search/files?stat_infid=000030780035")
        self.assertEqual(urls["consumer_confidence_2026"],
                         "https://www.e-stat.go.jp/stat-search/files?stat_infid=000040443725")
        used_for = {s["key"]: s["used_for"] for s in self.tabs["sources"]}
        # the newest survey gives the start value; the 2014 survey the high value and references
        self.assertIn("start value", used_for["consumer_confidence_2026"])
        self.assertIn("high value", used_for["family_income_survey_2014"])
        self.assertNotIn("start", used_for["family_income_survey_2014"])
        keys = [s["key"] for s in self.tabs["sources"]]
        self.assertEqual(keys.index("consumer_confidence_2026"), keys.index("family_income_survey_2014") + 1)
        for s in self.tabs["sources"]:
            if s["key"] in ("family_income_survey_2014", "consumer_confidence_2026", "jama_market_trends_2025"):
                self.assertIn("top-down/has-car#figures", s["used_in"], s["key"])
                self.assertIn("top-down/overview#step-has_car", s["used_in"], s["key"])
        self.assertEqual(urls["jama_market_trends_2025"],
                         "https://www.jama.or.jp/release/docs/release/2026/20260414_2025PassengerCars.pdf.pdf")

    def test_japan_petrol_series(self):
        rows = [r for r in self.tabs["comparison_series"] if r["group"] == "japan_petrol_model"]
        self.assertEqual([(r["year"], r["sales"], r["used"]) for r in rows],
                         [(2016, 1533, False), (2017, 1374, True), (2018, 1266, True),
                          (2019, 997, True), (2020, 1416, True)])
        self.assertEqual(rows[0]["note"], "Older type")
        self.assertTrue(all(r["source"] == "japan_deliveries" for r in rows))
        self.assertTrue(all(r["model"] == "The petrol model it replaces" for r in rows))
        self.assertTrue(all(r["key"].startswith("jp_petrol_model_") for r in rows))
        src = {s["key"]: s for s in self.tabs["sources"]}["japan_deliveries"]
        self.assertEqual(src["name"],
                         "Deliveries in Japan by model, 2017 to 2020 (car maker's annual reports)")
        self.assertIn("comparison/overview#start-chart", src["used_in"])
        self.assertIn("overview#range-chart", src["used_in"])

    def test_limits(self):
        rows = self.tabs["limits"]
        self.assertEqual(b.COLUMNS["limits"], ["method", "order", "title", "text", "effect", "where"])
        self.assertIn("limits", b.OPTIONAL_TABS)
        by = {m: [r for r in rows if r["method"] == m] for m in ("top-down", "comparison")}
        self.assertEqual((len(by["top-down"]), len(by["comparison"])), (12, 9))
        self.assertEqual(len(rows), 21)
        td = by["top-down"]
        self.assertEqual((td[1]["effect"], td[10]["title"], td[11]["title"]),
                         ("either", "'Already has a car' is not the same as room for a second car",
                          "The car ownership figure covers all of Japan and a wider income group"))
        self.assertIn("top-down/has-car#figures", td[10]["where"])
        self.assertIn("76.9%", td[11]["text"])
        self.assertIn("87.6%", td[11]["text"])
        self.assertEqual((td[10]["effect"], td[11]["effect"], td[11]["where"]),
                         ("either", "either", "top-down/has-car#figures"))
        self.assertIn("top-down/overview#step-has_car", td[1]["where"])
        self.assertEqual([r["order"] for r in td], list(range(1, 13)))
        self.assertTrue(all(r["effect"] in ("too_high", "too_low", "either") for r in rows))
        self.assertEqual([r["order"] for r in by["comparison"]], list(range(1, 10)))
        self.assertEqual(by["comparison"][2]["title"], "The starting number is old")
        self.assertEqual(by["comparison"][8]["title"], "Japan buys more sports cars than most countries")
        self.assertEqual(by["top-down"][2]["title"], "The years a buyer keeps a car is our own assumption")
        self.assertIn("{years_buyer_keeps_car}", by["top-down"][2]["text"])
        self.assertIn("our own assumption, not a survey figure", by["top-down"][2]["text"])
        # the funnel: cars a year into households that own one
        self.assertIn("households that own one", by["top-down"][2]["text"])
        self.assertEqual(by["top-down"][2]["effect"], "either")
        self.assertEqual(by["top-down"][2]["where"], "overview#range-chart; overview#filter-years")
        # no limit still speaks of the old one-line overview
        self.assertFalse(any("one line" in r["text"] or "divide by the years" in r["text"] for r in rows))
        # the age row matches the all-ages default; its share is checked against the data
        age = next(r for r in td if r["title"] == "The age filter is our choice")
        self.assertIn("By default all ages are counted", age["text"])
        share = self._count(20_000_000, YOUNG) / self._count(20_000_000, b.AGE_GROUPS)
        self.assertIn(f"only {round(share * 100)}% of", age["text"])
        self.assertEqual(round(share * 100), 14)
        for r in rows:
            for part in (r["where"] or "").split(";"):
                if part.strip():
                    route, _, el = part.strip().partition("#")
                    self.assertTrue(route and el, part)

    def test_sources_credit_lines(self):
        lines = {r["credit_line"] for r in self.tabs["sources"]}
        for need in ["「令和5年住宅・土地統計調査」（総務省統計局）を加工して作成",
                     "「令和5年度マンション総合調査」（国土交通省）を加工して作成",
                     "出典：国土交通省 PLATEAU（Pacific Spatial Solutions「Flateau」経由）を加工して作成",
                     "出典：総務省統計局「平成26年全国消費実態調査」（e-Stat）を加工して作成",
                     "出典：一般社団法人日本自動車工業会「2025年度乗用車市場動向調査」（2026年3月）"]:
            self.assertIn(need, lines)
        kba = [l for l in lines if "Kraftfahrt-Bundesamt" in l][0]
        self.assertIn("Datenquelle: Kraftfahrt-Bundesamt, FZ 10, abgerufen am 24.11.2026; "
                      "Datenlizenz by-2-0 (dl-de/by-2-0, https://www.govdata.de/dl-de/by-2-0)", kba)
        self.assertIn("edited", kba)


class TestPublicSafety(unittest.TestCase):
    """Nothing in topdown/site/dist/ or topdown/app_data/ may name the car, a person, the
    university or the project, or give lot names, addresses or positions."""

    # The private words and the model codes live in private_local.json (not in git).
    CODES = (re.compile(r"(?<![\d.,])(" + "|".join(re.escape(c) for c in PRIVATE[1]) + r")(?![\d])")
             if PRIVATE else None)
    EVERYWHERE = PRIVATE[0] if PRIVATE else None
    BRANDS = ["porsche", "ポルシェ", "macan", "taycan", "tesla", "bmw", "mercedes", "lexus",
              "toyota", "nissan", "abarth", "dodge", "fiat", "boxster", "cayman"]
    # Tabs where the comparison cases are named as in the public statistics.
    BRANDS_ALLOWED = {"comparison_cases", "comparison_series", "sources"}

    def setUp(self):
        self.res = BuildOnce.get()

    # Binary files of the public site: only the map's building points (positions in map metres
    # and floor areas, no names). They are checked for size, not read as text.
    BINARY = {".bin"}

    def files(self):
        site = ROOT / "topdown" / "site" / "dist"
        out = []
        for base in (self.res["app_dir"], self.res["dist_dir"].parent, site):
            if base.exists():
                out += [p for p in base.rglob("*") if p.is_file() and p.suffix not in self.BINARY
                        and p.name != ".DS_Store"]
        return out

    def test_binary_files_are_only_the_map_points(self):
        site = ROOT / "topdown" / "site" / "dist"
        bins = sorted(p.relative_to(site).as_posix() for p in site.rglob("*") if p.suffix in self.BINARY)
        self.assertEqual(bins, ["map/buildings.bin"])
        d = json.loads((site / "map" / "map_data.json").read_text(encoding="utf-8"))
        self.assertEqual((site / "map" / "buildings.bin").stat().st_size, 6 * d["n"])
        # charger site names are left out of the copy (the tooltip shows the category)
        self.assertTrue(all(s[4] == "" for s in d["sites"]))

    def test_interface_code_names_no_brand(self):
        """The interface code (HTML, CSS, JS) names no brand: case names come from the data."""
        site = ROOT / "topdown" / "site" / "dist"
        # engine.js (stage 1) looks up series rows by their data keys; it shows no text itself
        files = [p for p in list(site.glob("*.html")) + list((site / "js").rglob("*.js"))
                 + list((site / "css").rglob("*.css")) if p.name != "engine.js"]
        self.assertGreater(len(files), 8)
        for p in files:
            text = p.read_text(encoding="utf-8").lower()
            for w in self.BRANDS:
                self.assertFalse(w in text, f"{w!r} in {p}")

    # Texts that must not come back to the public page: the removed header subtitle, the
    # removed electric step and its old result, the old months window, the old car-ownership
    # step and the two-car step. (The consumer confidence survey is a source again: the low
    # value of the has-a-car step.)
    GONE = ["an electric two-seat sports car in japan", "open to electric", "open to an electric",
            "open_to_ev", "open-to-ev", "11,700", "11690", "24 months",
            "owns a car", "owns_car", "owns-car",
            "two_cars", "two-cars", "two or more cars", "two-car"]

    def test_removed_texts_stay_gone(self):
        site = ROOT / "topdown" / "site"
        files = [p for p in list((site / "dist").rglob("*")) + list((site / "src").rglob("*"))
                 if p.is_file() and p.suffix in (".html", ".js", ".css", ".json", ".tsv")]
        files += [p for p in self.res["app_dir"].glob("*.tsv")]
        self.assertGreater(len(files), 10)
        for p in files:
            text = p.read_text(encoding="utf-8").lower()
            for w in self.GONE:
                self.assertFalse(w in text, f"{w!r} in {p}")

    # Texts the owner had removed from the pages (in the interface code, in any form).
    REMOVED = ["saved copy${", "saved copy of", "no live sheet linked", "live from the sheet", "straight scale from zero",
               "the first two bars are to scale", "the rest is the slice that passes", "} of the bar`",
               "zoom ${zoomnum", "zoomed in\" :", "ticked`", "<span class=\"fnote\">example values",
               "bar height: share of households", "is a survey step", "lies between two survey steps",
               "below the survey's first step", "above the survey's top step", "in the survey`",
               "the national number uses the share from the table", "this method is still being built",
               "figs[0]?.population", "fewer than 50 households pass the income line"]

    def test_removed_page_texts_stay_gone(self):
        site = ROOT / "topdown" / "site" / "dist"
        # engine.js shows no text itself (its comments describe the cases)
        files = [p for p in (site / "js").glob("*.js") if p.name != "engine.js"] + [site / "index.html"]
        for p in files:
            text = p.read_text(encoding="utf-8").lower()
            for w in self.REMOVED:
                self.assertFalse(w in text, f"{w!r} in {p}")

    @unittest.skipIf(PRIVATE is None, NO_PRIVATE)
    def test_new_rows_name_no_model(self):
        """The Japan sales rows, the limits and the settings name no model or code."""
        rows = [r for r in self.res["tabs"]["comparison_series"] if r["group"] == "japan_petrol_model"]
        text = b.tab_text("comparison_series", rows).lower() + b.tab_text("limits", self.res["tabs"]["limits"]).lower()
        for w in self.BRANDS:
            self.assertFalse(w in text, w)
        self.assertIsNone(self.CODES.search(text))

    @unittest.skipIf(PRIVATE is None, NO_PRIVATE)
    def test_no_names_anywhere(self):
        for p in self.files():
            text = p.read_text(encoding="utf-8").lower()
            for w in self.EVERYWHERE:
                self.assertFalse(w in text, f"{w!r} in {p}")
            m = self.CODES.search(text)
            self.assertIsNone(m, f"model code near {text[max(0, m.start() - 30):m.end() + 30]!r} "
                                 f"in {p}" if m else "")

    def test_brands_only_in_comparison_tabs(self):
        for t in b.TABS:
            if t in self.BRANDS_ALLOWED:
                continue
            rows = self.res["tabs"][t]
            if t == "settings":
                rows = [r for r in rows if r["key"] != "japan_keep_rate"]
            text = b.tab_text(t, rows).lower()
            for w in self.BRANDS:
                self.assertFalse(w in text, f"{w!r} in tab {t}")

    def test_no_lot_names_addresses_or_positions(self):
        names = set()
        with open(ROOT / "parking_weight" / "at_parking" / "spaces.csv", encoding="utf-8-sig",
                  newline="") as fh:
            for r in csv.DictReader(fh):
                if len(r["name"]) >= 4:
                    names.add(r["name"])
                if len(r["address_norm"]) >= 6:
                    names.add(r["address_norm"])
        self.assertGreater(len(names), 1000)
        pos = re.compile(r"\b(3[3-6]\.\d{4,}|13[5-9]\.\d{4,})")
        for p in self.files():
            text = p.read_text(encoding="utf-8")
            self.assertNotIn("丁目", text, p)
            self.assertNotIn("at-parking.jp/search", text, p)
            self.assertIsNone(pos.search(text), f"position-like number in {p}")
            for n in names:
                self.assertFalse(n in text, f"lot name or address {n!r} in {p}")

    def test_parking_tab_has_no_ids(self):
        cols = b.COLUMNS["parking_lots"]
        for w in ("pno", "name", "address", "lat", "lng", "url"):
            self.assertFalse(any(w in c for c in cols), w)


if __name__ == "__main__":
    unittest.main()
