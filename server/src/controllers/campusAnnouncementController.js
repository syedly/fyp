/**
 * University, department and office announcements (Announcement scopes other than 'course').
 * Publishing rights (checked here as well as in the routes):
 * - university: announcements.university.publish or admin.announcements.manage
 * - department: announcements.department.publish (any department), or dept.announcements.publish for a
 *   Department Coordinator's own department
 * - office: announcements.department.publish, always as the Sub Admin's own office
 * Readers get a feed filtered by audience (students / teachers / staff) and department; recipients are
 * notified (bell + socket).
 */
const mongoose = require('mongoose');
const Announcement = require('../models/Announcement');
const Department = require('../models/Department');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { departmentsOf, recipientsOf, AUDIENCE_OF_ROLE } = require('../services/audience');
const { notify } = require('../services/notify');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const CAMPUS_SCOPES = ['university', 'department', 'office'];

function canPublish(user, scope, departmentId) {
  if (isSuperAdmin(user)) return true;
  if (user.role !== 'Admin') return false;
  if (scope === 'university') return hasPermission(user, 'announcements.university.publish', 'admin.announcements.manage');
  if (scope === 'office') return user.adminType === 'SubAdmin' && !!user.subAdminOffice && hasPermission(user, 'announcements.department.publish');
  if (scope === 'department') {
    if (hasPermission(user, 'announcements.department.publish', 'announcements.university.publish', 'admin.announcements.manage')) return true;
    return hasPermission(user, 'dept.announcements.publish') && !!user.departmentId && String(user.departmentId) === String(departmentId);
  }
  return false;
}

const notExpired = () => ({ $or: [{ expiresAt: null }, { expiresAt: t({ $gt: new Date() }) }] });

/** Feed for anyone signed in: what is addressed to them. */
async function feed(req, res, next) {
  try {
    const user = req.authUser;
    const audiences = user.role === 'Admin' ? ['all', 'students', 'teachers', 'staff'] : ['all', AUDIENCE_OF_ROLE[user.role]];
    const deps = user.role === 'Admin' && hasPermission(user, 'announcements.view') ? null : await departmentsOf(user);
    const scopes = [{ scope: t({ $in: ['university', 'office'] }) }];
    if (deps === null) scopes.push({ scope: 'department' });
    else if (deps.length) scopes.push({ scope: 'department', departmentId: t({ $in: deps }) });
    const items = await Announcement.find({ $and: [{ $or: scopes }, { audience: t({ $in: audiences }) }, notExpired()] })
      .populate('departmentId', 'name code').sort({ pinned: -1, createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 50, 200)).lean();
    res.json({ announcements: items });
  } catch (err) { next(err); }
}

/** Office list: everything the admin may manage (Super Admin / university publishers: all). */
async function manageList(req, res, next) {
  try {
    const user = req.authUser;
    const filter = { scope: t({ $in: CAMPUS_SCOPES }) };
    if (req.query.scope && CAMPUS_SCOPES.includes(req.query.scope)) filter.scope = req.query.scope;
    const all = isSuperAdmin(user) || hasPermission(user, 'announcements.university.publish', 'admin.announcements.manage');
    if (!all) filter.authorId = user._id;
    const items = await Announcement.find(filter).populate('departmentId', 'name code').sort({ createdAt: -1 }).limit(300).lean();
    const anyDepartment = isSuperAdmin(user) || hasPermission(user, 'announcements.department.publish', 'announcements.university.publish', 'admin.announcements.manage');
    res.json({
      announcements: items,
      canUniversity: canPublish(user, 'university'),
      canOffice: canPublish(user, 'office'),
      office: user.subAdminOffice || null,
      // Departments this admin may address: all, only their own, or none.
      departmentAccess: anyDepartment ? 'all' : canPublish(user, 'department', user.departmentId) ? 'own' : 'none',
      ownDepartmentId: user.departmentId || null,
    });
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  try {
    const user = req.authUser;
    const { scope, departmentId, audience = 'all', title, body, pinned, expiresAt } = req.body;
    if (scope === 'department') {
      if (!departmentId) return fail(res, 400, 'departmentId: is required for a department announcement', 'VALIDATION_ERROR');
      if (!(await Department.exists({ _id: departmentId }))) return fail(res, 404, 'Department not found');
    }
    if (!canPublish(user, scope, departmentId)) return fail(res, 403, 'You cannot publish this kind of announcement', 'MISSING_PERMISSION');
    const a = await Announcement.create({
      scope, departmentId: scope === 'department' ? departmentId : null, office: scope === 'office' ? user.subAdminOffice : null,
      audience, title, body, pinned: pinned === true, expiresAt: expiresAt || null, authorId: user._id, authorName: user.name,
    });
    const recipients = (await recipientsOf(a)).filter((id) => String(id) !== String(user._id));
    const from = scope === 'office' ? `${a.office} office` : scope === 'department' ? 'Department' : 'University';
    notify(req.app.get('io'), recipients, { type: 'announcement', title: `${from}: ${a.title}`, body: a.body.slice(0, 200), link: '/announcements', extra: { announcementId: a._id, scope } });
    res.status(201).json({ announcement: a, notified: recipients.length });
  } catch (err) { next(err); }
}

async function ownOrAll(req, res) {
  const a = await Announcement.findById(req.params.id);
  if (!a || !CAMPUS_SCOPES.includes(a.scope)) { fail(res, 404, 'Announcement not found'); return null; }
  const user = req.authUser;
  const all = isSuperAdmin(user) || hasPermission(user, 'announcements.university.publish', 'admin.announcements.manage');
  if (!all && String(a.authorId) !== String(user._id)) { fail(res, 403, 'Only the author can change this announcement', 'NOT_AUTHOR'); return null; }
  return a;
}

async function update(req, res, next) {
  try {
    const a = await ownOrAll(req, res);
    if (!a) return;
    for (const f of ['title', 'body', 'audience']) if (req.body[f] !== undefined) a[f] = req.body[f];
    if (req.body.pinned !== undefined) a.pinned = req.body.pinned === true;
    if (req.body.expiresAt !== undefined) a.expiresAt = req.body.expiresAt || null;
    await a.save();
    res.json({ announcement: a });
  } catch (err) { next(err); }
}

async function remove(req, res, next) {
  try {
    const a = await ownOrAll(req, res);
    if (!a) return;
    await a.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/** Departments this admin may address (names only), for the publish form. */
async function departmentOptions(req, res, next) {
  try {
    const user = req.authUser;
    const all = isSuperAdmin(user) || hasPermission(user, 'announcements.department.publish', 'announcements.university.publish', 'admin.announcements.manage');
    const filter = all ? {} : user.departmentId ? { _id: user.departmentId } : { _id: null };
    res.json({ departments: await Department.find(filter).select('name code').sort({ name: 1 }).lean() });
  } catch (err) { next(err); }
}

module.exports = { feed, manageList, create, update, remove, canPublish, departmentOptions };
