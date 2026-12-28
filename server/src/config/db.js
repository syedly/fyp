const mongoose = require('mongoose');
const dns = require('dns');
const tls = require('tls');

// The MongoDB driver calls this before the handshake finishes. On Node 24 that
// makes Atlas abort the handshake (TLS alert 80). Run it after secureConnect.
function deferDisableRenegotiation() {
  const proto = tls.TLSSocket.prototype;
  if (proto.__fehamDeferRenegotiation) return;
  const original = proto.disableRenegotiation;
  if (typeof original !== 'function') return;
  proto.disableRenegotiation = function defer() {
    if (this.encrypted) return original.call(this);
    this.once('secureConnect', () => {
      try {
        original.call(this);
      } catch {
        /* socket already closed */
      }
    });
  };
  proto.__fehamDeferRenegotiation = true;
}

// mongodb+srv also looks up a DNS TXT record. On this network that lookup
// times out (queryTxt ETIMEOUT) even though SRV and port 27017 work.
async function uriWithoutSrvTxt(uri) {
  if (!/^mongodb\+srv:\/\//i.test(uri)) return uri;

  const match = uri.match(/^mongodb\+srv:\/\/([^@]+)@([^/?]+)(\/[^?]*)?(\?[\s\S]*)?$/i);
  if (!match) return uri;

  const userinfo = match[1];
  const srvHost = match[2];
  const dbPath = match[3] || '/';
  const query = new URLSearchParams((match[4] || '').replace(/^\?/, ''));
  const records = await dns.promises.resolveSrv(`_mongodb._tcp.${srvHost}`);
  if (!records.length) return uri;

  const hosts = records.map((record) => `${record.name.replace(/\.$/, '')}:${record.port || 27017}`);
  query.set('tls', 'true');
  if (!query.has('authSource')) query.set('authSource', 'admin');
  query.delete('directConnection');

  const directParams = new URLSearchParams(query);
  directParams.set('directConnection', 'true');
  directParams.set('serverSelectionTimeoutMS', '12000');
  const directUri = `mongodb://${userinfo}@${hosts[0]}${dbPath}?${directParams.toString()}`;

  const { MongoClient } = require('mongodb');
  const client = new MongoClient(directUri, { family: 4, serverSelectionTimeoutMS: 12000 });
  try {
    await client.connect();
    const hello = await client.db('admin').command({ hello: 1 });
    if (hello.setName) query.set('replicaSet', hello.setName);
  } finally {
    await client.close().catch(() => {});
  }

  console.log('MongoDB TXT lookup is blocked on this network; using the SRV host list instead.');
  return `mongodb://${userinfo}@${hosts.join(',')}${dbPath}?${query.toString()}`;
}

async function resolveMongoUri(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error('MONGODB_URI is not set');
  dns.setDefaultResultOrder('ipv4first');
  deferDisableRenegotiation();
  return uriWithoutSrvTxt(uri);
}

async function connectOnce() {
  const uri = await resolveMongoUri();
  // Atlas is ~75 ms away and a new TLS connection costs several round trips, so keep a warm pool that is big
  // enough for a page's burst of parallel requests (each page loads 10–25 API calls at once). With 10
  // connections opened on demand, 20 parallel queries took ~2.1 s; with this pool ~0.6 s.
  await mongoose.connect(uri, {
    maxPoolSize: 50,
    minPoolSize: 10,
    maxConnecting: 8,
    serverSelectionTimeoutMS: 15000,
    family: 4,
  });
  console.log('✅ MongoDB connected successfully');
}

async function connectDB(retries = 8, delayMs = 4000) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await connectOnce();
      return;
    } catch (error) {
      lastError = error;
      console.error(`❌ MongoDB connection failed (attempt ${attempt}/${retries}):`, error.message);
      if (/whitelist|IP/i.test(error.message)) {
        console.error('→ Atlas Network Access: add this PC’s public IP, or 0.0.0.0/0 for development.');
      }
      if (attempt < retries) {
        console.error(`Retrying in ${delayMs / 1000}s…`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  console.error('❌ MongoDB connection failed permanently:', lastError?.message);
  process.exit(1);
}

let serverlessConnection = null;

/**
 * Serverless (Vercel): the platform loads src/app.js directly, so src/index.js and connectDB() never run there.
 * Connects once per instance and reuses it while the instance stays warm. A failed attempt is forgotten, so the
 * next request tries again; it never calls process.exit, which would kill the function.
 */
function connectForServerless() {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!serverlessConnection) {
    serverlessConnection = connectOnce().catch((error) => {
      serverlessConnection = null;
      console.error('❌ MongoDB connection failed:', error.message);
      console.error('→ Check that MONGODB_URI is set for this Vercel environment and that Atlas Network Access allows Vercel (0.0.0.0/0).');
      throw error;
    });
  }
  return serverlessConnection;
}

module.exports = connectDB;
module.exports.resolveMongoUri = resolveMongoUri;
module.exports.connectForServerless = connectForServerless;
