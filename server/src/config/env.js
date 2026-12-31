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
  return filled;
}

dotenv.config();
loadShared();

module.exports = { loadShared, SHARED_NAMES };
