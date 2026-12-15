const SystemSetting = require('../models/SystemSetting');

const DEFAULTS = { attendanceThreshold: 75 };

/** The global settings document (created with defaults the first time). */
async function getSettings() {
  const doc = await SystemSetting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global' } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  return { ...DEFAULTS, ...doc };
}

module.exports = { getSettings, DEFAULTS };
