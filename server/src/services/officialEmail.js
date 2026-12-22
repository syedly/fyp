/**
 * Official university email addresses, made from the person's name.
 *   Teacher  Syed (first) Hassnain (middle) Khalid (last) → hassnain.syed@feham.edu
 *   Student  same name                                     → hassnain.syed@student.feham.edu
 * With no middle name: first.last. Taken addresses get a number: hassnain.syed2@feham.edu.
 * The domains can be changed with OFFICIAL_EMAIL_DOMAIN / STUDENT_EMAIL_DOMAIN in server/.env.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const FacultyMember = require('../models/FacultyMember');

const domainFor = (role) => ({
  Teacher: process.env.OFFICIAL_EMAIL_DOMAIN || 'feham.edu',
  Student: process.env.STUDENT_EMAIL_DOMAIN || 'student.feham.edu',
}[role]);

const clean = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** "Syed Hassnain Khalid" → { firstName: 'Syed', middleName: 'Hassnain', lastName: 'Khalid' }. */
function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { firstName: parts[0] || '', middleName: '', lastName: '' };
  return { firstName: parts[0], middleName: parts.slice(1, -1).join(' '), lastName: parts[parts.length - 1] };
}

function localPart({ firstName, middleName, lastName }) {
  const f = clean(firstName);
  const m = clean(middleName);
  const l = clean(lastName);
  if (f && m) return `${m}.${f}`;
  if (f && l) return `${f}.${l}`;
  return f || m || l;
}

/** True when the address already belongs to an account or a faculty profile (optionally not counting one user). */
async function taken(email, exceptUserId) {
  const userQ = exceptUserId ? { email, _id: mongoose.trusted({ $ne: exceptUserId }) } : { email };
  return !!(await User.exists(userQ) || await FacultyMember.exists({ 'personal.officialEmail': email, ...(exceptUserId ? { userId: mongoose.trusted({ $ne: exceptUserId }) } : {}) }));
}

/** The first free official address for a Teacher or Student with these names; null for other roles or no name. */
async function officialEmailFor(role, names, { exceptUserId } = {}) {
  const domain = domainFor(role);
  const base = localPart(names || {});
  if (!domain || !base) return null;
  for (let n = 1; n < 1000; n += 1) {
    const email = `${base}${n > 1 ? n : ''}@${domain}`;
    if (!(await taken(email, exceptUserId))) return email;
  }
  throw new Error('Could not find a free official email address');
}

module.exports = { officialEmailFor, splitName, localPart, domainFor };
