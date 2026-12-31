const mongoose = require('mongoose');
const { Schema, model } = mongoose;
const { DEFAULT_ENABLED_SKILLS } = require('../services/skillCatalog');
require('./Counter');
require('./DegreeProgram');
const { SUB_ADMIN_OFFICES, LEGACY_OFFICES } = require('../constants/permissions');

/**
 * Primary `role` drives which of the 3 dashboards open (Admin | Teacher | Student).
 * Admins also have an `adminType`:
 *   SuperAdmin            — full access, bypasses permission checks
 *   SubAdmin              — one office (`subAdminOffice`), only its checkbox `permissions`
 *   DepartmentCoordinator — one academic department (`departmentId`), only its `permissions`
 *   FacultyDean           — one faculty (`facultyId`) with all its departments, only its `permissions`
 *   AdminStaff            — legacy name; migrated to SubAdmin + Academic by `npm run seed:admin`
 */
const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  // Teachers and students sign in with an official address made from their name (services/officialEmail);
  // their own address (e.g. the one they applied with) is kept here for contact.
  personalEmail: { type: String, lowercase: true, trim: true, default: '' },
  // Kept by the student on their Settings page (the office reads it in the person report).
  contact: {
    phone: { type: String, trim: true, maxlength: 30, default: undefined },
    address: { type: String, trim: true, maxlength: 300, default: undefined },
    emergencyName: { type: String, trim: true, maxlength: 100, default: undefined },
    emergencyRelation: { type: String, trim: true, maxlength: 40, default: undefined },
    emergencyPhone: { type: String, trim: true, maxlength: 30, default: undefined },
  },
  // Profile photo, stored under this account's id (services/profilePhotos). Unset = initials are shown.
  photo: {
    type: new Schema({
      url: { type: String, required: true },
      storageProvider: { type: String, enum: ['cloudinary', 'local'], required: true },
      storageKey: { type: String, required: true },
      resourceType: { type: String, default: 'image' },
      updatedAt: { type: Date, default: Date.now },
    }, { _id: false }),
    default: undefined,
  },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['Student', 'Teacher', 'Admin'], required: true, index: true },
  roles: [{ type: String, trim: true }],
  adminType: {
    type: String,
    enum: ['SuperAdmin', 'SubAdmin', 'DepartmentCoordinator', 'FacultyDean', 'AdminStaff'],
    default: undefined,
  },
  subAdminOffice: { type: String, enum: [...SUB_ADMIN_OFFICES, ...LEGACY_OFFICES], default: undefined, index: true },
  permissions: [{ type: String, trim: true }],
  // Staff (admin) accounts: the faculty of a Dean, and the office details shown on the profile.
  facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', default: undefined },
  username: { type: String, trim: true, lowercase: true, maxlength: 40, default: undefined },
  employeeId: { type: String, trim: true, maxlength: 40, default: undefined },
  designation: { type: String, trim: true, maxlength: 100, default: undefined },
  // Set when an admin creates the account or resets its password; the user must choose a new one before using the API.
  mustChangePassword: { type: Boolean, default: false },
  lastLoginAt: { type: Date, default: null },
  statusChangedAt: { type: Date, default: null },
  statusChangedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  statusReason: { type: String, trim: true, maxlength: 300, default: '' },
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
  programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
  // Students: the permanent roll number (BSCS-F27-1, issued once on creation by services/rollNumbers; unique and never
  // reused), the admission batch and term it came from, class section, program semester and standing.
  rollNumber: { type: String, trim: true, uppercase: true, default: undefined },
  // Same value as rollNumber: the name older screens and the sign-in by ID use. Kept in step by the save hook below.
  registrationNo: { type: String, trim: true, default: undefined },
  batchId: { type: Schema.Types.ObjectId, ref: 'AdmissionBatch', default: undefined, index: true },
  admissionSessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', default: undefined },
  sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
  currentSemester: { type: Number, min: 1, max: 20, default: undefined },
  academicStatus: { type: String, enum: ['Active', 'Graduated', 'Withdrawn', 'Suspended'], default: undefined },
  graduatedAt: { type: Date, default: undefined },
  status: {
    type: String,
    enum: ['Active', 'Inactive', 'Suspended'],
    default: 'Active',
    index: true,
  },
  // Marketplace purchases (module removed; see architecture/13). Kept so existing accounts keep their data.
  purchasedBooks: [{ type: Schema.Types.ObjectId }],
  enrolledCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  teachingCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  enabledSkills: { type: [String], default: () => [...DEFAULT_ENABLED_SKILLS] },
  // Later-added built-in skills the user turned off (they start on otherwise; see controllers/skillController).
  disabledSkills: { type: [String], default: [] },
  refreshTokenHash: { type: String, default: null },
  // The refresh token that the current one replaced, and when (seconds): still good for a moment (authController.refresh).
  previousRefreshHash: { type: String, default: undefined, select: false },
  refreshIssuedAt: { type: Number, default: undefined, select: false },
  // Ids of the last sessions that were logged out: their access tokens are refused at once (middleware/auth.js).
  endedSessions: { type: [String], default: undefined, select: false },
  // Secret part of a student's calendar link: calendar apps read the timetable with it, without a login.
  calendarKey: { type: String, default: undefined, select: false },
  streak: { type: Number, default: 0 },
  lastActivityDate: { type: Date, default: null },
  totalStudyMinutes: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

userSchema.index({ registrationNo: 1 }, { unique: true, partialFilterExpression: { registrationNo: { $type: 'string' } } });
userSchema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } });
userSchema.index({ rollNumber: 1 }, { unique: true, partialFilterExpression: { rollNumber: { $type: 'string' } } });

// Every new student gets a roll number (BSCS-F27-1) from the atomic counter of their admission batch.
userSchema.pre('save', async function assignRollNumber() {
  if (!this.isNew || this.role !== 'Student') return;
  if (!this.academicStatus) this.academicStatus = 'Active';
  if (!this.currentSemester) this.currentSemester = 1;
  if (!this.rollNumber) {
    const issued = await require('../services/rollNumbers').issueRoll({ _id: this._id, programId: this.programId, sectionId: this.sectionId, admissionSessionId: this.admissionSessionId });
    this.rollNumber = issued.rollNumber;
    this.batchId = issued.batch._id;
    this.admissionSessionId = issued.session._id;
  }
  this.registrationNo = this.rollNumber;
});

userSchema.pre('save', function ensureRoles() {
  if (!this.roles || !this.roles.length) {
    this.roles = [this.role];
  } else if (!this.roles.includes(this.role)) {
    this.roles = [...new Set([this.role, ...this.roles])];
  }
  // An admin without a type gets NO bypass: it is treated as a Sub Admin with only its checkboxes.
  if (this.role === 'Admin' && !this.adminType) {
    this.adminType = 'SubAdmin';
  }
  if (this.role !== 'Admin') {
    this.adminType = undefined;
    this.subAdminOffice = undefined;
  } else if (this.adminType !== 'SubAdmin') {
    this.subAdminOffice = undefined;
  }
  if (this.adminType !== 'FacultyDean') this.facultyId = undefined;
});

// Any write to an account clears the auth cache, so status / role / permission changes apply at once.
const authCache = require('../services/authCache');
const clearAuthCache = () => authCache.clear();
userSchema.pre('save', clearAuthCache);
userSchema.post('save', clearAuthCache);
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  userSchema.pre(op, clearAuthCache);
  userSchema.post(op, clearAuthCache);
}
userSchema.post('insertMany', clearAuthCache);

module.exports = model('User', userSchema);
