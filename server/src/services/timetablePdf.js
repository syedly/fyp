/**
 * Program timetable as an A4 landscape PDF, laid out like the printed university timetable: a header band with the
 * logo, the degree and term, then one block per chosen semester (Sr#, class, course, merger, instructor, room,
 * strength, then one column per teaching day with the class time). A block is kept on one page when it fits; a long
 * one continues on the next page with its column header repeated. Draft slots are shaded amber, published ones green.
 * student: the block is one student's own classes: their name and roll number are printed, and the legend has no drafts.
 * onePage: everything is scaled to fit a single A4 page (portrait or landscape, whichever prints larger).
 */
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');

const NAVY = '#1e3150';
const TEAL = '#14b8a6';
const TEAL_D = '#0f766e';
const INK = '#1e293b';
const GREY = '#64748b';
const LINE = '#cbd5e1';
const LOGO = path.join(__dirname, '..', '..', 'assets', 'feham-logo.png');
const MARGIN = 24;
const A4 = [595.28, 841.89];
const HEAD_H = 63; // header band, degree band and the gap under them
const GAP = 9; // between two semesters
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Fixed columns (points); the day columns share the rest of the width. */
const COLS = [
  { key: 'sr', label: 'Sr#', w: 22, align: 'center' },
  { key: 'cls', label: 'Class', w: 70 },
  { key: 'course', label: 'Course Title', w: 168 },
  { key: 'merger', label: 'Merger', w: 62 },
  { key: 'teacher', label: 'Instructor', w: 100 },
  { key: 'room', label: 'Room', w: 44, align: 'center' },
  { key: 'str', label: 'Str.', w: 28, align: 'center' },
];

const safeName = (s) => String(s || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * sheet: services/timetableSheet.programSheet result; term: { name }; numbers: semester numbers to print (empty = all
 * opened ones); university: name shown in the header.
 */
function sendTimetablePdf(res, { sheet, term, numbers = [], onePage = false, university = 'FEHAM UNIVERSITY', student = null }) {
  const all = !numbers.length;
  const chosen = sheet.semesters.filter((s) => (all ? s.sections.length > 0 : numbers.includes(s.number)));
  const label = all ? 'all-semesters' : `sem-${chosen.map((s) => s.number).join('-')}`;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true, autoFirstPage: false, info: { Title: `${sheet.program.code} timetable ${term.name}`, Author: university } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', student ? `attachment; filename="my-timetable-${safeName(student.rollNumber || student.name)}-${safeName(term.name)}.pdf"` : `attachment; filename="timetable-${safeName(sheet.program.code)}-${safeName(term.name)}-${label}${onePage ? '-one-page' : ''}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);

  const L = MARGIN;
  const W = A4[1] - MARGIN * 2; // the sheet is always laid out at landscape width; one-page mode scales it
  let BOTTOM = A4[0] - MARGIN - 14; // room for the footer
  /** pdfkit opens a page by itself when text passes the bottom margin; the breaks here are all explicit. */
  const newPage = (opts = {}) => { doc.addPage({ size: 'A4', layout: 'landscape', margin: MARGIN, ...opts }); doc.page.margins.bottom = -10000; };
  const shiftName = chosen.flatMap((s) => s.sections).some((s) => s.shift === 'Weekend') ? 'Regular & Weekend' : 'Regular';

  const PAD = 2.2;
  const FS = 7.2;
  const ruler = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 }); // only measures text, never written

  function header() {
    const top = MARGIN;
    doc.save().rect(L, top, W, 40).fill(doc.linearGradient(L, top, L + W, top).stop(0, TEAL_D).stop(1, TEAL)).restore();
    if (fs.existsSync(LOGO)) {
      doc.save().roundedRect(L + 10, top + 4, 32, 32, 5).fill('#ffffff').restore();
      doc.image(LOGO, L + 12, top + 6, { fit: [28, 28], align: 'center', valign: 'center' });
    }
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(15).text(university, L, top + 7, { width: W, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(9.5).text(`TIME TABLE — ${shiftName.toUpperCase()}`, L, top + 25, { width: W, align: 'center', characterSpacing: 0.6 });
    doc.save().rect(L, top + 40, W, 17).fill(NAVY).restore();
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10.5).text(`${[sheet.program.code, sheet.program.name].filter(Boolean).join(' · ')} — ${term.name}`, L, top + 44, { width: W, align: 'center' });
    doc.y = top + HEAD_H;
  }

  function columnsFor(sem) {
    const days = sem.days.length ? sem.days : [1, 2, 3, 4, 5, 6].map((d) => ({ day: d, name: DAYS_SHORT[d] }));
    const fixed = COLS.reduce((n, c) => n + c.w, 0);
    const dw = (W - fixed) / days.length;
    return [...COLS, ...days.map((d) => ({ key: `d${d.day}`, day: d.day, label: d.name, w: dw, align: 'center' }))];
  }

  function cellsOf(row, sem) {
    const s = row.schedule;
    const out = {
      sr: String(row.sr),
      cls: `${row.classTitle}\n${row.section}`,
      course: `${row.course.title}\n${row.course.code}${row.course.creditHours != null ? ` · ${row.course.creditHours} cr` : ''}${row.status === 'unscheduled' ? `${student ? ' · class time not published yet' : ' · not scheduled'}` : row.status === 'draft' ? ' · draft' : ''}`,
      merger: row.merged ? `${row.merged.partners.join(', ') || '—'}\n${row.merged.code}` : '',
      teacher: row.teacher ? row.teacher.name : 'Not allocated',
      room: s?.room?.roomNumber || '',
      str: String(row.strength ?? ''),
    };
    // A time wider than its column breaks after the dash ("12:30pm-" / "3:30pm"), never inside a time.
    const dayW = columnsFor(sem).at(-1).w - PAD * 2;
    ruler.font('Helvetica-Bold').fontSize(FS);
    const time = s ? (ruler.widthOfString(s.time) > dayW ? s.time.replace('-', '-\n') : s.time) : '';
    for (const d of sem.days) out[`d${d.day}`] = s && s.day === d.day ? time : '';
    return out;
  }
  const rowHeight = (cols, cells) => Math.max(16, ...cols.map((c) => {
    ruler.font(c.key === 'course' ? 'Helvetica-Bold' : 'Helvetica').fontSize(FS);
    return ruler.heightOfString(cells[c.key] || ' ', { width: c.w - PAD * 2 }) + PAD * 2;
  }));

  function drawColHead(cols, y) {
    let x = L;
    doc.save().rect(L, y, W, 15).fill(TEAL).restore();
    for (const c of cols) {
      doc.fillColor('#06302c').font('Helvetica-Bold').fontSize(7.2).text(c.label, x + PAD, y + 4, { width: c.w - PAD * 2, align: 'center', lineBreak: false });
      doc.save().moveTo(x, y).lineTo(x, y + 15).lineWidth(0.4).strokeColor('#0d9488').stroke().restore();
      x += c.w;
    }
    return y + 15;
  }

  function drawRow(cols, row, cells, y, h, zebra) {
    let x = L;
    if (zebra) doc.save().rect(L, y, W, h).fill('#f8fbfc').restore();
    for (const c of cols) {
      const slot = c.day != null && row.schedule && row.schedule.day === c.day;
      if (slot) doc.save().rect(x + 0.5, y + 0.5, c.w - 1, h - 1).fill(row.schedule.published ? '#dcfce7' : '#fef3c7').restore();
      const text = cells[c.key] || '';
      if (c.key === 'course' || c.key === 'cls' || c.key === 'merger') {
        const [first, ...rest] = text.split('\n');
        doc.fillColor(INK).font(c.key === 'course' ? 'Helvetica-Bold' : 'Helvetica').fontSize(FS).text(first, x + PAD, y + PAD, { width: c.w - PAD * 2 });
        if (rest.length) doc.fillColor(GREY).font('Helvetica').fontSize(6.3).text(rest.join(' '), x + PAD, doc.y, { width: c.w - PAD * 2 });
      } else {
        const color = c.key === 'teacher' && !row.teacher ? '#b45309' : slot ? (row.schedule.published ? '#166534' : '#92400e') : INK;
        doc.fillColor(color).font(slot ? 'Helvetica-Bold' : 'Helvetica').fontSize(FS).text(text, x + PAD, y + Math.max(PAD, (h - doc.heightOfString(text || ' ', { width: c.w - PAD * 2 })) / 2), { width: c.w - PAD * 2, align: c.align || 'left' });
      }
      x += c.w;
    }
    // grid
    doc.save().lineWidth(0.4).strokeColor(LINE);
    doc.rect(L, y, W, h).stroke();
    let gx = L;
    for (const c of cols.slice(0, -1)) { gx += c.w; doc.moveTo(gx, y).lineTo(gx, y + h).stroke(); }
    doc.restore();
  }

  function semTitle(sem, y) {
    const students = sem.sections.reduce((n, x) => n + x.students, 0);
    doc.save().roundedRect(L, y, 24, 18, 3).fill(NAVY).restore();
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5).text(sem.roman, L, y + 5, { width: 24, align: 'center' });
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(`Semester ${sem.roman}`, L + 30, y + 1.5, { continued: true })
      .fillColor(GREY).font('Helvetica').fontSize(7.5)
      .text(sem.sections.length ? `   ${sem.sections.map((s) => `${s.name} (${s.students})`).join(' · ')} · ${sem.rows.length} class${sem.rows.length === 1 ? '' : 'es'} · ${students} student${students === 1 ? '' : 's'}` : '   Not opened this term');
    if (student) doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text([student.name, student.rollNumber].filter(Boolean).join(' · '), L, y + 2.5, { width: W, align: 'right', lineBreak: false });
    return y + 22;
  }

  // Measure every semester first: page breaks (and the one-page scale) depend on the heights.
  const blocks = chosen.map((sem) => {
    const cols = columnsFor(sem);
    const rows = sem.rows.map((r) => { const cells = cellsOf(r, sem); return { r, cells, h: rowHeight(cols, cells) }; });
    return { sem, cols, rows, h: 22 + 15 + (rows.length ? rows.reduce((n, x) => n + x.h, 0) : 20) };
  });
  if (onePage && blocks.length) {
    const H = HEAD_H + blocks.reduce((n, b) => n + b.h, 0) + GAP * (blocks.length - 1);
    const m = 18;
    const fit = ([w, h]) => Math.min((w - m * 2) / W, (h - m * 2 - 12) / H);
    const flat = [A4[1], A4[0]];
    const portrait = fit(A4) > fit(flat);
    const k = Math.min(1, fit(portrait ? A4 : flat));
    newPage({ layout: portrait ? 'portrait' : 'landscape' });
    BOTTOM = Infinity;
    doc.save();
    doc.translate((doc.page.width - W * k) / 2, m).scale(k).translate(-L, -MARGIN);
  } else newPage();
  header();
  if (!chosen.length) {
    doc.fillColor(GREY).font('Helvetica').fontSize(11).text('No semester of this degree has a section this term, so there is no class to print yet.', L, doc.y + 30, { width: W, align: 'center' });
  }
  let first = true;
  for (const { sem, cols, rows, h: blockH } of blocks) {
    let y = first ? doc.y : doc.y + GAP;
    const fresh = MARGIN + HEAD_H;
    // Keep the semester on one page when it fits on a page at all.
    if (y + blockH > BOTTOM && blockH <= BOTTOM - fresh) { newPage(); header(); y = doc.y; }
    else if (y + 22 + 15 + (rows[0]?.h || 20) > BOTTOM) { newPage(); header(); y = doc.y; }
    first = false;
    y = semTitle(sem, y);
    y = drawColHead(cols, y);
    if (!rows.length) {
      doc.save().lineWidth(0.4).strokeColor(LINE).rect(L, y, W, 20).stroke().restore();
      doc.fillColor(GREY).font('Helvetica-Oblique').fontSize(7.5).text(sem.sections.length ? 'No course is offered to this semester yet.' : 'This semester is not opened this term.', L, y + 6, { width: W, align: 'center' });
      y += 20;
    }
    rows.forEach((x, i) => {
      if (y + x.h > BOTTOM) {
        newPage(); header(); y = doc.y;
        doc.fillColor(GREY).font('Helvetica-Oblique').fontSize(7.5).text(`Semester ${sem.roman} (continued)`, L, y);
        y = drawColHead(cols, y + 12);
      }
      drawRow(cols, x.r, x.cells, y, x.h, i % 2 === 1);
      y += x.h;
    });
    doc.y = y;
  }
  if (onePage && blocks.length) doc.restore();

  // Footer on every page: legend, generated date, page n of m.
  const range = doc.bufferedPageRange();
  const stamp = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const x = onePage ? 18 : L;
    const w = doc.page.width - x * 2;
    const fy = doc.page.height - (onePage ? 18 : MARGIN) - 6;
    doc.save().rect(x, fy - 1, 7, 7).fill('#dcfce7').restore();
    doc.fillColor(GREY).font('Helvetica').fontSize(6.5).text(student ? 'Your class' : 'Published', x + 10, fy, { lineBreak: false });
    if (!student) {
      doc.save().rect(x + 50, fy - 1, 7, 7).fill('#fef3c7').restore();
      doc.text('Draft (not yet published)', x + 60, fy, { lineBreak: false });
    }
    doc.text(`Generated ${stamp} · Feham`, x, fy, { width: w, align: 'center', lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, x, fy, { width: w, align: 'right', lineBreak: false });
  }
  doc.end();
}

module.exports = { sendTimetablePdf };
