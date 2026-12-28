/**
 * Test teachers for course offering / assignment (npm run seed:teachers).
 * Creates 50 teacher accounts (password: SEED_PASSWORD in server/.env) spread across the active departments. Each signs in with an
 * official email made from their name like any teacher the office adds (middle.first@feham.edu, see
 * services/officialEmail) and has a salary: monthly by designation, or per lecture for visiting teachers. The test
 * teachers are recognised by their employee IDs EMP-DEMO-01…50.
 * already in the database, each with a FacultyMember profile linked to its faculty and department, a designation and
 * specialties taken from that department's catalog courses. Each department gets an even share (the remainder goes to
 * the departments with the most courses), and every third teacher of a department also belongs to a second department of the same faculty. Idempotent: existing accounts are kept.
 *
 *   npm run seed:teachers            create (or keep) the 50 teachers
 *   npm run seed:teachers -- --remove  delete them again (only those with no offering or allocation)
 */
const bcrypt = require('bcryptjs');
const { runSeed, PASSWORD } = require('./seedUtils');
const User = require('../models/User');
const FacultyMember = require('../models/FacultyMember');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const CatalogCourse = require('../models/CatalogCourse');
const CourseOffering = require('../models/CourseOffering');
const CourseAllocation = require('../models/CourseAllocation');

const { officialEmailFor } = require('../services/officialEmail');

const COUNT = 50;
const DEMO_EMP_RE = /^EMP-DEMO-\d{2}$/;
const MIDDLE = {
  Male: ['Ali', 'Hassan', 'Raza', 'Abbas', 'Haider', 'Nawaz', 'Akram', 'Rafiq', 'Saleem', 'Iqbal'],
  Female: ['Noor', 'Gul', 'Bano', 'Rani', 'Naz', 'Jahan', 'Ara', 'Sultana', 'Parveen', 'Shaheen'],
};
// Monthly salary (PKR) by designation; every fifth teacher is visiting and paid per lecture.
const MONTHLY = { Lecturer: 120000, 'Assistant Professor': 180000, 'Associate Professor': 250000, Professor: 350000 };
const PER_LECTURE = 3000;
const FIRST = {
  Male: ['Ahmed', 'Bilal', 'Usman', 'Hamza', 'Faisal', 'Imran', 'Kashif', 'Naveed', 'Saad', 'Tariq', 'Waqas', 'Zeeshan', 'Adeel', 'Junaid', 'Rizwan', 'Shahid', 'Asad', 'Fahad', 'Haris', 'Omer', 'Salman', 'Yasir', 'Kamran', 'Danish', 'Nadeem'],
  Female: ['Ayesha', 'Fatima', 'Hira', 'Maryam', 'Sana', 'Zainab', 'Amna', 'Rabia', 'Saima', 'Nida', 'Mehwish', 'Sadia', 'Iqra', 'Kiran', 'Farah', 'Huma', 'Bushra', 'Anam', 'Sobia', 'Uzma', 'Laiba', 'Noor', 'Areeba', 'Mahnoor', 'Javeria'],
};
const LAST = ['Khan', 'Ahmed', 'Ali', 'Hussain', 'Malik', 'Qureshi', 'Siddiqui', 'Butt', 'Chaudhry', 'Raza', 'Shah', 'Iqbal', 'Sheikh', 'Mirza', 'Abbasi', 'Javed', 'Aslam', 'Nawaz', 'Haider', 'Akhtar'];
const DESIGNATIONS = ['Lecturer', 'Lecturer', 'Assistant Professor', 'Assistant Professor', 'Associate Professor', 'Professor'];
const QUALIFICATION = { Lecturer: 'MS', 'Assistant Professor': 'PhD', 'Associate Professor': 'PhD', Professor: 'PhD' };
const pad = (n) => String(n).padStart(2, '0');

async function remove() {
  const demo = await FacultyMember.find({ employeeId: DEMO_EMP_RE }).select('userId').lean();
  const users = await User.find({ role: 'Teacher', _id: { $in: demo.map((d) => d.userId) } }).select('_id email').lean();
  let removed = 0;
  let kept = 0;
  for (const u of users) {
    const used = await CourseOffering.exists({ teacherId: u._id }) || await CourseAllocation.exists({ teacherId: u._id });
    if (used) { kept += 1; continue; }
    await FacultyMember.deleteOne({ userId: u._id });
    await User.deleteOne({ _id: u._id });
    removed += 1;
  }
  console.log(`Removed ${removed} test teacher(s); kept ${kept} that already teach an offering (cancel those assignments first).`);
}

async function create() {
  const faculties = await AcademicFaculty.find({ status: 'Active' }).select('name').lean();
  const facName = new Map(faculties.map((f) => [String(f._id), f.name]));
  const departments = (await Department.find({ status: 'Active' }).select('name code facultyId').sort({ code: 1 }).lean())
    .filter((d) => facName.has(String(d.facultyId)));
  if (!departments.length) throw new Error('No active departments: load the structure first (npm run seed:structure)');

  // Specialties: titles of each department's own catalog courses (these match the course search used for ranking).
  const courses = await CatalogCourse.find({ status: 'Active', departmentId: { $in: departments.map((d) => d._id) } }).select('title departmentId').lean();
  const titlesOf = new Map();
  for (const c of courses) {
    const k = String(c.departmentId);
    if (!titlesOf.has(k)) titlesOf.set(k, []);
    if (!/^(elective|final year project|final research project|internship)/i.test(c.title)) titlesOf.get(k).push(c.title);
  }

  // An even share per department; the remainder goes to the departments with the most courses.
  const base = Math.floor(COUNT / departments.length);
  const byCourses = [...departments].sort((a, b) => (titlesOf.get(String(b._id))?.length || 0) - (titlesOf.get(String(a._id))?.length || 0));
  const extra = new Set(byCourses.slice(0, COUNT - base * departments.length).map((d) => String(d._id)));
  const share = departments.map((d) => ({ d, n: base + (extra.has(String(d._id)) ? 1 : 0) }));
  const slots = share.flatMap(({ d, n }) => Array.from({ length: n }, (_, k) => ({ dep: d, k })));

  const hash = await bcrypt.hash(PASSWORD, 12);
  const year = new Date().getFullYear();
  let created = 0;
  const logins = [];
  const perDept = new Map();
  for (let i = 1; i <= COUNT; i += 1) {
    const { dep, k: nth } = slots[i - 1];
    const facultyId = String(dep.facultyId);
    const sameFaculty = departments.filter((d) => String(d.facultyId) === facultyId && String(d._id) !== String(dep._id));
    const deps = [dep, ...(nth % 3 === 2 && sameFaculty.length ? [sameFaculty[i % sameFaculty.length]] : [])];
    const gender = i % 2 ? 'Male' : 'Female';
    const first = FIRST[gender][(i * 7) % FIRST[gender].length];
    const middle = MIDDLE[gender][(i * 3) % MIDDLE[gender].length];
    const last = LAST[(i * 3) % LAST.length];
    const designation = DESIGNATIONS[nth % DESIGNATIONS.length];
    const titles = titlesOf.get(String(dep._id)) || [];
    const specialties = [...new Set([0, 1, 2].map((k) => titles[(i + k * 3) % (titles.length || 1)]).filter(Boolean))].map((s) => s.slice(0, 60));
    const employeeId = `EMP-DEMO-${pad(i)}`;
    const name = `${first} ${middle} ${last}`;
    const visiting = i % 5 === 0;
    const salary = visiting
      ? { basis: 'PerLecture', amount: PER_LECTURE, currency: 'PKR' }
      : { basis: 'Monthly', amount: MONTHLY[designation], currency: 'PKR' };

    // Already created (an earlier run): keep it.
    const existing = await FacultyMember.findOne({ employeeId }).select('userId').lean();
    if (existing && await User.exists({ _id: existing.userId })) { perDept.set(dep.name, (perDept.get(dep.name) || 0) + 1); continue; }
    const email = await officialEmailFor('Teacher', { firstName: first, middleName: middle, lastName: last });
    const user = await User.create({ name, email, passwordHash: hash, role: 'Teacher', status: 'Active', mustChangePassword: false, departmentId: dep._id });
    created += 1;
    logins.push(email);
    if (existing) await FacultyMember.deleteOne({ _id: existing._id }); // profile left without its account
    await FacultyMember.create({
      facultyId: `FAC-DEMO-${pad(i)}`,
      employeeId,
      userId: user._id,
      salary,
      displayName: `${designation === 'Lecturer' ? '' : 'Dr. '}${user.name}`,
      status: 'Active',
      personal: { firstName: first, middleName: middle, lastName: last, gender, officialEmail: email },
      professional: {
        faculty: facName.get(facultyId), department: dep.name, designation, empType: visiting ? 'Visiting' : 'Permanent',
        joiningDate: `${year - 1 - (i % 8)}-0${1 + (i % 9)}-01`, experience: 1 + (i % 15), specialization: specialties[0] || '',
      },
      qualifications: [{ highest: QUALIFICATION[designation], degreeTitle: `${QUALIFICATION[designation]} ${dep.name}` }],
      facultyDepartmentAssignments: [{ facultyId: dep.facultyId, departmentIds: deps.map((d) => d._id) }],
      specialties,
      academic: { faculty: facName.get(facultyId), department: dep.name },
    });
    perDept.set(dep.name, (perDept.get(dep.name) || 0) + 1);
  }

  console.log(`Test teachers: ${created} created, ${COUNT - created} already existed (password: SEED_PASSWORD in server/.env).`);
  for (const [d, n] of [...perDept].sort()) console.log(`  ${d}: ${n}`);
  if (logins.length) console.log(`Logins (official emails), e.g.: ${logins.slice(0, 5).join(', ')} …`);
  console.log('Remove with: npm run seed:teachers -- --remove')
}

runSeed('seed test teachers', () => (process.argv.includes('--remove') ? remove() : create()));
