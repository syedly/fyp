/**
 * Feham timetable rules. Times are minutes after midnight; days follow Date#getDay (0 = Sunday).
 * - Regular shift: Monday–Saturday, Slot 1 9:00–12:00 (break 10:30–11:00), Slot 2 12:30–3:30 (break 1:30–2:00).
 * - Weekend shift: Saturday–Sunday, Slot 1 9:00–2:00, Slot 2 3:00–8:00.
 * A class normally takes one whole slot, and its room belongs to it until the slot is over. The timetable office may give
 * a class its own time instead (slot key CUSTOM): the room, teacher and section are then held for exactly that time, and
 * every other class is checked against it. Automatic placing uses the slots only.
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
/** The admin's own time: between 8:00 AM and 9:00 PM, one to five hours long. */
const CUSTOM = 'CUSTOM';
const OWN_TIME = { start: 480, end: 1260, min: 60, max: 300 };
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const slotOf = (shift, key) => SHIFTS[shift]?.slots.find((s) => s.key === key) || null;

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function clock(m) {
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}
/** Why a start and end cannot be a class of its own time, or null. */
function ownTimeProblem(start, end) {
  const [a, b] = [Number(start), Number(end)];
  if (!Number.isInteger(a) || !Number.isInteger(b) || b <= a) return 'Choose a start time and a duration';
  if (a < OWN_TIME.start || b > OWN_TIME.end) return `Classes run between ${clock(OWN_TIME.start)} and ${clock(OWN_TIME.end)}`;
  if (b - a < OWN_TIME.min || b - a > OWN_TIME.max) return `A class lasts ${OWN_TIME.min / 60} to ${OWN_TIME.max / 60} hours`;
  return null;
}
const slotTimes = (slots) => slots.map((s) => `${clock(s.start)}–${clock(s.end)}`).join(' or ');
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

module.exports = { SHIFTS, CUSTOM, OWN_TIME, DAY_NAMES, ownTimeProblem, slotOf, slotTimes, hhmm, clock, overlaps };
