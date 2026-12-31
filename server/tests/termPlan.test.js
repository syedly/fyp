const test = require('node:test');
const assert = require('node:assert');
const { termPlan, planView, classDates, weekOf, noClass, blockedDay, stageOf, examDateProblem } = require('../src/services/termPlan');

const day = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const FALL = { startDate: day('2027-09-01'), endDate: day('2028-01-31'), totalWeeks: 14, midtermEndWeek: 7 };

test('7 classes, midterm week, 7 classes, final week; every weekday gets exactly 14 dates', () => {
  const p = planView(FALL);
  assert.deepStrictEqual(p.midterm, { start: '2027-10-20', end: '2027-10-26', planned: true });
  assert.deepStrictEqual(p.final, { start: '2027-12-15', end: '2027-12-21', planned: true });
  assert.strictEqual(p.classesEnd, '2027-12-14');
  assert.deepStrictEqual(p.problems, []);
  for (let d = 0; d < 7; d += 1) {
    const c = classDates(FALL, d);
    assert.strictEqual(c.length, 14);
    assert.ok(c.every((x) => x.date.getUTCDay() === d && !x.lost));
    assert.ok(c.slice(0, 7).every((x) => iso(x.date) < p.midterm.start));
    assert.ok(c.slice(7).every((x) => iso(x.date) > p.midterm.end && iso(x.date) < p.final.start));
  }
});

test('the exam dates of the term move class 8, and a break before late exams has no classes', () => {
  const s = { ...FALL, midtermExamStart: day('2027-11-01'), midtermExamEnd: day('2027-11-10') };
  const tue = classDates(s, 2).map((c) => iso(c.date));
  assert.strictEqual(tue[6], '2027-10-19');
  assert.strictEqual(tue[7], '2027-11-16');
  assert.strictEqual(noClass(s, day('2027-10-26')).outside, true);
  assert.strictEqual(noClass(s, day('2027-11-02')).type, 'Midterm exams');
  assert.match(planView(s).notes[0], /12 day\(s\) without classes/);
  assert.strictEqual(weekOf(s, day('2027-11-16')).week, 8);
  // Rooms stay reserved on days that could become teaching days when the exam dates move; set exam dates free them.
  assert.strictEqual(blockedDay(FALL, day('2027-10-21')), null);
  assert.strictEqual(blockedDay(s, day('2027-10-26')), null);
  assert.strictEqual(blockedDay(s, day('2027-11-02')).type, 'Midterm exams');
});

test('exams before their classes are over are refused; a short term is only reported', () => {
  assert.strictEqual(examDateProblem({ ...FALL, midtermExamStart: day('2027-10-19') }).code, 'MIDTERM_TOO_EARLY');
  assert.strictEqual(examDateProblem({ ...FALL, midtermExamStart: day('2027-10-20') }), null);
  assert.strictEqual(examDateProblem({ ...FALL, finalExamStart: day('2027-12-14') }).code, 'FINAL_TOO_EARLY');
  assert.strictEqual(examDateProblem({ ...FALL, endDate: day('2027-12-01') }), null);
  assert.strictEqual(termPlan({ ...FALL, endDate: day('2027-12-01') }).problems[0].code, 'TERM_TOO_SHORT');
});

test('a holiday loses its class but keeps the numbering; nothing is held before week 1 or after week 14', () => {
  const s = { ...FALL, holidays: [{ date: day('2027-09-06'), name: 'Defence Day' }] };
  const mon = classDates(s, 1);
  assert.match(mon[0].lost, /Defence Day/);
  assert.strictEqual(mon.length, 14);
  assert.strictEqual(weekOf(s, day('2027-08-31')), null);
  assert.strictEqual(weekOf(s, day('2027-12-22')), null);
  assert.match(stageOf(s, day('2027-08-31')), /starts 1 Sept? 2027/);
  assert.match(stageOf(s, day('2027-10-21')), /Midterm exams/);
});

test('the office sets when classes begin and when classes 8–14 begin; both halves stay 7 classes', () => {
  const s = { ...FALL, classesStart: day('2027-09-13'), finalClassesStart: day('2027-11-15') };
  const p = planView(s);
  assert.deepStrictEqual(p.problems, []);
  assert.strictEqual(p.midterm.start, '2027-11-01');
  const mon = classDates(s, 1).map((c) => iso(c.date));
  assert.strictEqual(mon.length, 14);
  assert.strictEqual(mon[0], '2027-09-13');
  assert.strictEqual(mon[6], '2027-10-25');
  assert.strictEqual(mon[7], '2027-11-15');
  assert.strictEqual(mon[13], '2027-12-27');
  assert.strictEqual(p.classesEnd, '2028-01-02');
});

test('classes before the term, or a second half inside the midterm exams, are refused', () => {
  assert.strictEqual(examDateProblem({ ...FALL, classesStart: day('2027-08-30') }).code, 'CLASSES_BEFORE_TERM');
  assert.strictEqual(examDateProblem({ ...FALL, finalClassesStart: day('2027-10-26') }).code, 'SECOND_HALF_TOO_EARLY');
  assert.strictEqual(examDateProblem({ ...FALL, finalClassesStart: day('2027-10-27') }), null);
});
