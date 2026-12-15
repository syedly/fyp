const { Schema, model } = require('mongoose');

/** University organizational Faculty (e.g. Faculty of Computing). Not a person. */
const academicFacultySchema = new Schema(
  {
    facultyId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, trim: true, default: '' },
    deanName: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['Active', 'Inactive', 'Archived'], default: 'Active', index: true },
  },
  { timestamps: true },
);

module.exports = model('AcademicFaculty', academicFacultySchema);
