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
  academicCalendar: [], libraryLoanDays: 14, libraryFinePerDay: 20, libraryMaxBooks: 3, admissionsOpen: true,
};
let cached = null; // last settings read, for synchronous callers (password policy)

/** The global settings document (created with defaults the first time). */
async function getSettings() {
  const doc = await SystemSetting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).lean();
  const out = { ...DEFAULTS, ...doc };
  if (!out.gradingScale?.length) out.gradingScale = DEFAULT_GRADING_SCALE;
  out.passwordPolicy = { ...DEFAULT_PASSWORD_POLICY, ...(doc.passwordPolicy || {}) };
  cached = out;
  return out;
}

/** The last settings read; loads them the first time (right after a restart nothing is cached yet). Returns a value or a promise. */
const cachedSettings = () => cached || getSettings();

module.exports = { getSettings, cachedSettings, DEFAULTS, DEFAULT_GRADING_SCALE, DEFAULT_PASSWORD_POLICY };
