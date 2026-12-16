/** A simple tabular report as a landscape A4 PDF in Feham colours (pdfkit). Text is kept to WinAnsi characters. */
const PDFDocument = require('pdfkit');

const NAVY = '#1e2f4d';
const TEAL = '#2ebfb0';
const GREY = '#6b7280';
const clean = (v) => (v == null ? '' : String(v).replace(/[^\x20-\x7E\xA0-\xFF]/g, '-'));

/** columns: [{ label, width (relative), align }]; rows: arrays of cell values. */
function sendTablePdf(res, { filename, university, title, subtitle, columns, rows, summary = [] }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, info: { Title: title, Author: university } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const total = columns.reduce((n, c) => n + (c.width || 1), 0);
  const widths = columns.map((c) => ((c.width || 1) / total) * width);

  function header() {
    doc.rect(0, 0, doc.page.width, 64).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16).text(clean(university), left, 16, { width });
    doc.font('Helvetica').fontSize(10).fillColor(TEAL).text(clean(title), left, 38, { width });
    doc.y = 76;
  }
  function tableHead() {
    let x = left;
    const y = doc.y;
    doc.rect(left, y - 2, width, 16).fill('#e6f7f5');
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8);
    columns.forEach((c, i) => { doc.text(clean(c.label), x + 2, y + 2, { width: widths[i] - 4, align: c.align || 'left' }); x += widths[i]; });
    doc.y = y + 18;
  }

  header();
  if (subtitle) doc.fillColor(GREY).font('Helvetica').fontSize(9).text(clean(subtitle), left, doc.y, { width });
  doc.fillColor(GREY).fontSize(8).text(`Generated ${new Date().toLocaleString('en-GB')}`, left, doc.y + 2, { width });
  if (summary.length) {
    doc.moveDown(0.4);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text(summary.map(([k, v]) => `${clean(k)}: ${clean(v)}`).join('    '), left, doc.y, { width });
  }
  doc.moveDown(0.8);
  tableHead();

  doc.font('Helvetica').fontSize(8);
  rows.forEach((r, idx) => {
    const heights = r.map((v, i) => doc.heightOfString(clean(v), { width: widths[i] - 4 }));
    const h = Math.max(12, ...heights) + 4;
    if (doc.y + h > doc.page.height - doc.page.margins.bottom - 14) {
      doc.addPage();
      header();
      tableHead();
      doc.font('Helvetica').fontSize(8);
    }
    const y = doc.y;
    if (idx % 2) doc.rect(left, y - 1, width, h).fill('#f9fafb');
    let x = left;
    doc.fillColor('#111827');
    r.forEach((v, i) => { doc.text(clean(v), x + 2, y + 1, { width: widths[i] - 4, align: columns[i].align || 'left' }); x += widths[i]; });
    doc.y = y + h;
  });
  if (!rows.length) doc.fillColor(GREY).text('No data.', left, doc.y + 4);
  doc.end();
}

module.exports = { sendTablePdf };
