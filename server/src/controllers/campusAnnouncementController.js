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
const { recipientsOf } = require('../services/audience');
const { announcementFilter } = require('../services/calendarFeed');
const { notify } = require('../services/notify');
const { isScoped, inScope, scopeDepts, deptFilter } = require('../services/adminScope');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const CAMPUS_SCOPES = ['university', 'department', 'office'];

function canPublish(user, scope, departmentId) {
  if (isSuperAdmin(user)) return true;
  if (user.role !== 'Admin') return false;
  if (scope === 'university') return hasPermission(user, 'announcements.university.publish', 'admin.announcements.manage');
  if (scope === 'office') return user.adminType === 'SubAdmin' && !!user.subAdminOffice && hasPermission(user, 'announcements.department.publish');
  if (scope === 'department') {
    // A Coordinator or Dean writes to their own departments only.
    if (isScoped(user)) return hasPermission(user, 'announcements.department.publish', 'dept.announcements.publish') && (departmentId ? inScope(user, departmentId) : scopeDepts(user).length > 0);
    return hasPermission(user, 'announcements.department.publish', 'announcements.university.publish', 'admin.announcements.manage');
  }
  return false;
}

/** Feed for anyone signed in: what is addressed to them. */
async function feed(req, res, next) {
  try {
    const user = req.authUser;
    const items = await Announcement.find(await announcementFilter(user))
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
    const anyDepartment = !isScoped(user) && (isSuperAdmin(user) || hasPermission(user, 'announcements.department.publish', 'announcements.university.publish', 'admin.announcements.manage'));
    res.json({
      announcements: items,
      canUniversity: canPublish(user, 'university'),
      canOffice: canPublish(user, 'office'),
      office: user.subAdminOffice || null,
      // Departments this admin may address: all, only their own, or none.
      departmentAccess: anyDepartment ? 'all' : canPublish(user, 'department', user.departmentId) ? (scopeDepts(user)?.length > 1 ? 'some' : 'own') : 'none',
      ownDepartmentId: user.departmentId || (isScoped(user) && scopeDepts(user)[0]) || null,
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
    const filter = deptFilter(user, '_id'); // everybody else who may open this list may write to every department
    res.json({ departments: await Department.find(filter).select('name code').sort({ name: 1 }).lean() });
  } catch (err) { next(err); }
}

module.exports = { feed, manageList, create, update, remove, canPublish, departmentOptions };
