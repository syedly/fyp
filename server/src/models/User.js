const mongoose = require('mongoose');
const { Schema, model } = mongoose;
require('./Counter');
require('./DegreeProgram');
const { SUB_ADMIN_OFFICES } = require('../constants/permissions');

/**
 * Primary `role` drives which of the 3 dashboards open (Admin | Teacher | Student).
 * Admins also have an `adminType`:
 *   SuperAdmin            — full access, bypasses permission checks
 *   SubAdmin              — one office (`subAdminOffice`), only its checkbox `permissions`
 *   DepartmentCoordinator — one academic department (`departmentId`), only its `permissions`
 *   AdminStaff            — legacy name; migrated to SubAdmin + Academic by `npm run seed:admin`
 */
const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['Student', 'Teacher', 'Admin'], required: true, index: true },
  roles: [{ type: String, trim: true }],
  adminType: {
    type: String,
    enum: ['SuperAdmin', 'SubAdmin', 'DepartmentCoordinator', 'AdminStaff'],
    default: undefined,
  },
  subAdminOffice: { type: String, enum: SUB_ADMIN_OFFICES, default: undefined, index: true },
  permissions: [{ type: String, trim: true }],
  // Set when an admin creates the account or resets its password; the user must choose a new one before using the API.
  mustChangePassword: { type: Boolean, default: false },
  lastLoginAt: { type: Date, default: null },
  statusChangedAt: { type: Date, default: null },
  statusChangedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  statusReason: { type: String, trim: true, maxlength: 300, default: '' },
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
  programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
  // Students: university registration number (assigned once, on creation), class section, program semester and standing.
  registrationNo: { type: String, trim: true, default: undefined },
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
  purchasedBooks: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
  enrolledCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  teachingCourses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  refreshTokenHash: { type: String, default: null },
  streak: { type: Number, default: 0 },
  lastActivityDate: { type: Date, default: null },
  totalStudyMinutes: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

userSchema.index({ registrationNo: 1 }, { unique: true, partialFilterExpression: { registrationNo: { $type: 'string' } } });

// Every new student gets a registration number FU-<year>-<program code>-<0001>, from an atomic counter.
userSchema.pre('save', async function assignRegistrationNo() {
  if (!this.isNew || this.role !== 'Student') return;
  if (!this.academicStatus) this.academicStatus = 'Active';
  if (!this.currentSemester) this.currentSemester = 1;
  if (this.registrationNo) return;
  const year = new Date().getFullYear();
  const program = this.programId ? await mongoose.model('DegreeProgram').findById(this.programId).select('code').lean() : null;
  const seq = await mongoose.model('Counter').next(`registration-${year}`);
  this.registrationNo = `FU-${year}-${program?.code || 'GEN'}-${String(seq).padStart(4, '0')}`;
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
});

module.exports = model('User', userSchema);
