"""Tests for the terms-of-use columns of the sources tab and the overview settings in
build_data.py. Run from tools/topdown_dashboard/:
    python3 -I -m unittest discover -s tests -p "test_*.py"
"""

import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_data as b  # noqa: E402

TERMS = ["terms_name", "terms_url", "commercial_use", "condition", "terms_checked"]


class TestSourcesTerms(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.res = b.write_all(b.DEFAULT_ROOT, "2026-11-28", Path(cls.tmp.name))
        cls.src = {s["key"]: s for s in cls.res["tabs"]["sources"]}

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_columns(self):
        self.assertEqual(b.COLUMNS["sources"][-5:], TERMS)
        head = (self.res["app_dir"] / "sources.tsv").read_text(encoding="utf-8").split("\n")[0]
        self.assertEqual(head.split("\t")[-5:], TERMS)

    def test_every_source_has_terms(self):
        self.assertEqual(set(b.SOURCE_TERMS), {s["key"] for s in b.SOURCES})
        for k, s in self.src.items():
            self.assertIn(s["commercial_use"], b.COMMERCIAL_USE, k)
            self.assertRegex(s["terms_checked"], r"^\d{4}-\d{2}-\d{2}$", k)
            self.assertTrue(s["terms_name"], k)
            self.assertTrue(s["condition"], k)
            if s["terms_url"] is not None:
                self.assertTrue(s["terms_url"].startswith("https://"), k)
        snap = self.res["snapshot"]["tabs"]["sources"]
        self.assertTrue(all(isinstance(r["terms_checked"], str) for r in snap))

    def test_recorded_terms(self):
        s = self.src
        for k in ("housing_survey", "census_boundaries", "family_income_survey_2014"):
            self.assertEqual(s[k]["terms_url"], "https://www.e-stat.go.jp/terms-of-use", k)
            self.assertEqual(s[k]["commercial_use"], "Allowed", k)
        self.assertEqual(s["housing_survey"]["terms_checked"], "2026-11-20")
        self.assertEqual(s["tax_agency_salary"]["terms_url"], "https://www.nta.go.jp/chuijiko/copy.htm")
        self.assertEqual(s["tax_agency_salary"]["commercial_use"], "Allowed")
        self.assertEqual(s["tax_agency_salary"]["terms_checked"], "2026-11-28")
        self.assertIn("加工して作成", s["tax_agency_salary"]["credit_line"])
        self.assertEqual(s["kba_fz10"]["terms_url"], "https://www.govdata.de/dl-de/by-2-0")
        c = s["consumer_confidence_2026"]
        self.assertEqual((c["terms_url"], c["commercial_use"], c["terms_checked"], c["licence"]),
                         ("https://www.cao.go.jp/notice/rule.html", "Allowed", "2026-11-28",
                          "Public Data License 1.0"))
        self.assertEqual(c["credit_line"], "出典：内閣府「消費動向調査」令和8年3月調査（e-Stat）")
        self.assertEqual(s["parking_listings"]["commercial_use"], "Not addressed")
        self.assertIsNone(s["parking_listings"]["terms_url"])
        self.assertEqual(s["parking_listings"]["terms_checked"], "2026-11-18")
        for k in ("jama_market_trends_2025", "deliveries", "japan_deliveries", "press_abarth",
                  "press_dodge_sales", "press_dodge_2026"):
            self.assertEqual(s[k]["commercial_use"], "Quoted figures only", k)

    def test_missing_terms_is_an_error(self):
        saved = b.SOURCE_TERMS.pop("plateau")
        try:
            with self.assertRaises(b.BuildError):
                b.sources_rows()
        finally:
            b.SOURCE_TERMS["plateau"] = saved

    def test_overview_settings(self):
        s = {r["key"]: r for r in self.res["tabs"]["settings"]}
        self.assertEqual(s["years_buyer_keeps_car"]["value"], 5)
        self.assertIn("Our assumption", s["years_buyer_keeps_car"]["note"])
        self.assertNotIn("source", s["years_buyer_keeps_car"]["note"].lower())
        for k in s:
            self.assertFalse(re.search(r"months", k), k)


if __name__ == "__main__":
    unittest.main()
