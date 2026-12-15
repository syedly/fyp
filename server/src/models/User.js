const { Schema, model } = require('mongoose');

/**
 * Primary `role` drives which of the 3 dashboards open (Admin | Teacher | Student).
 * Extra `roles` + `permissions` power checkbox RBAC (Admin Staff, Coordinator, etc.).
 */
const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['Student', 'Teacher', 'Admin'], required: true, index: true },
  roles: [{ type: String, trim: true }],
  adminType: {
    type: String,
    enum: ['SuperAdmin', 'AdminStaff', 'DepartmentCoordinator'],
    default: undefined,
  },
  permissions: [{ type: String, trim: true }],
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
  programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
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

userSchema.pre('save', function ensureRoles() {
  if (!this.roles || !this.roles.length) {
    this.roles = [this.role];
  } else if (!this.roles.includes(this.role)) {
    this.roles = [...new Set([this.role, ...this.roles])];
  }
  if (this.role === 'Admin' && !this.adminType) {
    this.adminType = 'SuperAdmin';
  }
});

module.exports = model('User', userSchema);
