const { Schema, model } = require('mongoose');

/** What became of the class that was not held. */
const MISSED_STATUSES = ['Makeup Required', 'Makeup Scheduled', 'Makeup Completed', 'Restored'];
const MISSED_KINDS = ['Holiday', 'Cancelled'];

/**
 * One of the 14 weekly classes of a course that is not held: its day became a holiday, or the office cancelled it.
 * The dates of the 14 classes are computed (services/termPlan) and never stored; only these exceptions are. A record
 * stays for good (Restored = the class is held after all). A makeup class fulfils it, but it never becomes a held class.
 * offeringId = the offering that owns the weekly slot (the host of a merged class).
 */
const missedClassSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    classNumber: { type: Number, required: true, min: 1, max: 30 },
    period: { type: String, default: '' },
    date: { type: Date, required: true, index: true }, // UTC midnight of the day the class would have been held
    startMin: { type: Number, required: true },
    endMin: { type: Number, required: true },
    kind: { type: String, enum: MISSED_KINDS, required: true },
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    status: { type: String, enum: MISSED_STATUSES, default: 'Makeup Required', index: true },
    makeupSessionId: { type: Schema.Types.ObjectId, ref: 'MakeupSession', default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // null = the academic calendar
  },
  { timestamps: true },
);

missedClassSchema.index({ offeringId: 1, classNumber: 1 }, { unique: true });

module.exports = model('MissedClass', missedClassSchema);
module.exports.MISSED_STATUSES = MISSED_STATUSES;
module.exports.MISSED_KINDS = MISSED_KINDS;
