/**
 * The student progress report as an A4 PDF in Feham colours (pdfkit): a summary page with key numbers, strengths and
 * concerns, then quizzes (with a score chart), progress over time, courses and results, attendance, assignments and
 * exams, quizzes created, timetable, activity, record history, and how the numbers are worked out.
 * Built-in PDF fonts only cover Western characters: anything else is shown as "?".
 */
const PDFDocument = require('pdfkit');
const { PASS_MARK, ATTENDANCE_WARNING } = require('./studentReport');

const NAVY = '#1e2f4d';
const TEAL = '#0d8f84';
const TEAL_LIGHT = '#e6f6f4';
const AMBER = '#d97706';
const ROSE = '#be123c';
const GREY = '#6b7280';
const LINE = '#e5e7eb';
const MARGIN = 40;

function clean(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }) : '-');
const pct = (n) => (n === null || n === undefined ? '-' : `${n}%`);
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);

function renderStudentReportPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margin: MARGIN, bufferPages: true,
      info: { Title: clean(`Student progress report - ${report.profile.name}`), Author: 'Feham', Subject: 'Student progress report' },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width - MARGIN * 2;
    const bottom = () => doc.page.height - MARGIN - 24; // room for the footer
    const name = report.profile.name;

    doc.on('pageAdded', () => {
      doc.rect(0, 0, doc.page.width, 30).fill(NAVY);
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9).text(clean(`Student progress report  -  ${name}`), MARGIN, 11, { width: W, lineBreak: false });
      doc.y = 46;
    });
    const need = (h) => { if (doc.y + h > bottom()) doc.addPage(); };

    function section(title, subtitle) {
      need(70);
      doc.moveDown(0.6);
      const y = doc.y;
      doc.rect(MARGIN, y + 2, 4, 14).fill(TEAL);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(clean(title), MARGIN + 12, y, { width: W - 12 });
      if (subtitle) doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(clean(subtitle), MARGIN + 12, doc.y + 1, { width: W - 12 });
      doc.moveDown(0.5);
    }

    function subheading(text) {
      need(46);
      doc.moveDown(0.2);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(clean(text), MARGIN, doc.y, { width: W });
      doc.moveDown(0.25);
    }

    function empty(text) {
      need(20);
      doc.fillColor(GREY).font('Helvetica-Oblique').fontSize(9).text(clean(text), MARGIN, doc.y, { width: W });
      doc.moveDown(0.4);
    }

    function paragraph(text, { color = '#374151', size = 9.5 } = {}) {
      need(24);
      doc.fillColor(color).font('Helvetica').fontSize(size).text(clean(text), MARGIN, doc.y, { width: W });
      doc.moveDown(0.3);
    }

    function keyValues(pairs, columns = 3) {
      const colW = W / columns;
      for (let i = 0; i < pairs.length; i += columns) {
        need(34);
        const y = doc.y;
        let rowH = 0;
        pairs.slice(i, i + columns).forEach(([label, value], j) => {
          const x = MARGIN + j * colW;
          doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(clean(label).toUpperCase(), x, y, { width: colW - 10 });
          doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(clean(dash(value)), x, y + 10, { width: colW - 10 });
          rowH = Math.max(rowH, doc.y - y);
        });
        doc.y = y + rowH + 8;
      }
    }

    function tiles(items) {
      const per = 3;
      const gap = 10;
      const tileW = (W - gap * (per - 1)) / per;
      for (let i = 0; i < items.length; i += per) {
        need(62);
        const y = doc.y;
        items.slice(i, i + per).forEach(([label, value, tone], j) => {
          const x = MARGIN + j * (tileW + gap);
          doc.roundedRect(x, y, tileW, 54, 6).fill(TEAL_LIGHT);
          doc.fillColor(tone || TEAL).font('Helvetica-Bold').fontSize(18).text(clean(dash(value)), x + 10, y + 9, { width: tileW - 20, lineBreak: false });
          doc.fillColor(GREY).font('Helvetica').fontSize(8).text(clean(label), x + 10, y + 34, { width: tileW - 20, lineBreak: false });
        });
        doc.y = y + 62;
      }
    }

    function bullets(items, color) {
      for (const item of items) {
        const h = doc.font('Helvetica').fontSize(9.5).heightOfString(clean(item), { width: W - 16 });
        need(h + 6);
        const y = doc.y;
        doc.circle(MARGIN + 4, y + 5, 2.4).fill(color);
        doc.fillColor('#111827').font('Helvetica').fontSize(9.5).text(clean(item), MARGIN + 14, y, { width: W - 16 });
        doc.moveDown(0.25);
      }
    }

    /** columns: [label, relative width, align?]; rows: arrays of cell text. */
    function table(columns, rows, { tone } = {}) {
      const total = columns.reduce((s, c) => s + c[1], 0);
      const widths = columns.map((c) => (c[1] / total) * W);
      const drawHead = () => {
        const y = doc.y;
        doc.rect(MARGIN, y, W, 18).fill(NAVY);
        let x = MARGIN;
        columns.forEach(([label, , align], i) => {
          doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8).text(clean(label), x + 5, y + 5, { width: widths[i] - 10, align: align || 'left', lineBreak: false });
          x += widths[i];
        });
        doc.y = y + 18;
      };
      // Keep a short table with its header (up to ~7 rows) instead of leaving one row at the foot of a page.
      need(Math.min(18 + rows.length * 17, 140));
      drawHead();
      rows.forEach((row, r) => {
        doc.font('Helvetica').fontSize(8.5);
        const h = Math.max(16, ...row.map((cell, i) => doc.heightOfString(clean(dash(cell)), { width: widths[i] - 10 }) + 7));
        if (doc.y + h > bottom()) { doc.addPage(); drawHead(); }
        const y = doc.y;
        if (r % 2) doc.rect(MARGIN, y, W, h).fill('#f8fafc');
        let x = MARGIN;
        row.forEach((cell, i) => {
          const color = tone ? tone(row, i) : null;
          doc.fillColor(color || '#111827').font(color ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
            .text(clean(dash(cell)), x + 5, y + 4, { width: widths[i] - 10, align: columns[i][2] || 'left' });
          x += widths[i];
        });
        doc.moveTo(MARGIN, y + h).lineTo(MARGIN + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
        doc.y = y + h;
      });
      doc.moveDown(0.6);
    }

    function scoreChart(attempts) {
      const shown = attempts.slice(-30);
      if (!shown.length) return;
      const h = 130;
      need(h + 34);
      const top = doc.y + 6;
      const left = MARGIN + 26;
      const width = W - 30;
      doc.fillColor(GREY).font('Helvetica').fontSize(7);
      [0, 25, 50, 75, 100].forEach((v) => {
        const y = top + h - (v / 100) * h;
        doc.text(`${v}%`, MARGIN, y - 3, { width: 22, align: 'right', lineBreak: false });
        doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(LINE).stroke();
      });
      const passY = top + h - (PASS_MARK / 100) * h;
      doc.moveTo(left, passY).lineTo(left + width, passY).dash(3, { space: 3 }).lineWidth(0.8).strokeColor(ROSE).stroke().undash();
      doc.fillColor(ROSE).fontSize(6.5).text(`pass ${PASS_MARK}%`, left + width - 40, passY - 9, { width: 40, align: 'right', lineBreak: false });
      const slot = width / shown.length;
      const barW = Math.min(22, slot * 0.65);
      shown.forEach((a, i) => {
        const barH = Math.max(1, (a.score / 100) * h);
        const x = left + i * slot + (slot - barW) / 2;
        doc.rect(x, top + h - barH, barW, barH).fill(a.flagged ? '#9ca3af' : a.score >= PASS_MARK ? TEAL : AMBER);
        if (shown.length <= 16) doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(6.5).text(`${a.score}`, x - 4, top + h - barH - 9, { width: barW + 8, align: 'center', lineBreak: false });
      });
      doc.fillColor(GREY).font('Helvetica').fontSize(7)
        .text(`Each bar is one attempt, oldest first${attempts.length > 30 ? ' (last 30 shown)' : ''}. Teal: passed, amber: below ${PASS_MARK}%, grey: flagged for cheating.`, MARGIN, top + h + 6, { width: W });
      doc.moveDown(0.6);
    }

    /* ---------- page 1: header, profile, key numbers, summary ---------- */
    doc.rect(0, 0, doc.page.width, 118).fill(NAVY);
    doc.fillColor('#5eead4').font('Helvetica-Bold').fontSize(9).text('FEHAM UNIVERSITY  -  STUDENT PROGRESS REPORT', MARGIN, 26, { width: W });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(22).text(clean(name), MARGIN, 42, { width: W - 150 });
    doc.fillColor('#cbd5e1').font('Helvetica').fontSize(10)
      .text(clean([report.profile.rollNumber, report.profile.program, report.profile.section && `Section ${report.profile.section}`].filter(Boolean).join('  -  ') || report.profile.email), MARGIN, 72, { width: W - 150 });
    doc.fillColor('#cbd5e1').fontSize(8.5).text(`Generated ${day(report.generatedAt)}`, MARGIN + W - 150, 44, { width: 150, align: 'right' })
      .text(clean(`by ${report.generatedBy.name}`), MARGIN + W - 150, 56, { width: 150, align: 'right' })
      .text('Confidential', MARGIN + W - 150, 68, { width: 150, align: 'right' });
    doc.y = 136;

    keyValues([
      ['Email', report.profile.email], ['Roll number', report.profile.rollNumber], ['Program', report.profile.program],
      ['Section', report.profile.section], ['Semester', report.profile.semester], ['Academic status', report.profile.academicStatus],
      ['Department', report.profile.department], ['Account status', report.profile.accountStatus], ['Personal email', report.profile.personalEmail],
      ['Member since', day(report.profile.memberSince)], ['Last sign-in', day(report.profile.lastSignIn)], ['Report date', day(report.generatedAt)],
    ]);

    const q = report.quizzes.stats;
    const att = report.attendance.overallPercent;
    tiles([
      ['Quiz average', pct(q.average), q.average !== null && q.average < PASS_MARK ? AMBER : TEAL],
      ['Quiz attempts', q.total],
      ['Quiz pass rate', pct(q.passRate), q.passRate !== null && q.passRate < 60 ? AMBER : TEAL],
      ['Attendance', pct(att), att !== null && att < ATTENDANCE_WARNING ? ROSE : TEAL],
      ['CGPA', report.courses.cgpa ?? '-'],
      ['Courses enrolled', report.courses.enrolled.length],
    ]);

    section('Summary', 'Worked out from the records in this report with fixed rules, not written by AI.');
    if (report.insights.strengths.length) {
      doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(10).text('Strengths', MARGIN, doc.y); doc.moveDown(0.2);
      bullets(report.insights.strengths, TEAL);
    }
    if (report.insights.concerns.length) {
      need(30);
      doc.fillColor(ROSE).font('Helvetica-Bold').fontSize(10).text('Needs attention', MARGIN, doc.y); doc.moveDown(0.2);
      bullets(report.insights.concerns, ROSE);
    }
    if (!report.insights.strengths.length && !report.insights.concerns.length) empty('Not enough records yet for strengths or concerns.');

    /* ---------- quizzes ---------- */
    section('Quiz performance', `Scores are percentages; the pass mark is ${PASS_MARK}%. Attempts flagged for cheating are left out of the averages.`);
    if (!q.total) empty('No quiz attempts yet.');
    else {
      paragraph(`${q.total} attempt${q.total === 1 ? '' : 's'}: average ${pct(q.average)}, median ${pct(q.median)}, best ${pct(q.best)}, lowest ${pct(q.worst)}; passed ${q.passed} of ${q.counted}${q.flagged ? `; ${q.flagged} flagged` : ''}.`);
      scoreChart(report.quizzes.attempts);
      table(
        [['Date', 1.1], ['Quiz', 3], ['Course', 1.8], ['Score', 0.8, 'right'], ['Result', 1]],
        report.quizzes.attempts.slice().reverse().map((a) => [day(a.date), a.quiz, a.course, `${a.score}%`, a.flagged ? 'Flagged' : a.passed ? 'Passed' : 'Below pass']),
        { tone: (row, i) => (i === 4 ? ({ Passed: TEAL, Flagged: GREY, 'Below pass': AMBER })[row[4]] : null) },
      );
    }

    section('Progress over time', 'Quiz averages per month (flagged attempts left out).');
    if (!report.quizzes.byMonth.length) empty('No monthly data yet.');
    else {
      if (q.trend) {
        const word = q.trend.change >= 5 ? 'improving' : q.trend.change <= -5 ? 'declining' : 'steady';
        paragraph(`Trend: ${word}. The earlier half of the attempts averaged ${q.trend.earlierAverage}%, the recent half ${q.trend.recentAverage}% (${q.trend.change >= 0 ? '+' : ''}${q.trend.change} points).`);
      }
      table([['Month', 1.4], ['Attempts', 1, 'right'], ['Average', 1, 'right'], ['Best', 1, 'right']],
        report.quizzes.byMonth.map((m) => [m.month, m.attempts, `${m.average}%`, `${m.best}%`]));
    }

    /* ---------- courses ---------- */
    section('Courses and results');
    if (!report.courses.enrolled.length) empty('Not enrolled in any course offering.');
    else {
      table([['Course', 3], ['Credit hours', 1, 'right'], ['Teacher', 1.8], ['Semester', 1.3], ['Status', 1]],
        report.courses.enrolled.map((c) => [c.course, c.creditHours, c.teacher, c.semester, c.status]));
    }
    if (!report.courses.results.length) empty('No course results published yet.');
    else {
      paragraph(`CGPA ${dash(report.courses.cgpa)}  -  credits earned ${report.courses.creditsEarned}${report.courses.failedCourses.length ? `  -  failed: ${report.courses.failedCourses.join(', ')}` : ''}.`);
      table([['Course', 3], ['Semester', 1.3], ['Credits', 0.8, 'right'], ['%', 0.8, 'right'], ['Grade', 0.8], ['GP', 0.7, 'right'], ['Result', 0.9]],
        report.courses.results.map((r) => [r.course, r.semester, r.creditHours, r.percentage, r.grade, r.gradePoints, r.passed === null ? '-' : r.passed ? 'Passed' : 'Failed']),
        { tone: (row, i) => (i === 6 && row[6] === 'Failed' ? ROSE : null) });
    }

    /* ---------- attendance ---------- */
    section('Attendance', `Present and late count as attended. The requirement is ${ATTENDANCE_WARNING}%.`);
    if (!report.attendance.total) empty('No class attendance has been marked yet.');
    else {
      paragraph(`Overall ${pct(report.attendance.overallPercent)} over ${report.attendance.total} marked classes.`);
      table([['Course', 3], ['Classes', 0.9, 'right'], ['Present', 0.9, 'right'], ['Late', 0.7, 'right'], ['Absent', 0.8, 'right'], ['Leave', 0.7, 'right'], ['Attended', 0.9, 'right']],
        report.attendance.courses.map((c) => [c.course, c.total, c.present, c.late, c.absent, c.leave, pct(c.percent)]),
        { tone: (row, i) => (i === 6 && parseInt(row[6], 10) < ATTENDANCE_WARNING ? ROSE : null) });
    }

    /* ---------- assignments and exams ---------- */
    section('Assignments and exams');
    if (!report.work.assignments.length) empty('No assignment submissions yet.');
    else {
      table([['Assignment', 2.6], ['Course', 1.8], ['Submitted', 1.1], ['Late', 0.6], ['Marks', 0.9, 'right'], ['Status', 0.9]],
        report.work.assignments.map((a) => [a.assignment, a.course, day(a.submittedAt), a.late ? 'Yes' : 'No', a.marks === null ? '-' : `${a.marks}${a.totalMarks ? ` / ${a.totalMarks}` : ''}`, a.status]),
        { tone: (row, i) => (i === 3 && row[3] === 'Yes' ? AMBER : null) });
    }
    if (report.work.plagiarismReviews.length) {
      paragraph(`Needs a plagiarism review: ${report.work.plagiarismReviews.map((p) => `${p.assignment}${p.overlapPercent !== null ? ` (${p.overlapPercent}% overlap)` : ''}`).join(', ')}.`, { color: ROSE });
    }
    if (!report.work.exams.length) empty('No exam marks yet.');
    else {
      table([['Exam', 2.4], ['Type', 1.2], ['Course', 1.8], ['Date', 1.1], ['Marks', 1, 'right']],
        report.work.exams.map((e) => [e.exam, e.type, e.course, day(e.date), e.absent ? 'Absent' : e.marks === null ? '-' : `${e.marks}${e.totalMarks ? ` / ${e.totalMarks}` : ''}`]),
        { tone: (row, i) => (i === 4 && row[4] === 'Absent' ? ROSE : null) });
    }
    if (report.work.gradeOverrides) paragraph(`${report.work.gradeOverrides} gradebook score(s) were changed by hand by a teacher or the administration.`, { color: GREY, size: 8.5 });

    /* ---------- quizzes created ---------- */
    section('Quizzes created by the student', 'Practice quizzes the student made, and how people did on them.');
    if (!report.quizzesCreated.length) empty('Has not created any quizzes.');
    else {
      table([['Quiz', 3.2], ['Questions', 0.9, 'right'], ['Created', 1.1], ['Attempts', 0.9, 'right'], ['Average', 0.9, 'right']],
        report.quizzesCreated.map((c) => [c.title, c.questions, day(c.createdAt), c.attempts, pct(c.averageScore)]));
    }

    /* ---------- timetable ---------- */
    section('Weekly class timetable');
    if (!report.timetable.length) empty('No published class timetable for this student.');
    else table([['Day', 1], ['Time', 1], ['Course', 3], ['Room', 1.4]], report.timetable.map((t) => [t.day, t.time, t.course, t.room]));

    /* ---------- activity ---------- */
    const e = report.engagement;
    section('Activity and engagement');
    const ai = Object.entries(e.aiRequestsLast30Days);
    keyValues([
      ['Last sign-in', day(report.profile.lastSignIn)], ['Workspace items', e.workspaceItems],
      ['AI requests (30 days)', ai.reduce((s, [, n]) => s + n, 0)], ['AI schedules', e.schedules.length],
      ['Blog posts', e.blogPosts.length], ['AI Site Studio', e.site ? `${e.site.address} (${e.site.status.replace('_', ' ')})` : 'No site'],
    ]);
    if (ai.length) paragraph(`AI use by feature in the last 30 days: ${ai.map(([f, n]) => `${f} ${n}`).join(', ')}.`, { color: GREY, size: 8.5 });
    const DECISIONS = { approve: 'Approved', reject: 'Rejected', request_changes: 'Changes requested', suspend: 'Suspended' };
    if (e.site?.history.length) {
      subheading('AI Site Studio decisions');
      table([['Date', 1.1], ['Decision', 1.3], ['Version', 0.8, 'right'], ['Note', 3.4]],
        e.site.history.map((h) => [day(h.date), DECISIONS[h.action] || h.action, h.version ? `v${h.version}` : '-', h.note]));
    }
    if (e.blogPosts.length) subheading('Blog posts');
    if (e.blogPosts.length) table([['Blog post', 4], ['Status', 1], ['Date', 1.2]], e.blogPosts.map((p) => [p.title, p.status, day(p.date)]));
    if (e.schedules.length) subheading('AI schedules');
    if (e.schedules.length) table([['AI schedule', 3.4], ['Status', 1], ['Runs (cron)', 1.3], ['Next run', 1.3]], e.schedules.map((s) => [s.title, s.status, s.cron, day(s.nextRunAt)]));

    /* ---------- record history ---------- */
    section('Academic record history', 'Admission, promotions and other changes to the student record.');
    if (!e.recordHistory.length) empty('No record changes yet.');
    else table([['Date', 1.1], ['Change', 1.4], ['Semester', 0.9, 'right'], ['Details', 3.6]],
      e.recordHistory.map((r) => [day(r.date), r.type.replace(/([a-z])([A-Z])/g, '$1 $2'), r.semester, [r.status, r.remarks, r.source].filter(Boolean).join('  -  ')]));

    /* ---------- notes ---------- */
    section('About this report');
    paragraph(`Made from the live Feham database on ${day(report.generatedAt)} for ${report.generatedBy.name}. Quiz scores are percentages; attempts flagged for cheating are listed but not counted in averages or the pass rate. The pass mark is ${PASS_MARK}% and the attendance requirement ${ATTENDANCE_WARNING}%. CGPA is the credit-weighted average of published grade points. This report contains personal student data: share it only with people who need it.`, { color: GREY, size: 8.5 });

    /* ---------- footers ---------- */
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      const keep = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // writing in the margin must not start a new page
      const y = doc.page.height - MARGIN + 6;
      doc.moveTo(MARGIN, y - 6).lineTo(MARGIN + W, y - 6).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.fillColor(GREY).font('Helvetica').fontSize(7.5)
        .text(clean(`Confidential student record  -  ${name}  -  generated ${day(report.generatedAt)} from live Feham data`), MARGIN, y, { width: W - 80, lineBreak: false })
        .text(`Page ${i + 1} of ${range.count}`, MARGIN + W - 80, y, { width: 80, align: 'right', lineBreak: false });
      doc.page.margins.bottom = keep;
    }
    doc.end();
  });
}

module.exports = { renderStudentReportPdf, clean };
