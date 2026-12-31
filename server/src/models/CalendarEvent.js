const { Schema, model } = require('mongoose');

/**
 * University-wide calendar event (exam dates, semester start/end, holidays, announcements …), made by the Super Admin
 * or staff holding admin.calendar.manage. Everyone signed in sees the events meant for their audience on the
 * dashboard calendar; changes are pushed live (socket 'calendar:changed').
 */
const EVENT_TYPES = ['Midterm Exam', 'Final Exam', 'Semester Start', 'Semester End', 'Holiday', 'Announcement', 'Event', 'Deadline', 'Other'];
const AUDIENCES = ['All', 'Students', 'Teachers', 'Staff'];
/** Whom an event concerns: everybody, or one faculty, department, program, class section or course. */
const SCOPE_LEVELS = ['university', 'faculty', 'department', 'program', 'class', 'course'];

const calendarEventSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    type: { type: String, enum: EVENT_TYPES, default: 'Event', index: true },
    startDate: { type: Date, required: true, index: true }, // day (UTC midnight)
    endDate: { type: Date, required: true, index: true }, // same as startDate for one-day events
    startTime: { type: String, trim: true, maxlength: 5, default: '' }, // optional HH:MM
    endTime: { type: String, trim: true, maxlength: 5, default: '' },
    location: { type: String, trim: true, maxlength: 120, default: '' },
    audience: { type: String, enum: AUDIENCES, default: 'All', index: true },
    scope: {
      level: { type: String, enum: SCOPE_LEVELS, default: 'university' },
      facultyId: { type: Schema.Types.ObjectId, ref: 'AcademicFaculty', default: null },
      departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
      programId: { type: Schema.Types.ObjectId, ref: 'DegreeProgram', default: null },
      sectionId: { type: Schema.Types.ObjectId, ref: 'ClassSection', default: null },
      courseId: { type: Schema.Types.ObjectId, ref: 'CatalogCourse', default: null },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

calendarEventSchema.pre('validate', function checkDates() {
  if (this.startDate && this.endDate && this.endDate < this.startDate) this.invalidate('endDate', 'End date is before the start date');
});

const CalendarEvent = model('CalendarEvent', calendarEventSchema);
CalendarEvent.EVENT_TYPES = EVENT_TYPES;
CalendarEvent.AUDIENCES = AUDIENCES;
CalendarEvent.SCOPE_LEVELS = SCOPE_LEVELS;
module.exports = CalendarEvent;
