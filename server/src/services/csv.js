/** CSV download with spreadsheet-formula protection (cells starting with = + - @ are prefixed with '). */
const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Sends the table as CSV, or as a real Excel file when the request asks for ?format=xlsx (spec v2 Phase 14), so
 * every export in the app offers both. `title` is used as the sheet heading in Excel.
 */
function sendCsv(res, filename, header, rows, { title } = {}) {
  if (res.req?.query?.format === 'xlsx') {
    const { sendXlsx } = require('./xlsx');
    return sendXlsx(res, { filename, title: title || String(filename).replace(/\.csv$/i, '').replace(/[-_]+/g, ' '), columns: header, rows });
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(`﻿${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}`);
}

module.exports = { csvCell, sendCsv };
