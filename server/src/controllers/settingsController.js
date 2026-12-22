const SystemSetting = require('../models/SystemSetting');
const { getSettings } = require('../services/settings');

// Fields every signed-in user may read (university name, attendance threshold...).
const PUBLIC_FIELDS = ['universityName', 'universityShortName', 'address', 'contactEmail', 'contactPhone', 'attendanceThreshold', 'attendanceLateWeight', 'attendanceLeavePolicy', 'passwordPolicy', 'admissionsOpen', 'maxTeachingCreditHours'];
// Fields an admin with admin.settings.edit may change (the System Settings module adds more).
const EDITABLE_FIELDS = [
  'universityName', 'universityShortName', 'address', 'contactEmail', 'contactPhone', 'attendanceThreshold',
  'attendanceLateWeight', 'attendanceLeavePolicy', 'passwordPolicy', 'admissionsOpen',
  'maxTeachingCreditHours', 'allowWorkloadOverride', 'mergedWorkloadPolicy', 'termCalendar', 'improvementPolicy',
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
    const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    if (changes.termCalendar) {
      const c = changes.termCalendar;
      const part = (x = {}, d) => ({ startMonth: n(x.startMonth, d[0]), startDay: n(x.startDay, d[1]), endMonth: n(x.endMonth, d[2]), endDay: n(x.endDay, d[3]) });
      changes.termCalendar = { fall: part(c.fall, [9, 1, 1, 31]), spring: part(c.spring, [2, 1, 6, 30]), autoGenerate: !!c.autoGenerate, generateAhead: Math.min(6, Math.max(1, n(c.generateAhead, 2))) };
    }
    if (changes.improvementPolicy) {
      const p = changes.improvementPolicy;
      changes.improvementPolicy = {
        enabled: p.enabled !== false, maxAttempts: Math.min(5, Math.max(1, n(p.maxAttempts, 1))),
        resultPolicy: p.resultPolicy === 'latest' ? 'latest' : 'best', maxEligibleGradePoints: Math.min(4, Math.max(0, n(p.maxEligibleGradePoints, 3.5))),
      };
    }
    const settings = await SystemSetting.findOneAndUpdate({ key: 'global' }, { $set: { ...changes, updatedBy: req.user.sub } }, { returnDocument: 'after', runValidators: true }).lean();
    res.json({ settings });
  } catch (err) { next(err); }
}

module.exports = { getPublicSettings, getAllSettings, updateSettings, EDITABLE_FIELDS };
