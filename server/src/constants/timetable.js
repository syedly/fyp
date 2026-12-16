/**
 * Feham timetable rules (spec v2, Phase 9). Times are minutes after midnight; days follow Date#getDay (0 = Sunday).
 * - Regular shift: Monday–Saturday, Slot 1 9:00–12:00 (break 10:30–11:00), Slot 2 12:30–3:30 (break 1:30–2:00).
 * - Weekend shift: Saturday–Sunday, Slot 1 9:00–2:00, Slot 2 3:00–8:00.
 * A regular class takes one whole slot once a week; makeup classes may use any time inside the teaching day.
 */
const SHIFTS = {
  Regular: {
    days: [1, 2, 3, 4, 5, 6],
    slots: [
      { key: 'R1', label: 'Slot 1', start: 540, end: 720, breakStart: 630, breakEnd: 660 },
      { key: 'R2', label: 'Slot 2', start: 750, end: 930, breakStart: 810, breakEnd: 840 },
    ],
  },
  Weekend: {
    days: [6, 0],
    slots: [
      { key: 'W1', label: 'Slot 1', start: 540, end: 840 },
      { key: 'W2', label: 'Slot 2', start: 900, end: 1200 },
    ],
  },
};
const SHIFT_NAMES = Object.keys(SHIFTS);
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Earliest start and latest end of any class (makeup classes included). */
const DAY_START = 480; // 8:00
const DAY_END = 1260; // 21:00

/** Common makeup blocks offered by the availability grid (the admin may still type any other time). */
function makeupBlocks(shift) {
  const out = [];
  for (const s of SHIFTS[shift].slots) {
    if (s.breakStart) {
      out.push({ key: `${s.key}a`, label: `${s.label} · first part`, start: s.start, end: s.breakStart });
      out.push({ key: `${s.key}b`, label: `${s.label} · second part`, start: s.breakEnd, end: s.end });
    }
    out.push({ key: s.key, label: `${s.label} (full)`, start: s.start, end: s.end });
  }
  return out;
}

const slotOf = (shift, key) => SHIFTS[shift]?.slots.find((s) => s.key === key) || null;
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function clock(m) {
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

module.exports = { SHIFTS, SHIFT_NAMES, DAY_NAMES, DAY_START, DAY_END, makeupBlocks, slotOf, hhmm, clock, overlaps };
