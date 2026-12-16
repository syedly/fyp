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
    // Letter grades: a percentage at or above minPercent gets that grade (highest first). See services/results.
    gradingScale: {
      type: [{ _id: false, grade: { type: String, required: true }, minPercent: { type: Number, required: true, min: 0, max: 100 }, gradePoints: { type: Number, required: true, min: 0, max: 4 } }],
      default: undefined,
    },
    passingPercent: { type: Number, default: 50, min: 0, max: 100 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = model('SystemSetting', systemSettingSchema);
