/**
 * Messaging.
 * Who may start a direct thread with whom (checked on the server):
 * - Staff (Admin with messaging.use, or the Super Admin) → anyone active.
 * - Teacher → a student in one of their classes (offering or LMS course), or another teacher.
 * - Student → a teacher of one of their classes. Never student → student, never directly to an admin.
 * Anyone (student, teacher, staff) may write to an office inbox ("department" in the spec); Sub Admins of that
 * office with messaging.department.inbox, and the Super Admin, read and answer it as the office.
 */
const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const { SUB_ADMIN_OFFICES, LEGACY_OFFICES, hasPermission, isSuperAdmin } = require('../constants/permissions');
const { notify, officeStaff } = require('../services/notify');
const { userRoom } = require('../sockets');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const LIVE_ENROLLMENT = ['Enrolled', 'Completed'];
const LIVE_OFFERING = ['Planned', 'Active'];

const isStaff = (u) => u.role === 'Admin' && (isSuperAdmin(u) || hasPermission(u, 'messaging.use'));
const answersOffice = (u, office) => u.role === 'Admin' && (isSuperAdmin(u) || (u.adminType === 'SubAdmin' && u.subAdminOffice === office && hasPermission(u, 'messaging.department.inbox')));
const myOffices = (u) => (isSuperAdmin(u) ? [...SUB_ADMIN_OFFICES, ...LEGACY_OFFICES] : answersOffice(u, u.subAdminOffice) ? [u.subAdminOffice] : []);

/** Teachers of a student's classes. */
async function teachersOfStudent(studentId) {
  const offIds = await CourseEnrollment.distinct('offeringId', { studentId, status: t({ $in: LIVE_ENROLLMENT }) });
  const [fromOfferings, fromCourses] = await Promise.all([
    CourseOffering.distinct('teacherId', { _id: t({ $in: offIds }), status: t({ $in: LIVE_OFFERING }) }),
    Course.distinct('teacherId', { enrolledStudents: studentId }),
  ]);
  return [...new Set([...fromOfferings, ...fromCourses].filter(Boolean).map(String))];
}

/** Students in a teacher's classes. */
async function studentsOfTeacher(teacherId) {
  const offIds = await CourseOffering.distinct('_id', { teacherId, status: t({ $in: LIVE_OFFERING }) });
  const [fromOfferings, courses] = await Promise.all([
    CourseEnrollment.distinct('studentId', { offeringId: t({ $in: offIds }), status: 'Enrolled' }),
    Course.find({ teacherId }).select('enrolledStudents').lean(),
  ]);
  const ids = new Set(fromOfferings.map(String));
  courses.forEach((c) => (c.enrolledStudents || []).forEach((s) => ids.add(String(s))));
  return [...ids];
}

async function canMessage(me, other) {
  if (!other || other.status !== 'Active' || String(other._id) === String(me._id)) return false;
  if (isStaff(me)) return true;
  if (other.role === 'Admin') return false;
  if (me.role === 'Teacher') {
    if (other.role === 'Teacher') return true;
    return (await studentsOfTeacher(me._id)).includes(String(other._id));
  }
  if (me.role === 'Student') {
    if (other.role !== 'Teacher') return false;
    return (await teachersOfStudent(me._id)).includes(String(other._id));
  }
  return false;
}

/** May this user read / write in this thread? Returns 'participant', 'office' or null. */
function accessOf(user, conv) {
  if (conv.participants.some((p) => String(p._id || p) === String(user._id))) return 'participant';
  if (conv.kind === 'office' && answersOffice(user, conv.office)) return 'office';
  return null;
}

function unreadFor(conv, user, side) {
  const key = side === 'office' ? 'office' : String(user._id);
  const read = (conv.reads || []).find((r) => r.key === key);
  if (side === 'office' && conv.lastFromOffice) return false;
  if (side !== 'office' && String(conv.lastSenderId) === String(user._id)) return false;
  return !read || new Date(conv.lastMessageAt) > new Date(read.at);
}

function convView(conv, user, side) {
  return {
    _id: conv._id, kind: conv.kind, office: conv.office, subject: conv.subject, status: conv.status,
    participants: (conv.participants || []).map((p) => ({ _id: p._id, name: p.name, role: p.role, email: p.email })),
    lastMessage: conv.lastMessage, lastMessageAt: conv.lastMessageAt, side, unread: unreadFor(conv, user, side),
  };
}

async function markRead(convId, key) {
  await Conversation.updateOne({ _id: convId }, { $pull: { reads: { key } } });
  await Conversation.updateOne({ _id: convId }, { $push: { reads: { key, at: new Date() } } });
}

async function deliver(req, conv, message, sender, side) {
  const io = req.app.get('io');
  const fromName = side === 'office' ? `${conv.office} office` : sender.name;
  let recipients = conv.participants.map((p) => String(p._id || p)).filter((id) => id !== String(sender._id));
  if (conv.kind === 'office' && side !== 'office') recipients = recipients.concat((await officeStaff(conv.office)).map(String));
  recipients = [...new Set(recipients)].filter((id) => id !== String(sender._id));
  if (io) for (const id of recipients) io.to(userRoom(id)).emit('message', { conversationId: conv._id, message });
  const link = '/messages';
  await notify(io, recipients, { type: 'message', title: `New message from ${fromName}`, body: `${conv.subject}: ${message.body.slice(0, 140)}`, link, extra: { conversationId: conv._id } });
}

/* ───────── Handlers ───────── */

async function contacts(req, res, next) {
  try {
    const me = req.authUser;
    let ids = [];
    if (me.role === 'Student') ids = await teachersOfStudent(me._id);
    else if (me.role === 'Teacher') {
      const [students, teachers] = await Promise.all([studentsOfTeacher(me._id), User.distinct('_id', { role: 'Teacher', status: 'Active' })]);
      ids = [...students, ...teachers.map(String)];
    }
    let users;
    if (isStaff(me)) {
      const q = String(req.query.q || '').trim();
      const filter = { status: 'Active', _id: t({ $ne: me._id }) };
      if (q) {
        const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60), 'i');
        filter.$or = [{ name: t({ $regex: rx }) }, { email: t({ $regex: rx }) }];
      }
      users = await User.find(filter).select('name email role').sort({ name: 1 }).limit(30).lean();
    } else {
      users = await User.find({ _id: t({ $in: ids.filter((id) => id !== String(me._id)) }), status: 'Active' }).select('name email role').sort({ role: 1, name: 1 }).limit(300).lean();
    }
    res.json({ contacts: users, offices: SUB_ADMIN_OFFICES, myOffices: myOffices(me) });
  } catch (err) { next(err); }
}

async function listConversations(req, res, next) {
  try {
    const me = req.authUser;
    const box = req.query.box === 'office' ? 'office' : 'mine';
    let filter;
    if (box === 'office') {
      const offices = myOffices(me);
      if (!offices.length) return fail(res, 403, 'You do not answer an office inbox', 'MISSING_PERMISSION');
      const office = req.query.office && offices.includes(req.query.office) ? req.query.office : null;
      filter = { kind: 'office', office: office || t({ $in: offices }) };
    } else filter = { participants: me._id };
    const convs = await Conversation.find(filter).populate('participants', 'name role email').sort({ lastMessageAt: -1 }).limit(200).lean();
    const items = convs.map((c) => convView(c, me, box === 'office' ? 'office' : 'participant'));
    res.json({ conversations: items, unread: items.filter((c) => c.unread).length, myOffices: myOffices(me) });
  } catch (err) { next(err); }
}

async function unreadCount(req, res, next) {
  try {
    const me = req.authUser;
    const mine = await Conversation.find({ participants: me._id }).select('reads lastMessageAt lastSenderId lastFromOffice').lean();
    const n = mine.filter((c) => unreadFor(c, me, 'participant')).length;
    const offices = myOffices(me);
    let office = 0;
    if (offices.length) {
      const inbox = await Conversation.find({ kind: 'office', office: t({ $in: offices }) }).select('reads lastMessageAt lastSenderId lastFromOffice').lean();
      office = inbox.filter((c) => unreadFor(c, me, 'office')).length;
    }
    res.json({ unread: n, officeUnread: office });
  } catch (err) { next(err); }
}

async function startConversation(req, res, next) {
  try {
    const me = req.authUser;
    const { toUserId, office, subject, body } = req.body;
    if (!toUserId === !office) return fail(res, 400, 'Choose either a person (toUserId) or an office', 'VALIDATION_ERROR');
    let conv;
    if (office) {
      if (!SUB_ADMIN_OFFICES.includes(office)) return fail(res, 400, 'office: unknown office', 'VALIDATION_ERROR');
      conv = await Conversation.create({ kind: 'office', office, participants: [me._id], subject, createdBy: me._id });
    } else {
      const other = await User.findById(toUserId).select('name role status').lean();
      if (!other) return fail(res, 404, 'User not found');
      if (!(await canMessage(me, other))) return fail(res, 403, 'You cannot message this person', 'NOT_ALLOWED');
      conv = await Conversation.create({ kind: 'direct', participants: [me._id, other._id], subject, createdBy: me._id });
    }
    const message = await Message.create({ conversationId: conv._id, senderId: me._id, senderName: me.name, senderRole: me.role, body });
    conv.lastMessage = body.slice(0, 200); conv.lastMessageAt = message.createdAt; conv.lastSenderId = me._id; conv.lastFromOffice = false;
    conv.reads = [{ key: String(me._id), at: new Date() }];
    await conv.save();
    await conv.populate('participants', 'name role email');
    await deliver(req, conv, message.toObject(), me, 'participant');
    res.status(201).json({ conversation: convView(conv.toObject(), me, 'participant'), message });
  } catch (err) { next(err); }
}

async function getConversation(req, res, next) {
  try {
    const me = req.authUser;
    const conv = await Conversation.findById(req.params.id).populate('participants', 'name role email').lean();
    if (!conv) return fail(res, 404, 'Conversation not found');
    const side = accessOf(me, conv);
    if (!side) return fail(res, 403, 'You are not part of this conversation', 'FORBIDDEN');
    const messages = await Message.find({ conversationId: conv._id }).sort({ createdAt: 1 }).limit(500).lean();
    await markRead(conv._id, side === 'office' ? 'office' : String(me._id));
    res.json({ conversation: { ...convView(conv, me, side), unread: false }, messages });
  } catch (err) { next(err); }
}

async function reply(req, res, next) {
  try {
    const me = req.authUser;
    const conv = await Conversation.findById(req.params.id).populate('participants', 'name role email status');
    if (!conv) return fail(res, 404, 'Conversation not found');
    const side = accessOf(me, conv);
    if (!side) return fail(res, 403, 'You are not part of this conversation', 'FORBIDDEN');
    if (conv.status === 'Closed') return fail(res, 409, 'This conversation is closed', 'CONVERSATION_CLOSED');
    const message = await Message.create({
      conversationId: conv._id, senderId: me._id, senderName: me.name, senderRole: me.role, body: req.body.body,
      asOffice: side === 'office' ? conv.office : null,
    });
    conv.lastMessage = req.body.body.slice(0, 200); conv.lastMessageAt = message.createdAt; conv.lastSenderId = me._id;
    conv.lastFromOffice = side === 'office';
    await conv.save();
    await markRead(conv._id, side === 'office' ? 'office' : String(me._id));
    await deliver(req, conv, message.toObject(), me, side);
    res.status(201).json({ message });
  } catch (err) { next(err); }
}

/** Office staff (or a participant) close / reopen a thread. */
async function setStatus(req, res, next) {
  try {
    const me = req.authUser;
    const conv = await Conversation.findById(req.params.id);
    if (!conv) return fail(res, 404, 'Conversation not found');
    if (!accessOf(me, conv)) return fail(res, 403, 'You are not part of this conversation', 'FORBIDDEN');
    conv.status = req.body.status;
    await conv.save();
    res.json({ status: conv.status });
  } catch (err) { next(err); }
}

module.exports = { contacts, listConversations, unreadCount, startConversation, getConversation, reply, setStatus, canMessage };
