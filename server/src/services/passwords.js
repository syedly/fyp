const crypto = require('crypto');

/**
 * Password policy from System Settings (minimum length; upper-case, number, symbol switches; a letter is
 * always required; at most 128 characters). Callers pass the policy from currentPolicy().
 */
const DEFAULT_POLICY = { minLength: 8, requireUppercase: false, requireNumber: true, requireSymbol: false };

function policyText(p = DEFAULT_POLICY) {
  const needs = ['one letter'];
  if (p.requireUppercase) needs.push('one capital letter');
  if (p.requireNumber) needs.push('one number');
  if (p.requireSymbol) needs.push('one symbol');
  return `Password must be ${p.minLength}–128 characters with at least ${needs.join(', ').replace(/, ([^,]*)$/, ' and $1')}`;
}
const POLICY_TEXT = policyText();

function passwordProblem(password, policy = DEFAULT_POLICY) {
  const p = { ...DEFAULT_POLICY, ...(policy || {}) };
  const text = policyText(p);
  if (typeof password !== 'string') return text;
  if (password.length < p.minLength || password.length > 128) return text;
  if (!/[a-zA-Z]/.test(password)) return text;
  if (p.requireUppercase && !/[A-Z]/.test(password)) return text;
  if (p.requireNumber && !/\d/.test(password)) return text;
  if (p.requireSymbol && !/[^a-zA-Z0-9]/.test(password)) return text;
  return null;
}

/** The policy in force (reads System Settings). */
async function currentPolicy() {
  const { getSettings } = require('./settings');
  return (await getSettings()).passwordPolicy;
}

/** Random one-time password shown once to the admin, e.g. "Fh-k3P9x-Qw2m"; meets any policy up to 13 characters. */
function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const pick = (n) => Array.from(crypto.randomBytes(n), (b) => alphabet[b % alphabet.length]).join('');
  let pw;
  do {
    pw = `Fh-${pick(4)}-${pick(4)}`;
  } while (passwordProblem(pw, { minLength: 8, requireUppercase: true, requireNumber: true, requireSymbol: true }));
  return pw;
}

module.exports = { POLICY_TEXT, policyText, passwordProblem, currentPolicy, generateTempPassword, DEFAULT_POLICY };
