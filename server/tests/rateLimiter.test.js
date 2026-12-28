const { once } = require('events');
const test = require('node:test');
const assert = require('node:assert/strict');

delete process.env.AUTH_RATE_LIMIT_MAX;
delete process.env.AUTH_NETWORK_RATE_LIMIT_MAX;
const express = require('express');
const { loginLimiter, passwordLimiter, aiLimiter } = require('../src/middleware/rateLimiter');

let server;
let post;

test.before(async () => {
  const app = express();
  app.use(express.json());
  const answer = (req, res) => res.status(req.body.ok ? 200 : 401).json({});
  const asUser = (req, res, next) => { req.user = { sub: req.body.user }; next(); };
  app.post('/login', ...loginLimiter, answer);
  app.post('/password', asUser, passwordLimiter, answer);
  app.post('/ai', asUser, aiLimiter, answer);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  post = async (path, body) => (await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })).status;
});
test.after(() => server.close());

const times = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
const count = (list, status) => list.filter((s) => s === status).length;

test('a campus on one network: successful logins are never limited', async () => {
  for (let i = 0; i < 10; i += 1) {
    assert.equal(count(await times(30, (n) => post('/login', { email: `s${i}-${n}@x.edu`, ok: true })), 200), 30);
  }
});

test('one account: 20 wrong passwords, then blocked; other accounts on the network go on', async () => {
  assert.equal(count(await times(20, () => post('/login', { email: 'ali@x.edu' })), 401), 20);
  assert.equal(await post('/login', { email: ' ALI@x.edu ' }), 429, 'spelling the address differently does not help');
  assert.equal(await post('/login', { email: 'ali@x.edu', ok: true }), 429);
  assert.equal(await post('/login', { email: 'sara@x.edu', ok: true }), 200);
});

test('a network that fails 200 times over many accounts is blocked', async () => {
  const before = await times(178, (n) => post('/login', { email: `guess${n}@x.edu` })); // 20 failed above, 2 blocked ones count too
  assert.equal(count(before, 401), 178);
  assert.equal(await post('/login', { email: 'new@x.edu' }), 429);
});

test('password changes and AI requests are limited per account, not per network', async () => {
  assert.equal(count(await times(60, (n) => post('/password', { user: `u${n}`, ok: true })), 200), 60);
  assert.equal(count(await times(21, () => post('/password', { user: 'u1' })), 429), 1);
  assert.equal(await post('/password', { user: 'u2', ok: true }), 200);
  assert.equal(count(await times(11, () => post('/ai', { user: 'u1', ok: true })), 429), 1);
  assert.equal(await post('/ai', { user: 'u2', ok: true }), 200);
});
