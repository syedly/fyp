/**
 * A student's leave application as an A4 PDF letter (spec v2 Phase 11): university logo and name, date, the
 * letter, the student's details (as submitted), supporting documents and an "office use" box with the status.
 */
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');

const NAVY = '#1e2f4d';
const TEAL = '#0d8f84';
const GREY = '#6b7280';
const LOGO = path.join(__dirname, '..', '..', 'assets', 'feham-logo.png');
const STATUS = {
  Submitted: ['PENDING', '#b45309'], InReview: ['UNDER REVIEW', '#1d4ed8'], Approved: ['APPROVED', '#15803d'], Rejected: ['REJECTED', '#b91c1c'], Withdrawn: ['WITHDRAWN', GREY],
};

const longDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const leaveDays = (a, b) => Math.round((new Date(b).setUTCHours(0, 0, 0, 0) - new Date(a).setUTCHours(0, 0, 0, 0)) / 86400000) + 1;

/** app: lean Application (decidedBy populated with name); university: { name, address }. */
function sendLeavePdf(res, app, university) {
  const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Leave application ${app.applicationNo}`, Author: university.name } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="leave-${app.applicationNo}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);

  const L = doc.page.margins.left;
  const W = doc.page.width - L - doc.page.margins.right;
  const letter = app.letter || {};

  // Header: logo, university, office; application number and status on the right.
  if (fs.existsSync(LOGO)) doc.image(LOGO, L, 40, { fit: [64, 54] });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(17).text(university.name, L + 76, 44, { width: W - 230 });
  doc.fillColor(TEAL).font('Helvetica').fontSize(10).text('Office of Student Affairs', L + 76, doc.y + 2, { width: W - 230 });
  if (university.address) doc.fillColor(GREY).fontSize(8).text(university.address, L + 76, doc.y + 2, { width: W - 230 });
  const [label, color] = STATUS[app.status] || [app.status, GREY];
  doc.fillColor(GREY).fontSize(8).text('Application No.', L + W - 140, 46, { width: 140, align: 'right' });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(app.applicationNo, L + W - 140, 57, { width: 140, align: 'right' });
  doc.roundedRect(L + W - 96, 74, 96, 18, 9).fillAndStroke('#ffffff', color);
  doc.fillColor(color).font('Helvetica-Bold').fontSize(8).text(label, L + W - 96, 79, { width: 96, align: 'center' });
  doc.moveTo(L, 108).lineTo(L + W, 108).lineWidth(2).strokeColor(TEAL).stroke();

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text('LEAVE APPLICATION', L, 124, { width: W, align: 'center', characterSpacing: 1.5 });
  doc.moveDown(1.2);
  doc.fillColor('#111827').font('Helvetica').fontSize(10.5);
  doc.text(`Date: ${longDate(letter.date || app.createdAt)}`, L, doc.y, { width: W, align: 'right' });
  doc.moveDown(0.6);
  doc.text('To,', L).text('The Head,').text('Office of Student Affairs,').text(`${university.name}.`);
  doc.moveDown(0.8);
  doc.font('Helvetica-Bold').text(`Subject: ${app.subject}`, L, doc.y, { width: W });
  doc.moveDown(0.8);
  doc.font('Helvetica').text('Respected Sir / Madam,', L);
  doc.moveDown(0.5);
  for (const para of String(app.details || '').split(/\n\s*\n/)) {
    doc.text(para.trim(), L, doc.y, { width: W, align: 'justify', lineGap: 2 });
    doc.moveDown(0.6);
  }
  doc.moveDown(0.3);
  doc.text('Yours obediently,', L);
  doc.moveDown(1.6);
  doc.font('Helvetica-Bold').text(letter.name || '', L);
  doc.font('Helvetica').fillColor(GREY).fontSize(9.5).text(`${letter.registrationNo || ''}${letter.program ? ` · ${letter.program}` : ''}`, L);
  doc.moveDown(1);

  // Student and leave details.
  const rows = [
    ['Student name', letter.name], ['Registration No.', letter.registrationNo || '—'], ['Program', letter.program || '—'], ['Department', letter.department || '—'],
    ['Semester', letter.semester || '—'], ['Section', letter.section || '—'], ['Leave type', app.leaveType || '—'], ['Reason', app.leaveReason || '—'],
    ['From', shortDate(app.fromDate)], ['To', shortDate(app.toDate)], ['Total days', String(leaveDays(app.fromDate, app.toDate))],
  ];
  const half = Math.ceil(rows.length / 2);
  const colW = W / 2;
  const top = doc.y;
  const rowH = 17;
  doc.rect(L, top, W, half * rowH + 8).fillAndStroke('#f8fafc', '#e2e8f0');
  rows.forEach(([k, v], i) => {
    const x = L + 8 + (i >= half ? colW : 0);
    const y = top + 6 + (i % half) * rowH;
    doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(k, x, y, { width: 82 });
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9).text(String(v || '—'), x + 84, y, { width: colW - 100, ellipsis: true, height: rowH - 2 });
  });
  doc.y = top + half * rowH + 18;

  const files = app.attachments || [];
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9.5).text('Supporting documents', L, doc.y);
  doc.fillColor('#111827').font('Helvetica').fontSize(9).text(files.length ? files.map((f, i) => `${i + 1}. ${f.originalName}`).join('\n') : 'None attached.', L, doc.y + 2, { width: W });
  doc.moveDown(1);

  // Office use only.
  if (doc.y > doc.page.height - 170) doc.addPage();
  const boxTop = doc.y;
  doc.rect(L, boxTop, W, 74).lineWidth(1).strokeColor('#cbd5e1').stroke();
  doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text('FOR OFFICE USE ONLY', L + 8, boxTop + 7);
  doc.fillColor(color).font('Helvetica-Bold').fontSize(11).text(label, L + 8, boxTop + 21);
  const decided = app.decidedAt ? `${app.status === 'Approved' ? 'Approved' : 'Decided'} by ${app.decidedBy?.name || 'the office'} on ${shortDate(app.decidedAt)}` : 'Awaiting a decision from the Student Affairs office.';
  doc.fillColor('#111827').font('Helvetica').fontSize(9).text(decided, L + 8, boxTop + 37, { width: W - 16 });
  if (app.remarks) doc.text(`Remarks: ${app.remarks}`, L + 8, doc.y + 2, { width: W - 16, height: 22, ellipsis: true });
  if (app.status === 'Approved' && app.leaveImpact?.appliedAt) {
    doc.fillColor(GREY).fontSize(8).text(`Attendance: ${app.leaveImpact.classes} class(es) and ${app.leaveImpact.makeups} makeup class(es) marked Approved Leave.`, L + 8, boxTop + 62, { width: W - 16 });
  }

  doc.page.margins.bottom = 0; // the footer sits below the text area; without this pdfkit starts a new page
  doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(`Generated by Feham on ${shortDate(new Date())} · ${app.applicationNo}`, L, doc.page.height - 46, { width: W, align: 'center', lineBreak: false });
  doc.end();
}

module.exports = { sendLeavePdf, leaveDays };
