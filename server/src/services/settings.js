const SystemSetting = require('../models/SystemSetting');

// HEC-style 4.0 scale used until the Examination office changes it.
const DEFAULT_GRADING_SCALE = [
  { grade: 'A', minPercent: 85, gradePoints: 4.0 },
  { grade: 'A-', minPercent: 80, gradePoints: 3.67 },
  { grade: 'B+', minPercent: 75, gradePoints: 3.33 },
  { grade: 'B', minPercent: 71, gradePoints: 3.0 },
  { grade: 'B-', minPercent: 68, gradePoints: 2.67 },
  { grade: 'C+', minPercent: 64, gradePoints: 2.33 },
  { grade: 'C', minPercent: 61, gradePoints: 2.0 },
  { grade: 'C-', minPercent: 58, gradePoints: 1.67 },
  { grade: 'D+', minPercent: 54, gradePoints: 1.33 },
  { grade: 'D', minPercent: 50, gradePoints: 1.0 },
  { grade: 'F', minPercent: 0, gradePoints: 0 },
];
const DEFAULT_PASSWORD_POLICY = { minLength: 8, requireUppercase: false, requireNumber: true, requireSymbol: false };
const DEFAULTS = {
  attendanceThreshold: 75, passingPercent: 50, gradingScale: DEFAULT_GRADING_SCALE, passwordPolicy: DEFAULT_PASSWORD_POLICY,
  admissionsOpen: true, courseFeedbackOpen: true, feedbackMinResponses: 3,
};
const settingsVersion = require('./settingsVersion');

let cached = null; // last settings read, for synchronous callers (password policy)
let cachedAt = 0;
let cachedVersion = -1;
// Many requests read the settings (attendance limit, grading scale, policies). They change rarely and every write in
// this server marks the cache stale (models/SystemSetting.js), so a copy is reused for up to 30 s (a write made by
// another process, e.g. a script, shows within that time).
const SETTINGS_TTL_MS = 30000;

/** The global settings document (created with defaults the first time). */
async function getSettings() {
  if (cached && cachedVersion === settingsVersion.current() && Date.now() - cachedAt < SETTINGS_TTL_MS) return cached;
  let version = settingsVersion.current();
  // A plain read; the document is created (with defaults) only the first time.
  let doc = await SystemSetting.findOne({ key: 'global' }).lean();
  if (!doc) {
    doc = await SystemSetting.findOneAndUpdate(
      { key: 'global' },
      { $setOnInsert: { key: 'global' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).lean();
    version = settingsVersion.current();
  }
  const out = { ...DEFAULTS, ...doc };
  if (!out.gradingScale?.length) out.gradingScale = DEFAULT_GRADING_SCALE;
  out.passwordPolicy = { ...DEFAULT_PASSWORD_POLICY, ...(doc.passwordPolicy || {}) };
  cached = out;
  cachedAt = Date.now();
  // A write that happened during the read leaves the version changed, so the next call reads again.
  cachedVersion = version;
  return out;
}

module.exports = { getSettings, DEFAULTS, DEFAULT_GRADING_SCALE, DEFAULT_PASSWORD_POLICY };
