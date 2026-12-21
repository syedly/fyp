const { calendarChanged } = require('../services/calendarBus');
const SystemSetting = require('../models/SystemSetting');
const { getSettings } = require('../services/settings');

// Fields every signed-in user may read (university name, attendance threshold...).
const PUBLIC_FIELDS = ['universityName', 'universityShortName', 'address', 'contactEmail', 'contactPhone', 'attendanceThreshold', 'attendanceLateWeight', 'attendanceLeavePolicy', 'academicCalendar', 'passwordPolicy', 'libraryLoanDays', 'libraryFinePerDay', 'libraryMaxBooks', 'admissionsOpen', 'maxTeachingCreditHours'];
// Fields an admin with admin.settings.edit may change (the System Settings module adds more).
const EDITABLE_FIELDS = [
  'universityName', 'universityShortName', 'address', 'contactEmail', 'contactPhone', 'attendanceThreshold',
  'attendanceLateWeight', 'attendanceLeavePolicy', 'passwordPolicy', 'academicCalendar', 'libraryLoanDays', 'libraryFinePerDay', 'libraryMaxBooks', 'admissionsOpen',
  'maxTeachingCreditHours', 'allowWorkloadOverride', 'mergedWorkloadPolicy',
];

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

async function getPublicSettings(req, res, next) {
  try {
    res.json({ settings: pick(await getSettings(), PUBLIC_FIELDS) });
  } catch (err) { next(err); }
}

async function getAllSettings(req, res, next) {
  try {
    res.json({ settings: await getSettings() });
  } catch (err) { next(err); }
}

async function updateSettings(req, res, next) {
  try {
    await getSettings(); // make sure the document exists
    const changes = pick(req.body || {}, EDITABLE_FIELDS);
    if (changes.passwordPolicy) {
      const p = changes.passwordPolicy;
      changes.passwordPolicy = { minLength: p.minLength, requireUppercase: !!p.requireUppercase, requireNumber: !!p.requireNumber, requireSymbol: !!p.requireSymbol };
    }
    if (changes.academicCalendar) {
      changes.academicCalendar = changes.academicCalendar
        .map((e) => ({ title: e.title, type: e.type || 'Event', startDate: e.startDate, endDate: e.endDate || undefined }))
        .sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
      if (changes.academicCalendar.some((e) => e.endDate && new Date(e.endDate) < new Date(e.startDate))) {
        return res.status(400).json({ error: 'academicCalendar: an event ends before it starts', code: 'VALIDATION_ERROR' });
      }
    }
    const settings = await SystemSetting.findOneAndUpdate({ key: 'global' }, { $set: { ...changes, updatedBy: req.user.sub } }, { returnDocument: 'after', runValidators: true }).lean();
    if (changes.academicCalendar) calendarChanged(req);
    res.json({ settings });
  } catch (err) { next(err); }
}

module.exports = { getPublicSettings, getAllSettings, updateSettings, EDITABLE_FIELDS };
