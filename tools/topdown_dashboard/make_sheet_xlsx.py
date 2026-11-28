"""Build one .xlsx workbook from the data tabs (topdown/app_data/*.tsv), for a Google Sheet.

One worksheet per TSV file, named after the file (settings, income, parking_lots, ...): the
required tabs first, in the order of TAB_COLUMNS in topdown/site/dist/js/engine.js, then the
optional ones (OPTIONAL_TAB_COLUMNS). Row 1 = the TSV header, then the rows, cell for cell.

Every cell is a TEXT cell (shared string) with the text number format "@" (built-in
numFmtId 49), holding exactly the characters of the TSV cell. Reason: the sheet's CSV export
(gviz) picks one type per column and blanks the cells of the other type, and the settings
tab's value column mixes numbers and words. With text cells only, the Worker's convertCell
turns the text into numbers the same way build_data.py does from the TSVs. There are no
number, boolean, date or formula cells, so a cell starting with "=", "+", "-" or "'" stays
plain text. Empty TSV cells are left out.

The TSVs are read the way build_data.py writes them: lines split on "\\n" (empty lines
skipped), cells split on "\\t", no quoting or escaping (build_data.py refuses cells with a tab
or newline).

Standard library only. Run from the project folder:
    python3 -I tools/topdown_dashboard/make_sheet_xlsx.py --out PATH [--root DIR]
"""

from __future__ import annotations

import argparse
import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parent.parent  # the project folder

# Same order as TAB_COLUMNS and OPTIONAL_TAB_COLUMNS in topdown/site/dist/js/engine.js
# (the tests check that).
REQUIRED_TABS = ["settings", "income", "parking_lots", "charger_reach", "steps",
                 "comparison_cases", "comparison_series", "sources"]
OPTIONAL_TABS = ["step_figures", "limits"]

TEXT_FORMAT_ID = 49  # built-in number format "@" (text)
TEXT_STYLE = 1       # index in cellXfs of the style that uses it
# Fixed time stamp for the zip entries, so the same TSVs always give the same file.
ZIP_TIME = (2026, 1, 1, 0, 0, 0)

# Characters XML 1.0 does not allow (tab, LF and CR are allowed but never occur in a TSV cell).
_BAD_XML = re.compile("[^\u0009\u000a\u000d -퟿-�\U00010000-\U0010ffff]")
_BAD_SHEET_NAME = re.compile(r"[\[\]:*?/\\]")


class SheetError(Exception):
    pass


def read_tsv(path: Path) -> list[list[str]]:
    """TSV file -> rows of cell texts (header first), read as build_data.py writes it."""
    text = path.read_bytes().decode("utf-8")  # no newline translation (build_data.py writes "\n")
    if text.startswith("﻿"):
        raise SheetError(f"{path.name}: starts with a byte order mark")
    if "\r" in text:
        raise SheetError(f"{path.name}: contains a carriage return")
    rows = [l.split("\t") for l in text.split("\n") if l != ""]
    if not rows:
        raise SheetError(f"{path.name}: empty")
    width = len(rows[0])
    for i, r in enumerate(rows[1:], start=2):
        if len(r) > width:
            raise SheetError(f"{path.name} line {i}: {len(r)} cells, header has {width}")
    for i, r in enumerate(rows, start=1):
        for c in r:
            m = _BAD_XML.search(c)
            if m:
                raise SheetError(f"{path.name} line {i}: character U+{ord(m.group()):04X} "
                                 "is not allowed in XML")
    return rows


def tab_order(app_dir: Path) -> list[str]:
    """Tab names in workbook order. Fails on an unknown TSV or a missing required one."""
    found = sorted(p.stem for p in app_dir.glob("*.tsv"))
    known = REQUIRED_TABS + OPTIONAL_TABS
    unknown = [t for t in found if t not in known]
    if unknown:
        raise SheetError(f"{app_dir}: TSV not in the tab list: {', '.join(unknown)}")
    missing = [t for t in REQUIRED_TABS if t not in found]
    if missing:
        raise SheetError(f"{app_dir}: required tab has no TSV: {', '.join(missing)}")
    for t in found:
        if len(t) > 31 or _BAD_SHEET_NAME.search(t) or t != t.strip() or not t:
            raise SheetError(f"{t}: not a valid sheet name")
    return [t for t in known if t in found]


def col_letter(i: int) -> str:
    """0 -> A, 25 -> Z, 26 -> AA."""
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def _t(text: str) -> str:
    return f'<t xml:space="preserve">{escape(text)}</t>'


def sheet_xml(rows: list[list[str]], index: dict[str, int]) -> str:
    width = len(rows[0])
    out = []
    for r, cells in enumerate(rows, start=1):
        cs = []
        for c, text in enumerate(cells):
            if text == "":
                continue
            cs.append(f'<c r="{col_letter(c)}{r}" s="{TEXT_STYLE}" t="s"><v>{index[text]}</v></c>')
        out.append(f'<row r="{r}">{"".join(cs)}</row>')
    dim = f"A1:{col_letter(width - 1)}{len(rows)}"
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f'<dimension ref="{dim}"/>'
            '<sheetViews><sheetView workbookViewId="0">'
            '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
            '</sheetView></sheetViews>'
            '<sheetFormatPr defaultRowHeight="15"/>'
            f'<cols><col min="1" max="{width}" width="18" style="{TEXT_STYLE}"/></cols>'
            f'<sheetData>{"".join(out)}</sheetData>'
            '</worksheet>')


STYLES = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
          '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
          '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
          '<fills count="2"><fill><patternFill patternType="none"/></fill>'
          '<fill><patternFill patternType="gray125"/></fill></fills>'
          '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
          '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
          '<cellXfs count="2">'
          '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
          f'<xf numFmtId="{TEXT_FORMAT_ID}" fontId="0" fillId="0" borderId="0" xfId="0" '
          'applyNumberFormat="1"/>'
          '</cellXfs>'
          '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
          '</styleSheet>')


def build_xlsx(root: Path, out: Path) -> list[dict]:
    """Write the workbook. Returns [{tab, rows, columns}] (rows include the header)."""
    app_dir = root / "topdown" / "app_data"
    tabs = tab_order(app_dir)
    data = {t: read_tsv(app_dir / f"{t}.tsv") for t in tabs}

    strings: list[str] = []
    index: dict[str, int] = {}
    total = 0
    for t in tabs:
        for r in data[t]:
            for c in r:
                if c == "":
                    continue
                total += 1
                if c not in index:
                    index[c] = len(strings)
                    strings.append(c)

    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel_ns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
          '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>']
    for i in range(1, len(tabs) + 1):
        ct.append(f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
                  'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>')
    ct.append('</Types>')

    root_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                 '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                 '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                 '</Relationships>')
    sheets = "".join(f'<sheet name="{escape(t)}" sheetId="{i}" r:id="rId{i}"/>'
                     for i, t in enumerate(tabs, start=1))
    workbook = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                f'<workbook xmlns="{ns}" xmlns:r="{rel_ns}">'
                f'<sheets>{sheets}</sheets></workbook>')
    n = len(tabs)
    wb_rels = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
               '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">']
    for i in range(1, n + 1):
        wb_rels.append(f'<Relationship Id="rId{i}" Type="{rel_ns}/worksheet" '
                       f'Target="worksheets/sheet{i}.xml"/>')
    wb_rels.append(f'<Relationship Id="rId{n + 1}" Type="{rel_ns}/styles" Target="styles.xml"/>')
    wb_rels.append(f'<Relationship Id="rId{n + 2}" Type="{rel_ns}/sharedStrings" '
                   'Target="sharedStrings.xml"/>')
    wb_rels.append('</Relationships>')
    sst = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
           f'<sst xmlns="{ns}" count="{total}" uniqueCount="{len(strings)}">'
           + "".join(f"<si>{_t(s)}</si>" for s in strings) + '</sst>')

    parts = [("[Content_Types].xml", "".join(ct)), ("_rels/.rels", root_rels),
             ("xl/workbook.xml", workbook), ("xl/_rels/workbook.xml.rels", "".join(wb_rels)),
             ("xl/styles.xml", STYLES), ("xl/sharedStrings.xml", sst)]
    for i, t in enumerate(tabs, start=1):
        parts.append((f"xl/worksheets/sheet{i}.xml", sheet_xml(data[t], index)))

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".part")
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in parts:
            info = zipfile.ZipInfo(name, date_time=ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, text.encode("utf-8"))
    tmp.replace(out)
    return [{"tab": t, "rows": len(data[t]), "columns": len(data[t][0])} for t in tabs]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="project folder")
    ap.add_argument("--out", type=Path, required=True, help="the .xlsx file to write")
    args = ap.parse_args(argv)
    try:
        info = build_xlsx(args.root.resolve(), args.out)
    except SheetError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    for i in info:
        print(f"  {i['tab']}: {i['rows'] - 1} rows + header, {i['columns']} columns")
    print(f"{args.out}: {args.out.stat().st_size:,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
