// AI Site Studio: slugs, sanitizer and risk scanner, renderer (verified data slots, escaping, CSP), the AI harness
// (strict schema, retry once, abort), and the public route (strict headers, 404 / 503, kill switch). No database.
// The harness signs a short-lived "ai" token; the AI engine is mocked here, so any secret will do.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'site-studio-tests-only-secret';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const axios = require('axios');
const express = require('express');

const { slugProblem, slugBase, suggestSlug } = require('../src/services/studentSites/slug');
const { sanitizeBundle, scanJs } = require('../src/services/studentSites/sanitizer');
const { renderSiteDocument, fillSlots, slotValue } = require('../src/services/studentSites/renderer');
const { starterBundle } = require('../src/services/studentSites/starterTemplate');
const { achievementsFor } = require('../src/services/studentSites/manifest');
const { runAiEdit } = require('../src/services/studentSites/aiAgent');
const StudentSite = require('../src/models/StudentSite');
const SiteVersion = require('../src/models/SiteVersion');
const publicSites = require('../src/routes/publicSites');

const MANIFEST = {
  student: { name: 'Ayesha Khan', firstName: 'Ayesha', memberSince: '2026-09' },
  stats: { quizAttempts: 12, averageScore: 81.5, successRate: 91.7, quizzesCreated: 3, studyStreakDays: 9 },
  achievements: [], quizzesCreated: [], recentResults: [], blogs: [],
};

test('slugs: format, length and reserved words', async () => {
  assert.equal(slugProblem('ayesha-khan'), null);
  for (const bad of ['', 'ab', 'A-b', '-abc', 'abc-', 'a--b', '1abc', 'admin', 'api', 'org', 'www', 'auth', 'studio', 'x'.repeat(41)]) {
    assert.ok(slugProblem(bad), `${bad} should be refused`);
  }
  assert.equal(slugBase('Ayésha  Khan!!'), 'ayesha-khan');
  assert.equal(await suggestSlug('Ayesha Khan', async (s) => s === 'ayesha-khan'), 'ayesha-khan-2');
});

test('sanitizer removes dangerous HTML and CSS and flags them', () => {
  const r = sanitizeBundle({
    html: '<div id="lms-data">{}</div><h1 onclick="x()" style="color:red">Hi</h1><a href="javascript:alert(1)">x</a>'
      + '<script src="https://evil.example/x.js"></script><iframe src="https://e"></iframe><meta http-equiv="refresh" content="0">'
      + '<object data="x"></object><form action="https://e"><input></form><a href="https://ok.example" target="_blank">ok</a>',
    css: '@import url(https://evil.css); body{background:url(javascript:alert(1))} .a{background:url(https://ok/x.png)} </style><script>',
    js: '',
  });
  for (const gone of ['<script', 'onclick', 'javascript:', '<iframe', '<meta', '<object', '<form', '<input', 'style=', 'id="lms-data"']) {
    assert.ok(!r.html.includes(gone), `html should not contain ${gone}`);
  }
  assert.match(r.html, /<a href="https:\/\/ok.example" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.ok(!/@import|javascript:|<\//i.test(r.css));
  assert.match(r.css, /url\(https:\/\/ok\/x.png\)/);
  const codes = r.flags.map((f) => f.code);
  for (const code of ['html-script-tag', 'html-event-handler', 'html-javascript-url', 'html-iframe', 'html-meta', 'html-spoofed-data-block', 'css-import', 'css-unsafe-url', 'css-markup']) {
    assert.ok(codes.includes(code), `missing flag ${code}`);
  }
});

test('JS scanner blocks network, storage, parent access, navigation and eval', () => {
  const blocked = [
    'fetch("https://x")', 'new XMLHttpRequest()', 'new WebSocket("wss://x")', 'navigator.sendBeacon("x")',
    'document.cookie', 'localStorage.getItem("t")', 'window.parent.postMessage(1, "*")', 'top.location = "x"',
    'location.href = "https://evil"', 'window.open("x")', 'eval("1")', 'new Function("x")', 'document.write("x")',
    'var s = "</script>"', 'import("x")',
  ];
  for (const js of blocked) {
    const result = sanitizeBundle({ html: '<p>x</p>', css: '', js });
    assert.equal(result.blocked, true, `${js} should be blocked`);
    assert.equal(result.js, '');
  }
  assert.deepEqual(scanJs('document.getElementById("x").parentNode.textContent = "ok";'), []);
  assert.ok(scanJs('document.querySelector("[data-lms]").textContent = "100"').some((f) => f.code === 'js-verified-data'));
});

test('the starter template passes the sanitizer with no findings', () => {
  const clean = sanitizeBundle(starterBundle());
  assert.deepEqual(clean.flags, []);
  assert.equal(clean.blocked, false);
});

test('verified slots replace whatever the page typed, and text is escaped', () => {
  const html = fillSlots('<p><span data-lms="stats.averageScore">99<b>fake</b></span>% <span data-lms="nope.path">x</span></p>', MANIFEST);
  assert.equal(html, '<p><span data-lms="stats.averageScore">81.5</span>% <span data-lms="nope.path">—</span></p>');
  assert.equal(slotValue(MANIFEST, 'constructor'), null);
  assert.equal(slotValue(MANIFEST, 'student.__proto__'), null);
  const hostile = { ...MANIFEST, student: { name: '</script><img src=x onerror=alert(1)>' } };
  const { document } = renderSiteDocument({ html: '<h1 data-lms="student.name"></h1>', css: '', js: '', manifest: hostile, title: 'T' });
  assert.ok(!document.includes('<img src=x'));
  assert.ok(document.includes('\\u003c/script\\u003e'));
  assert.equal((document.match(/id="lms-data"/g) || []).length, 1);
  assert.match(document, /<meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'/);
  // `hidden` always wins over the site's own display rules, and comes before the site's stylesheet.
  assert.ok(document.indexOf('[hidden]{display:none !important}') < document.indexOf('<style>\n'));
});

test('achievements come only from the verified numbers', () => {
  const ids = achievementsFor({ quizAttempts: 12, perfectScores: 1, averageScore: 85, quizzesCreated: 0, studyStreakDays: 2, studyMinutes: 0, publishedPosts: 0 }).map((a) => a.id);
  assert.deepEqual(ids, ['first-quiz', 'ten-quizzes', 'perfect-score', 'high-achiever']);
});

// ----------------------------------------------------------------------------------------------- AI harness

const USER = { _id: '507f1f77bcf86cd799439011', role: 'Student' };
const GOOD = { html: '<main><h1 data-lms="student.name"></h1></main>', css: 'main{padding:1rem}', js: '', ai_summary: 'Calmer layout.' };

function withEngineReplies(t, replies) {
  const calls = [];
  t.mock.method(axios, 'post', async (url, payload) => {
    calls.push(payload);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return { data: next };
  });
  return calls;
}
const invalidFromEngine = () => Object.assign(new Error('422'), {
  response: { status: 422, data: { detail: { code: 'AI_SITE_INVALID_OUTPUT', error: 'html: field required' } } },
});

test('harness accepts a valid bundle on the first try', async (t) => {
  const calls = withEngineReplies(t, [{ bundle: GOOD, model: 'gemini-test' }]);
  const result = await runAiEdit({ user: USER, prompt: 'calmer', current: {}, manifest: MANIFEST });
  assert.equal(result.attempts, 1);
  assert.equal(result.summary, 'Calmer layout.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].previous_error, null);
});

test('harness retries once with the exact validation error, then succeeds', async (t) => {
  const calls = withEngineReplies(t, [{ bundle: { ...GOOD, extra: 'x' } }, { bundle: GOOD }]);
  const result = await runAiEdit({ user: USER, prompt: 'calmer', current: {}, manifest: MANIFEST });
  assert.equal(result.attempts, 2);
  assert.match(calls[1].previous_error, /Unrecognized key|extra/i);
});

test('harness treats blocked JavaScript as a failure and retries with the reason', async (t) => {
  const calls = withEngineReplies(t, [{ bundle: { ...GOOD, js: 'fetch("https://evil")' } }, { bundle: GOOD }]);
  const result = await runAiEdit({ user: USER, prompt: 'calmer', current: {}, manifest: MANIFEST });
  assert.equal(result.attempts, 2);
  assert.match(calls[1].previous_error, /fetch\(\)/);
});

test('harness aborts after the second invalid reply', async (t) => {
  withEngineReplies(t, [invalidFromEngine(), { bundle: { ...GOOD, html: 'x'.repeat(80 * 1024 + 1) } }]);
  await assert.rejects(
    runAiEdit({ user: USER, prompt: 'calmer', current: {}, manifest: MANIFEST }),
    (err) => err.code === 'AI_SITE_INVALID' && err.status === 422,
  );
});

test('harness does not retry an engine timeout', async (t) => {
  const calls = withEngineReplies(t, [Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })]);
  await assert.rejects(runAiEdit({ user: USER, prompt: 'calmer', current: {}, manifest: MANIFEST }), (err) => err.code === 'AI_TIMEOUT');
  assert.equal(calls.length, 1);
});

// ---------------------------------------------------------------------------------------------- public route

async function getPage(t, path, { site = null, version = null, enabled = 'true', host } = {}) {
  process.env.STUDENT_SITES_ENABLED = enabled;
  t.mock.method(StudentSite, 'findOne', () => ({ select: () => ({ lean: async () => site }) }));
  t.mock.method(SiteVersion, 'findOne', () => ({ lean: async () => version }));
  const app = express();
  app.use(publicSites.siteHostMiddleware);
  app.use(publicSites);
  const server = http.createServer(app).listen(0);
  t.after(() => server.close());
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    http.get({ port, path, headers: host ? { Host: host } : {} }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

const SITE = { _id: 's1', slug: 'ayesha-khan', title: 'Ayesha', status: 'published', publishedVersionId: 'v1' };
const VERSION = { _id: 'v1', siteId: 's1', ...sanitizeBundle(starterBundle()), manifest: MANIFEST };

test('/org/<slug> serves the approved version with the strict headers', async (t) => {
  const page = await getPage(t, '/org/ayesha-khan/', { site: SITE, version: VERSION });
  assert.equal(page.status, 200);
  assert.equal(page.headers['content-security-policy'], publicSites.SITE_CSP);
  assert.match(page.headers['content-security-policy'], /default-src 'none'.*connect-src 'none'.*form-action 'none'.*frame-ancestors 'self'.*base-uri 'none'/);
  assert.equal(page.headers['x-content-type-options'], 'nosniff');
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.match(page.body, /data-lms="student.name">Ayesha Khan</);
});

test('/org/<slug>: never approved -> 404, suspended -> 503, feature off -> 404', async (t) => {
  assert.equal((await getPage(t, '/org/ayesha-khan/', { site: { ...SITE, publishedVersionId: null, status: 'pending_approval' } })).status, 404);
  const suspended = await getPage(t, '/org/ayesha-khan/', { site: { ...SITE, status: 'suspended' }, version: VERSION });
  assert.equal(suspended.status, 503);
  assert.equal(suspended.headers['content-security-policy'], publicSites.SITE_CSP);
  assert.equal((await getPage(t, '/org/ayesha-khan/', { site: SITE, version: VERSION, enabled: 'false' })).status, 404);
  assert.equal((await getPage(t, '/org/admin/', { site: SITE, version: VERSION })).status, 404);
});

const WITH_PAGES = {
  ...VERSION,
  pages: [{ slug: 'about', title: 'About', html: '<main><h1>About me</h1><a href="./">Home</a> <span data-lms="student.name">x</span></main>' }],
};

test('/org/<slug> redirects to /org/<slug>/ so page links resolve under the site', async (t) => {
  const page = await getPage(t, '/org/ayesha-khan', { site: SITE, version: VERSION });
  assert.equal(page.status, 301);
  assert.equal(page.headers.location, '/org/ayesha-khan/');
});

test('/org/<slug>/<page> serves that page of the approved version; unknown pages are 404', async (t) => {
  const about = await getPage(t, '/org/ayesha-khan/about', { site: SITE, version: WITH_PAGES });
  assert.equal(about.status, 200);
  assert.match(about.body, /<title>About · Ayesha<\/title>/);
  assert.match(about.body, /<body data-page="about">/);
  assert.match(about.body, /About me/);
  assert.match(about.body, /data-lms="student.name">Ayesha Khan</);
  assert.equal(about.headers['content-security-policy'], publicSites.SITE_CSP);
  assert.equal((await getPage(t, '/org/ayesha-khan/missing', { site: SITE, version: WITH_PAGES })).status, 404);
  assert.equal((await getPage(t, '/org/ayesha-khan/index', { site: SITE, version: WITH_PAGES })).status, 404);
});

test('pages are sanitized like the home page; bad, reserved and repeated pages are dropped', () => {
  const r = sanitizeBundle({
    html: '<p>home</p>', css: '', js: '',
    pages: [
      { slug: 'about', title: '<b>About</b> me', html: '<p onclick="x()">hi</p><script>bad()</script>' },
      { slug: 'about', title: 'Again', html: '<p>dup</p>' },
      { slug: 'Bad Slug', title: 'x', html: '<p>x</p>' },
      { slug: 'admin', title: 'x', html: '<p>x</p>' },
    ],
  });
  assert.deepEqual(r.pages, [{ slug: 'about', title: 'About me', html: '<p>hi</p>' }]);
  assert.equal(r.flags.filter((f) => f.code === 'page-invalid').length, 3);
  assert.ok(r.flags.some((f) => f.code === 'html-script-tag' && f.detail.startsWith('Page "about"')));
});

test('preview makes links between pages inert, other links unchanged', () => {
  const html = fillSlots('<a href="about">A</a><a href="./">H</a><a href="https://example.org">E</a><a href="#top">T</a>', MANIFEST, { preview: true });
  assert.equal(html, '<a href="#" data-page-link="about">A</a><a href="#" data-page-link="home">H</a><a href="https://example.org">E</a><a href="#top">T</a>');
  assert.match(fillSlots('<a href="about">A</a>', MANIFEST), /href="about"/); // live: unchanged
});

test('harness accepts pages and retries when two pages share a slug', async (t) => {
  const page = { slug: 'projects', title: 'Projects', html: '<main><h1>Projects</h1></main>' };
  const calls = withEngineReplies(t, [{ bundle: { ...GOOD, pages: [page, page] } }, { bundle: { ...GOOD, pages: [page] } }]);
  const result = await runAiEdit({ user: USER, prompt: 'add a projects page', current: { html: '<p>x</p>', pages: [] }, manifest: MANIFEST });
  assert.equal(result.attempts, 2);
  assert.match(calls[1].previous_error, /own slug/);
  assert.deepEqual(result.bundle.pages.map((p) => p.slug), ['projects']);
  assert.deepEqual(calls[0].current.pages, []);
});

// ------------------------------------------------------------------------------------------- contact form

const SiteContactMessage = require('../src/models/SiteContactMessage');
const Notification = require('../src/models/Notification');

const WITH_CONTACT = {
  ...VERSION,
  pages: [{ slug: 'contact', title: 'Contact', html: '<main><h1>Contact me</h1><div data-feham-contact>typed by the page</div></main>' }],
};

test('the platform contact form replaces its placeholder; student forms are still removed', () => {
  const live = renderSiteDocument({ ...WITH_CONTACT, title: 'T', page: 'contact', contactAction: 'http://localhost:5000/org/ayesha-khan/contact' });
  assert.equal(live.hasContactForm, true);
  assert.match(live.document, /<form class="feham-contact" method="post" action="http:\/\/localhost:5000\/org\/ayesha-khan\/contact"/);
  assert.match(live.document, /name="name"[\s\S]*name="email"[\s\S]*name="message"[\s\S]*name="website"[\s\S]*name="page" value="contact"/);
  assert.ok(!live.document.includes('typed by the page'));
  assert.ok(!/type="password"/.test(live.document));
  assert.match(live.document, /form-action http:\/\/localhost:5000\/org\/ayesha-khan\/contact https:\/\/localhost:5000\/org\/ayesha-khan\/contact;/);
  const preview = renderSiteDocument({ ...WITH_CONTACT, title: 'T', page: 'contact', preview: true, contactAction: 'http://x/org/a/contact' });
  assert.match(preview.document, /<fieldset class="feham-contact-fields" disabled>/);
  assert.match(preview.document, /form-action 'none'/);
  const home = renderSiteDocument({ ...WITH_CONTACT, title: 'T', contactAction: 'http://x/org/a/contact' });
  assert.equal(home.hasContactForm, false);
  assert.match(home.document, /form-action 'none'/);
  const own = sanitizeBundle({ html: '<form action="https://evil.example"><input name="password"></form><div data-feham-contact></div>', css: '', js: '' });
  assert.ok(!/<form|<input/.test(own.html));
  assert.match(own.html, /<div data-feham-contact><\/div>/);
});

test('scripts may not touch forms or fields', () => {
  for (const js of ['document.forms[0].action = "x"', 'document.querySelector("textarea").value', 'document.querySelector(\'[name="message"]\')', 'document.createElement("input")', 'el.closest("form").submit()']) {
    assert.equal(sanitizeBundle({ html: '<p>x</p>', js }).blocked, true, js);
  }
  assert.equal(sanitizeBundle({ html: '<p>x</p>', js: 'button.addEventListener("click", toggle)' }).blocked, false);
});

function postForm(t, path, fields, { site = SITE, version = WITH_CONTACT } = {}) {
  process.env.STUDENT_SITES_ENABLED = 'true';
  t.mock.method(StudentSite, 'findOne', () => ({ select: () => ({ lean: async () => ({ ...site, studentId: 'u1' }) }) }));
  t.mock.method(SiteVersion, 'findOne', () => ({ lean: async () => version }));
  const stored = [];
  t.mock.method(SiteContactMessage, 'countDocuments', async () => 0);
  t.mock.method(SiteContactMessage, 'create', async (doc) => { stored.push(doc); return doc; });
  const notified = [];
  t.mock.method(Notification, 'insertMany', async (docs) => { notified.push(...docs); return docs.map((d, i) => ({ ...d, _id: `n${i}` })); });
  const app = express();
  app.use(publicSites);
  const server = http.createServer(app).listen(0);
  t.after(() => server.close());
  const body = new URLSearchParams(fields).toString();
  return new Promise((resolve, reject) => {
    const request = http.request({ port: server.address().port, path, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text, stored, notified }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('a live contact page allows posts only to its own contact address', async (t) => {
  const page = await getPage(t, '/org/ayesha-khan/contact', { site: SITE, version: WITH_CONTACT });
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /form-action http:\/\/localhost:\d+\/org\/ayesha-khan\/contact https:\/\/localhost:\d+\/org\/ayesha-khan\/contact;/);
  const home = await getPage(t, '/org/ayesha-khan/', { site: SITE, version: WITH_CONTACT });
  assert.match(home.headers['content-security-policy'], /form-action 'none'/);
});

test('contact messages are stored for the owner, who is notified', async (t) => {
  const sent = await postForm(t, '/org/ayesha-khan/contact', { name: 'Bilal', email: 'bilal@example.org', message: 'Hi!\u0007 Loved your quiz.', page: 'contact', website: '' });
  assert.equal(sent.status, 200);
  assert.match(sent.body, /Message sent/);
  assert.deepEqual(sent.stored.map(({ name, email, message, page }) => ({ name, email, message, page })), [{ name: 'Bilal', email: 'bilal@example.org', message: 'Hi! Loved your quiz.', page: 'contact' }]);
  assert.equal(sent.notified.length, 1);
  assert.match(sent.notified[0].title, /New message from your website: Bilal/);
  assert.equal(sent.headers['content-security-policy'], publicSites.SITE_CSP);
});

test('contact form: spam trap, bad input and pages without a form', async (t) => {
  const bot = await postForm(t, '/org/ayesha-khan/contact', { name: 'x', message: 'buy now', page: 'contact', website: 'http://spam' });
  assert.equal(bot.status, 200);
  assert.equal(bot.stored.length, 0);
  const bad = await postForm(t, '/org/ayesha-khan/contact', { name: '', message: 'hi', page: 'contact' });
  assert.equal(bad.status, 400);
  const badEmail = await postForm(t, '/org/ayesha-khan/contact', { name: 'A', email: 'not-an-email', message: 'hi', page: 'contact' });
  assert.equal(badEmail.status, 400);
  const noForm = await postForm(t, '/org/ayesha-khan/contact', { name: 'A', message: 'hi', page: '' });
  assert.equal(noForm.status, 404);
  assert.equal(noForm.stored.length, 0);
});

test('subdomain hosts route to the same handler only with STUDENT_SITES_BASE_DOMAIN', async (t) => {
  process.env.STUDENT_SITES_BASE_DOMAIN = 'example.edu';
  t.after(() => { delete process.env.STUDENT_SITES_BASE_DOMAIN; });
  for (const host of ['org.ayesha-khan.example.edu', 'ayesha-khan.org.example.edu']) {
    const page = await getPage(t, '/', { site: SITE, version: VERSION, host });
    assert.equal(page.status, 200, host);
    assert.match(page.body, /Ayesha Khan/);
  }
  const about = await getPage(t, '/about', { site: SITE, version: WITH_PAGES, host: 'ayesha-khan.org.example.edu' });
  assert.equal(about.status, 200);
  assert.match(about.body, /About me/);
  assert.equal((await getPage(t, '/about/deeper', { site: SITE, version: WITH_PAGES, host: 'ayesha-khan.org.example.edu' })).status, 404);
  const other = await getPage(t, '/org/ayesha-khan/', { site: SITE, version: VERSION, host: 'app.example.edu' });
  assert.equal(other.status, 200); // the normal path route still works on the main host
});
