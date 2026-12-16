/** Streams a fee voucher (challan) as an A4 PDF with the student and bank copies. */
const PDFDocument = require('pdfkit');

const NAVY = '#1e2f4d';
const TEAL = '#2ebfb0';

const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
const dateText = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

function sendVoucherPdf(res, { voucher: v, student, university, program, semester }) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Fee voucher ${v.voucherNo}` } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="voucher-${v.voucherNo}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);
  const left = doc.page.margins.left;
  const width = doc.page.width - left * 2;
  const copyHeight = (doc.page.height - 80) / 2;

  ['Student copy', 'Bank / Accounts copy'].forEach((label, i) => {
    const top = 40 + i * copyHeight;
    doc.rect(left, top, width, 40).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text(university.name, left + 10, top + 8, { width: width - 20 });
    doc.font('Helvetica').fontSize(9).fillColor(TEAL).text(`Fee voucher · ${label}`, left + 10, top + 26, { width: width - 20 });
    let y = top + 50;
    doc.fillColor('#111827').font('Helvetica').fontSize(9);
    const line = (a, b, c, d) => {
      doc.font('Helvetica-Bold').text(a, left, y, { width: 90 }).font('Helvetica').text(b, left + 90, y, { width: width / 2 - 100 });
      if (c) doc.font('Helvetica-Bold').text(c, left + width / 2, y, { width: 90 }).font('Helvetica').text(d, left + width / 2 + 90, y, { width: width / 2 - 90 });
      y += 14;
    };
    line('Voucher no.', v.voucherNo, 'Status', v.displayStatus);
    line('Student', student.name, 'Email', student.email);
    line('Program', program || '—', 'Semester', semester || '—');
    line('Issued', dateText(v.issueDate), 'Due date', dateText(v.dueDate));
    y += 6;
    doc.rect(left, y, width, 16).fill('#f3f4f6');
    doc.fillColor(NAVY).font('Helvetica-Bold').text('Fee head', left + 6, y + 4).text('Amount', left, y + 4, { width: width - 6, align: 'right' });
    y += 20;
    doc.fillColor('#111827').font('Helvetica');
    for (const it of v.items) {
      doc.text(it.head, left + 6, y).text(money(it.amount), left, y, { width: width - 6, align: 'right' });
      y += 13;
    }
    const totals = [['Total', v.amount], ...(v.discount ? [['Discount / scholarship', -v.discount]] : []), ...(v.fine ? [['Late fine', v.fine]] : []), ['Payable', v.payable], ...(v.paidAmount ? [['Paid', -v.paidAmount]] : []), ['Outstanding', v.outstanding]];
    y += 4;
    for (const [k, val] of totals) {
      doc.font(['Payable', 'Outstanding'].includes(k) ? 'Helvetica-Bold' : 'Helvetica').text(k, left + width / 2, y).text(money(val), left, y, { width: width - 6, align: 'right' });
      y += 13;
    }
    if (v.installments?.length) {
      // Installment plan (spec v2 Phase 12): the schedule with what is paid of each.
      y += 2;
      const parts = v.installments.map((it) => `${it.no}) ${money(it.amount)} due ${dateText(it.dueDate)}${it.status === 'Paid' ? ' — paid' : it.paid ? ` — ${money(it.paid)} paid` : ''}`);
      doc.font('Helvetica-Bold').fontSize(8).fillColor(NAVY).text(`Installments${v.plan?.name ? ` (${v.plan.name})` : ''}:`, left, y, { width })
        .font('Helvetica').fillColor('#111827').text(parts.join('   ·   '), left, doc.y + 1, { width });
    }
    doc.font('Helvetica').fontSize(7.5).fillColor('#6b7280')
      .text(`After the due date a fine of ${money(v.lateFinePerDay)} per day applies (up to ${money(v.maxFine)}). Pay at the Accounts office, by bank deposit quoting the voucher number, or online from the student portal.`, left, top + copyHeight - 34, { width });
    if (i === 0) doc.moveTo(left, top + copyHeight - 6).lineTo(left + width, top + copyHeight - 6).dash(4, { space: 3 }).strokeColor('#9ca3af').stroke().undash();
  });
  doc.end();
}

module.exports = { sendVoucherPdf };
