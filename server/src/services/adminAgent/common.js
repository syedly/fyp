const mongoose = require('mongoose');
const { isSuperAdmin, hasPermission } = require('../../constants/permissions');

/** A refusal or failure the assistant reports as it is (never a fake success). */
class AgentError extends Error {
  constructor(status, message, code = 'AGENT_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Query operators must be marked trusted: the app runs Mongoose with sanitizeFilter on. */
const T = (value) => mongoose.trusted(value);

const isAdmin = (actor) => actor?.role === 'Admin';
const isObjectId = (value) => typeof value === 'string' && mongoose.isValidObjectId(value) && /^[a-f0-9]{24}$/i.test(value);

function escapeRegex(text = '') {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Which account roles this admin may look at (same rule as the admin Users list). Non-admins: none. */
function viewableRoles(actor) {
  if (!isAdmin(actor)) return [];
  if (isSuperAdmin(actor) || hasPermission(actor, 'admin.users.view')) return ['Admin', 'Teacher', 'Student'];
  const roles = [];
  if (hasPermission(actor, 'admin.teachers.view')) roles.push('Teacher');
  if (hasPermission(actor, 'admin.students.view')) roles.push('Student');
  return roles;
}

const can = (actor, ...permissions) => isAdmin(actor) && (isSuperAdmin(actor) || hasPermission(actor, ...permissions));

function clip(text, max = 400) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

module.exports = { AgentError, T, isAdmin, isObjectId, escapeRegex, viewableRoles, can, clip, daysAgo, isSuperAdmin };
