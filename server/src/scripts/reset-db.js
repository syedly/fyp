/**
 * Backs up, then empties the database, keeping ONLY Super Admin accounts (role Admin + adminType SuperAdmin)
 * and the system settings document.
 *
 *   npm run reset:db -- --yes            backup + wipe
 *   npm run reset:db                     dry run: shows what would be deleted, changes nothing
 *   npm run reset:db -- --keep-structure [--yes]   also keeps the university structure (faculties, departments,
 *                                        degree programs, course catalog, curriculum)
 *
 * Backup: every collection is written as Extended JSON to server/backups/<timestamp>/<collection>.json, and the
 * uploaded files in server/storage/ are copied to (then removed from server/storage/) server/backups/<timestamp>/storage/. The backups folder is git-ignored.
 * Afterwards run `npm run seed:structure` to load faculties, departments, programs and courses.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const mongoose = require('mongoose');
const { EJSON } = require('bson');

const SERVER_ROOT = path.join(__dirname, '..', '..');
const KEEP_USERS = { role: 'Admin', adminType: 'SuperAdmin' };
// System settings are configuration (grading scale, attendance policy), not records: they are kept.
const STRUCTURE = ['academicfaculties', 'departments', 'degreeprograms', 'catalogcourses', 'programcourses'];
const KEEP_COLLECTIONS = ['systemsettings', ...(process.argv.includes('--keep-structure') ? STRUCTURE : [])];
const confirmed = process.argv.includes('--yes');

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DB_RESET !== 'true') {
    throw new Error('Refusing to reset: NODE_ENV is "production". Set ALLOW_DB_RESET=true only if you really mean it.');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set in server/.env');
  dns.setServers(['8.8.8.8', '8.8.4.4']);
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  const db = mongoose.connection.db;
  console.log(`Database: ${db.databaseName}`);

  const keepers = await db.collection('users').find(KEEP_USERS, { projection: { email: 1 } }).toArray();
  if (!keepers.length) throw new Error('No Super Admin account found. Nothing was changed (you would be locked out).');
  console.log(`Keeping ${keepers.length} Super Admin account(s): ${keepers.map((u) => u.email).join(', ')}`);

  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
  const plan = [];
  for (const name of collections) {
    const total = await db.collection(name).countDocuments();
    const remove = KEEP_COLLECTIONS.includes(name) ? 0 : name === 'users' ? total - keepers.length : total;
    plan.push({ collection: name, documents: total, toDelete: remove });
  }
  console.table(plan.filter((p) => p.documents));

  if (!confirmed) {
    console.log('Dry run only. Re-run with --yes to back up and delete.');
    return;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(SERVER_ROOT, 'backups', stamp);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of collections) {
    const docs = await db.collection(name).find({}).toArray();
    fs.writeFileSync(path.join(dir, `${name}.json`), EJSON.stringify(docs, null, 1, { relaxed: false }));
  }
  console.log(`Backed up ${collections.length} collections to ${dir}`);

  const storage = path.join(SERVER_ROOT, 'storage');
  if (fs.existsSync(storage)) {
    // Copy, then empty the area folders (a running server keeps the folder itself open on Windows, so no rename).
    fs.cpSync(storage, path.join(dir, 'storage'), { recursive: true });
    // storage/products holds the bundled sample e-books used by `npm run seed` and the verify suite: kept.
    for (const area of fs.readdirSync(storage).filter((n) => n !== 'products')) {
      const areaDir = path.join(storage, area);
      if (!fs.statSync(areaDir).isDirectory()) { fs.rmSync(areaDir, { force: true }); continue; }
      for (const f of fs.readdirSync(areaDir)) fs.rmSync(path.join(areaDir, f), { recursive: true, force: true });
    }
    console.log('Copied uploaded files (server/storage) into the backup and emptied server/storage.');
  }

  const keepIds = keepers.map((u) => u._id);
  for (const name of collections.filter((n) => !KEEP_COLLECTIONS.includes(n))) {
    const filter = name === 'users' ? { _id: { $nin: keepIds } } : {};
    const { deletedCount } = await db.collection(name).deleteMany(filter);
    if (deletedCount) console.log(`  ${name}: deleted ${deletedCount}`);
  }
  // The Super Admin's own references to deleted records (sessions, notification state) are cleared too.
  await db.collection('users').updateMany({ _id: { $in: keepIds } }, { $unset: { departmentId: '', programId: '', facultyId: '' } });
  console.log(KEEP_COLLECTIONS.length > 1
    ? 'Done. The Super Admin and the university structure remain.'
    : 'Done. Only the Super Admin remains. Next: npm run seed:structure');
}

main()
  .catch((err) => { console.error(err.message || err); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
