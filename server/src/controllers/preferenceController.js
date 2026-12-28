/** A student's own portal settings: notifications, dashboard, display, course names and contact details. Own data only. */
const mongoose = require('mongoose');
const User = require('../models/User');
const CourseEnrollment = require('../models/CourseEnrollment');
const StudentPreference = require('../models/StudentPreference');
const options = require('../constants/studentPreferences');

const FIELDS = ['mutedNotifications', 'hiddenWidgets', 'textSize', 'contrast', 'motion', 'timetableView'];
const CONTACT_FIELDS = ['phone', 'address', 'emergencyName', 'emergencyRelation', 'emergencyPhone'];

function view(p) {
  return {
    mutedNotifications: p?.mutedNotifications || [],
    hiddenWidgets: p?.hiddenWidgets || [],
    textSize: p?.textSize || 'normal',
    contrast: p?.contrast || 'normal',
    motion: p?.motion || 'normal',
    timetableView: p?.timetableView || 'sheet',
    courses: (p?.courses || []).map((c) => ({ offeringId: c.offeringId, nickname: c.nickname || '', color: c.color || '' })),
  };
}
const accountView = (u) => ({
  name: u.name, email: u.email, personalEmail: u.personalEmail || '', lastLoginAt: u.lastLoginAt || null, joined: u.createdAt,
  contact: Object.fromEntries(CONTACT_FIELDS.map((f) => [f, u.contact?.[f] || ''])),
});

/** Changes this student's settings document, creating it the first time (safe when two tabs save at once). */
async function change(userId, update) {
  const run = () => StudentPreference.findOneAndUpdate({ userId }, update, { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }).lean();
  try { return await run(); } catch (err) {
    if (err.code !== 11000) throw err;
    return run();
  }
}

async function get(req, res, next) {
  try {
    const [pref, user] = await Promise.all([
      StudentPreference.findOne({ userId: req.user.sub }).lean(),
      User.findById(req.user.sub).select('name email personalEmail contact lastLoginAt createdAt').lean(),
    ]);
    if (!user) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
    res.json({
      preferences: view(pref),
      account: accountView(user),
      options: {
        notifications: options.NOTIFICATION_GROUPS.map(({ key, label, hint }) => ({ key, label, hint })),
        alwaysOn: options.ALWAYS_ON,
        widgets: options.DASHBOARD_WIDGETS,
        colors: options.COURSE_COLORS,
      },
    });
  } catch (err) { next(err); }
}

async function update(req, res, next) {
  try {
    const set = {};
    for (const f of FIELDS) if (req.body[f] !== undefined) set[f] = Array.isArray(req.body[f]) ? [...new Set(req.body[f])] : req.body[f];
    if (!Object.keys(set).length) return res.status(400).json({ error: 'Nothing to change', code: 'VALIDATION_ERROR' });
    res.json({ preferences: view(await change(req.user.sub, { $set: set })) });
  } catch (err) { next(err); }
}

/** Own name and colour of one course; both empty = back to the official name. Only courses the student takes. */
async function setCourse(req, res, next) {
  try {
    const userId = req.user.sub;
    const { offeringId } = req.params;
    if (!(await CourseEnrollment.exists({ studentId: userId, offeringId, status: mongoose.trusted({ $in: ['Enrolled', 'Completed'] }) }))) {
      return res.status(404).json({ error: 'Course not found', code: 'NOT_FOUND' });
    }
    const nickname = String(req.body.nickname || '').trim();
    const color = req.body.color || '';
    await change(userId, { $pull: { courses: { offeringId } } });
    const pref = nickname || color
      ? await change(userId, { $push: { courses: { offeringId, nickname, color } } })
      : await StudentPreference.findOne({ userId }).lean();
    res.json({ preferences: view(pref) });
  } catch (err) { next(err); }
}

/** Phone, address, personal email and emergency contact. Name, roll number and official email belong to the office. */
async function updateContact(req, res, next) {
  try {
    const set = {};
    for (const f of CONTACT_FIELDS) if (req.body[f] !== undefined) set[`contact.${f}`] = String(req.body[f] || '').trim();
    if (req.body.personalEmail !== undefined) set.personalEmail = String(req.body.personalEmail || '').trim().toLowerCase();
    if (!Object.keys(set).length) return res.status(400).json({ error: 'Nothing to change', code: 'VALIDATION_ERROR' });
    const user = await User.findOneAndUpdate({ _id: req.user.sub, role: 'Student' }, { $set: set }, { returnDocument: 'after', runValidators: true })
      .select('name email personalEmail contact lastLoginAt createdAt').lean();
    if (!user) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
    res.json({ account: accountView(user) });
  } catch (err) { next(err); }
}

module.exports = { get, update, setCourse, updateContact };
