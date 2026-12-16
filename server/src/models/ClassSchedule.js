const { Schema, model } = require('mongoose');

/**
 * Official weekly regular class of a course offering (one per offering: "one regular class per subject per week").
 * Teacher and sections are read from the offering, so a re-allocation never leaves stale copies here.
 */
const classScheduleSchema = new Schema(
  {
    offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true, unique: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true, index: true },
    shift: { type: String, enum: ['Regular', 'Weekend'], required: true },
    day: { type: Number, required: true, min: 0, max: 6 },
    slotKey: { type: String, required: true, trim: true },
    startMin: { type: Number, required: true, min: 0, max: 1440 },
    endMin: { type: Number, required: true, min: 0, max: 1440 },
    roomId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

module.exports = model('ClassSchedule', classScheduleSchema);
