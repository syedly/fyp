const { Schema, model } = require('mongoose');
const {
  NOTIFICATION_GROUPS, DASHBOARD_WIDGETS, COURSE_COLORS, TEXT_SIZES, CONTRASTS, MOTIONS, TIMETABLE_VIEWS,
} = require('../constants/studentPreferences');

/** One student's own portal settings (Settings page). No document = every default. */
const studentPreferenceSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    // Notification groups switched off (services/notify skips them for this student).
    mutedNotifications: { type: [{ type: String, enum: NOTIFICATION_GROUPS.map((g) => g.key) }], default: [], index: true },
    hiddenWidgets: { type: [{ type: String, enum: DASHBOARD_WIDGETS.map((w) => w.key) }], default: [] },
    textSize: { type: String, enum: TEXT_SIZES, default: 'normal' },
    contrast: { type: String, enum: CONTRASTS, default: 'normal' },
    motion: { type: String, enum: MOTIONS, default: 'normal' },
    timetableView: { type: String, enum: TIMETABLE_VIEWS, default: 'sheet' },
    // The student's own short name and colour for a course they are enrolled in.
    courses: {
      type: [{
        _id: false,
        offeringId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
        nickname: { type: String, trim: true, maxlength: 40, default: '' },
        color: { type: String, enum: ['', ...COURSE_COLORS], default: '' },
      }],
      default: [],
    },
  },
  { timestamps: true },
);

module.exports = model('StudentPreference', studentPreferenceSchema);
