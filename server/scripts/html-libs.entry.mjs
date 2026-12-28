// What the student-site renderer and sanitizer use from the HTML packages. scripts/build-html-libs.js bundles this
// into src/vendor/htmlLibs.cjs (plain CommonJS), because these packages ship only as ES modules and Vercel's
// serverless runtime will not require() an ES module. sanitize-html is CommonJS but requires htmlparser2 itself,
// so it is bundled too, with its own (latest) htmlparser2.
export { parseDocument } from 'htmlparser2';
export { findAll } from 'domutils';
export { Text } from 'domhandler';
export { default as renderDom } from 'dom-serializer';
export { default as sanitizeHtml } from 'sanitize-html';
