const { Schema, model } = require('mongoose');

const departmentSchema = new Schema(
  {
    departmentId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', required: true, index: true },
    description: { type: String, trim: true, default: '' },
    coordinatorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

departmentSchema.index({ facultyId: 1, code: 1 }, { unique: true });

// A Dean sees the departments of a faculty (services/adminScope.js), remembered with the signed-in account for a few
// seconds: forget it when a department is added, moved or removed.
const authCache = require('../services/authCache');
const clearAuthCache = () => authCache.clear();
departmentSchema.post('save', clearAuthCache);
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) departmentSchema.post(op, clearAuthCache);

module.exports = model('Department', departmentSchema);
