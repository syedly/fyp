/** Bumped on every write to the settings document (models/SystemSetting.js hooks), so services/settings.js knows
 * its cached copy is out of date. Kept separate from settings.js to avoid a require cycle with the model. */
let version = 0;
module.exports = { current: () => version, bump: () => { version += 1; } };
