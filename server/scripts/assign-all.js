/**
 * One-off: every course of every degree gets a teacher.
 *
 * 1. In the main term (the running term with the most sections, or --term "Spring 2028"), every program semester that
 *    has no section yet is opened ("BSCS Sem 3") with its curriculum courses (services/timetableAutopilot.openSemesters).
 * 2. In every running term, each live course without a teacher gets the best available eligible one
 *    (timetableAutopilot.assignMissingTeachers: department / faculty fit, specialties, workload limit kept).
 * The same code as the timetable's Autopilot button. Nothing is scheduled or published.
 *
 *   node scripts/assign-all.js           # dry run: prints what would be opened and how many courses lack a teacher
 *   node scripts/assign-all.js --apply   # does it
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');
const { resolveMongoUri } = require('../src/config/db');
const User = require('../src/models/User');
const DegreeProgram = require('../src/models/DegreeProgram');
const ClassSection = require('../src/models/ClassSection');
const CourseOffering = require('../src/models/CourseOffering');
const ProgramCourse = require('../src/models/ProgramCourse');
const { currentSemesters } = require('../src/services/autoEnroll');
const autopilot = require('../src/services/timetableAutopilot');

const APPLY = process.argv.includes('--apply');
const termArg = (() => { const i = process.argv.indexOf('--term'); return i > 0 ? process.argv[i + 1] : null; })();

(async () => {
  await mongoose.connect(await resolveMongoUri());
  const actor = await User.findOne({ role: 'Admin', adminType: 'SuperAdmin' });
  const terms = await currentSemesters();
  if (!terms.length) throw new Error('No running term');
  const counts = await Promise.all(terms.map((s) => ClassSection.countDocuments({ semesterId: s._id, status: 'Active' })));
  const main = termArg ? terms.find((s) => s.name === termArg) : terms[counts.indexOf(Math.max(...counts))];
  if (!main) throw new Error(`Term ${termArg} is not running`);
  const programs = await DegreeProgram.find({ status: 'Active' }).sort({ code: 1 }).lean();
  console.log(`Terms: ${terms.map((s) => s.name).join(', ')}; semesters are opened in ${main.name}.${APPLY ? '' : ' Dry run (add --apply).'}`);

  let opened = 0;
  let assigned = 0;
  const left = [];
  for (const program of programs) {
    const have = new Set((await ClassSection.find({ programId: program._id, semesterId: main._id, status: 'Active' }).distinct('semesterNumber')).map(Number));
    const withCourses = new Set((await ProgramCourse.find({ programId: program._id, status: 'Active' }).distinct('semesterNumber')).map(Number));
    const empty = Array.from({ length: program.totalSemesters || 8 }, (_, i) => i + 1).filter((n) => !have.has(n) && withCourses.has(n));
    if (!APPLY) {
      const missing = await CourseOffering.countDocuments({ programId: program._id, status: { $in: ['Planned', 'Active'] }, teacherId: null });
      console.log(`  ${program.code}: open semester ${empty.join(', ') || '—'}; ${missing} live course(s) without a teacher now`);
      continue;
    }
    const t0 = Date.now();
    const o = empty.length ? await autopilot.openSemesters({ program, semester: main, numbers: empty, by: actor._id }) : { opened: [] };
    opened += o.opened.length;
    let line = `  ${program.code}: opened ${o.opened.map((x) => `${x.section.name} (${x.courses})`).join(', ') || '—'}`;
    for (const term of terms) {
      // eslint-disable-next-line no-await-in-loop
      const r = await autopilot.assignMissingTeachers({ programId: program._id, semesterId: term._id, actor });
      assigned += r.assigned.length;
      left.push(...r.unassigned.map((u) => ({ ...u, program: program.code, term: term.name })));
      if (r.checked) line += `; ${term.name}: ${r.assigned.length}/${r.checked} assigned`;
    }
    console.log(`${line} [${Math.round((Date.now() - t0) / 1000)}s]`);
  }
  if (APPLY) {
    console.log(`Done: ${opened} semester section(s) opened, ${assigned} teacher(s) assigned, ${left.length} course(s) still without a teacher.`);
    for (const u of left) console.log(`  left: ${u.program} ${u.term} ${u.code} ${u.title} (${u.section}): ${u.reason}`);
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
