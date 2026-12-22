// Wipes every collection in the database from MONGODB_URI.
// Does NOT delete seed scripts — only removes stored documents.
// Usage: npm run clear-db
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });
const dns = require('dns');
const mongoose = require('mongoose');

async function clearDb() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set in server/.env');
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_CLEAR_DB !== 'true') {
    console.error('Refusing to clear-db: NODE_ENV is "production". Set ALLOW_CLEAR_DB=true to override.');
    process.exit(1);
  }

  dns.setServers(['8.8.8.8', '8.8.4.4']);
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });

  const db = mongoose.connection.db;
  const dbName = db.databaseName;
  const collections = await db.listCollections().toArray();

  if (collections.length === 0) {
    console.log(`Database "${dbName}" is already empty.`);
  } else {
    console.log(`Clearing database "${dbName}" (${collections.length} collections)…`);
    for (const { name } of collections) {
      if (name.startsWith('system.')) continue;
      const result = await db.collection(name).deleteMany({});
      console.log(`  ${name}: deleted ${result.deletedCount}`);
    }
    console.log('Done. All dummy/demo documents removed.');
  }

  await mongoose.disconnect();
}

clearDb().catch((err) => {
  console.error('clear-db failed:', err.message);
  process.exitCode = 1;
});
