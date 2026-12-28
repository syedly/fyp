/**
 * In-app notifications: stored (the bell's list) and pushed live as the 'notification' socket event
 * to each user's personal room. Failures never break the request that caused them.
 */
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const StudentPreference = require('../models/StudentPreference');
const { GROUP_OF_TYPE } = require('../constants/studentPreferences');
const { userRoom } = require('../sockets');

const MAX_RECIPIENTS = 5000;

/** Leaves out the students who switched this kind of notification off in their Settings. */
async function wanted(ids, type) {
  const group = GROUP_OF_TYPE[type];
  if (!group || !ids.length) return ids;
  const muted = new Set((await StudentPreference.find({ userId: mongoose.trusted({ $in: ids }), mutedNotifications: group }).distinct('userId')).map(String));
  return muted.size ? ids.filter((x) => !muted.has(x)) : ids;
}

async function notify(io, userIds, { type, title, body = '', link = '', extra = {} }) {
  try {
    const ids = await wanted([...new Set((userIds || []).filter(Boolean).map(String))].slice(0, MAX_RECIPIENTS), type);
    if (!ids.length) return 0;
    const docs = await Notification.insertMany(ids.map((userId) => ({ userId, type, title: String(title).slice(0, 300), body: String(body || '').slice(0, 1000), link })));
    if (io) for (const d of docs) io.to(userRoom(String(d.userId))).emit('notification', { _id: d._id, type, title: d.title, body: d.body, link, createdAt: d.createdAt, ...extra });
    return docs.length;
  } catch (err) {
    console.error('notify failed:', err.message);
    return 0;
  }
}

/** Active Sub Admins of an office (those holding `permission`, or all of them with null), plus the Super Admin(s). */
async function officeStaff(office, permission = 'messaging.department.inbox') {
  const member = { adminType: 'SubAdmin', subAdminOffice: office };
  if (permission) member.permissions = permission;
  const staff = await User.find({ role: 'Admin', status: 'Active', $or: [{ adminType: 'SuperAdmin' }, member] }).select('_id').lean();
  return staff.map((s) => s._id);
}

const oid = (v) => new mongoose.Types.ObjectId(String(v));

module.exports = { notify, officeStaff, oid };
