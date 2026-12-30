/**
 * Profile photos of students, teachers and staff. The picture is kept in Cloudinary under the person's own database id
 * (<folder>/profiles/students/<user id>), so a new photo replaces the old one; the account keeps its address.
 */
const User = require('../models/User');
const FacultyMember = require('../models/FacultyMember');
const { imageFormat } = require('./fileSignatures');
const { storePhoto, removeFile } = require('./mediaStorage');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const GROUPS = { Student: 'students', Teacher: 'teachers', Admin: 'staff' };
const DATA_URL = /^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

function badPhoto(message) {
  return Object.assign(new Error(message), { status: 400, code: 'VALIDATION_ERROR' });
}

/** The image behind a data: URL from a form; null for any other text. */
function photoFromDataUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('data:')) return null;
  const match = DATA_URL.exec(value);
  const buffer = match && Buffer.from(match[1], 'base64');
  if (!buffer?.length || !imageFormat(buffer)) throw badPhoto('The photo must be a PNG, JPEG or WebP picture');
  return buffer;
}

/** Who may change whose photo: everybody their own; the offices that manage the account; an admin's only the Super Admin. */
function canChangePhoto(actor, target) {
  if (String(actor._id) === String(target._id)) return true;
  if (actor.role !== 'Admin') return false;
  if (isSuperAdmin(actor)) return true;
  if (target.role === 'Admin') return false;
  if (actor.adminType === 'DepartmentCoordinator' && String(actor.departmentId || '') !== String(target.departmentId || '')) return false;
  return target.role === 'Teacher'
    ? hasPermission(actor, 'admin.users.edit', 'admin.teachers.manage')
    : hasPermission(actor, 'admin.users.edit', 'admin.students.manage', 'dept.students.manage');
}

/** Students see their own photo and those of teachers and staff, not of other students. */
function canSeePhoto(viewer, target) {
  return viewer.role !== 'Student' || target.role !== 'Student' || String(viewer._id) === String(target._id);
}

/** Writes the photo to the account, and to the teacher profile that the directory and the teacher pages read. */
async function savePhoto(user, photo) {
  await User.updateOne({ _id: user._id }, photo ? { $set: { photo } } : { $unset: { photo: '' } });
  if (user.role === 'Teacher') await FacultyMember.updateOne({ userId: user._id }, { $set: { photo: photo?.url || '' } });
}

const sameFile = (a, b) => a?.storageProvider === b?.storageProvider && a?.storageKey === b?.storageKey;
const drop = (photo) => removeFile({ ...photo, fileUrl: photo.url });

/** Stores a new photo of this account and removes the old file. Returns the new address. */
async function setPhoto(userId, buffer) {
  const format = buffer?.length ? imageFormat(buffer) : null;
  if (!format) throw badPhoto('The photo must be a PNG, JPEG or WebP picture');
  const user = await User.findById(userId).select('role photo').lean();
  if (!user) throw Object.assign(new Error('User not found'), { status: 404, code: 'NOT_FOUND' });
  const stored = await storePhoto(GROUPS[user.role], String(user._id), buffer, format);
  try {
    await savePhoto(user, { ...stored, updatedAt: new Date() });
  } catch (err) {
    if (!sameFile(stored, user.photo)) await drop(stored);
    throw err;
  }
  if (user.photo?.url && !sameFile(stored, user.photo)) await drop(user.photo);
  return stored.url;
}

async function clearPhoto(userId) {
  const user = await User.findById(userId).select('role photo').lean();
  if (!user) throw Object.assign(new Error('User not found'), { status: 404, code: 'NOT_FOUND' });
  await savePhoto(user, null);
  return user.photo?.url ? drop(user.photo) : { removed: false };
}

module.exports = { MAX_PHOTO_BYTES, photoFromDataUrl, canChangePhoto, canSeePhoto, setPhoto, clearPhoto };
