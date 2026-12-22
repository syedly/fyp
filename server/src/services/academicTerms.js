/**
 * The university's two-semester year, in one place.
 *   Fall   = code F, standard months September → January   (Fall 2027 = F27, academic year 2027–2028)
 *   Spring = code S, standard months February → June       (Spring 2028 = S28, same academic year)
 * The standard months are configured in System Settings (termCalendar). A term is one occurrence of Fall or Spring;
 * its AcademicSession id is the code + the last two digits of its start year (F27, S28). Past terms are never changed.
 */
const { getSettings } = require('./settings');

const SEASONS = ['Fall', 'Spring'];
const LETTER = { Fall: 'F', Spring: 'S' };
const yy = (n) => String(Number(n) % 100).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

/** F27 / S28 and the display name for a season and the calendar year it starts in. */
function identity(season, year) {
  const y = Number(year);
  const startYear = season === 'Fall' ? y : y - 1;
  return {
    sessionId: `${LETTER[season]}${yy(y)}`,
    name: `${season} ${y}`,
    code: LETTER[season],
    startYear,
    academicYear: `${startYear}–${startYear + 1}`,
  };
}

/** Standard start and end dates of a term (from System Settings; the end falls in the next year when it is an earlier month). */
async function datesFor(season, year, settings = null) {
  const cal = ((settings || await getSettings()).termCalendar || {})[season.toLowerCase()] || {};
  const d = season === 'Fall'
    ? { startMonth: 9, startDay: 1, endMonth: 1, endDay: 31, ...cal }
    : { startMonth: 2, startDay: 1, endMonth: 6, endDay: 30, ...cal };
  const y = Number(year);
  const endYear = d.endMonth < d.startMonth ? y + 1 : y;
  const clamp = (yr, m, day) => Math.min(day, lastDay(yr, m));
  return {
    startDate: new Date(Date.UTC(y, d.startMonth - 1, clamp(y, d.startMonth, d.startDay))),
    endDate: new Date(Date.UTC(endYear, d.endMonth - 1, clamp(endYear, d.endMonth, d.endDay))),
  };
}

/** The term after this one: Fall 2027 → Spring 2028, Spring 2028 → Fall 2028. */
function nextOf({ season, year }) {
  return season === 'Fall' ? { season: 'Spring', year: Number(year) + 1 } : { season: 'Fall', year: Number(year) };
}

/** The year a Spring/Fall term starts in, from an academic-year start (older callers): Spring belongs to the next calendar year. */
const yearFromAcademic = (season, startYear) => (season === 'Fall' ? Number(startYear) : Number(startYear) + 1);

module.exports = { SEASONS, LETTER, identity, datesFor, nextOf, yearFromAcademic };
