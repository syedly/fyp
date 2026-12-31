/**
 * A calendar file (iCalendar, RFC 5545) for Google Calendar, Outlook and phones.
 * Class times name the university's time zone: Google reads a subscribed calendar without one as UTC, so a 9:00 class
 * would show at 14:00.
 */
const { DAY_NAMES } = require('../constants/timetable');

const DAY_MS = 86400000;
const ZONE = 'Asia/Karachi'; // UTC+5 all year, no summer time
const ZONE_MS = 5 * 3600000;
const ZONE_LINES = ['BEGIN:VTIMEZONE', `TZID:${ZONE}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0500', 'TZOFFSETTO:+0500', 'TZNAME:PKT', 'END:STANDARD', 'END:VTIMEZONE'];
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => new Date(d).toISOString().slice(0, 10).replace(/-/g, '');
const local = (d, min) => `${dayKey(d)}T${pad(Math.floor(min / 60))}${pad(min % 60)}00`;
const utc = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);

/** Lines are at most 75 bytes; a longer one continues on the next line after a space. */
function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const event = (lines) => ['BEGIN:VEVENT', ...lines.filter(Boolean), 'END:VEVENT'];

/** A class that repeats every week from `start` to `end`, except on the closed days. Null when it never meets. */
function weekly({ uid, title, location, description, day, startMin, endMin, start, end, closed = [], stamp }) {
  const from = new Date(`${new Date(start).toISOString().slice(0, 10)}T00:00:00Z`);
  const first = new Date(from.getTime() + ((day - from.getUTCDay() + 7) % 7) * DAY_MS);
  if (first > new Date(end)) return null;
  const skip = [...new Set(closed.map((d) => new Date(d)).filter((d) => d.getUTCDay() === day && d >= first && d <= new Date(end)).map((d) => local(d, startMin)))];
  return event([
    `UID:${uid}`, `DTSTAMP:${stamp}`, `DTSTART;TZID=${ZONE}:${local(first, startMin)}`, `DTEND;TZID=${ZONE}:${local(first, endMin)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${DAY_NAMES[day].slice(0, 2).toUpperCase()};UNTIL=${utc(new Date(`${new Date(end).toISOString().slice(0, 10)}T23:59:59Z`).getTime() - ZONE_MS)}`,
    skip.length && `EXDATE;TZID=${ZONE}:${skip.join(',')}`,
    `SUMMARY:${esc(title)}`, location && `LOCATION:${esc(location)}`, description && `DESCRIPTION:${esc(description)}`,
  ]);
}
const single = ({ uid, title, location, description, date, startMin, endMin, startsAt, endsAt, stamp }) => event([
  `UID:${uid}`, `DTSTAMP:${stamp}`,
  startsAt ? `DTSTART:${utc(startsAt)}` : `DTSTART;TZID=${ZONE}:${local(date, startMin)}`,
  startsAt ? `DTEND:${utc(endsAt)}` : `DTEND;TZID=${ZONE}:${local(date, endMin)}`,
  `SUMMARY:${esc(title)}`, location && `LOCATION:${esc(location)}`, description && `DESCRIPTION:${esc(description)}`,
]);

/** events: arrays of lines from weekly() / single() (nulls are skipped). */
function calendarFile(name, events) {
  return `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Feham//Student timetable//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`, `X-WR-TIMEZONE:${ZONE}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', ...ZONE_LINES,
    ...events.filter(Boolean).flat(), 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
}

module.exports = { weekly, single, calendarFile, utc };
