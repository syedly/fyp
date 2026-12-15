/**
 * Upsert the Feham Admin Portal account.
 * Email: admin@feham.com  Password: admin
 * Safe to re-run.
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');

const EMAIL = 'admin@feham.com';
const PASSWORD = 'admin';
const NAME = 'Admin';

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing');
  await connectDB();

  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const existing = await User.findOne({ email: EMAIL });
  if (existing) {
    existing.name = NAME;
    existing.passwordHash = passwordHash;
    existing.role = 'Admin';
    existing.roles = ['Admin'];
    existing.adminType = 'SuperAdmin';
    existing.permissions = [];
    existing.status = 'Active';
    await existing.save();
    console.log(`Updated admin: ${EMAIL} / ${PASSWORD}`);
  } else {
    await User.create({
      name: NAME,
      email: EMAIL,
      passwordHash,
      role: 'Admin',
      roles: ['Admin'],
      adminType: 'SuperAdmin',
      permissions: [],
      status: 'Active',
    });
    console.log(`Created admin: ${EMAIL} / ${PASSWORD}`);
  }
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
