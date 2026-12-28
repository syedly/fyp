/**
 * One-off: sections are named after their program semester ("BSCS Sem 1"), not lettered ("BSCS-1A"). A section that
 * is the only one of its program, term, program semester and shift and still carries an automatic lettered name is
 * renamed; a Weekend section gets " Weekend". Closed sections (joined into another, kept for their cancelled courses'
 * history) get "BSCS Sem 1 (closed SEC-015)". Sections the office named itself, or divided ones, are left as they are.
 *
 *   node scripts/section-names.js           # dry run: prints the plan, changes nothing
 *   node scripts/section-names.js --apply   # renames
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');
const { resolveMongoUri } = require('../src/config/db');
const ClassSection = require('../src/models/ClassSection');
require('../src/models/DegreeProgram');
require('../src/models/Semester');
const { defaultSectionName } = require('../src/services/autoEnroll');

const APPLY = process.argv.includes('--apply');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

(async () => {
  await mongoose.connect(await resolveMongoUri());
  const all = await ClassSection.find({}).populate('programId', 'code').populate('semesterId', 'name').lean();
  const key = (s) => [s.programId?._id, s.semesterId?._id, s.semesterNumber || 1, s.shift || 'Regular'].join('|');
  const live = new Map();
  for (const s of all.filter((x) => x.status === 'Active')) live.set(key(s), (live.get(key(s)) || 0) + 1);
  const names = new Map(); // program|term → names in use (lower case)
  const termKey = (s) => `${s.programId?._id}|${s.semesterId?._id}`;
  for (const s of all) { if (!names.has(termKey(s))) names.set(termKey(s), new Set()); names.get(termKey(s)).add(s.name.toLowerCase()); }

  const plan = [];
  for (const s of all) {
    const code = s.programId?.code;
    if (!code) continue;
    const base = defaultSectionName(code, s.semesterNumber) + ((s.shift || 'Regular') === 'Weekend' ? ' Weekend' : '');
    const lettered = new RegExp(`^${esc(code)}-${s.semesterNumber || 1}[A-Z]$`);
    const closedOld = new RegExp(`^${esc(code)}-${s.semesterNumber || 1}[A-Z] \\(joined [^)]+\\)$`);
    let to = null;
    if (s.status === 'Active' && live.get(key(s)) === 1 && lettered.test(s.name)) to = base;
    else if (s.status !== 'Active' && closedOld.test(s.name)) to = `${base} (closed ${s.sectionId})`;
    if (!to || to === s.name) continue;
    const used = names.get(termKey(s));
    if (used.has(to.toLowerCase())) { console.log(`  skip ${s.semesterId?.name} · ${s.name}: "${to}" is taken`); continue; }
    used.delete(s.name.toLowerCase());
    used.add(to.toLowerCase());
    plan.push({ s, to });
  }
  console.log(`${all.length} sections; ${plan.length} to rename.${APPLY ? '' : ' Dry run (add --apply to rename).'}`);
  for (const { s, to } of plan) {
    console.log(`  ${s.status.padEnd(8)} ${s.semesterId?.name} · ${s.name} → ${to}`);
    if (APPLY) await ClassSection.updateOne({ _id: s._id }, { $set: { name: to } }); // eslint-disable-line no-await-in-loop
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
