const { Schema, model } = require('mongoose');

const MAKEUP_STATUSES = ['Pending', 'Under Review', 'Approved', 'Rejected', 'Scheduled', 'Completed', 'Cancelled'];

/** A teacher's application for extra (makeup) classes of one of their offerings. */
const makeupRequestSchema = new Schema(
  {
    requestNo: { type: String, required: true, unique: true, trim: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, index: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    totalTopics: { type: Number, default: 0, min: 0 },
    completedTopics: { type: Number, default: 0, min: 0 },
    reasonType: { type: String, enum: ['Missed classes', 'More time needed', 'Holidays', 'Cancelled lectures', 'Syllabus behind', 'Other'], default: 'Syllabus behind' },
    reason: { type: String, required: true, trim: true, maxlength: 2000 },
    classesRequired: { type: Number, required: true, min: 1, max: 50 },
    estimatedHours: { type: Number, default: 0, min: 0, max: 200 },
    mode: { type: String, enum: ['One-time', 'Multiple', 'Weekly recurring'], default: 'One-time' },
    preferredDays: [{ type: Number, min: 0, max: 6 }],
    preferredSlots: [{ type: String, trim: true, maxlength: 40 }],
    remarks: { type: String, trim: true, maxlength: 1000, default: '' },
    status: { type: String, enum: MAKEUP_STATUSES, default: 'Pending', index: true },
    review: {
      by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      at: { type: Date, default: null },
      remarks: { type: String, trim: true, maxlength: 1000, default: '' },
      recommendedSlots: { type: String, trim: true, maxlength: 500, default: '' },
    },
    decision: {
      by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      at: { type: Date, default: null },
      reason: { type: String, trim: true, maxlength: 1000, default: '' },
    },
    history: [{
      _id: false,
      at: { type: Date, default: Date.now },
      by: { type: Schema.Types.ObjectId, ref: 'User' },
      status: String,
      note: { type: String, maxlength: 1000 },
    }],
  },
  { timestamps: true },
);

module.exports = model('MakeupRequest', makeupRequestSchema);
module.exports.MAKEUP_STATUSES = MAKEUP_STATUSES;
