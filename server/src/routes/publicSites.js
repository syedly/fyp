/**
 * Public hosting of approved student sites.
 *
 * - GET /org/<slug>/ serves the home page of the site's admin-approved version (publishedVersionId) and
 *   GET /org/<slug>/<page> one of its pages; /org/<slug> redirects to /org/<slug>/ so page links resolve under it.
 *   A site that was never approved, or is unknown, gets a 404 page; a suspended site gets a 503 page. Responses are
 *   never cached, so a suspension (the kill switch) takes effect on the very next request.
 * - POST /org/<slug>/contact receives the platform contact form (built by the renderer, never by the student) of a
 *   live page that has one: rate-limited, size-limited, plain text, a spam trap, delivered to the owner's studio.
 * - When STUDENT_SITES_BASE_DOMAIN is set, org.<slug>.<base> and <slug>.org.<base> are served by the same handlers
 *   ("/", "/<page>", POST "/contact"); on those hosts nothing else of the app (no API) is reachable.
 * Every response carries a strict Content-Security-Policy: inline styles and scripts of the page itself only, no
 * network access (connect-src 'none'), no plugins, images and fonts from https: or data: only, and form posts only
 * to the site's own contact address on a page that has the platform form (form-action 'none' everywhere else).
 */
const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const StudentSite = require('../models/StudentSite');
const SiteVersion = require('../models/SiteVersion');
const SiteContactMessage = require('../models/SiteContactMessage');
const { notify } = require('../services/notify');
const { sitesEnabled, baseDomain, contactMessagesPerDay, PAGE_SLUG, RESERVED_PAGE_SLUGS } = require('../services/studentSites/config');
const { slugProblem } = require('../services/studentSites/slug');
const { renderSiteDocument, statusPage, hasContactPlaceholder, contactFormTargets } = require('../services/studentSites/renderer');

const router = express.Router();

const siteCsp = (formTargets = []) => [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
  'img-src https: data:',
  'font-src https: data:',
  "connect-src 'none'",
  `form-action ${formTargets.length ? formTargets.join(' ') : "'none'"}`,
  "frame-ancestors 'self'",
  "base-uri 'none'",
].join('; ');
const SITE_CSP = siteCsp();

function strictHeaders(res, formTargets = []) {
  res.removeHeader('Content-Security-Policy-Report-Only');
  res.set({
    'Content-Security-Policy': siteCsp(formTargets),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'SAMEORIGIN',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=(), display-capture=()',
  });
}

function sendPage(res, status, html) {
  res.status(status).type('html').send(html);
}

const notFoundPage = () => statusPage('Site not found', 'There is no published student site at this address.');
const validPage = (page) => !page || (PAGE_SLUG.test(page) && !RESERVED_PAGE_SLUGS.has(page));

/** The contact address of a site, as the visitor's browser sees it (path form or site host form). */
function contactAction(req, slug, onSiteHost) {
  const origin = `${req.protocol}://${req.get('host')}`;
  return onSiteHost ? `${origin}/contact` : `${origin}/org/${encodeURIComponent(slug)}/contact`;
}

async function liveSite(slug) {
  const site = await StudentSite.findOne({ slug }).select('slug title status studentId publishedVersionId').lean();
  if (!site || !site.publishedVersionId) return { site: null };
  if (site.status === 'suspended') return { site, suspended: true };
  const version = await SiteVersion.findOne({ _id: site.publishedVersionId, siteId: site._id }).lean();
  return { site: version ? site : null, version };
}

async function serveSite(slug, req, res, page = '', onSiteHost = false) {
  strictHeaders(res);
  if (!sitesEnabled() || slugProblem(slug) || !validPage(page)) return sendPage(res, 404, notFoundPage());
  const { site, version, suspended } = await liveSite(slug);
  if (suspended) return sendPage(res, 503, statusPage('Site unavailable', 'This site is temporarily unavailable.'));
  if (!site) return sendPage(res, 404, notFoundPage());
  const action = contactAction(req, slug, onSiteHost);
  const { document, found, hasContactForm } = renderSiteDocument({
    html: version.html, css: version.css, js: version.js, pages: version.pages, manifest: version.manifest,
    title: site.title, page, contactAction: action,
  });
  if (!found) return sendPage(res, 404, statusPage('Page not found', 'This site has no page at this address.'));
  if (hasContactForm) strictHeaders(res, contactFormTargets(action));
  return sendPage(res, 200, document);
}

// ------------------------------------------------------------------------------------------- contact form

const contactLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.STUDENT_SITES_CONTACT_RATE_MAX) || 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    strictHeaders(res);
    sendPage(res, 429, statusPage('Too many messages', 'Please wait a few minutes before sending another message.'));
  },
});
const contactBody = express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 10 });
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const plain = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

async function receiveContact(slug, req, res) {
  strictHeaders(res);
  if (!sitesEnabled() || slugProblem(slug)) return sendPage(res, 404, notFoundPage());
  const { site, version, suspended } = await liveSite(slug);
  if (suspended) return sendPage(res, 503, statusPage('Site unavailable', 'This site is temporarily unavailable.'));
  if (!site) return sendPage(res, 404, notFoundPage());
  const page = plain(req.body?.page, 30).toLowerCase();
  const back = { link: page && validPage(page) ? page : './', linkText: 'Back to the site' };
  const pageHtml = !validPage(page) ? null : page ? version.pages?.find((p) => p.slug === page)?.html : version.html;
  if (!pageHtml || !hasContactPlaceholder(pageHtml)) {
    return sendPage(res, 404, statusPage('No contact form', 'This page has no contact form.', back));
  }
  // The spam trap is hidden from people; bots that fill it get the same answer as everyone, and nothing is stored.
  if (plain(req.body?.website, 200)) return sendPage(res, 200, statusPage('Message sent', 'Thank you! Your message was delivered.', back));

  const name = plain(req.body?.name, 100);
  const email = plain(req.body?.email, 200);
  const message = plain(req.body?.message, 2000);
  if (!name || !message || (email && !EMAIL.test(email))) {
    return sendPage(res, 400, statusPage('Message not sent', 'Please give your name and a message (and a valid email if you add one), then try again.', back));
  }
  const today = await SiteContactMessage.countDocuments({ siteId: site._id, createdAt: mongoose.trusted({ $gte: new Date(Date.now() - 86400e3) }) });
  if (today >= contactMessagesPerDay()) {
    return sendPage(res, 429, statusPage('Message not sent', 'This site has received a lot of messages today. Please try again tomorrow.', back));
  }
  await SiteContactMessage.create({ siteId: site._id, studentId: site.studentId, name, email, message, page });
  notify(req.app.get('io'), [site.studentId], {
    type: 'site-message',
    title: `New message from your website: ${name}`.slice(0, 300),
    body: message.slice(0, 300),
    link: '/studio',
  });
  return sendPage(res, 200, statusPage('Message sent', 'Thank you! Your message was delivered.', back));
}

// ------------------------------------------------------------------------------------------------ routes

// The home page lives at /org/<slug>/ (with the slash), so links to its pages ("about") resolve to /org/<slug>/about.
router.get('/org/:slug', (req, res, next) => {
  const slug = String(req.params.slug || '').toLowerCase();
  if (!req.path.endsWith('/')) {
    strictHeaders(res);
    return res.redirect(301, `/org/${encodeURIComponent(slug)}/`);
  }
  return serveSite(slug, req, res).catch(next);
});
router.post('/org/:slug/contact', contactLimiter, contactBody, (req, res, next) => {
  receiveContact(String(req.params.slug || '').toLowerCase(), req, res).catch(next);
});
router.get('/org/:slug/:page', (req, res, next) => {
  serveSite(String(req.params.slug || '').toLowerCase(), req, res, String(req.params.page || '').toLowerCase()).catch(next);
});

/** org.<slug>.<base> and <slug>.org.<base> (only when STUDENT_SITES_BASE_DOMAIN is set). Mount before every other route. */
function siteHostMiddleware(req, res, next) {
  const base = baseDomain();
  if (!base) return next();
  const host = String(req.hostname || '').toLowerCase();
  if (!host.endsWith(`.${base}`)) return next();
  const label = host.slice(0, -(base.length + 1));
  const match = label.match(/^org\.([a-z0-9-]+)$/) || label.match(/^([a-z0-9-]+)\.org$/);
  if (!match) return next();
  const parts = req.path.split('/').filter(Boolean);
  if (req.method === 'POST' && parts.length === 1 && parts[0] === 'contact') {
    return contactLimiter(req, res, () => contactBody(req, res, (err) => (err ? next(err) : receiveContact(match[1], req, res).catch(next))));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    strictHeaders(res);
    return res.status(405).set('Allow', 'GET, HEAD').type('text').send('Method not allowed');
  }
  // "/" is the home page, "/<page>" one of its pages; nothing deeper exists.
  if (parts.length > 1) {
    strictHeaders(res);
    return sendPage(res, 404, statusPage('Page not found', 'This site has no page at this address.'));
  }
  return serveSite(match[1], req, res, (parts[0] || '').toLowerCase(), true).catch(next);
}

module.exports = router;
module.exports.siteHostMiddleware = siteHostMiddleware;
module.exports.SITE_CSP = SITE_CSP;
module.exports.siteCsp = siteCsp;
