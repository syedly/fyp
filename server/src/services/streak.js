const assert = require('assert');

const TIME_ZONE = 'Asia/Karachi';
const DAY_MS = 24 * 60 * 60 * 1000;
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

// Calendar day number in Pakistan time (en-CA formats as YYYY-MM-DD).
function karachiDay(date) {
  return Date.parse(dayFormat.format(date)) / DAY_MS;
}

// Streak after an activity at `now`: same day → unchanged, the next day → +1, a gap or no history → 1.
function nextStreak(streak, lastActivityDate, now = new Date()) {
  if (!lastActivityDate) return 1;
  const gap = karachiDay(now) - karachiDay(lastActivityDate);
  if (gap === 0) return Math.max(streak, 1);
  if (gap === 1) return streak + 1;
  return 1;
}

// Self-check (runs once on load): 23:30 and 00:30 Karachi time are different days even though only an hour apart.
assert.strictEqual(nextStreak(4, new Date('2026-11-30T18:30:00Z'), new Date('2026-11-30T19:30:00Z')), 5);
assert.strictEqual(nextStreak(4, new Date('2026-11-30T05:00:00Z'), new Date('2026-11-30T17:00:00Z')), 4);
assert.strictEqual(nextStreak(4, new Date('2026-11-27T05:00:00Z'), new Date('2026-11-30T05:00:00Z')), 1);
assert.strictEqual(nextStreak(0, null), 1);

module.exports = { nextStreak };
