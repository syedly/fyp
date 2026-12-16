/** Streams a transcript (from services/results.transcriptFor) as an A4 PDF, in Feham colours. */
const PDFDocument = require('pdfkit');

const NAVY = '#1e2f4d';
const TEAL = '#2ebfb0';
const GREY = '#6b7280';

const fmt = (n, d = 2) => (n == null ? '—' : Number(n).toFixed(d));
const dateText = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

function sendTranscriptPdf(res, t) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Transcript — ${t.student.name}`, Author: t.university.name } });
  const safeName = t.student.name.replace(/[^\w ]/g, '').trim().replace(/\s+/g, '-') || 'student';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="transcript-${safeName}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  // Header band
  doc.rect(0, 0, doc.page.width, 92).fill(NAVY);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(t.university.name, left, 26, { width });
  doc.font('Helvetica').fontSize(11).fillColor(TEAL).text('Academic Transcript', left, 54, { width });
  if (t.university.address) doc.fontSize(8).fillColor('#d1d5db').text(t.university.address, left, 70, { width });
  doc.moveDown(0);
  doc.y = 110;

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text('Student', left, doc.y);
  doc.font('Helvetica').fontSize(10).fillColor('#111827')
    .text(`Name: ${t.student.name}`)
    .text(`Email: ${t.student.email}`)
    .text(`Issued: ${dateText(t.generatedAt)}`);
  doc.moveDown(0.8);

  const cols = [
    { key: 'code', label: 'Code', w: 0.13 },
    { key: 'title', label: 'Course', w: 0.43 },
    { key: 'creditHours', label: 'Cr', w: 0.08, align: 'right' },
    { key: 'percentage', label: '%', w: 0.12, align: 'right' },
    { key: 'grade', label: 'Grade', w: 0.11, align: 'center' },
    { key: 'gradePoints', label: 'GP', w: 0.13, align: 'right' },
  ];
  const row = (values, { bold = false, color = '#111827', fill } = {}) => {
    if (doc.y > doc.page.height - 110) doc.addPage();
    const y = doc.y;
    if (fill) doc.rect(left, y - 2, width, 16).fill(fill);
    let x = left;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(color);
    cols.forEach((c) => {
      doc.text(String(values[c.key] ?? ''), x + 3, y, { width: c.w * width - 6, align: c.align || 'left', lineBreak: false, ellipsis: true });
      x += c.w * width;
    });
    doc.y = y + 16;
  };

  if (!t.semesters.length) {
    doc.font('Helvetica-Oblique').fontSize(10).fillColor(GREY).text('No published results yet.');
  }
  for (const s of t.semesters) {
    if (doc.y > doc.page.height - 160) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(11).fillColor(NAVY).text(s.name, left, doc.y);
    doc.moveDown(0.3);
    row(Object.fromEntries(cols.map((c) => [c.key, c.label])), { bold: true, color: '#ffffff', fill: NAVY });
    s.courses.forEach((c, i) => row({ ...c, percentage: fmt(c.percentage, 1), gradePoints: fmt(c.gradePoints) }, { fill: i % 2 ? '#f3f4f6' : undefined }));
    doc.font('Helvetica').fontSize(9).fillColor('#111827')
      .text(`Credits attempted ${s.creditsAttempted} · earned ${s.creditsEarned}    Semester GPA ${fmt(s.gpa)}    CGPA to date ${fmt(s.cgpaToDate)}`, left, doc.y + 2, { width, align: 'right' });
    doc.moveDown(1);
  }

  if (doc.y > doc.page.height - 120) doc.addPage();
  doc.rect(left, doc.y, width, 34).fill('#ecfdf9');
  const boxY = doc.y;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(12)
    .text(`CGPA: ${fmt(t.cgpa)}`, left + 10, boxY + 11)
    .text(`Credits earned: ${t.creditsEarned}`, left, boxY + 11, { width: width - 10, align: 'right' });
  doc.y = boxY + 46;

  doc.font('Helvetica').fontSize(8).fillColor(GREY)
    .text(`Grading scale: ${t.gradingScale.map((g) => `${g.grade} >= ${g.minPercent}% (${fmt(g.gradePoints)})`).join(', ')}.`, left, doc.y, { width })
    .moveDown(0.4)
    .text('Computer-generated transcript from published results. A repeated course counts once in the CGPA (latest attempt).', { width });

  doc.end();
}

module.exports = { sendTranscriptPdf };
