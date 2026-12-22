const { Schema, model } = require('mongoose');

const courseAssignSchema = new Schema(
  {
    code: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: '' },
    name: { type: String, trim: true, default: '' },
    type: { type: String, enum: ['Theory', 'Lab'], default: 'Theory' },
    credits: { type: Number, default: 0 },
    section: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

const qualificationSchema = new Schema(
  {
    highest: { type: String, trim: true, default: '' },
    degreeTitle: { type: String, trim: true, default: '' },
    specialization: { type: String, trim: true, default: '' },
    university: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'Pakistan' },
    thesis: { type: String, trim: true, default: '' },
    year: { type: String, trim: true, default: '' },
    cgpa: { type: String, trim: true, default: '' },
    certificateName: { type: String, trim: true, default: '' },
    verified: { type: Boolean, default: false },
  },
  { _id: true },
);

const facultyMemberSchema = new Schema(
  {
    facultyId: { type: String, required: true, unique: true, trim: true, index: true },
    employeeId: { type: String, required: true, unique: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    photo: { type: String, default: '' },
    displayName: { type: String, required: true, trim: true },
    status: { type: String, enum: ['Active', 'On Leave', 'Inactive'], default: 'Active', index: true },

    personal: {
      firstName: { type: String, trim: true, default: '' },
      middleName: { type: String, trim: true, default: '' },
      lastName: { type: String, trim: true, default: '' },
      fatherName: { type: String, trim: true, default: '' },
      gender: { type: String, trim: true, default: '' },
      dob: { type: String, trim: true, default: '' },
      nationality: { type: String, trim: true, default: 'Pakistani' },
      cnic: { type: String, trim: true, default: '' },
      officialEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
      personalEmail: { type: String, lowercase: true, trim: true, default: '' },
      mobile: { type: String, trim: true, default: '' },
      altMobile: { type: String, trim: true, default: '' },
      currentAddress: { type: String, trim: true, default: '' },
      permanentAddress: { type: String, trim: true, default: '' },
    },

    professional: {
      faculty: { type: String, trim: true, default: '' },
      department: { type: String, trim: true, default: '' },
      designation: { type: String, trim: true, default: '' },
      empType: { type: String, trim: true, default: 'Permanent' },
      joiningDate: { type: String, trim: true, default: '' },
      experience: { type: Number, default: 0 },
      specialization: { type: String, trim: true, default: '' },
      previousUniversity: { type: String, trim: true, default: '' },
      statusActive: { type: Boolean, default: true },
      office: { type: String, trim: true, default: '' },
      history: { type: String, trim: true, default: '' },
    },

    qualifications: [qualificationSchema],

    // Official academic associations: one entry per faculty, with the departments of that faculty the teacher belongs to.
    // Checked on save (services/teacherAcademics): every department must belong to its faculty. Used for course assignment.
    facultyDepartmentAssignments: {
      type: [{
        _id: false,
        facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', required: true },
        departmentIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Department' }], default: [] },
      }],
      default: [],
    },
    // Areas of expertise (Python, Databases, Mathematics, ...); used to recommend teachers for a course.
    specialties: { type: [{ type: String, trim: true, maxlength: 60 }], default: [] },
    // Pay from the university: a monthly salary (Permanent / Full-time) or an amount per lecture (Visiting / Adjunct).
    // Private: never loaded unless asked for (select '+salary'); shown only to admins who manage teachers.
    salary: {
      type: new Schema({
        basis: { type: String, enum: ['Monthly', 'PerLecture'], required: true },
        amount: { type: Number, min: 0, max: 10000000, required: true },
        currency: { type: String, trim: true, default: 'PKR' },
      }, { _id: false }),
      default: null,
      select: false,
    },
    // Personal teaching-load limit in credit hours; null = the university default (SystemSetting.maxTeachingCreditHours).
    maxCreditHours: { type: Number, min: 1, max: 60, default: null },

    academic: {
      faculty: { type: String, trim: true, default: '' },
      department: { type: String, trim: true, default: '' },
      session: { type: String, trim: true, default: '' },
      programs: [{ type: String, trim: true }],
      semesters: [{ type: String, trim: true }],
      sections: [{ type: String, trim: true }],
      courses: [courseAssignSchema],
      teachingType: { type: String, trim: true, default: 'Theory + Lab' },
      academicAdvisor: { type: Boolean, default: false },
      researchSupervisor: { type: Boolean, default: false },
      officeHours: [{ type: String, trim: true }],
    },

    research: {
      orcid: { type: String, trim: true, default: '' },
      googleScholar: { type: String, trim: true, default: '' },
      researchGate: { type: String, trim: true, default: '' },
      specialization: { type: String, trim: true, default: '' },
      interests: { type: String, trim: true, default: '' },
      journalCount: { type: Number, default: 0 },
      conferenceCount: { type: Number, default: 0 },
      recentPaper: { type: String, trim: true, default: '' },
      hIndex: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

facultyMemberSchema.index({ 'facultyDepartmentAssignments.departmentIds': 1, status: 1 });

module.exports = model('FacultyMember', facultyMemberSchema);
