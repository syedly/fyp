/**
 * One-off: one section per program semester. Every active section of the same program, term, program semester and
 * shift is joined into the first one (BSCS-1B → BSCS-1A) with services/sectionSplit.joinSections, the same code the
 * admin's "Join" button uses. Courses both sections took are taught once from then on; the joined section's copies
 * are cancelled and kept with their lectures, quizzes and marks.
 *
 *   node scripts/one-section.js           # dry run: prints the plan, changes nothing
 *   node scripts/one-section.js --apply   # joins the sections
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');
const { resolveMongoUri } = require('../src/config/db');
const ClassSection = require('../src/models/ClassSection');
const User = require('../src/models/User');
require('../src/models/DegreeProgram');
require('../src/models/Semester');
const { joinSections } = require('../src/services/sectionSplit');

const APPLY = process.argv.includes('--apply');

(async () => {
  await mongoose.connect(await resolveMongoUri());
  const actor = await User.findOne({ role: 'Admin', adminType: 'SuperAdmin' }).lean();
  const sections = await ClassSection.find({ status: 'Active' }).populate('programId', 'code').populate('semesterId', 'name').sort({ name: 1 }).lean();
  const groups = new Map();
  for (const s of sections) {
    const k = [s.programId?._id, s.semesterId?._id, s.semesterNumber || 1, s.shift || 'Regular'].join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const plan = [...groups.values()].filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));
  const studentsOf = async (s) => User.countDocuments({ role: 'Student', sectionId: s._id });
  console.log(`${sections.length} active sections; ${plan.length} program semester(s) have more than one.${APPLY ? '' : ' Dry run (add --apply to join).'}`);
  let joined = 0;
  for (const [target, ...rest] of plan) {
    for (const source of rest) {
      const line = `${source.semesterId?.name} · ${source.name} (${await studentsOf(source)}) → ${target.name} (${await studentsOf(target)})`;
      if (!APPLY) { console.log(`  would join ${line}`); continue; }
      const started = Date.now();
      const r = await joinSections({ sourceId: source._id, targetId: target._id, actor });
      joined += 1;
      console.log(`  joined ${line}: ${r.students} students, ${r.coursesJoined} course(s) taught once, ${r.coursesMoved} moved, ${r.slotsRemoved} slot(s) removed, section ${r.removed.archived ? 'archived' : 'removed'} (${Date.now() - started} ms)`);
    }
  }
  if (APPLY) console.log(`Done: ${joined} section(s) joined.`);
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
