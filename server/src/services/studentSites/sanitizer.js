/**
 * Sanitizer and risk scanner for student site bundles. Runs on every AI-generated bundle before it is saved, and
 * again on every render (preview and live), so a rule added later also applies to versions saved earlier.
 *
 * - HTML: an allowlist (sanitize-html). Scripts, event handlers, javascript: URLs, iframes, objects, embeds, forms,
 *   meta refresh, base, link and inline style attributes are removed; links may only be https:, mailto: or #anchors,
 *   images only https: or inline PNG/JPEG/GIF/WebP data. An element claiming the id "lms-data" (the verified data
 *   block) is removed.
 * - CSS: @import, url() other than https:/inline images, expression(), behavior, -moz-binding, javascript: and
 *   anything that could close the <style> element are removed.
 * - JS: cannot be cleaned safely, so it is scanned. Network calls, cookies and storage, parent/top/opener access,
 *   postMessage, navigation, eval/Function, document.write, workers and "</script" BLOCK the bundle (the AI harness
 *   then retries once, and the renderer drops blocked JS). Obfuscation and verified-data access are WARNINGS for the
 *   admin reviewer.
 * Each finding is { code, severity: 'blocked' | 'removed' | 'warning', where: 'html' | 'css' | 'js', detail }.
 */
// sanitize-html (and the htmlparser2 it uses) from the CommonJS bundle (see ./htmlLibs.js).
const { sanitizeHtml: sanitizeHtmlLib } = require('./htmlLibs');
const { LIMITS, PAGE_SLUG, RESERVED_PAGE_SLUGS } = require('./config');

const ALLOWED_TAGS = [
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'blockquote', 'br', 'button', 'caption', 'cite', 'code', 'col',
  'colgroup', 'data', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'footer', 'h1',
  'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'meter', 'nav',
  'ol', 'p', 'pre', 'progress', 'q', 's', 'samp', 'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var', 'wbr',
];
const GLOBAL_ATTRIBUTES = ['class', 'id', 'title', 'role', 'lang', 'dir', 'hidden', 'tabindex', 'aria-*', 'data-*'];
const ALLOWED_ATTRIBUTES = {
  '*': GLOBAL_ATTRIBUTES,
  a: ['href', 'target', 'rel'],
  img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
  time: ['datetime'],
  data: ['value'],
  td: ['colspan', 'rowspan', 'headers'],
  th: ['colspan', 'rowspan', 'scope', 'headers'],
  col: ['span'],
  colgroup: ['span'],
  ol: ['start', 'reversed', 'type'],
  button: ['type'],
  details: ['open'],
  progress: ['value', 'max'],
  meter: ['value', 'min', 'max', 'low', 'high', 'optimum'],
};
const SAFE_IMAGE_DATA = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const DATA_ID = 'lms-data';

function finding(code, severity, where, detail) {
  return { code, severity, where, detail };
}

// ------------------------------------------------------------------------------------------------- HTML

const HTML_RISKS = [
  [/<\s*script\b/i, 'html-script-tag', 'A <script> element (scripts belong in app.js).'],
  [/\son[a-z]+\s*=/i, 'html-event-handler', 'An inline event handler attribute (onclick, onerror, …).'],
  [/javascript\s*:/i, 'html-javascript-url', 'A javascript: URL.'],
  [/<\s*(?:iframe|frame|frameset)\b/i, 'html-iframe', 'An embedded frame.'],
  [/<\s*(?:object|embed|applet)\b/i, 'html-object-embed', 'An <object>, <embed> or <applet> element.'],
  [/<\s*meta\b/i, 'html-meta', 'A <meta> element (for example a refresh redirect).'],
  [/<\s*base\b/i, 'html-base', 'A <base> element.'],
  [/<\s*link\b/i, 'html-link', 'A <link> element (external stylesheet or resource).'],
  [/<\s*(?:form|input|textarea|select)\b/i, 'html-form', 'A form or form field (sites cannot collect input).'],
  [/<\s*style\b/i, 'html-style-tag', 'A <style> element (styles belong in styles.css).'],
  [/\sstyle\s*=/i, 'html-inline-style', 'An inline style attribute (use classes in styles.css).'],
  [/<\s*svg\b/i, 'html-svg', 'Inline SVG (not allowed: it can carry scripts).'],
  [/\b(?:src|href)\s*=\s*["']?\s*(?:http:|\/\/|data:(?!image\/(?:png|jpe?g|gif|webp);base64,))/i, 'html-unsafe-url', 'A link or image that is not https:, mailto:, an #anchor or an inline image.'],
  [/\bid\s*=\s*["']?lms-data\b/i, 'html-spoofed-data-block', 'An element claiming the id "lms-data" (the verified data block).'],
];

function sanitizeHtml(html) {
  const flags = HTML_RISKS
    .filter(([pattern]) => pattern.test(html))
    .map(([, code, detail]) => finding(code, 'removed', 'html', detail));
  const clean = sanitizeHtmlLib(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ['https', 'mailto'],
    allowedSchemesByTag: { img: ['https', 'data'] },
    allowedSchemesAppliedToAttributes: ['href', 'src', 'cite'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'title', 'iframe', 'object', 'embed', 'svg', 'math', 'template'],
    transformTags: {
      a: (tagName, attribs) => {
        const next = { ...attribs };
        if (next.target) {
          next.target = '_blank';
          next.rel = 'noopener noreferrer';
        }
        return { tagName, attribs: next };
      },
      button: (tagName, attribs) => ({ tagName, attribs: { ...attribs, type: 'button' } }),
    },
    exclusiveFilter: (frame) => frame.tag === 'img' && /^data:/i.test(frame.attribs.src || '') && !SAFE_IMAGE_DATA.test(frame.attribs.src),
  });
  // Ids are free, except the one the verified data block uses.
  const unspoofed = clean.replace(/\sid="lms-data"/gi, '');
  return { html: unspoofed, flags };
}

// -------------------------------------------------------------------------------------------------- CSS

function sanitizeCss(css) {
  const flags = [];
  let out = String(css || '');
  const drop = (pattern, code, detail, replacement = '') => {
    if (pattern.test(out)) {
      flags.push(finding(code, 'removed', 'css', detail));
      out = out.replace(pattern, replacement);
    }
  };
  drop(/<[^>]*>?|<!--|-->/g, 'css-markup', 'Markup inside the stylesheet (it could close the <style> element).');
  drop(/@import[^;]*;?/gi, 'css-import', 'An @import rule (loads outside files).');
  // url( … ) with one level of nested brackets, so url(javascript:alert(1)) is removed whole.
  drop(/url\(\s*(['"]?)(?!https:|data:image\/(?:png|jpe?g|gif|webp);base64,)(?:[^()]|\([^()]*\))*?\1\s*\)/gi, 'css-unsafe-url', 'A url() that is not https: or an inline image.', 'none');
  drop(/expression\s*\(/gi, 'css-expression', 'A CSS expression().', '(');
  drop(/(?:behavior|-moz-binding)\s*:[^;}]*/gi, 'css-binding', 'A behavior / -moz-binding property.');
  drop(/javascript\s*:/gi, 'css-javascript-url', 'A javascript: URL.');
  // Allowed, but worth a reviewer's look: possible phishing around the contact form.
  if (/content\s*:\s*(['"])[^'"]*\b(?:password|passcode|log\s*-?\s*in|sign\s*-?\s*in|otp|one[-\s]time|card|cvv|bank)\b/i.test(out)) {
    flags.push(finding('css-credential-text', 'warning', 'css', 'Stylesheet text (content:) mentions passwords, logins or card details (possible phishing).'));
  }
  if (/feham-contact-note|feham-contact[^{]*\{[^}]*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0\b)/i.test(out)) {
    flags.push(finding('css-contact-note', 'warning', 'css', 'Stylesheet changes or hides the contact form or its safety note.'));
  }
  return { css: out, flags };
}

// --------------------------------------------------------------------------------------------------- JS

const JS_BLOCKED = [
  [/\bfetch\s*\(/, 'js-network-fetch', 'fetch() network request.'],
  [/\bXMLHttpRequest\b/, 'js-network-xhr', 'XMLHttpRequest network request.'],
  [/\bWebSocket\b/, 'js-network-websocket', 'WebSocket connection.'],
  [/\bEventSource\b/, 'js-network-eventsource', 'EventSource connection.'],
  [/\bsendBeacon\b/, 'js-network-beacon', 'navigator.sendBeacon().'],
  [/\bRTCPeerConnection\b/, 'js-network-webrtc', 'WebRTC connection.'],
  [/\bimportScripts\b|\bimport\s*\(|^\s*import\s|\bnew\s+(?:Shared)?Worker\b|\bserviceWorker\b/m, 'js-load-code', 'Loading other code (import, workers).'],
  [/\bdocument\s*\.\s*cookie\b/, 'js-cookie', 'document.cookie access.'],
  [/\b(?:localStorage|sessionStorage|indexedDB)\b|\bcaches\s*\./, 'js-storage', 'Browser storage access (localStorage, sessionStorage, indexedDB, caches).'],
  [/\b(?:window|self|globalThis)\s*\.\s*(?:parent|top|opener|frameElement)\b|\b(?:parent|top|opener)\s*\.\s*(?:location|document|window|postMessage|frames)\b|\bframeElement\b/, 'js-parent-access', 'Access to the parent page, top window or opener.'],
  [/\bpostMessage\s*\(/, 'js-postmessage', 'postMessage() to other windows.'],
  [/\blocation\s*(?:\.\s*(?:href|hash|search|pathname|host|hostname|protocol)\s*)?=(?!=)|\blocation\s*\.\s*(?:assign|replace|reload)\s*\(|\bwindow\s*\.\s*open\s*\(|\bhistory\s*\.\s*(?:push|replace)State\b/, 'js-navigation', 'Navigation or opening windows (location, window.open, history).'],
  [/\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(|\bset(?:Timeout|Interval)\s*\(\s*['"`]/, 'js-eval', 'Running code from text (eval, Function, string timers).'],
  [/\bdocument\s*\.\s*(?:write|writeln|domain)\b/, 'js-document-write', 'document.write / document.domain.'],
  [/<\/\s*script|<!--/i, 'js-script-breakout', 'Text that could close the <script> element.'],
  // Only the platform's own contact form may exist, and page scripts may never read or change it.
  [/\bdocument\s*\.\s*forms\b|feham-contact|\.elements\b|\.action\s*=|\bsubmit\s*\(|\brequestSubmit\b|getElementsByTagName\s*\(\s*['"`](?:form|input|textarea|select|button)\b|createElement\s*\(\s*['"`](?:form|input|textarea|select)\b|querySelector(?:All)?\s*\([^)]*(?:\bform\b|\binput\b|\btextarea\b|\bselect\b|\[name\s*=)|closest\s*\(\s*['"`]form/i, 'js-form-access', 'Reads or changes forms or form fields (only the platform contact form may exist, and scripts may not touch it).'],
];
const JS_WARNINGS = [
  [/\b(?:atob|btoa)\s*\(|\bString\s*\.\s*fromCharCode\b|\\x[0-9a-f]{2}|\\u[0-9a-f]{4}/i, 'js-obfuscation', 'Encoded text or character codes (possible obfuscation).'],
  [/\b(?:window|self|globalThis|document)\s*\[/, 'js-dynamic-property', 'Dynamic property access on window or document (possible obfuscation).'],
  [/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/, 'js-inner-html', 'Writes HTML from text (check it only uses verified data or fixed text).'],
  // Reading the #lms-data JSON is the intended way to show data; selecting the server-filled slots is not needed.
  [/data-lms|dataset\s*\.\s*lms\b/, 'js-verified-data', 'Selects the server-filled data slots (check it never changes the verified numbers).'],
];

function scanJs(js) {
  const text = String(js || '');
  return [
    ...JS_BLOCKED.filter(([pattern]) => pattern.test(text)).map(([, code, detail]) => finding(code, 'blocked', 'js', detail)),
    ...JS_WARNINGS.filter(([pattern]) => pattern.test(text)).map(([, code, detail]) => finding(code, 'warning', 'js', detail)),
  ];
}

// ------------------------------------------------------------------------------------------ verified data

const HARDCODED_STAT = /(?<![\w.])\d{1,3}(?:\.\d+)?\s?%|\b(?:score|scored|success|passed|attempts?|streak)\b[^<]{0,24}\b\d+/i;

/** Warnings for text that looks like a statistic typed into the page instead of a verified data slot. */
const CREDENTIAL_WORDS = /\b(?:password|passcode|verification code|one[-\s]time code|otp|card number|cvv|bank account)\b/i;

function scanVerifiedData(html) {
  const withoutSlots = String(html || '').replace(/<([a-z0-9]+)\b[^>]*\bdata-lms\s*=[^>]*>[\s\S]*?<\/\1>/gi, '');
  const text = withoutSlots.replace(/<[^>]+>/g, ' ');
  const flags = [];
  if (HARDCODED_STAT.test(text)) {
    flags.push(finding('html-hardcoded-stat', 'warning', 'html', 'A number that looks like a score or statistic is typed into the page instead of using a verified data slot.'));
  }
  if (CREDENTIAL_WORDS.test(text)) {
    flags.push(finding('html-credential-words', 'warning', 'html', 'The page text mentions passwords, codes or card details (possible phishing).'));
  }
  return flags;
}

// ---------------------------------------------------------------------------------------------- bundle

/** A page title as plain text: no tags or control characters, at most 80 characters. */
function plainTitle(title) {
  return String(title || '').replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** The extra pages: each cleaned like the home page; bad, reserved, repeated or surplus pages are dropped. */
function sanitizePages(pages) {
  const flags = [];
  const clean = [];
  const seen = new Set();
  for (const page of Array.isArray(pages) ? pages : []) {
    const slug = String(page?.slug || '').trim().toLowerCase();
    if (!PAGE_SLUG.test(slug) || RESERVED_PAGE_SLUGS.has(slug) || seen.has(slug)) {
      flags.push(finding('page-invalid', 'removed', 'html', `A page with an invalid, reserved or repeated address ("${slug.slice(0, 30)}") was removed.`));
      continue;
    }
    if (clean.length >= LIMITS.maxPages) {
      flags.push(finding('page-limit', 'removed', 'html', `Page "${slug}" was removed: a site can have at most ${LIMITS.maxPages} extra pages.`));
      continue;
    }
    seen.add(slug);
    const cleaned = sanitizeHtml(String(page.html || ''));
    const pageFlags = [...cleaned.flags, ...scanVerifiedData(cleaned.html)];
    flags.push(...pageFlags.map((flag) => ({ ...flag, detail: `Page "${slug}": ${flag.detail}` })));
    clean.push({ slug, title: plainTitle(page.title) || slug, html: cleaned.html });
  }
  return { pages: clean, flags };
}

/**
 * Cleans a bundle. Returns { html, css, js, pages, flags, blocked }: blocked is true when the JS contains a blocked
 * pattern, in which case js is returned empty.
 */
function sanitizeBundle({ html = '', css = '', js = '', pages = [] } = {}) {
  const cleanHtml = sanitizeHtml(String(html));
  const cleanPages = sanitizePages(pages);
  const cleanCss = sanitizeCss(String(css));
  const jsFlags = scanJs(js);
  const blocked = jsFlags.some((flag) => flag.severity === 'blocked');
  const flags = [...cleanHtml.flags, ...scanVerifiedData(cleanHtml.html), ...cleanPages.flags, ...cleanCss.flags, ...jsFlags];
  return { html: cleanHtml.html, css: cleanCss.css, js: blocked ? '' : String(js), pages: cleanPages.pages, flags, blocked };
}

module.exports = {
  sanitizeBundle, sanitizeHtml, sanitizeCss, sanitizePages, scanJs, scanVerifiedData, plainTitle, DATA_ID, ALLOWED_TAGS,
};
