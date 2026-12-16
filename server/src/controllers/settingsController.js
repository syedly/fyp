const SystemSetting = require('../models/SystemSetting');
const { getSettings } = require('../services/settings');

// Fields every signed-in user may read (university name, attendance threshold...).
const PUBLIC_FIELDS = ['universityName', 'universityShortName', 'address', 'contactEmail', 'contactPhone', 'attendanceThreshold'];
// Fields an admin with admin.settings.edit may change (the System Settings module adds more).
const EDITABLE_FIELDS = ['universityName', 'universityShortName', 'address', 'contactEmail', 'contactPhone', 'attendanceThreshold'];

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
    const settings = await SystemSetting.findOneAndUpdate({ key: 'global' }, { $set: { ...changes, updatedBy: req.user.sub } }, { returnDocument: 'after', runValidators: true }).lean();
    res.json({ settings });
  } catch (err) { next(err); }
}

module.exports = { getPublicSettings, getAllSettings, updateSettings, EDITABLE_FIELDS };
