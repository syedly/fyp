/**
 * The complete record of a student or teacher (services/personDossier) as a portrait A4 PDF in Feham colours:
 * a header band, then sections of label/value pairs and tables. Text is kept to WinAnsi characters (pdfkit core fonts).
 */
const PDFDocument = require('pdfkit');

const NAVY = '#1e2f4d';
const TEAL = '#2ebfb0';
const GREY = '#6b7280';
const clean = (v) => (v == null || v === '' ? '-' : String(v).replace(/[^\x20-\x7E\xA0-\xFF]/g, '-'));
const yesNo = (v) => (v == null ? '-' : v ? 'Yes' : 'No');
const pct = (v) => (v == null ? '-' : `${v}%`);
const date = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '-');

/** Sections for the PDF (and anything else that needs the record as labelled blocks). */
function dossierSections(d) {
  const s = [];
  const a = d.account || {};
  if (d.type === 'Student') {
    const ac = d.academic || {};
    s.push({ title: 'Account', kv: [['Name', a.name], ['Official email', a.officialEmail], ['Personal email', a.personalEmail], ['Account status', a.accountStatus], ['Academic status', a.academicStatus], ['Last login', date(a.lastLogin)], ['Account created', date(a.createdAt)], ['Graduated on', date(a.graduatedAt)]] });
    s.push({ title: 'Academic', kv: [['Roll number', ac.rollNumber], ['Registration no.', ac.registrationNo], ['Program', ac.program], ['Degree level', ac.degreeLevel], ['Department', ac.department], ['Faculty', ac.faculty], ['Batch', ac.batch], ['Admission term', ac.admissionTerm], ['Expected graduation', ac.expectedGraduation], ['Section', ac.section], ['Shift', ac.shift], ['Semester', ac.currentSemester ? `${ac.currentSemester}${ac.totalSemesters ? ` of ${ac.totalSemesters}` : ''}` : null]] });
    if (d.personal) {
      const p = d.personal;
      s.push({ title: 'Personal & admission', kv: [['Application no.', p.applicationNo], ['Phone', p.phone], ['CNIC', p.cnic], ['Date of birth', p.dateOfBirth], ['Gender', p.gender], ['Address', p.address], ['Father / guardian', p.fatherName], ['Father / guardian phone', p.guardianPhone], ['Documents received', p.documents], ['Previous qualification', p.previousQualification], ['Previous marks', pct(p.previousMarksPercent)], ['Admission status', p.admissionStatus], ['Applied via / on', `${p.appliedVia || '-'} / ${p.appliedOn || '-'}`]] });
    } else s.push({ title: 'Personal & admission', text: 'No admission application is linked to this account (the student was added by the office).' });
    if (d.contact) s.push({ title: 'Contact (entered by the student)', kv: [['Phone', d.contact.phone], ['Address', d.contact.address], ['Emergency contact', d.contact.emergency]] });
    const perf = d.performance;
    if (perf) {
      s.push({ title: 'Performance summary', kv: [['CGPA', perf.cgpa], ['Latest semester GPA', perf.latestGpa], ['Overall attendance', `${pct(perf.attendancePercent)} (threshold ${perf.attendanceThreshold}%, ${perf.classesHeld} classes)`], ['Quiz average', pct(perf.quizAverage)], ['Assignment average', pct(perf.assignmentAverage)], ['Academic standing', d.standing?.level || '-']] });
      if (perf.semesters?.length) s.push({ title: 'Semester results', table: { columns: [['Semester', 3], ['GPA', 1], ['CGPA to date', 1], ['Credits earned', 1]], rows: perf.semesters.map((x) => [x.name, x.gpa, x.cgpaToDate, x.creditsEarned]) } });
      s.push({ title: 'Courses', table: { columns: [['Code', 1.1], ['Course', 3], ['Semester', 1.6], ['Cr', 0.5], ['Attend.', 0.9], ['Quiz', 0.8], ['Assign.', 0.8], ['Exam', 0.8], ['Grade', 0.7]], rows: perf.subjects.map((x) => [x.code, x.subject, x.semester, x.creditHours, x.attendance == null ? '-' : `${x.attendance}%${x.short ? ' (short)' : ''}`, pct(x.quizAverage), pct(x.assignmentAverage), pct(x.examPercent), x.grade]) } });
    }
    if (d.standing?.courses?.length) s.push({ title: 'Early warning (current courses)', table: { columns: [['Course', 3], ['Level', 0.8], ['Attend.', 0.8], ['Average', 0.8], ['Missed', 0.7], ['Reasons', 4]], rows: d.standing.courses.map((x) => [x.course, x.level, pct(x.attendance), pct(x.average), x.missed, x.reasons.join('; ')]) } });
    s.push({ title: 'Applications & leave', table: { columns: [['No.', 1.3], ['Type', 1.4], ['Subject', 3], ['Status', 1], ['Dates', 1.6], ['Filed', 1]], rows: (d.applications || []).map((x) => [x.no, x.type, x.subject, x.status, x.from ? `${x.from} to ${x.to || x.from}` : '-', x.date]) } });
    if (d.improvements?.length) s.push({ title: 'Improvement exams', table: { columns: [['Course', 3], ['Attempt', 1], ['Status', 1], ['Requested', 1]], rows: d.improvements.map((x) => [x.course, x.attempt, x.status, x.date]) } });
    if (d.recordHistory?.length) s.push({ title: 'Record history', table: { columns: [['Date', 1], ['Change', 1.5], ['Source', 1.5], ['Remarks', 4]], rows: d.recordHistory.map((x) => [x.date, x.type, x.source, x.remarks]) } });
    s.push({ title: 'Other', kv: [['Course feedback forms submitted', d.courseFeedbackGiven]] });
  } else {
    const e = d.employment || {};
    const p = d.personal || {};
    s.push({ title: 'Account', kv: [['Name', a.name], ['Official email', a.officialEmail], ['Personal email', a.personalEmail], ['Account status', a.accountStatus], ['Employment status', a.employmentStatus], ['Last login', date(a.lastLogin)], ['Account created', date(a.createdAt)]] });
    if (d.employment) {
      const salary = typeof e.salary === 'string' ? e.salary : `${e.salary.currency} ${Number(e.salary.amount).toLocaleString('en-US')} (${e.salary.basis === 'PerLecture' ? 'per lecture' : 'monthly'})`;
      s.push({ title: 'Employment', kv: [['Faculty id', e.facultyId], ['Employee id', e.employeeId], ['Designation', e.designation], ['Employment type', e.employmentType], ['Joining date', e.joiningDate], ['Experience (years)', e.experienceYears], ['Specialization', e.specialization], ['Office', e.office], ['Home department', e.homeDepartment], ['Faculties', (e.faculties || []).join(', ')], ['Departments', (e.departments || []).join(', ')], ['Specialties', (e.specialties || []).join(', ')], ['Salary', salary]] });
      s.push({ title: 'Personal', kv: [['Father name', p.fatherName], ['Gender', p.gender], ['Date of birth', p.dateOfBirth], ['Nationality', p.nationality], ['CNIC', p.cnic], ['Mobile', p.mobile], ['Alternate mobile', p.altMobile], ['Current address', p.currentAddress], ['Permanent address', p.permanentAddress]] });
    } else s.push({ title: 'Employment', text: 'No faculty profile is linked to this account.' });
    if (d.qualifications?.length) s.push({ title: 'Qualifications', table: { columns: [['Degree', 3], ['Specialization', 2], ['University', 2.5], ['Year', 0.8], ['CGPA', 0.8], ['Verified', 0.8]], rows: d.qualifications.map((q) => [q.degree, q.specialization, q.university, q.year, q.cgpa, yesNo(q.verified)]) } });
    const tch = d.teaching || {};
    s.push({ title: 'Teaching load', kv: [['Credit hours', `${tch.creditHours} of ${tch.limit} allowed`], ['Courses', tch.courses], ['Quizzes created', tch.quizzesCreated]] });
    s.push({ title: 'Current course assignments', table: { columns: [['Code', 1], ['Course', 3], ['Program', 1], ['Section', 1], ['Term', 1.5], ['Role', 1], ['Cr', 0.6]], rows: (tch.assignments || []).map((x) => [x.code, x.title, x.program, x.section, x.term, x.role, x.creditHours]) } });
    const att = d.attendanceLast180Days || {};
    s.push({ title: 'Attendance (last 180 days)', kv: Object.keys(att).length ? Object.entries(att).map(([k, v]) => [k, v]) : [['Records', 'None']] });
    if (d.makeupRequests?.length) s.push({ title: 'Makeup class requests', table: { columns: [['No.', 1.3], ['Reason', 2], ['Classes', 0.8], ['Status', 1], ['Date', 1]], rows: d.makeupRequests.map((x) => [x.no, x.reason, x.classes, x.status, x.date]) } });
  }
  s.push({ title: 'Fees', text: d.fees?.note || 'Not recorded.' });
  return s;
}

function sendDossierPdf(res, d, { university = 'Feham University', filename } = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${d.account?.name || 'Person'} - complete record`, Author: university } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename || 'record.pdf'}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 16;

  function band() {
    doc.rect(0, 0, doc.page.width, 70).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16).text(clean(university), left, 16, { width });
    doc.font('Helvetica').fontSize(10).fillColor(TEAL).text(`${d.type} record - ${clean(d.account?.name)}`, left, 40, { width });
    doc.y = 84;
  }
  const ensure = (h) => { if (doc.y + h > bottom()) { doc.addPage(); band(); } };
  function heading(text) {
    ensure(40);
    doc.moveDown(0.6);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(clean(text), left, doc.y, { width });
    doc.moveTo(left, doc.y + 2).lineTo(left + width, doc.y + 2).strokeColor(TEAL).lineWidth(1).stroke();
    doc.y += 7;
  }
  function kv(pairs) {
    const colW = width / 2;
    for (let i = 0; i < pairs.length; i += 2) {
      const row = pairs.slice(i, i + 2);
      const hs = row.map(([, v]) => doc.font('Helvetica').fontSize(8.5).heightOfString(clean(v), { width: colW - 112 }));
      const h = Math.max(13, ...hs) + 3;
      ensure(h);
      const y = doc.y;
      row.forEach(([k, v], j) => {
        const x = left + j * colW;
        doc.fillColor(GREY).font('Helvetica').fontSize(8).text(clean(k), x, y, { width: 104 });
        doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5).text(clean(v), x + 108, y, { width: colW - 112 });
      });
      doc.y = y + h;
    }
  }
  function table({ columns, rows }) {
    const total = columns.reduce((n, [, w]) => n + w, 0);
    const widths = columns.map(([, w]) => (w / total) * width);
    const head = () => {
      ensure(30);
      const y = doc.y;
      doc.rect(left, y - 2, width, 15).fill('#e6f7f5');
      let x = left;
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.5);
      columns.forEach(([label], i) => { doc.text(clean(label), x + 2, y + 1, { width: widths[i] - 4 }); x += widths[i]; });
      doc.y = y + 16;
    };
    head();
    if (!rows.length) { doc.fillColor(GREY).font('Helvetica').fontSize(8).text('None.', left + 2, doc.y + 2); doc.y += 12; return; }
    doc.font('Helvetica').fontSize(7.5);
    rows.forEach((r, idx) => {
      const h = Math.max(11, ...r.map((v, i) => doc.heightOfString(clean(v), { width: widths[i] - 4 }))) + 3;
      if (doc.y + h > bottom()) { doc.addPage(); band(); head(); doc.font('Helvetica').fontSize(7.5); }
      const y = doc.y;
      if (idx % 2) doc.rect(left, y - 1, width, h).fill('#f9fafb');
      let x = left;
      doc.fillColor('#111827');
      r.forEach((v, i) => { doc.text(clean(v), x + 2, y + 1, { width: widths[i] - 4 }); x += widths[i]; });
      doc.y = y + h;
    });
  }

  band();
  doc.fillColor(GREY).font('Helvetica').fontSize(8).text(`Generated ${new Date(d.generatedAt || Date.now()).toLocaleString('en-GB')} from the Feham database. Confidential - for authorised university staff only.`, left, doc.y, { width });
  for (const sec of dossierSections(d)) {
    heading(sec.title);
    if (sec.kv) kv(sec.kv);
    if (sec.table) table(sec.table);
    if (sec.text) { ensure(20); doc.fillColor('#111827').font('Helvetica').fontSize(8.5).text(clean(sec.text), left, doc.y, { width }); }
  }
  doc.end();
}

module.exports = { sendDossierPdf, dossierSections };
