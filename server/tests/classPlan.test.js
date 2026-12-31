const test = require('node:test');
const assert = require('node:assert');
const { summaryOf, classState } = require('../src/services/classPlan');

const day = (s) => new Date(`${s}T00:00:00Z`);
const today = '2027-10-10';
const state = (date, over = {}) => classState({ date: day(date) }, { held: false, record: null, today, ...over });

test('a class counts as completed only when its register was submitted', () => {
  assert.strictEqual(state('2027-10-04', { held: true }).state, 'Completed');
  assert.deepStrictEqual(state('2027-10-04'), { state: 'Scheduled', notMarked: true });
  assert.deepStrictEqual(state('2027-10-10'), { state: 'Scheduled', today: true });
  assert.deepStrictEqual(state('2027-10-18'), { state: 'Scheduled' });
  const missed = state('2027-10-04', { record: { _id: 'm', kind: 'Holiday', reason: 'Eid', status: 'Makeup Required' } });
  assert.strictEqual(missed.state, 'Holiday');
  assert.strictEqual(missed.makeup, 'Makeup Required');
});

test('8 of 14 = 57.14%; cancelled classes and their makeups never change the 14', () => {
  const classes = [
    ...Array(8).fill({ state: 'Completed' }),
    { state: 'Holiday', makeup: 'Makeup Completed' }, { state: 'Cancelled', makeup: 'Makeup Scheduled' }, { state: 'Cancelled', makeup: 'Makeup Required' },
    ...Array(3).fill({ state: 'Scheduled' }),
  ];
  const s = summaryOf(14, classes);
  assert.strictEqual(s.percent, 57.14);
  assert.deepStrictEqual([s.total, s.completed, s.cancelled, s.pending], [14, 8, 3, 3]);
  assert.deepStrictEqual(s.makeup, { required: 1, scheduled: 1, completed: 1 });
  assert.strictEqual(s.fulfilled, 9);
  const all = summaryOf(14, [...Array(13).fill({ state: 'Completed' }), { state: 'Holiday', makeup: 'Makeup Completed' }]);
  assert.deepStrictEqual([all.total, all.completed, all.fulfilled], [14, 13, 14]);
  assert.strictEqual(summaryOf(0, []).percent, 0);
});

test('no makeup class in an exam period, whether its dates are set or only planned', () => {
  const { dateProblems } = require('../src/services/timetable');
  const term = { startDate: day('2037-09-01'), endDate: day('2038-01-31'), totalWeeks: 14, midtermEndWeek: 7, holidays: [{ date: day('2037-11-09'), name: 'Iqbal Day' }] };
  const said = (s, d) => dateProblems(s, day(d)).map((p) => p.message).join();
  assert.match(said(term, '2037-10-21'), /Midterm exams: .*planned/);
  assert.match(said({ ...term, midtermExamStart: day('2037-10-26'), midtermExamEnd: day('2037-10-31') }, '2037-10-27'), /Midterm exams/);
  assert.match(said(term, '2037-11-09'), /Iqbal Day/);
  assert.strictEqual(said(term, '2037-11-10'), '');
});
