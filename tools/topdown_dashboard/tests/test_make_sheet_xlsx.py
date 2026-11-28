"""Tests for make_sheet_xlsx.py (the .xlsx workbook for the Google Sheet). Reads only
topdown/app_data/ and engine.js, so it passes in a fresh clone. Run from tools/topdown_dashboard/:
    python3 -I -m unittest discover -s tests -p "test_*.py"
"""

import re
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import make_sheet_xlsx as m  # noqa: E402

ROOT = m.DEFAULT_ROOT
APP = ROOT / "topdown" / "app_data"
ENGINE = ROOT / "topdown" / "site" / "dist" / "js" / "engine.js"
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "p": "http://schemas.openxmlformats.org/package/2006/relationships"}
CELL_REF = re.compile(r"^([A-Z]+)(\d+)$")


def col_index(letters: str) -> int:
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def engine_tabs(name: str) -> list[str]:
    """Keys of an object constant in engine.js, in order."""
    text = ENGINE.read_text(encoding="utf-8")
    body = re.search(r"export const " + name + r" = \{(.*?)\n\};", text, re.S).group(1)
    return re.findall(r"^\s{2}(\w+):", body, re.M)


def read_back(path: Path) -> tuple[list[str], dict[str, list[dict]], dict]:
    """xlsx -> (tab names, {tab: [{ref: (row, col, cell element)}]}, info)."""
    with zipfile.ZipFile(path) as z:
        files = {n: z.read(n) for n in z.namelist()}
    wb = ET.fromstring(files["xl/workbook.xml"])
    rels = ET.fromstring(files["xl/_rels/workbook.xml.rels"])
    target = {r.get("Id"): r.get("Target") for r in rels.findall("p:Relationship", NS)}
    sst = ET.fromstring(files["xl/sharedStrings.xml"])
    strings = []
    for si in sst.findall("s:si", NS):
        ts = si.findall("s:t", NS)
        assert len(ts) == 1, "rich text not expected"
        strings.append(ts[0].text or "")
    styles = ET.fromstring(files["xl/styles.xml"])
    xfs = styles.find("s:cellXfs", NS).findall("s:xf", NS)
    names, sheets = [], {}
    for sh in wb.find("s:sheets", NS).findall("s:sheet", NS):
        name = sh.get("name")
        names.append(name)
        xml = ET.fromstring(files["xl/" + target[sh.get("{%s}id" % NS["r"])]])
        cells = []
        for row in xml.find("s:sheetData", NS).findall("s:row", NS):
            for c in row.findall("s:c", NS):
                cells.append(c)
        sheets[name] = cells
    return names, sheets, {"strings": strings, "xfs": xfs, "files": files}


def grid(cells, info) -> dict:
    """Cell elements -> {(row, col): text}; checks every cell is a text cell."""
    out = {}
    for c in cells:
        col, r = CELL_REF.match(c.get("r")).groups()
        assert c.get("t") == "s", f"{c.get('r')}: type {c.get('t')!r}, want a string cell"
        assert c.find("s:f", NS) is None, "formula cell"
        xf = info["xfs"][int(c.get("s"))]
        assert xf.get("numFmtId") == "49", f"{c.get('r')}: numFmtId {xf.get('numFmtId')}"
        assert xf.get("applyNumberFormat") == "1"
        out[(int(r) - 1, col_index(col))] = info["strings"][int(c.find("s:v", NS).text)]
    return out


def tsv_grid(path: Path) -> dict:
    lines = [l for l in path.read_text(encoding="utf-8").split("\n") if l != ""]
    return {(i, j): c for i, l in enumerate(lines) for j, c in enumerate(l.split("\t")) if c != ""}


class TestMakeSheetXlsx(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "book.xlsx"
        cls.info = m.build_xlsx(ROOT, cls.out)
        cls.names, cls.sheets, cls.parts = read_back(cls.out)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_tab_names_and_order(self):
        req, opt = engine_tabs("TAB_COLUMNS"), engine_tabs("OPTIONAL_TAB_COLUMNS")
        self.assertEqual(m.REQUIRED_TABS, req)
        self.assertEqual(m.OPTIONAL_TABS, opt)
        on_disk = {p.stem for p in APP.glob("*.tsv")}
        self.assertEqual(self.names, [t for t in req + opt if t in on_disk])
        self.assertEqual(set(self.names), on_disk)
        self.assertEqual([i["tab"] for i in self.info], self.names)

    def test_cells_equal_tsv_exactly_and_are_text(self):
        for tab in self.names:
            want = tsv_grid(APP / f"{tab}.tsv")
            got = grid(self.sheets[tab], self.parts)
            self.assertEqual(got, want, tab)
            # header row is row 1
            head = (APP / f"{tab}.tsv").read_text(encoding="utf-8").split("\n")[0].split("\t")
            self.assertEqual([got[(0, j)] for j in range(len(head))], head, tab)

    def test_every_cell_has_text_style(self):
        n = 0
        for tab in self.names:
            for c in self.sheets[tab]:
                self.assertEqual(c.get("s"), str(m.TEXT_STYLE))
                n += 1
        self.assertGreater(n, 1000)

    def test_xml_is_wellformed_and_utf8(self):
        for name, data in self.parts["files"].items():
            if name.endswith(".xml") or name.endswith(".rels"):
                ET.fromstring(data)  # raises on bad XML
                data.decode("utf-8")
        self.assertIn("[Content_Types].xml", self.parts["files"])

    def test_same_input_same_bytes(self):
        out2 = Path(self.tmp.name) / "again.xlsx"
        m.build_xlsx(ROOT, out2)
        self.assertEqual(out2.read_bytes(), self.out.read_bytes())


class TestTrickyCells(unittest.TestCase):
    """A made-up app_data folder with cells a spreadsheet would like to reinterpret."""

    CELLS = ["=1+1", "+81", "-2,361.6", "'quoted", "  leading and trailing  ", "a & b < c > d",
             '"quoted" \'too\'', "東京23区 マンション", "emoji \U0001F697", "TRUE", "0.057",
             "2026-11-28", "36.30%", "]]>", "&amp;"]

    def make_root(self, tabs: dict[str, str]) -> Path:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        (root / "topdown" / "app_data").mkdir(parents=True)
        for t, text in tabs.items():
            (root / "topdown" / "app_data" / f"{t}.tsv").write_text(text, encoding="utf-8")
        return root

    def minimal(self) -> dict[str, str]:
        return {t: "key\tvalue\n" for t in m.REQUIRED_TABS}

    def test_tricky_cells_survive_as_text(self):
        tabs = self.minimal()
        tabs["settings"] = "key\tvalue\tnote\n" + "".join(
            f"k{i}\t{c}\t\n" for i, c in enumerate(self.CELLS)) + "short\n"
        root = self.make_root(tabs)
        out = root / "x.xlsx"
        m.build_xlsx(root, out)
        names, sheets, parts = read_back(out)
        self.assertEqual(names, m.REQUIRED_TABS)
        got = grid(sheets["settings"], parts)
        for i, c in enumerate(self.CELLS, start=1):
            self.assertEqual(got[(i, 1)], c)
            self.assertNotIn((i, 2), got)  # empty cell left out
        self.assertEqual(got[(len(self.CELLS) + 1, 0)], "short")

    def test_unknown_tsv_fails(self):
        tabs = self.minimal()
        tabs["extra_tab"] = "a\n"
        with self.assertRaisesRegex(m.SheetError, "extra_tab"):
            m.build_xlsx(self.make_root(tabs), Path(tempfile.gettempdir()) / "never.xlsx")

    def test_missing_required_fails_missing_optional_ok(self):
        tabs = self.minimal()
        del tabs["sources"]
        with self.assertRaisesRegex(m.SheetError, "sources"):
            m.build_xlsx(self.make_root(tabs), Path(tempfile.gettempdir()) / "never.xlsx")
        tabs = self.minimal()
        tabs["limits"] = "method\n"
        root = self.make_root(tabs)
        m.build_xlsx(root, root / "ok.xlsx")
        self.assertEqual(read_back(root / "ok.xlsx")[0], m.REQUIRED_TABS + ["limits"])

    def test_bad_characters_and_rows_fail(self):
        for bad in ["key\tvalue\nx\t\x01\n", "key\tvalue\nx\ty\tz\n", "key\tvalue\r\nx\ty\r\n"]:
            tabs = self.minimal()
            tabs["settings"] = bad
            with self.assertRaises(m.SheetError):
                m.build_xlsx(self.make_root(tabs), Path(tempfile.gettempdir()) / "never.xlsx")


if __name__ == "__main__":
    unittest.main()
