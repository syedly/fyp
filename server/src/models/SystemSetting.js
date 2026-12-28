const { Schema, model } = require('mongoose');

/**
 * University-wide settings: a single document (key 'global'). Read through services/settings.getSettings(),
 * which creates it with the defaults on first use.
 */
const systemSettingSchema = new Schema(
  {
    key: { type: String, default: 'global', unique: true },
    universityName: { type: String, default: 'Feham University' },
    universityShortName: { type: String, default: 'Feham' },
    address: { type: String, default: '' },
    contactEmail: { type: String, default: '' },
    contactPhone: { type: String, default: '' },
    // A student below this attendance percentage in a course is flagged as "short".
    attendanceThreshold: { type: Number, default: 75, min: 0, max: 100 },
    // Attendance policy: how much a Late counts as attended (100 = fully), and how Approved Leave is treated:
    // Excused = left out of the total, Present = counted as attended, Absent = counted against the student.
    attendanceLateWeight: { type: Number, default: 100, min: 0, max: 100 },
    attendanceLeavePolicy: { type: String, enum: ['Excused', 'Present', 'Absent'], default: 'Excused' },
    // Letter grades: a percentage at or above minPercent gets that grade (highest first). See services/results.
    gradingScale: {
      type: [{ _id: false, grade: { type: String, required: true }, minPercent: { type: Number, required: true, min: 0, max: 100 }, gradePoints: { type: Number, required: true, min: 0, max: 4 } }],
      default: undefined,
    },
    passingPercent: { type: Number, default: 50, min: 0, max: 100 },
    // The university's two semesters. Fall = F, Spring = S; the Super Admin can move the standard months.
    // autoGenerate: the server keeps `generateAhead` terms ahead of today created as Upcoming (never activated by itself).
    termCalendar: {
      fall: { startMonth: { type: Number, default: 9, min: 1, max: 12 }, startDay: { type: Number, default: 1, min: 1, max: 31 }, endMonth: { type: Number, default: 1, min: 1, max: 12 }, endDay: { type: Number, default: 31, min: 1, max: 31 } },
      spring: { startMonth: { type: Number, default: 2, min: 1, max: 12 }, startDay: { type: Number, default: 1, min: 1, max: 31 }, endMonth: { type: Number, default: 6, min: 1, max: 12 }, endDay: { type: Number, default: 30, min: 1, max: 31 } },
      autoGenerate: { type: Boolean, default: false },
      generateAhead: { type: Number, default: 2, min: 1, max: 6 },
    },
    // Applies to every new password (sign-in accounts); a letter is always required.
    passwordPolicy: {
      minLength: { type: Number, default: 8, min: 6, max: 64 },
      requireUppercase: { type: Boolean, default: false },
      requireNumber: { type: Boolean, default: true },
      requireSymbol: { type: Boolean, default: false },
    },
    // Old event list, moved once into the University Calendar (services/calendarImport); kept for existing data, no longer edited.
    academicCalendar: [{
      title: { type: String, required: true, trim: true, maxlength: 200 },
      type: { type: String, enum: ['Semester', 'Exam', 'Holiday', 'Event', 'Deadline'], default: 'Event' },
      startDate: { type: Date, required: true },
      endDate: { type: Date },
    }],
    academicCalendarImportedAt: { type: Date, default: null },
    // Teaching workload: default limit per teacher (credit hours of active assignments); a teacher profile may set its own.
    maxTeachingCreditHours: { type: Number, default: 12, min: 1, max: 60 },
    // Whether staff with admin.workload.override may assign past the limit (with a reason, kept on the assignment).
    allowWorkloadOverride: { type: Boolean, default: true },
    // Merged (cross-listed) classes: 'once' counts the class once in the teacher's workload (its largest credit
    // hours), 'each' counts every merged offering as a separate course.
    mergedWorkloadPolicy: { type: String, enum: ['once', 'each'], default: 'once' },
    // Shared list of teacher specialties offered in the teacher form (teachers' own entries are added automatically).
    specialtyCatalog: { type: [{ type: String, trim: true, maxlength: 60 }], default: undefined },
    // Online admission form open to the public.
    admissionsOpen: { type: Boolean, default: true },
    // Course feedback: students may rate their live courses while this is on. A teacher (and the office) sees a
    // course's averages and comments only once at least feedbackMinResponses students answered (keeps it anonymous).
    courseFeedbackOpen: { type: Boolean, default: true },
    feedbackMinResponses: { type: Number, default: 3, min: 1, max: 50 },
    // AI permissions (spec v2 Phase 13), set by the Super Admin: on/off and features per group, and whether
    // AI-written quizzes and assignments need the teacher's approval before publishing. See services/aiPolicy.
    aiPolicy: {
      Teacher: { enabled: { type: Boolean, default: true }, features: { type: [String], default: undefined } },
      Student: { enabled: { type: Boolean, default: true }, features: { type: [String], default: undefined } },
      SubAdmin: { enabled: { type: Boolean, default: false }, features: { type: [String], default: undefined } },
      publish: { type: String, enum: ['review', 'direct'], default: 'review' },
    },
    // Improvement subjects (a passed subject taken again to raise the result).
    // resultPolicy: 'best' = the higher result counts toward GPA/CGPA, 'latest' = the newest one always counts.
    improvementPolicy: {
      enabled: { type: Boolean, default: true },
      maxAttempts: { type: Number, default: 1, min: 1, max: 5 },
      resultPolicy: { type: String, enum: ['best', 'latest'], default: 'best' },
      // A subject is eligible only when its grade points are below this (4 = every passed subject may be improved).
      maxEligibleGradePoints: { type: Number, default: 3.5, min: 0, max: 4.01 },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// Any write makes services/settings.js read the settings again (it caches them between requests).
const settingsVersion = require('../services/settingsVersion');
const bumpSettings = () => settingsVersion.bump();
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  systemSettingSchema.post(op, bumpSettings);
}
systemSettingSchema.post('save', bumpSettings);

module.exports = model('SystemSetting', systemSettingSchema);
