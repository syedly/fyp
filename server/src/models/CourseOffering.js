const { Schema, model } = require('mongoose');

/** Delivery of a catalog course in a session/semester/section. */
const courseOfferingSchema = new Schema(
  {
    offeringId: { type: String, required: true, unique: true, trim: true, index: true },
    catalogCourseId: { type: Schema.Types.ObjectId, ref: 'CatalogCourse', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null, index: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null, index: true },
    /** Merged class: every section that takes this offering (sectionId is the first). Empty = single section. */
    sectionIds: { type: [{ type: Schema.Types.ObjectId, ref: 'ClassSection' }], default: [], index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    teachingType: { type: String, enum: ['Theory', 'Lab', 'Both'], default: 'Theory' },
    scheduleNote: { type: String, trim: true, default: '' },
    // Online class meeting link (Meet/Zoom/Teams), set by the offering's teacher. Shown on the student portal.
    onlineClassUrl: { type: String, trim: true, maxlength: 2000, default: '' },
    /** Linked LMS teaching Course (for lectures/quizzes/attendance). */
    lmsCourseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    /** Cross-listed class this offering is taught in, while that merge is Active (records stay on this offering). */
    mergedClassId: { type: Schema.Types.ObjectId, ref: 'MergedClass', default: null, index: true },
    status: { type: String, enum: ['Planned', 'Active', 'Completed', 'Cancelled', 'Archived'], default: 'Planned', index: true },
  },
  { timestamps: true },
);

courseOfferingSchema.index(
  { catalogCourseId: 1, semesterId: 1, sectionId: 1 },
  { unique: true, partialFilterExpression: { sectionId: { $type: 'objectId' } } },
);

module.exports = model('CourseOffering', courseOfferingSchema);
