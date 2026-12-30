const { Schema, model } = require('mongoose');
const { SHIFTS, CUSTOM, DAY_NAMES, slotOf, slotTimes, ownTimeProblem } = require('../constants/timetable');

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
    // Draft classes are checked for clashes but only reach teachers and students once the office publishes them.
    // (Entries made before publishing existed have no flag and count as published.)
    published: { type: Boolean, default: true, index: true },
    publishedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

/** Last line of defence, whatever code saves the class: a teaching day of the shift, and one of its slots or an own time within the day. */
classScheduleSchema.pre('validate', function validTime() {
  const shift = SHIFTS[this.shift];
  if (!shift || !['shift', 'day', 'slotKey', 'startMin', 'endMin'].some((k) => this.isModified(k))) return;
  if (!shift.days.includes(this.day)) this.invalidate('day', `${this.shift} classes do not run on ${DAY_NAMES[this.day]}`);
  if (this.slotKey === CUSTOM) {
    const bad = ownTimeProblem(this.startMin, this.endMin);
    if (bad) this.invalidate('startMin', bad);
    return;
  }
  const slot = slotOf(this.shift, this.slotKey);
  if (!slot || slot.start !== this.startMin || slot.end !== this.endMin) this.invalidate('slotKey', `A ${this.shift.toLowerCase()} class takes a whole slot: ${slotTimes(shift.slots)}`);
});

const ClassSchedule = model('ClassSchedule', classScheduleSchema);
/** Filter for what teachers and students may see: published classes (missing flag = published). */
ClassSchedule.visible = () => ({ published: require('mongoose').trusted({ $ne: false }) });
module.exports = ClassSchedule;
