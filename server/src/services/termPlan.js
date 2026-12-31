/**
 * How a term is taught: every course has one class a week and 14 classes in all. Classes 1–7 come before the midterm
 * exams and classes 8–14 before the final exams:
 *
 *   weeks 1–7 → midterm exams → weeks 8–14 → final exams
 *
 * Exam weeks are not teaching weeks, so they never use up a class. The term's own exam dates are used when they are set;
 * until then the exam week is planned right after class 7 and class 14. The office may also set the day classes begin
 * (classesStart, else the first day of the term) and the day they begin again after the midterms (finalClassesStart, else
 * the day after them). A week is 7 days counted from those days, so every weekday falls in it exactly once.
 * (The two numbers are Semester.totalWeeks and midtermEndWeek.)
 * Pure functions over a Semester record; nothing here reads the database.
 */
const DAY_MS = 86400000;
const TOTAL = 14;
const BEFORE_MIDS = 7;

/** 'YYYY-MM-DD' (or a Date) -> Date at UTC midnight; null when invalid. */
function dayDate(v) {
  const d = v instanceof Date ? new Date(v) : new Date(`${String(v).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCHours(0, 0, 0, 0);
  return d;
}
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const plus = (d, days) => new Date(d.getTime() + days * DAY_MS);
const nice = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Exam dates of the term, or the planned week starting on `from`. */
function examWeek(start, end, from) {
  if (!start) return { start: from, end: plus(from, 6), planned: true };
  const s = dayDate(start);
  const e = end ? dayDate(end) : s;
  return { start: s, end: e < s ? s : e, planned: false };
}

/**
 * { total, half, start, secondStart, weeks: [{ week, from, to, period }], mid, final, classesEnd, problems, notes }
 * `problems` with blocking = true break the 7 + 7 rule (an exam starts before its classes are over, or classes begin
 * again before the midterms are).
 */
function termPlan(semester) {
  if (!semester?.startDate) return null;
  const total = semester.totalWeeks || TOTAL;
  const half = Math.min(semester.midtermEndWeek || BEFORE_MIDS, total);
  const termStart = dayDate(semester.startDate);
  const start = semester.classesStart ? dayDate(semester.classesStart) : termStart;
  const firstEnd = plus(start, half * 7 - 1);
  const mid = examWeek(semester.midtermExamStart, semester.midtermExamEnd, plus(firstEnd, 1));
  const earliest = plus(mid.end > firstEnd ? mid.end : firstEnd, 1);
  const secondStart = semester.finalClassesStart ? dayDate(semester.finalClassesStart) : earliest;
  const classesEnd = total > half ? plus(secondStart, (total - half) * 7 - 1) : firstEnd;
  const final = examWeek(semester.finalExamStart, semester.finalExamEnd, plus(classesEnd, 1));

  const weeks = Array.from({ length: total }, (_, i) => {
    const from = i < half ? plus(start, i * 7) : plus(secondStart, (i - half) * 7);
    return { week: i + 1, from, to: plus(from, 6), period: i < half ? 'Midterm' : 'Final term' };
  });

  const problems = [];
  const notes = [];
  if (start < termStart) problems.push({ code: 'CLASSES_BEFORE_TERM', blocking: true, message: `Classes cannot begin before the term does (${nice(termStart)})` });
  if (mid.start <= firstEnd) problems.push({ code: 'MIDTERM_TOO_EARLY', blocking: true, message: `Midterm exams come after ${half} classes: week ${half} ends on ${nice(firstEnd)}, so they can start from ${nice(plus(firstEnd, 1))}` });
  if (total > half && secondStart < earliest) problems.push({ code: 'SECOND_HALF_TOO_EARLY', blocking: true, message: `Classes ${half + 1}–${total} begin after the midterm exams, which end on ${nice(plus(earliest, -1))}, so they can start from ${nice(earliest)}` });
  if (final.start <= classesEnd) problems.push({ code: 'FINAL_TOO_EARLY', blocking: true, message: `Final exams come after ${total} classes: week ${total} ends on ${nice(classesEnd)}, so they can start from ${nice(plus(classesEnd, 1))}` });
  if (semester.endDate && final.end > dayDate(semester.endDate)) problems.push({ code: 'TERM_TOO_SHORT', blocking: false, message: `The term ends on ${nice(dayDate(semester.endDate))}, but ${total} classes and both exams need until ${nice(final.end)}` });
  const gap = Math.round((mid.start - firstEnd) / DAY_MS) - 1;
  if (gap > 0) notes.push(`${gap} day(s) without classes between week ${half} (ends ${nice(firstEnd)}) and the midterm exams (${nice(mid.start)})`);
  const gap2 = Math.round((final.start - classesEnd) / DAY_MS) - 1;
  if (gap2 > 0) notes.push(`${gap2} day(s) without classes between week ${total} (ends ${nice(classesEnd)}) and the final exams (${nice(final.start)})`);
  const gapMid = Math.round((secondStart - earliest) / DAY_MS);
  if (total > half && gapMid > 0) notes.push(`${gapMid} day(s) without classes between the midterm exams (end ${nice(plus(earliest, -1))}) and class ${half + 1} (from ${nice(secondStart)})`);
  return { total, half, start, secondStart, weeks, mid, final, classesEnd, problems, notes };
}

/** The first date that breaks the 7 + 7 rule, or null. */
const examDateProblem = (semester) => termPlan(semester)?.problems.find((p) => p.blocking) || null;

/** The API error code of such a problem. */
const dateProblemCode = (p) => (['MIDTERM_TOO_EARLY', 'FINAL_TOO_EARLY'].includes(p.code) ? 'EXAMS_TOO_EARLY' : p.code);

/** Holiday or exam-preparation day of a semester on this date (or null). */
function closedDay(semester, date) {
  const key = isoDay(date);
  const h = (semester?.holidays || []).find((x) => isoDay(x.date) === key);
  if (h) return { type: 'Holiday', name: h.name };
  const p = (semester?.prepDays || []).find((x) => isoDay(x.date) === key);
  return p ? { type: 'Exam preparation', name: p.name } : null;
}

/** The exam period a date falls in: { type, name, planned } or null. */
function examDay(semester, date, plan = termPlan(semester)) {
  if (!plan) return null;
  const d = dayDate(date);
  for (const [type, x] of [['Midterm exams', plan.mid], ['Final exams', plan.final]]) {
    if (d >= x.start && d <= x.end) return { type, name: `${nice(x.start)} – ${nice(x.end)}${x.planned ? ', planned' : ''}`, planned: x.planned };
  }
  return null;
}

/**
 * A day on which certainly nothing is taught: a holiday, or an exam date the office has set. Room checks use this and not
 * noClass(): the teaching weeks move when exam dates are set later, so every other day of the term keeps its weekly
 * classes' rooms, teachers and sections reserved.
 */
function blockedDay(semester, date) {
  const exam = examDay(semester, date);
  return closedDay(semester, date) || (exam && !exam.planned ? exam : null);
}

/** Teaching week of a date = the number of the weekly class held in it (1–14), or null outside the teaching weeks. */
function weekOf(semester, date, plan = termPlan(semester)) {
  if (!plan) return null;
  const d = dayDate(date);
  const w = plan.weeks.find((x) => d >= x.from && d <= x.to);
  return w && !examDay(semester, d, plan) ? { week: w.week, totalWeeks: plan.total, period: w.period } : null;
}

/** Why no weekly class is held on this date: a holiday, an exam period, or outside weeks 1–14. Null = a teaching day. */
function noClass(semester, date) {
  const closed = closedDay(semester, date);
  if (closed) return closed;
  const plan = termPlan(semester);
  if (!plan) return null;
  return examDay(semester, date, plan) || (weekOf(semester, date, plan) ? null : { type: 'Outside the teaching weeks', name: `weekly classes run in weeks 1–${plan.total}`, outside: true });
}

/** One line for a banner when the date is not in a teaching week. */
function stageOf(semester, date) {
  const plan = termPlan(semester);
  if (!plan) return '';
  const d = dayDate(date);
  if (d < plan.start) return d < dayDate(semester.startDate) ? `starts ${nice(plan.start)}` : `classes begin on ${nice(plan.start)}`;
  const exam = examDay(semester, d, plan);
  if (exam) return `${exam.type} (${exam.name})`;
  if (d > plan.classesEnd) return `all ${plan.total} classes are over`;
  if (weekOf(semester, d, plan)) return '';
  return d < plan.secondStart && d > plan.mid.end ? `classes begin again on ${nice(plan.secondStart)}` : 'break before the exams';
}

/** The dated classes of a weekly slot: class 1–14 with its date, and why it is lost on a holiday. */
function classDates(semester, day) {
  const plan = termPlan(semester);
  if (!plan) return [];
  return plan.weeks.map((w) => {
    const date = plus(w.from, (day - w.from.getUTCDay() + 7) % 7);
    const lost = noClass(semester, date);
    return { number: w.week, period: w.period, date, lost: lost ? `${lost.type}: ${lost.name}` : null };
  });
}

/** The plan as plain dates for the API. */
function planView(semester) {
  const p = termPlan(semester);
  if (!p) return null;
  const exam = (x) => ({ start: isoDay(x.start), end: isoDay(x.end), planned: x.planned });
  return {
    totalClasses: p.total, beforeMids: p.half, classesStart: isoDay(p.start), finalClassesStart: isoDay(p.secondStart), classesEnd: isoDay(p.classesEnd), midterm: exam(p.mid), final: exam(p.final),
    weeks: p.weeks.map((w) => ({ week: w.week, from: isoDay(w.from), to: isoDay(w.to), period: w.period })),
    problems: p.problems.map((x) => x.message), notes: p.notes,
  };
}

module.exports = { DAY_MS, dayDate, isoDay, termPlan, planView, examDateProblem, dateProblemCode, closedDay, examDay, blockedDay, weekOf, noClass, stageOf, classDates };
