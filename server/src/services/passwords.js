const crypto = require('crypto');

// Same rule as sign-up (8–128 characters, at least one letter and one number). Phase 6 moves it to System Settings.
const POLICY_TEXT = 'Password must be 8–128 characters with at least one letter and one number';

function passwordProblem(password) {
  if (typeof password !== 'string') return POLICY_TEXT;
  if (password.length < 8 || password.length > 128) return POLICY_TEXT;
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) return POLICY_TEXT;
  return null;
}

/** Random one-time password shown once to the admin, e.g. "Fh-k3P9x-Qw2m". The user must change it at first login. */
function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const pick = (n) => Array.from(crypto.randomBytes(n), (b) => alphabet[b % alphabet.length]).join('');
  let pw;
  do {
    pw = `Fh-${pick(4)}-${pick(4)}`;
  } while (passwordProblem(pw));
  return pw;
}

module.exports = { POLICY_TEXT, passwordProblem, generateTempPassword };
