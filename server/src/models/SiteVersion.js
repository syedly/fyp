const { Schema, model } = require('mongoose');

/**
 * One immutable version of a student site: the sanitized static bundle (index.html body, styles.css, app.js), the
 * verified LMS data snapshot it shows (manifest), how it was made, and what the risk scanner found. Versions are
 * only ever created, never edited: restoring an old one creates a new version with the same content.
 */
const SOURCES = ['starter', 'ai', 'sync', 'restore'];
const MAX_PAGES = 6;

// A page besides the home page: /org/<slug>/<page slug>. Shares the version's styles.css and app.js.
const sitePageSchema = new Schema({
  slug: { type: String, required: true, match: /^[a-z][a-z0-9-]{1,29}$/ },
  title: { type: String, required: true, maxlength: 80 },
  html: { type: String, required: true, maxlength: 80 * 1024 },
}, { _id: false });

const siteVersionSchema = new Schema({
  siteId: { type: Schema.Types.ObjectId, ref: 'StudentSite', required: true, index: true },
  versionNumber: { type: Number, required: true, min: 1 },
  html: { type: String, default: '', maxlength: 80 * 1024 },
  css: { type: String, default: '', maxlength: 40 * 1024 },
  js: { type: String, default: '', maxlength: 30 * 1024 },
  pages: {
    type: [sitePageSchema],
    default: [],
    validate: { validator: (pages) => pages.length <= MAX_PAGES, message: `A site can have at most ${MAX_PAGES} extra pages` },
  },
  // Verified LMS data, built on the server only (services/studentSites/manifest.js).
  manifest: { type: Schema.Types.Mixed, required: true },
  source: { type: String, enum: SOURCES, required: true },
  promptUsed: { type: String, maxlength: 2000, default: '' },
  aiSummary: { type: String, maxlength: 1000, default: '' },
  aiModel: { type: String, default: null },
  restoredFromVersion: { type: Number, default: null },
  // [{ code, severity: 'removed' | 'warning', where: 'html' | 'css' | 'js', detail }]
  securityFlags: { type: [Schema.Types.Mixed], default: [] },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

siteVersionSchema.index({ siteId: 1, versionNumber: 1 }, { unique: true });

// Immutable: a version is never changed after it is created.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace']) {
  siteVersionSchema.pre(op, function blockUpdates() {
    throw new Error('Site versions are immutable');
  });
}
siteVersionSchema.pre('save', function blockResave() {
  if (!this.isNew) throw new Error('Site versions are immutable');
});

siteVersionSchema.statics.SOURCES = SOURCES;
siteVersionSchema.statics.MAX_PAGES = MAX_PAGES;

module.exports = model('SiteVersion', siteVersionSchema);
