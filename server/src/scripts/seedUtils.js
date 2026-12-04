// Shared by seed.js and seed-demo.js: production guard, connection, idempotent upsert, summary.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });
const dns = require('dns');
const mongoose = require('mongoose');

const PASSWORD = 'Password123'; // demo accounts only; documented in README
const summary = [];

// Inserts insertDoc only if nothing matches filter (never overwrites); returns the existing or new document.
async function upsert(label, Model, filter, insertDoc) {
  const res = await Model.findOneAndUpdate(
    filter,
    { $setOnInsert: insertDoc },
    { upsert: true, returnDocument: 'after', includeResultMetadata: true, runValidators: true, setDefaultsOnInsert: true }
  );
  summary.push({ item: label, status: res.lastErrorObject.updatedExisting ? 'already existed' : 'created' });
  return res.value;
}

async function uniqueAccessCode(Quiz) {
  let code;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000));
  } while (await Quiz.exists({ accessCode: code }));
  return code;
}

// Connects, runs fn, disconnects. Refuses in production because the demo password is public.
function runSeed(name, fn) {
  (async () => {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
      console.error(`Refusing to ${name}: NODE_ENV is "production". Demo accounts use a public password. `
        + 'Set ALLOW_DEMO_SEED=true only if you really mean it.');
      process.exit(1);
    }
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set in server/.env');
    dns.setServers(['8.8.8.8', '8.8.4.4']); // same as config/db.js, avoids querySrv ECONNREFUSED on Atlas
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    try {
      await fn();
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error(`${name} failed:`, err.message);
    process.exitCode = 1;
  });
}

module.exports = { PASSWORD, summary, upsert, uniqueAccessCode, runSeed };
