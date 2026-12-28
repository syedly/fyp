/**
 * htmlparser2, domutils, domhandler, dom-serializer and sanitize-html for the student-site renderer and sanitizer,
 * from the CommonJS bundle made by scripts/build-html-libs.js (on npm install, and before start / dev / test).
 * Those packages ship only as ES modules, which Vercel's serverless runtime will not require(); the bundle keeps
 * their latest, patched versions without converting the whole server to ES modules.
 */
let libs;
try {
  libs = require('../../vendor/htmlLibs.cjs');
} catch (err) {
  if (err.code === 'MODULE_NOT_FOUND' && String(err.message).includes('htmlLibs.cjs')) {
    throw new Error('server/src/vendor/htmlLibs.cjs is missing: run "npm install" (or "npm run build:html-libs") in server/ to build it.');
  }
  throw err;
}

module.exports = libs;
