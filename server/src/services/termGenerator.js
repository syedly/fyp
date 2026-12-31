/**
 * Creating Fall / Spring terms. One function makes a term (an AcademicSession with its Semester record), used by the
 * Sessions page, "Generate terms", the end-of-session rollover and the optional scheduler. Existing terms are never
 * overwritten: a term that already exists is reported, not replaced.
 */
const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const terms = require('./academicTerms');
const { getSettings } = require('./settings');
const { examDateProblem, dateProblemCode } = require('./termPlan');

const t = mongoose.trusted;
const DAY = 24 * 60 * 60 * 1000;
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });

/** Makes the session and its term. calendar: Semester fields (totalWeeks, exam dates, holidays …). Throws DUPLICATE if it exists. */
async function createTerm({ season, year, startDate = null, endDate = null, status = 'Upcoming', generated = false, description = '', admissionStatus = 'Closed', calendar = {} }, settings = null) {
  if (!terms.SEASONS.includes(season)) throw fail(400, 'VALIDATION_ERROR', 'Choose Fall or Spring');
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw fail(400, 'VALIDATION_ERROR', 'Choose a valid year');
  const id = terms.identity(season, y);
  const dates = startDate && endDate ? { startDate: new Date(startDate), endDate: new Date(endDate) } : await terms.datesFor(season, y, settings);
  if (dates.endDate < dates.startDate) throw fail(400, 'VALIDATION_ERROR', 'The term must end after it starts');
  const early = examDateProblem({ ...dates, ...calendar });
  if (early) throw fail(400, dateProblemCode(early), early.message);
  if (await AcademicSession.exists({ sessionId: id.sessionId }) || await Semester.exists({ semesterId: id.sessionId })) {
    throw fail(409, 'DUPLICATE', `${id.name} already exists (${id.sessionId})`);
  }
  const session = await AcademicSession.create({
    sessionId: id.sessionId, name: id.name, season, year: y, startYear: id.startYear, description, admissionStatus, generated,
    ...dates, status, activatedAt: status === 'Active' ? new Date() : null,
  });
  let term;
  try {
    term = await Semester.create({ semesterId: id.sessionId, name: id.name, sessionId: session._id, semesterNumber: 1, ...dates, status, ...calendar });
  } catch (err) {
    await session.deleteOne();
    throw err;
  }
  return { session, term };
}

/** The latest Fall/Spring term by start date (or null). */
async function latestTerm() {
  return AcademicSession.findOne({ season: t({ $in: terms.SEASONS }), status: t({ $ne: 'Cancelled' }) }).sort({ startDate: -1 });
}

/**
 * Creates the next `count` terms after the latest one, as Upcoming and generated (never activated here).
 * With no Fall/Spring term yet, starts from the next term to begin after today. Returns { created, skipped }.
 */
async function generateTerms(count = 1, { settings = null } = {}) {
  const cfg = settings || await getSettings();
  const n = Math.max(1, Math.min(6, Number(count) || 1));
  let cursor;
  const last = await latestTerm();
  if (last) cursor = terms.nextOf({ season: last.season, year: last.year });
  else {
    const now = new Date();
    const fallThisYear = await terms.datesFor('Fall', now.getUTCFullYear(), cfg);
    cursor = now <= fallThisYear.startDate ? (await terms.datesFor('Spring', now.getUTCFullYear(), cfg)).startDate > now ? { season: 'Spring', year: now.getUTCFullYear() } : { season: 'Fall', year: now.getUTCFullYear() } : { season: 'Spring', year: now.getUTCFullYear() + 1 };
  }
  const created = []; const skipped = [];
  for (let i = 0; i < n; i += 1) {
    try { created.push((await createTerm({ ...cursor, generated: true }, cfg)).session); } catch (err) {
      if (err.code !== 'DUPLICATE') throw err;
      skipped.push(terms.identity(cursor.season, cursor.year).name);
    }
    cursor = terms.nextOf(cursor);
  }
  return { created, skipped };
}

/** For the scheduler: when automatic generation is on, keep `generateAhead` terms that have not started yet. */
async function ensureTermsAhead() {
  const cfg = await getSettings();
  const cal = cfg.termCalendar || {};
  if (!cal.autoGenerate) return [];
  const ahead = cal.generateAhead || 2;
  const future = await AcademicSession.countDocuments({ season: t({ $in: terms.SEASONS }), startDate: t({ $gt: new Date() }), status: t({ $nin: ['Cancelled', 'Archived'] }) });
  if (future >= ahead) return [];
  return (await generateTerms(ahead - future, { settings: cfg })).created;
}

/** Shifts a term's dates (start, end, registration, exam weeks, holidays) by whole days. Upcoming terms only. */
async function postponeTerm(session, days) {
  const d = Math.trunc(Number(days));
  if (!d || Math.abs(d) > 366) throw fail(400, 'VALIDATION_ERROR', 'Choose a number of days between 1 and 366 (negative to bring it forward)');
  if (session.status !== 'Upcoming') throw fail(409, 'NOT_UPCOMING', 'Only a term that has not started (Upcoming) can be postponed');
  const shift = (v) => (v ? new Date(new Date(v).getTime() + d * DAY) : v);
  session.startDate = shift(session.startDate);
  session.endDate = shift(session.endDate);
  const term = await Semester.findOne({ sessionId: session._id }).sort({ startDate: 1 });
  if (term) {
    for (const k of ['startDate', 'endDate', 'registrationStart', 'registrationEnd', 'classesStart', 'finalClassesStart', 'midtermExamStart', 'midtermExamEnd', 'finalExamStart', 'finalExamEnd']) term[k] = shift(term[k]);
    // Days announced on the University Calendar stay on their real date; the term's own days move with it.
    term.holidays = (term.holidays || []).map((h) => (h.eventId ? h.toObject() : { date: shift(h.date), name: h.name }));
    term.prepDays = (term.prepDays || []).map((h) => ({ date: shift(h.date), name: h.name }));
    await term.save();
  }
  await session.save();
  return { session, term };
}

module.exports = { createTerm, generateTerms, ensureTermsAhead, postponeTerm, latestTerm };
