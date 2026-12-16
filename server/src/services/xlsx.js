/**
 * Real Excel (.xlsx) downloads (spec v2 Phase 14, exceljs). One sheet: university name and report title on top,
 * a styled header row that stays in view, filters, sensible column widths, and numbers kept as numbers so they
 * can be summed in Excel. Text is written as text (never as a formula), so a cell such as "=HYPERLINK(...)"
 * stays harmless.
 */
const ExcelJS = require('exceljs');

const NAVY = 'FF1E2F4D';
const TEAL_LIGHT = 'FFE6F7F5';

const cellValue = (v) => {
  if (v == null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return Number.isFinite(v) || typeof v === 'boolean' ? v : '';
  if (v instanceof Date) return Number.isNaN(+v) ? '' : v;
  // Plain numbers written as text ("12", "75.5") become numbers; anything else stays text.
  const s = String(v);
  return /^-?\d+(\.\d+)?$/.test(s) && s.length < 16 ? Number(s) : s;
};

/**
 * columns: labels or { label, width (relative, as for the PDF), align }; rows: arrays of cell values;
 * summary: [[label, value], ...] printed above the table.
 */
async function buildWorkbook({ title, university, subtitle, columns, rows, summary = [], sheet = 'Report' }) {
  const cols = columns.map((c) => (typeof c === 'string' ? { label: c } : c));
  const wb = new ExcelJS.Workbook();
  wb.creator = university || 'Feham';
  wb.created = new Date();
  const ws = wb.addWorksheet(String(sheet).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Report');

  const width = Math.max(cols.length, 1);
  const top = [university || 'Feham', title, subtitle, `Generated ${new Date().toLocaleString('en-GB')}`].filter(Boolean);
  top.forEach((text, i) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, width);
    row.font = i === 0 ? { bold: true, size: 14, color: { argb: NAVY } } : i === 1 ? { bold: true, size: 12 } : { italic: true, color: { argb: 'FF6B7280' } };
  });
  for (const [label, value] of summary) {
    const row = ws.addRow([label, cellValue(value)]);
    row.getCell(1).font = { bold: true };
  }
  ws.addRow([]);

  const head = ws.addRow(cols.map((c) => c.label));
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  head.height = 20;
  for (const r of rows) {
    const row = ws.addRow(r.map(cellValue));
    if (row.number % 2 === 0) row.eachCell({ includeEmpty: false }, (cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL_LIGHT } }; });
  }
  ws.views = [{ state: 'frozen', ySplit: head.number }];
  if (cols.length && rows.length) ws.autoFilter = { from: { row: head.number, column: 1 }, to: { row: head.number + rows.length, column: cols.length } };

  cols.forEach((c, i) => {
    const longest = Math.max(String(c.label).length, ...rows.slice(0, 500).map((r) => String(r[i] ?? '').length));
    const col = ws.getColumn(i + 1);
    col.width = Math.min(60, Math.max(10, longest + 2));
    if (c.align === 'right') col.alignment = { horizontal: 'right' };
  });
  return wb;
}

async function sendXlsx(res, { filename, ...opts }) {
  try {
    const wb = await buildWorkbook(opts);
    const name = String(filename || 'report.xlsx').replace(/\.(csv|xlsx)$/i, '') + '.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    const buf = await wb.xlsx.writeBuffer();
    res.end(Buffer.from(buf));
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: 'Could not build the Excel file' });
    console.error('xlsx export failed:', err.message);
  }
}

module.exports = { buildWorkbook, sendXlsx };
