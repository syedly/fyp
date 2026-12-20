"""Turns the Markdown the assistant writes into PDF and Word (DOCX) files.

Supports headings, paragraphs, bulleted and numbered lists, code blocks, quotes, rules, tables, and
inline bold, italic, code, and links. Nothing is interpreted as HTML. PDFs use the built-in PDF
fonts, which cover Latin text; DOCX files can hold any script.
"""
import io
import re
import zipfile
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from fpdf import FPDF
from fpdf.enums import XPos, YPos

_FENCE = re.compile(r"^\s*(```|~~~)")
_HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
_RULE = re.compile(r"^\s*([-*_])(?:\s*\1){2,}\s*$")
_BULLET = re.compile(r"^\s*[-*+]\s+(.*)$")
_NUMBERED = re.compile(r"^\s*(\d{1,9})[.)]\s+(.*)$")
_TABLE_DIVIDER = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$")
_INLINE = re.compile(
    r"`([^`\n]+)`"
    r"|\*\*(.+?)\*\*|__(.+?)__"
    r"|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])"
    r"|(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)"
    r"|\[([^\]\n]+)\]\((https?://[^\s)]+)\)"
)


def _cells(row):
    return [cell.strip() for cell in row.strip().strip("|").split("|")]


def _starts_block(line, following):
    return bool(
        _FENCE.match(line) or _HEADING.match(line) or _RULE.match(line) or line.lstrip().startswith(">")
        or _BULLET.match(line) or _NUMBERED.match(line)
        or ("|" in line and _TABLE_DIVIDER.match(following or ""))
    )


def markdown_blocks(markdown):
    """The Markdown as a list of blocks: heading, paragraph, bullets, numbered, code, quote, rule, table."""
    lines = str(markdown or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks = []
    i = 0
    while i < len(lines):
        line = lines[i]
        fence = _FENCE.match(line)
        if fence:
            body = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith(fence.group(1)):
                body.append(lines[i])
                i += 1
            i += 1
            blocks.append({"kind": "code", "text": "\n".join(body).replace("\t", "    ")})
            continue
        if not line.strip():
            i += 1
            continue
        heading = _HEADING.match(line)
        if heading:
            blocks.append({"kind": "heading", "level": len(heading.group(1)), "text": heading.group(2)})
            i += 1
            continue
        if _RULE.match(line):
            blocks.append({"kind": "rule"})
            i += 1
            continue
        if "|" in line and i + 1 < len(lines) and _TABLE_DIVIDER.match(lines[i + 1]):
            rows = [_cells(line)]
            i += 2
            while i < len(lines) and "|" in lines[i] and lines[i].strip():
                rows.append(_cells(lines[i]))
                i += 1
            width = max(len(row) for row in rows)
            blocks.append({"kind": "table", "rows": [row + [""] * (width - len(row)) for row in rows]})
            continue
        if line.lstrip().startswith(">"):
            body = []
            while i < len(lines) and lines[i].lstrip().startswith(">"):
                body.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            blocks.append({"kind": "quote", "text": "\n".join(body)})
            continue
        bullet = _BULLET.match(line)
        numbered = _NUMBERED.match(line)
        if bullet or numbered:
            pattern = _NUMBERED if numbered else _BULLET
            items = []
            while i < len(lines):
                match = pattern.match(lines[i])
                if match:
                    items.append(match.group(2) if numbered else match.group(1))
                elif lines[i].strip() and re.match(r"^\s{2,}\S", lines[i]) and items:
                    items[-1] += "\n" + lines[i].strip()
                else:
                    break
                i += 1
            if numbered:
                blocks.append({"kind": "numbered", "start": int(numbered.group(1)), "items": items})
            else:
                blocks.append({"kind": "bullets", "items": items})
            continue
        body = [line]
        i += 1
        while i < len(lines) and lines[i].strip() and not _starts_block(lines[i], lines[i + 1] if i + 1 < len(lines) else ""):
            body.append(lines[i])
            i += 1
        blocks.append({"kind": "paragraph", "text": "\n".join(body)})
    return blocks


def inline_runs(text, bold=False, italic=False):
    """Text split into (text, bold, italic, code) runs; links become "label (url)"."""
    runs = []
    last = 0
    for match in _INLINE.finditer(text):
        if match.start() > last:
            runs.append((text[last:match.start()], bold, italic, False))
        if match.group(1) is not None:
            runs.append((match.group(1), bold, italic, True))
        elif match.group(2) is not None or match.group(3) is not None:
            runs.extend(inline_runs(match.group(2) or match.group(3), True, italic))
        elif match.group(4) is not None or match.group(5) is not None:
            runs.extend(inline_runs(match.group(4) or match.group(5), bold, True))
        else:
            runs.append((f"{match.group(6)} ({match.group(7)})", bold, italic, False))
        last = match.end()
    if last < len(text):
        runs.append((text[last:], bold, italic, False))
    return [run for run in runs if run[0]]


def plain_text(text):
    return "".join(run[0] for run in inline_runs(text))


def _same_title(blocks, title):
    first = blocks[0] if blocks else None
    return bool(first and first["kind"] == "heading" and first["level"] == 1
                and plain_text(first["text"]).strip().lower() == title.strip().lower())


# --- PDF ------------------------------------------------------------------------------------------

# Typographic characters outside Latin-1 that the built-in PDF fonts cannot show, with stand-ins.
_PDF_REPLACEMENTS = str.maketrans({
    "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u2032": "'",
    "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u2033": '"',
    "\u2013": "-", "\u2014": "-", "\u2012": "-", "\u2015": "-", "\u2212": "-", "\u2010": "-", "\u2011": "-",
    "\u2026": "...", "\u2022": "-", "\u2023": "-", "\u25cf": "-", "\u25e6": "-", "\u2043": "-",
    "\u00a0": " ", "\u2009": " ", "\u200a": " ", "\u2002": " ", "\u2003": " ", "\u202f": " ",
    "\u200b": "", "\ufeff": "", "\u200c": "", "\u200d": "",
    "\u2192": "->", "\u2190": "<-", "\u2194": "<->", "\u21d2": "=>", "\u21d0": "<=",
    "\u2264": "<=", "\u2265": ">=", "\u2260": "!=", "\u2248": "~", "\u2261": "==",
    "\u221a": "sqrt", "\u221e": "infinity", "\u2211": "sum", "\u220f": "product", "\u2206": "delta",
    "\u03c0": "pi", "\u03b8": "theta", "\u03b1": "alpha", "\u03b2": "beta", "\u03bb": "lambda",
    "\u03bc": "mu", "\u03c3": "sigma", "\u0394": "Delta", "\u03a3": "Sigma", "\u2713": "v", "\u2714": "v",
    "\u2717": "x", "\u2718": "x", "\u20ac": "EUR", "\u2122": "(TM)", "\t": "    ",
})


def _latin(text):
    return str(text).translate(_PDF_REPLACEMENTS).encode("latin-1", "replace").decode("latin-1")


def unsupported_pdf_chars(text):
    """How many characters of this text a PDF made here would show as "?"."""
    translated = str(text).translate(_PDF_REPLACEMENTS)
    return sum(1 for char in translated if ord(char) > 0xFF)


class _PDF(FPDF):
    def footer(self):
        self.set_y(-12)
        self.set_font("helvetica", "", 8)
        self.set_text_color(130, 130, 130)
        self.cell(0, 6, f"Page {self.page_no()} of {{nb}}", align="C")


def _style(bold, italic):
    return ("B" if bold else "") + ("I" if italic else "")


def _pdf_write_runs(pdf, text, size, height, bold=False, italic=False):
    for chunk, run_bold, run_italic, code in inline_runs(text, bold, italic):
        if code:
            pdf.set_font("courier", "", size - 1)
        else:
            pdf.set_font("helvetica", _style(run_bold, run_italic), size)
        pdf.write(height, _latin(chunk))
    pdf.ln(height)


def _pdf_list(pdf, items, start=None):
    left = pdf.l_margin
    indent = 7
    for offset, item in enumerate(items):
        if pdf.will_page_break(6):
            pdf.add_page()
        y = pdf.get_y()
        pdf.set_x(left)
        if start is None:
            pdf.set_fill_color(60, 60, 60)
            pdf.rect(left + 2, y + 2.3, 1.3, 1.3, style="F")
        else:
            pdf.set_font("helvetica", "", 11)
            pdf.cell(indent, 6, f"{start + offset}.")
        pdf.set_left_margin(left + indent)
        pdf.set_x(left + indent)
        _pdf_write_runs(pdf, item, 11, 6)
        pdf.set_left_margin(left)
    pdf.ln(1.5)


def pdf_bytes(title, markdown):
    blocks = markdown_blocks(markdown)
    pdf = _PDF(format="A4")
    pdf.set_margins(18, 18, 18)
    pdf.set_auto_page_break(True, margin=18)
    pdf.set_title(_latin(title))
    pdf.set_creator("EduPulse")
    pdf.add_page()
    if not _same_title(blocks, title):
        pdf.set_font("helvetica", "B", 18)
        pdf.multi_cell(0, 9, _latin(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.ln(3)
    sizes = {1: 17, 2: 14.5, 3: 12.5, 4: 11.5, 5: 11, 6: 11}
    for block in blocks:
        kind = block["kind"]
        pdf.set_text_color(20, 20, 20)
        if kind == "heading":
            size = sizes[block["level"]]
            pdf.ln(2)
            pdf.set_font("helvetica", "B", size)
            pdf.multi_cell(0, size * 0.5, _latin(plain_text(block["text"])), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            pdf.ln(1.5)
        elif kind == "paragraph":
            _pdf_write_runs(pdf, block["text"], 11, 6)
            pdf.ln(2)
        elif kind == "bullets":
            _pdf_list(pdf, block["items"])
        elif kind == "numbered":
            _pdf_list(pdf, block["items"], start=block["start"])
        elif kind == "code":
            pdf.set_font("courier", "", 9)
            pdf.set_fill_color(243, 244, 246)
            pdf.multi_cell(0, 4.6, _latin(block["text"]) or " ", fill=True, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            pdf.ln(2.5)
        elif kind == "quote":
            left = pdf.l_margin
            pdf.set_left_margin(left + 5)
            pdf.set_x(left + 5)
            pdf.set_text_color(90, 90, 90)
            _pdf_write_runs(pdf, block["text"], 11, 6, italic=True)
            pdf.set_left_margin(left)
            pdf.ln(2)
        elif kind == "rule":
            y = pdf.get_y() + 1
            pdf.set_draw_color(190, 190, 190)
            pdf.line(pdf.l_margin, y, pdf.w - pdf.r_margin, y)
            pdf.ln(5)
        elif kind == "table":
            rows = [[_latin(plain_text(cell)) for cell in row] for row in block["rows"]]
            pdf.set_font("helvetica", "", 9.5)
            try:
                with pdf.table(text_align="LEFT", line_height=5) as table:
                    for row in rows:
                        cells = table.row()
                        for cell in row:
                            cells.cell(cell)
            except Exception:  # an unusual table still appears, as aligned text
                pdf.set_font("courier", "", 9)
                pdf.multi_cell(0, 4.6, "\n".join(" | ".join(row) for row in rows), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            pdf.ln(3)
    return bytes(pdf.output())


# --- DOCX -----------------------------------------------------------------------------------------

_XML_INVALID = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _xml(text):
    return escape(_XML_INVALID.sub("", str(text)))


def _run(text, bold=False, italic=False, code=False, size=None, color=None):
    props = []
    if code:
        props.append('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>')
    if bold:
        props.append("<w:b/>")
    if italic:
        props.append("<w:i/>")
    if color:
        props.append(f'<w:color w:val="{color}"/>')
    if size:
        props.append(f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>')
    run_props = f"<w:rPr>{''.join(props)}</w:rPr>" if props else ""
    pieces = "<w:br/>".join(f'<w:t xml:space="preserve">{_xml(part)}</w:t>' for part in text.split("\n"))
    return f"<w:r>{run_props}{pieces}</w:r>"


def _runs(text, size=None, color=None, bold=False, italic=False):
    return "".join(
        _run(chunk, run_bold, run_italic, code, size, color)
        for chunk, run_bold, run_italic, code in inline_runs(text, bold, italic)
    )


def _paragraph(content, *, before=0, after=120, left=None, hanging=None, shading=None, rule=False, keep_next=False):
    props = []
    if keep_next:
        props.append("<w:keepNext/>")
    if rule:
        props.append('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr>')
    if shading:
        props.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{shading}"/>')
    props.append(f'<w:spacing w:before="{before}" w:after="{after}"/>')
    if left is not None:
        props.append(f'<w:ind w:left="{left}"' + (f' w:hanging="{hanging}"' if hanging else "") + "/>")
    return f"<w:p><w:pPr>{''.join(props)}</w:pPr>{content}</w:p>"


def _table(rows):
    width = len(rows[0])
    column = 9638 // width
    borders = "".join(
        f'<w:{side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>'
        for side in ("top", "left", "bottom", "right", "insideH", "insideV")
    )
    grid = "".join(f'<w:gridCol w:w="{column}"/>' for _ in range(width))
    body = []
    for index, row in enumerate(rows):
        cells = "".join(
            f'<w:tc><w:tcPr><w:tcW w:w="{column}" w:type="dxa"/></w:tcPr>'
            f"{_paragraph(_runs(cell, size=20, bold=index == 0), after=0)}</w:tc>"
            for cell in row
        )
        body.append(f"<w:tr>{cells}</w:tr>")
    return (
        f'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr>'
        f"<w:tblGrid>{grid}</w:tblGrid>{''.join(body)}</w:tbl>{_paragraph('', after=0)}"
    )


def docx_bytes(title, markdown):
    blocks = markdown_blocks(markdown)
    body = []
    if not _same_title(blocks, title):
        body.append(_paragraph(_run(title, bold=True, size=36), after=240, keep_next=True))
    sizes = {1: 32, 2: 28, 3: 25, 4: 23, 5: 22, 6: 22}
    for block in blocks:
        kind = block["kind"]
        if kind == "heading":
            body.append(_paragraph(
                _runs(block["text"], size=sizes[block["level"]], color="1F3864", bold=True),
                before=240, after=120, keep_next=True,
            ))
        elif kind == "paragraph":
            body.append(_paragraph(_runs(block["text"])))
        elif kind in ("bullets", "numbered"):
            for offset, item in enumerate(block["items"]):
                marker = "\u2022" if kind == "bullets" else f"{block['start'] + offset}."
                body.append(_paragraph(_run(f"{marker}\t") + _runs(item), after=60, left=720, hanging=360))
        elif kind == "code":
            for line in block["text"].split("\n") or [""]:
                body.append(_paragraph(_run(line, code=True, size=19), after=0, shading="F3F4F6"))
            body.append(_paragraph("", after=60))
        elif kind == "quote":
            body.append(_paragraph(_runs(block["text"], color="595959", italic=True), left=567))
        elif kind == "rule":
            body.append(_paragraph("", rule=True))
        elif kind == "table":
            body.append(_table(block["rows"]))
    created = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{_W}"><w:body>{"".join(body)}'
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>'
        "</w:sectPr></w:body></w:document>"
    )
    parts = {
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '<Override PartName="/word/styles.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            "</Types>"
        ),
        "_rels/.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" '
            'Target="docProps/core.xml"/>'
            "</Relationships>"
        ),
        "word/_rels/document.xml.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
            'Target="styles.xml"/>'
            "</Relationships>"
        ),
        "word/styles.xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<w:styles xmlns:w="{_W}"><w:docDefaults><w:rPrDefault><w:rPr>'
            '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>'
            '<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>'
            '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>'
            "</w:docDefaults></w:styles>"
        ),
        "word/document.xml": document,
        "docProps/core.xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
            'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            f"<dc:title>{_xml(title)}</dc:title><dc:creator>EduPulse</dc:creator>"
            f'<dcterms:created xsi:type="dcterms:W3CDTF">{created}</dcterms:created>'
            "</cp:coreProperties>"
        ),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, xml in parts.items():
            archive.writestr(name, xml.encode("utf-8"))
    return buffer.getvalue()
