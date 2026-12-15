/**
 * Admin accounts for local development (`npm run seed:admin`).
 *
 * - Super Admin: admin@feham.com
 * - One Sub Admin per office (Admission, Examination, …) with that office's preset permissions
 * - Migrates legacy admins: adminType "AdminStaff" -> SubAdmin (Academic office); admins with no type -> SubAdmin
 *
 * Safe to run repeatedly: accounts are only created when missing; existing passwords are never changed
 * unless you pass --reset-passwords. Refuses to run when NODE_ENV=production (the demo password is public).
 */
const bcrypt = require('bcryptjs');
const { PASSWORD, summary, upsert, runSeed } = require('./seedUtils');
const User = require('../models/User');
const { OFFICE_PRESETS, SUB_ADMIN_OFFICES } = require('../constants/permissions');

const RESET = process.argv.includes('--reset-passwords');

const SUB_ADMINS = {
  Admission: { email: 'admission@feham.com', name: 'Admission Office' },
  Examination: { email: 'exams@feham.com', name: 'Examination Office' },
  'Student Affairs': { email: 'studentaffairs@feham.com', name: 'Student Affairs Office' },
  Coordination: { email: 'coordination@feham.com', name: 'Coordination Office' },
  Accounts: { email: 'accounts@feham.com', name: 'Accounts Office' },
  HR: { email: 'hr@feham.com', name: 'HR Office' },
  Academic: { email: 'academic@feham.com', name: 'Academic Office' },
  Library: { email: 'library@feham.com', name: 'Library' },
  IT: { email: 'it@feham.com', name: 'IT Office' },
};

async function seedAdmins() {
  const passwordHash = await bcrypt.hash(PASSWORD, 12);

  // 1. Legacy accounts
  const legacy = await User.updateMany(
    { role: 'Admin', adminType: 'AdminStaff' },
    { $set: { adminType: 'SubAdmin', subAdminOffice: 'Academic' } },
  );
  const untyped = await User.updateMany(
    { role: 'Admin', $or: [{ adminType: null }, { adminType: { $exists: false } }] },
    { $set: { adminType: 'SubAdmin', subAdminOffice: 'Academic' } },
  );
  summary.push({ item: 'Migrate AdminStaff / untyped admins -> SubAdmin (Academic)', status: `${legacy.modifiedCount + untyped.modifiedCount} updated` });

  // 2. Super Admin
  const admin = await upsert('Super Admin admin@feham.com', User, { email: 'admin@feham.com' }, {
    name: 'Super Admin', email: 'admin@feham.com', passwordHash, role: 'Admin', roles: ['Admin'],
    adminType: 'SuperAdmin', permissions: [], status: 'Active', mustChangePassword: false,
  });
  // The Super Admin account must always be a working Super Admin.
  await User.updateOne({ _id: admin._id }, { $set: { role: 'Admin', roles: ['Admin'], adminType: 'SuperAdmin', status: 'Active' }, $unset: { subAdminOffice: 1 } });

  // 3. One Sub Admin per office
  for (const office of SUB_ADMIN_OFFICES) {
    const { email, name } = SUB_ADMINS[office];
    await upsert(`Sub Admin ${email} (${office})`, User, { email }, {
      name, email, passwordHash, role: 'Admin', roles: ['Admin'], adminType: 'SubAdmin', subAdminOffice: office,
      permissions: OFFICE_PRESETS[office], status: 'Active', mustChangePassword: false,
    });
  }

  if (RESET) {
    const emails = ['admin@feham.com', ...Object.values(SUB_ADMINS).map((s) => s.email)];
    const res = await User.updateMany({ email: { $in: emails } }, { $set: { passwordHash, mustChangePassword: false, refreshTokenHash: null } });
    summary.push({ item: 'Reset admin passwords (--reset-passwords)', status: `${res.modifiedCount} updated` });
  }

  console.table(summary);
  console.log(`Demo password for accounts created here: ${PASSWORD}`);
  console.log('Existing accounts keep their password; run "npm run seed:admin -- --reset-passwords" to reset them to the demo password.');
}

runSeed('seed:admin', seedAdmins);
