/**
 * One-off: a timetable for every degree in every running term.
 *
 *   node scripts/timetable-all.js              # dry run: how many classes each degree still needs
 *   node scripts/timetable-all.js --generate   # Auto-generate for each degree (merges one teacher's classes of the
 *                                              # same course, then places the rest). Drafts only: nobody sees them.
 *   node scripts/timetable-all.js --check      # looks for clashes and full rooms in the timetable
 *   node scripts/timetable-all.js --publish    # checks, then publishes every draft and notifies each person once
 *
 * The same code as the Auto-generate and Publish buttons, run as the Super Admin. Classes that already have a time are
 * not moved. --generate can be run again: it continues with what is still missing.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');
const { resolveMongoUri } = require('../src/config/db');
const User = require('../src/models/User');
const DegreeProgram = require('../src/models/DegreeProgram');
const CourseOffering = require('../src/models/CourseOffering');
const ClassSchedule = require('../src/models/ClassSchedule');
const CourseEnrollment = require('../src/models/CourseEnrollment');
// The server loads every model at start; populate needs them here too.
const MODELS = path.join(__dirname, '..', 'src', 'models');
for (const file of fs.readdirSync(MODELS)) if (file.endsWith('.js')) require(path.join(MODELS, file));
const { currentSemesters } = require('../src/services/autoEnroll');
const tt = require('../src/services/timetable');
const controller = require('../src/controllers/timetableController');

const has = (flag) => process.argv.includes(flag);
const LIVE = { $in: ['Planned', 'Active'] };

/** Calls a timetable handler the way its route does and returns its answer. */
async function run(handler, actor, body) {
  let status = 200;
  let data;
  const res = { status(s) { status = s; return res; }, json(d) { data = d; return res; } };
  const req = { body, query: {}, params: {}, user: { sub: String(actor._id), role: 'Admin' }, authUser: actor, adminUser: actor, app: { get: () => null } };
  await handler(req, res, (err) => { throw err; });
  if (status >= 400) throw new Error(`${status} ${JSON.stringify(data)}`);
  return data;
}

/**
 * Two weekly classes at the same time that share a room, a teacher, a section or a student, and rooms smaller than the class.
 * `blocking` holds the problems that involve a draft; one between classes published earlier is only reported.
 */
async function problems(term) {
  const [bookings, rooms] = await Promise.all([tt.weeklyBookings(term), tt.activeRooms()]);
  const roomOf = new Map(rooms.map((r) => [String(r._id), r]));
  const drafts = new Set((await ClassSchedule.find({ semesterId: term._id, published: false }).distinct('_id')).map(String));
  const out = [];
  const blocking = [];
  const add = (text, ...classes) => {
    const draft = classes.some((c) => drafts.has(c.id));
    out.push(`${text}${draft ? '' : ' (published earlier)'}`);
    if (draft) blocking.push(text);
  };
  const regular = bookings.filter((b) => b.kind === 'regular');
  const studentsOf = new Map();
  for (const e of await CourseEnrollment.find({ status: 'Enrolled' }).select('offeringId studentId').lean()) {
    const k = String(e.offeringId);
    if (!studentsOf.has(k)) studentsOf.set(k, new Set());
    studentsOf.get(k).add(String(e.studentId));
  }
  const students = regular.map((b) => new Set([b.offeringId, ...b.memberIds].flatMap((id) => [...(studentsOf.get(id) || [])])));
  for (let i = 0; i < regular.length; i += 1) {
    const a = regular[i];
    if (!roomOf.has(String(a.roomId))) add(`${a.label}: no active room`, a);
    for (let j = i + 1; j < regular.length; j += 1) {
      const b = regular[j];
      if (a.day !== b.day || a.startMin >= b.endMin || b.startMin >= a.endMin) continue;
      const share = (x, y) => (x || []).some((v) => (y || []).map(String).includes(String(v)));
      if (String(a.roomId) === String(b.roomId)) add(`room ${a.room}: ${a.label} and ${b.label}`, a, b);
      if (share(a.teacherIds, b.teacherIds)) add(`teacher: ${a.label} and ${b.label}`, a, b);
      if (share(a.sectionIds, b.sectionIds)) add(`section: ${a.label} and ${b.label}`, a, b);
      if ([...students[i]].some((s) => students[j].has(s))) add(`student: ${a.label} and ${b.label}`, a, b);
    }
  }
  const sized = await Promise.all(regular.map(async (b) => ({ b, ctx: await tt.offeringContext(b.offeringId) })));
  for (const { b, ctx } of sized) {
    const room = roomOf.get(String(b.roomId));
    if (room && ctx && room.capacity < ctx.size) add(`room ${b.room} seats ${room.capacity}, ${b.label} has ${ctx.size} students`, b);
  }
  return { classes: regular.length, drafts: drafts.size, out, blocking };
}

(async () => {
  await mongoose.connect(await resolveMongoUri());
  const actor = await User.findOne({ role: 'Admin', adminType: 'SuperAdmin' });
  const terms = await currentSemesters();
  const programs = await DegreeProgram.find({ status: 'Active' }).sort({ code: 1 }).lean();
  console.log(`Database ${mongoose.connection.db.databaseName}; terms: ${terms.map((t) => t.name).join(', ')}`);

  for (const term of terms) {
    for (const program of programs) {
      if (has('--generate')) {
        const t0 = Date.now();
        const r = await run(controller.autoGenerate, actor, { semesterId: String(term._id), programId: String(program._id) });
        console.log(`  ${term.name} ${program.code}: ${r.scheduled.length} placed, ${r.merges.merged.length} merged, ${r.skipped.length} skipped [${Math.round((Date.now() - t0) / 1000)}s]`);
        for (const s of [...r.skipped.map((x) => `${x.label} (${x.sections}): ${x.reason}`), ...r.merges.skipped.map((x) => `merge ${x.course.code}: ${x.reason}`)]) console.log(`    ${s}`);
      } else if (!has('--check') && !has('--publish')) {
        const ids = await CourseOffering.find({ semesterId: term._id, programId: program._id, status: LIVE }).distinct('_id');
        const placed = await ClassSchedule.countDocuments({ offeringId: { $in: ids } });
        if (ids.length) console.log(`  ${term.name} ${program.code}: ${ids.length} courses, ${placed} with a class time`);
      }
    }
  }

  let bad = 0;
  if (has('--generate') || has('--check') || has('--publish')) {
    for (const term of terms) {
      const p = await problems(term);
      bad += p.blocking.length;
      console.log(`Check ${term.name}: ${p.classes} weekly classes (${p.drafts} drafts), ${p.out.length} problem(s), ${p.blocking.length} in drafts`);
      for (const line of p.out.slice(0, 20)) console.log(`    ${line}`);
    }
  }
  if (has('--publish')) {
    if (bad) throw new Error('Not published: solve the problems of the drafts first');
    const r = await run(controller.publishSchedule, actor, {});
    console.log(`Published ${r.published} class(es); ${r.notified || 0} people notified. ${r.message || ''}`);
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
