/**
 * Loads server/.env, then the Cloudinary and Brevo (email) settings of the project's own .env (fyp/.env), where they
 * are kept for the whole project. Only those names are read from that file, and a value set for the server always wins.
 * On a host there is no such file: the variables are set in the host's dashboard.
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const SHARED_FILE = path.join(__dirname, '..', '..', '..', '.env');
const SHARED_NAMES = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'CLOUDINARY_FOLDER', 'BREVO_API_KEY', 'BREVO_SENDER'];

/** The Brevo API key in a value: the key itself, or Brevo's "MCP API key" that wraps it. '' when there is none. */
function brevoKeyIn(value) {
  const text = String(value || '').trim();
  if (/^xkeysib-/.test(text)) return text;
  try {
    const key = JSON.parse(Buffer.from(text, 'base64').toString('utf8')).api_key;
    return /^xkeysib-/.test(key) ? key : '';
  } catch { return ''; }
}

/** Fills the names that are still empty in `env` from the file. Returns how many it filled. */
function loadShared(file = SHARED_FILE, env = process.env) {
  let values;
  try { values = dotenv.parse(fs.readFileSync(file)); } catch { return 0; } // no such file: nothing to add
  let filled = 0;
  for (const name of SHARED_NAMES) {
    const value = String(values[name] || '').trim();
    if (!value || String(env[name] || '').trim()) continue;
    env[name] = value;
    filled += 1;
  }
  // Brevo hands out its key under the name "MCP API key": the usual key inside base64 text.
  if (!String(env.BREVO_API_KEY || '').trim()) {
    const key = brevoKeyIn(values.MCP_API_key);
    if (key) { env.BREVO_API_KEY = key; filled += 1; }
  }
  return filled;
}

dotenv.config();
loadShared();

module.exports = { loadShared, brevoKeyIn, SHARED_NAMES };
