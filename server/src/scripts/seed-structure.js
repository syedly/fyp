/**
 * Loads the Feham academic structure (scripts/data/fehamStructure.js): faculties, departments, degree programs,
 * catalog courses and each program's semester-wise curriculum. Idempotent: existing records (matched by code) are kept.
 *
 * Course rules:
 * - A title used by several programs is ONE catalog course (so it can be offered as a merged class).
 *   Titles used in two or more faculties are General Education (code GEN-…), owned by the first department listing them.
 * - Electives, Final Year Projects, the Final Research Project and Internships are per program (their content differs).
 * - Codes: <owner department>-<first semester><2-digit number>, e.g. CS-101 Programming Fundamentals.
 */
const mongoose = require('mongoose');
const { runSeed } = require('./seedUtils');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const ProgramCourse = require('../models/ProgramCourse');
const Classroom = require('../models/Classroom');
const STRUCTURE = require('./data/fehamStructure');

const PER_PROGRAM = /^(elective|final year project|final research project|internship)/i;
const UNIVERSITY_REQUIRED = /^(islamic studies|pakistan studies)$/i;
const key = (title) => title.trim().toLowerCase().replace(/\s+/g, ' ');

/** Plans every catalog course once: owner department, code, type and the programs/semesters that use it. */
function planCourses() {
  const courses = new Map(); // courseKey -> plan
  const faculties = new Map(); // title key -> set of faculty codes
  for (const fac of STRUCTURE) {
    for (const dep of fac.departments) {
      dep.semesters.forEach((titles) => titles.forEach((title) => {
        if (PER_PROGRAM.test(title)) return;
        if (!faculties.has(key(title))) faculties.set(key(title), new Set());
        faculties.get(key(title)).add(fac.code);
      }));
    }
  }
  const seq = new Map(); // "<prefix>-<semester>" -> next number
  const nextCode = (prefix, semester) => {
    const k = `${prefix}-${semester}`;
    const n = (seq.get(k) || 0) + 1;
    seq.set(k, n);
    return `${prefix}-${semester}${String(n).padStart(2, '0')}`;
  };
  for (const fac of STRUCTURE) {
    for (const dep of fac.departments) {
      dep.semesters.forEach((titles, i) => titles.forEach((title) => {
        const semester = i + 1;
        const perProgram = PER_PROGRAM.test(title);
        const k = perProgram ? `${dep.program.code}:${key(title)}` : key(title);
        if (!courses.has(k)) {
          const general = !perProgram && faculties.get(key(title)).size > 1;
          const type = /^elective/i.test(title) ? 'Elective' : UNIVERSITY_REQUIRED.test(title) ? 'University Required' : general ? 'General Education' : 'Core';
          courses.set(k, {
            title, type, faculty: fac.code, department: dep.code,
            code: nextCode(general ? 'GEN' : perProgram ? dep.program.code : dep.code, semester), uses: [],
          });
        }
        courses.get(k).uses.push({ program: dep.program.code, semester, order: titles.indexOf(title) });
      }));
    }
  }
  return [...courses.values()];
}

/**
 * The 50 classrooms: floor F has rooms FC1..FC10 (1C1..5C10). Capacities are 25-50 seats, drawn from a fixed-seed
 * generator so every run (and every machine) gets the same rooms.
 */
function planClassrooms() {
  let seed = 20261216;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const rooms = [];
  for (let n = 1; n <= 10; n += 1) {
    for (let floor = 1; floor <= 5; floor += 1) {
      const capacity = 25 + Math.floor(rand() * 26);
      rooms.push({
        roomNumber: `${floor}C${n}`, building: 'Main Block', floor, capacity, status: 'Active',
        facilities: ['Whiteboard', 'Multimedia projector', ...(capacity >= 40 ? ['Air conditioning'] : [])],
      });
    }
  }
  return rooms;
}

async function seedStructure() {
  const counts = { faculties: 0, departments: 0, programs: 0, courses: 0, curriculum: 0, classrooms: 0, classroomsResized: 0 };
  const ids = { faculty: {}, department: {}, program: {} };
  const keep = async (Model, filter, doc, counter) => {
    const res = await Model.findOneAndUpdate(filter, { $setOnInsert: doc }, { upsert: true, returnDocument: 'after', includeResultMetadata: true, runValidators: true, setDefaultsOnInsert: true });
    if (!res.lastErrorObject.updatedExisting) counts[counter] += 1;
    return res.value;
  };

  for (const fac of STRUCTURE) {
    const f = await keep(AcademicFaculty, { code: fac.code }, { facultyId: `FAC-${fac.code}`, name: fac.name, code: fac.code, status: 'Active' }, 'faculties');
    ids.faculty[fac.code] = f._id;
    for (const dep of fac.departments) {
      const d = await keep(Department, { facultyId: f._id, code: dep.code }, { departmentId: `DEP-${dep.code}`, name: dep.name, code: dep.code, facultyId: f._id, status: 'Active' }, 'departments');
      ids.department[dep.code] = d._id;
      const p = await keep(DegreeProgram, { departmentId: d._id, code: dep.program.code }, {
        programId: `PRG-${dep.program.code}`, name: dep.program.name, code: dep.program.code, departmentId: d._id,
        degreeLevel: 'BS', durationYears: 4, totalSemesters: dep.semesters.length, status: 'Active',
      }, 'programs');
      ids.program[dep.program.code] = p._id;
    }
  }

  for (const c of planCourses()) {
    const first = c.uses[0];
    const course = await keep(CatalogCourse, { code: c.code }, {
      courseId: `CRS-${c.code}`, code: c.code, title: c.title, courseType: c.type, category: c.type === 'Core' ? 'General' : c.type,
      facultyId: ids.faculty[c.faculty], departmentId: ids.department[c.department], programIds: [...new Set(c.uses.map((u) => String(ids.program[u.program])))],
      recommendedSemester: first.semester, creditHours: 3, theoryCreditHours: 3, labCreditHours: 0, status: 'Active',
    }, 'courses');
    for (const u of c.uses) {
      await keep(ProgramCourse, { programId: ids.program[u.program], catalogCourseId: course._id }, {
        programId: ids.program[u.program], catalogCourseId: course._id, semesterNumber: u.semester, courseType: c.type, sortOrder: u.order, status: 'Active',
      }, 'curriculum');
    }
  }

  for (const room of planClassrooms()) {
    const saved = await keep(Classroom, { roomNumber: room.roomNumber }, room, 'classrooms');
    // Rooms seeded under the old 15-25 rule move to the planned 25-50 seats (other edits are kept).
    if (saved && (saved.capacity < 25 || saved.capacity > 50)) {
      await Classroom.updateOne({ _id: saved._id }, { $set: { capacity: room.capacity, facilities: room.facilities } });
      counts.classroomsResized += 1;
    }
  }
  // Any other room outside the range is clamped to it.
  const low = await Classroom.updateMany({ capacity: mongoose.trusted({ $lt: 25 }) }, { $set: { capacity: 25 } });
  const high = await Classroom.updateMany({ capacity: mongoose.trusted({ $gt: 50 }) }, { $set: { capacity: 50 } });
  counts.classroomsResized += low.modifiedCount + high.modifiedCount;

  console.log('Created (existing records are kept):');
  console.table(counts);
  console.log(`Structure: ${STRUCTURE.length} faculties, ${STRUCTURE.reduce((n, f) => n + f.departments.length, 0)} departments/programs, ${planCourses().length} catalog courses.`);
  console.log('Next: create an academic session and semester (term), class sections, teachers and students from the dashboard.');
}

if (require.main === module) runSeed('seed the Feham academic structure', seedStructure);

module.exports = { planCourses, planClassrooms, seedStructure };
