const { Schema, model } = require('mongoose');

/**
 * Merged class (cross-listed / combined course sections): two or more course offerings of one term that are taught
 * together as one class: one teacher (or authorized co-teachers), one timetable slot, one room, one combined LMS
 * course for lectures, materials, assignments, quizzes and announcements.
 *
 * The original offerings are never changed beyond `CourseOffering.mergedClassId` (set while the merge is Active):
 * enrollments, official attendance registers, exam marks, results and transcripts stay against each student's own
 * offering. Unmerging (status Dissolved) clears that link and keeps every record, including the combined course.
 */
const mergedClassSchema = new Schema(
  {
    mergedClassCode: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    courseOfferingIds: { type: [{ type: Schema.Types.ObjectId, ref: 'CourseOffering' }], required: true, index: true },
    /** Offerings that were part of the class at some point (kept after an edit removes one, for history). */
    formerOfferingIds: { type: [{ type: Schema.Types.ObjectId, ref: 'CourseOffering' }], default: [] },
    teacherIds: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [], index: true },
    /** Offering whose ClassSchedule is the shared timetable entry (the scheduled one, else the first chosen). */
    hostOfferingId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    scheduleId: { type: Schema.Types.ObjectId, ref: 'ClassSchedule', default: null },
    roomId: { type: Schema.Types.ObjectId, ref: 'Classroom', default: null },
    /** Combined LMS course (lectures, materials, assignments, quizzes, announcements, code check-ins). */
    lmsCourseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    /** Every section taking the class (for timetable clash checks and labels). */
    sectionIds: { type: [{ type: Schema.Types.ObjectId, ref: 'ClassSection' }], default: [] },
    label: { type: String, default: '' },
    totalStudents: { type: Number, default: 0 },
    coTeaching: {
      approved: { type: Boolean, default: false },
      reason: { type: String, default: '' },
      by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      at: Date,
    },
    equivalence: {
      confirmed: { type: Boolean, default: false },
      reason: { type: String, default: '' },
    },
    /** Duplicate timetable entries removed when the class was merged (same slot and room as the shared one). */
    removedSchedules: { type: [Schema.Types.Mixed], default: [] },
    status: { type: String, enum: ['Active', 'Dissolved'], default: 'Active', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    dissolvedAt: Date,
    dissolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    dissolveReason: { type: String, default: '' },
    history: [{
      _id: false, action: String, note: String, by: { type: Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true },
);

module.exports = model('MergedClass', mergedClassSchema);
