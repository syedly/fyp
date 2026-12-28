/**
 * Builds the single HTML document of a student site from a stored version: sanitize again (rules may be newer than
 * the version), fill every data-lms="path" slot from the verified manifest (replacing whatever the element held),
 * embed the manifest as JSON for the page script, and inline styles.css and app.js. The studio preview, the admin
 * review and the live /org/<slug> page all use this, so they show exactly the same thing.
 */
const { parseDocument } = require('htmlparser2');
const { findAll } = require('domutils');
const { Text } = require('domhandler');
const serializer = require('dom-serializer');
const { sanitizeBundle } = require('./sanitizer');

const renderDom = serializer.default || serializer;
const SLOT_PATH = /^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+){0,4}$/;
// The live page also gets this as a header (with frame-ancestors); in the document it covers previews, which are
// srcdoc iframes and receive no headers. The sanitizer removes any <meta> from student HTML, so this is the only one.
// form-action allows only the site's own contact address, and only on a live page that has the platform form.
const documentCsp = (formTargets = []) => "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:; font-src https: data:; connect-src 'none'; "
  + `form-action ${formTargets.length ? formTargets.join(' ') : "'none'"}; base-uri 'none'`;

/** CSP sources for a contact address, accepting http and https (a proxy may change the scheme). */
function contactFormTargets(contactAction) {
  try {
    const url = new URL(contactAction);
    return [`http://${url.host}${url.pathname}`, `https://${url.host}${url.pathname}`];
  } catch {
    return [];
  }
}
const EMPTY = '—';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** A double-quoted attribute value (CSP keywords keep their readable 'quotes'). */
const attr = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** JSON that cannot end the <script> element or start an HTML comment. */
function jsonForScript(value) {
  return JSON.stringify(value ?? {})
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** The verified value at a dotted path ("stats.averageScore"), as text, or null. Only own properties. */
function slotValue(manifest, path) {
  if (typeof path !== 'string' || !SLOT_PATH.test(path)) return null;
  let value = manifest;
  for (const key of path.split('.')) {
    if (value == null || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, key)) return null;
    value = value[key];
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return null;
}

/**
 * The platform's contact form, put wherever a page has <div data-feham-contact></div>. Built here, never by the
 * student or the AI: fixed fields (name, email, message, a spam trap), a fixed note, and the site's own contact
 * address as its only possible target (the live page's CSP allows form posts to that address only). In a preview
 * it is shown disabled (it only sends from the live site).
 */
function contactFormHtml({ action, preview, ownerName, page }) {
  const owner = escapeHtml(ownerName || 'the owner of this site');
  return [
    `<form class="feham-contact" method="post" action="${escapeHtml(preview ? '#' : action || '#')}" accept-charset="utf-8">`,
    `<fieldset class="feham-contact-fields"${preview ? ' disabled' : ''}>`,
    `<p class="feham-contact-note">Your message goes to ${owner} through Feham. Never share passwords or other private information.${preview ? ' (Preview: the form sends messages from your live site.)' : ''}</p>`,
    '<label>Your name <input name="name" required maxlength="100" autocomplete="name"></label>',
    '<label>Your email, so they can reply <input name="email" type="email" maxlength="200" autocomplete="email"></label>',
    '<label>Message <textarea name="message" required maxlength="2000" rows="5"></textarea></label>',
    '<label class="feham-hp" aria-hidden="true">Leave empty <input name="website" tabindex="-1" autocomplete="off"></label>',
    `<input type="hidden" name="page" value="${escapeHtml(page || '')}">`,
    '<button type="submit">Send message</button>',
    '</fieldset>',
    '</form>',
  ].join('');
}

const CONTACT_FORM_CSS = '.feham-contact{max-width:36rem}.feham-contact-fields{border:0;margin:0;padding:0;display:grid;gap:.8rem}'
  + '.feham-contact label{display:grid;gap:.3rem;font-weight:600}'
  + '.feham-contact input,.feham-contact textarea{font:inherit;padding:.6rem .75rem;border:1px solid #c8d6d3;border-radius:.6rem;background:#fff;color:#102a27}'
  + '.feham-contact button{justify-self:start;font:inherit;font-weight:700;padding:.6rem 1.2rem;border:0;border-radius:.6rem;background:#0d9488;color:#fff;cursor:pointer}'
  + '.feham-contact button:disabled,.feham-contact fieldset:disabled{opacity:.7;cursor:not-allowed}'
  + '.feham-contact-note{margin:0;font-size:.85rem;opacity:.85}'
  + '.feham-hp{position:absolute!important;left:-9999px!important;width:1px!important;height:1px!important;overflow:hidden!important}';

const hasContactPlaceholder = (html) => /\sdata-feham-contact(?:[\s=>]|$)/i.test(String(html || ''));

// A link to the site's own pages: "./" (home), "about", "./about", "about/".
const INTERNAL_PAGE_LINK = /^(?:\.\/?|\.\/[a-z][a-z0-9-]*\/?|[a-z][a-z0-9-]*\/?)$/;

/**
 * Replaces the whole content of every [data-lms] element with its verified value ("—" when there is none). In a
 * preview (a sandboxed srcdoc frame, where relative links lead nowhere) links between the site's pages become
 * inert: the studio switches pages with its own page tabs.
 */
function fillSlots(html, manifest, { preview = false, contactAction = '', page = '' } = {}) {
  const doc = parseDocument(String(html || ''));
  const slots = findAll((node) => Boolean(node.attribs) && Object.prototype.hasOwnProperty.call(node.attribs, 'data-lms'), doc.children);
  for (const element of slots) {
    const text = new Text(slotValue(manifest, element.attribs['data-lms']) ?? EMPTY);
    text.parent = element;
    element.children = [text];
  }
  // The platform contact form replaces whatever the placeholder held.
  const contactSlots = findAll((node) => Boolean(node.attribs) && Object.prototype.hasOwnProperty.call(node.attribs, 'data-feham-contact'), doc.children);
  for (const element of contactSlots) {
    const form = parseDocument(contactFormHtml({ action: contactAction, preview, ownerName: manifest?.student?.firstName || manifest?.student?.name, page })).children;
    for (const node of form) node.parent = element;
    element.children = form;
  }
  if (preview) {
    for (const link of findAll((node) => node.name === 'a' && typeof node.attribs?.href === 'string', doc.children)) {
      const href = link.attribs.href.trim();
      if (INTERNAL_PAGE_LINK.test(href)) {
        link.attribs.href = '#';
        link.attribs['data-page-link'] = href.replace(/^\.\/?|\/$/g, '') || 'home';
      }
    }
  }
  return renderDom(doc, { encodeEntities: 'utf8' });
}

/**
 * The full document of the home page (page '') or of one extra page. Returns { document, flags, blocked, found }:
 * found is false when the version has no such page. `preview` makes links between pages inert (see fillSlots).
 */
function renderSiteDocument({ html, css, js, pages = [], manifest, title, page = '', preview = false, contactAction = '' }) {
  const clean = sanitizeBundle({ html, css, js, pages });
  const current = page ? clean.pages.find((p) => p.slug === page) : null;
  if (page && !current) return { document: '', flags: clean.flags, blocked: clean.blocked, found: false, hasContactForm: false };
  const pageHtml = current ? current.html : clean.html;
  const hasContactForm = hasContactPlaceholder(pageHtml);
  const body = fillSlots(pageHtml, manifest, { preview, contactAction, page: current ? current.slug : '' });
  const siteTitle = title || manifest?.student?.name || 'Student site';
  const document = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${attr(documentCsp(hasContactForm && !preview ? contactFormTargets(contactAction) : []))}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(current ? `${current.title} · ${siteTitle}` : siteTitle)}</title>`,
    // Platform base rule: `hidden` always hides, even when the site's stylesheet gives the element a display
    // value (an AI stylesheet doing that showed "nothing here yet" notes under full lists).
    `<style>[hidden]{display:none !important}${hasContactForm ? CONTACT_FORM_CSS : ''}</style>`,
    '<style>',
    clean.css,
    '</style>',
    '</head>',
    `<body data-page="${escapeHtml(current ? current.slug : '')}">`,
    body,
    `<script type="application/json" id="lms-data">${jsonForScript(manifest)}</script>`,
    '<script>',
    clean.js,
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
  return { document, flags: clean.flags, blocked: clean.blocked, found: true, hasContactForm };
}

/** A small standalone page for "not found" / "unavailable" / "message sent" (served with the same strict headers). */
function statusPage(title, message, { link = '', linkText = '' } = {}) {
  const back = link ? `<p style="margin-top:1rem"><a href="${escapeHtml(link)}">${escapeHtml(linkText || 'Back')}</a></p>` : '';
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f4f7f6;color:#14332f}',
    'main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:0;color:#4b6b66}</style>',
    `</head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${back}</main></body></html>`,
  ].join('');
}

module.exports = {
  renderSiteDocument, fillSlots, slotValue, jsonForScript, escapeHtml, statusPage, hasContactPlaceholder, contactFormTargets,
};
