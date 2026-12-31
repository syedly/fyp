const test = require('node:test');
const assert = require('node:assert/strict');
const { weekly, single, calendarFile } = require('../src/services/ics');

const base = { uid: 'a@feham', stamp: '20280101T000000Z', title: 'CS101 Programming', location: 'Room 1C1, Main Block', day: 2, startMin: 540, endMin: 720, start: '2028-02-02', end: '2028-03-31' };

test('a weekly class starts on its first weekday inside the term and leaves out holidays on that weekday', () => {
  // 2 Feb 2028 is a Wednesday, so the first Tuesday class is 8 Feb.
  const lines = weekly({ ...base, closed: ['2028-02-15', '2028-02-16'] });
  assert.ok(lines.includes('DTSTART;TZID=Asia/Karachi:20280208T090000'));
  assert.ok(lines.includes('DTEND;TZID=Asia/Karachi:20280208T120000'));
  assert.ok(lines.includes('RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20280331T185959Z'));
  assert.ok(lines.includes('EXDATE;TZID=Asia/Karachi:20280215T090000'));
});

test('a class whose weekday never comes inside the term gives no event', () => {
  assert.equal(weekly({ ...base, end: '2028-02-05' }), null);
});

test('text is escaped and long lines are folded at 75 bytes', () => {
  const file = calendarFile('T', [null, single({ uid: 'b@feham', stamp: base.stamp, title: `Lab; part 1, ${'ü'.repeat(60)}`, date: '2028-02-08', startMin: 600, endMin: 660 })]);
  assert.match(file, /SUMMARY:Lab\\; part 1\\, /);
  assert.ok(file.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.ok(file.replace(/\r\n /g, '').includes('ü'.repeat(60)));
  assert.equal((file.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(file.indexOf('BEGIN:VTIMEZONE') < file.indexOf('BEGIN:VEVENT'));
});
