const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');
const { brevoKeyIn } = require('../src/config/env');
const { findSender, sendEmail, sendQuizShareEmail, isEmailConfigured, addressOf } = require('../src/services/email');

const NAMES = ['EMAIL_ENABLED', 'BREVO_API_KEY', 'BREVO_SENDER', 'BREVO_API_URL', 'EMAIL_FROM', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'CLIENT_URL'];

function useEnv(t, values) {
  const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
  for (const n of NAMES) { if (values[n] === undefined) delete process.env[n]; else process.env[n] = values[n]; }
  t.after(() => { for (const n of NAMES) { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n]; } });
}

/** A stand-in for Brevo on this computer; `answer` decides the reply. Nothing leaves the machine. */
async function fakeBrevo(t, answer = () => [201, { messageId: '<m1>' }]) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      calls.push({ headers: req.headers, body });
      const [status, data] = answer(body);
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { calls, url: `http://127.0.0.1:${server.address().port}` };
}

test('the address is taken from a plain or a named sender', () => {
  assert.equal(addressOf('you@example.com'), 'you@example.com');
  assert.equal(addressOf('Feham University <you@example.com>'), 'you@example.com');
  assert.equal(addressOf('Feham University'), '');
  assert.equal(addressOf(undefined), '');
});

test('email is on only with a complete service, and EMAIL_ENABLED=false switches it off', (t) => {
  useEnv(t, {});
  assert.equal(isEmailConfigured(), false);
  process.env.BREVO_API_KEY = 'k';
  assert.equal(isEmailConfigured(), false, 'a key without a sender is not enough');
  process.env.BREVO_SENDER = 'office@example.com';
  assert.equal(isEmailConfigured(), true);
  process.env.EMAIL_ENABLED = 'false';
  assert.equal(isEmailConfigured(), false);
  delete process.env.EMAIL_ENABLED; delete process.env.BREVO_API_KEY;
  Object.assign(process.env, { SMTP_USER: 'someone@gmail.com', SMTP_PASS: 'x' });
  assert.equal(isEmailConfigured(), true, 'Gmail still works as before');
});

test('without a service nothing is sent and nothing is thrown', async (t) => {
  useEnv(t, {});
  assert.equal((await sendEmail({ to: 'a@example.com', subject: 's', text: 't' })).sent, false);
});

test('Brevo gets the key, the sender and the message', async (t) => {
  const brevo = await fakeBrevo(t);
  useEnv(t, { BREVO_API_KEY: ' key-1 ', BREVO_SENDER: 'Office <office@example.com>', BREVO_API_URL: brevo.url });
  assert.deepEqual(await sendEmail({ to: 'a@example.com', subject: 'Hello', html: '<p>Hi</p>', text: 'Hi', fromName: 'Feham University' }), { sent: true, id: '<m1>' });
  assert.equal(brevo.calls[0].headers['api-key'], 'key-1');
  assert.deepEqual(brevo.calls[0].body, {
    sender: { email: 'office@example.com', name: 'Feham University' }, replyTo: { email: 'office@example.com' }, to: [{ email: 'a@example.com' }], subject: 'Hello', htmlContent: '<p>Hi</p>', textContent: 'Hi',
  });
});

test('the key is read plain or inside the text Brevo calls the MCP API key', () => {
  const wrapped = Buffer.from(JSON.stringify({ api_key: 'xkeysib-abc' })).toString('base64');
  assert.equal(brevoKeyIn(wrapped), 'xkeysib-abc');
  assert.equal(brevoKeyIn(' xkeysib-abc '), 'xkeysib-abc');
  for (const v of ['', undefined, 'xsmtpsib-abc', 'not base64 json', Buffer.from('{}').toString('base64')]) assert.equal(brevoKeyIn(v), '');
});

test('a key without a sender takes the first verified sender; without one email stays off', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let senders = [{ email: 'new@example.com', active: false }];
  const brevo = await fakeBrevo(t, () => [200, { senders }]);
  useEnv(t, { BREVO_API_KEY: 'k', BREVO_API_URL: brevo.url, EMAIL_FROM: 'noreply@example.com' });
  await findSender();
  assert.equal(isEmailConfigured(), false);
  senders = [...senders, { email: 'office@example.com', active: true }];
  await findSender();
  assert.equal(process.env.BREVO_SENDER, 'office@example.com');
  assert.equal(isEmailConfigured(), true);
});

test('a refusal is reported with the reason, without the key', async (t) => {
  t.mock.method(console, 'error', () => {});
  const brevo = await fakeBrevo(t, () => [401, { code: 'unauthorized', message: 'Key not found' }]);
  useEnv(t, { BREVO_API_KEY: 'secret-key', BREVO_SENDER: 'office@example.com', BREVO_API_URL: brevo.url });
  const r = await sendEmail({ to: 'a@example.com', subject: 's', text: 't' });
  assert.equal(r.sent, false);
  assert.match(r.error, /401: Key not found/);
  assert.doesNotMatch(r.error, /secret-key/);
});

test('a quiz invite goes to each person alone, with the name escaped', async (t) => {
  const brevo = await fakeBrevo(t);
  useEnv(t, { BREVO_API_KEY: 'k', BREVO_SENDER: 'office@example.com', BREVO_API_URL: brevo.url, CLIENT_URL: 'http://localhost:5173' });
  assert.equal(await sendQuizShareEmail(['a@example.com', 'b@example.com'], 'q1', '<b>Ali</b>'), true);
  assert.deepEqual(brevo.calls.map((c) => c.body.to.map((x) => x.email)).sort(), [['a@example.com'], ['b@example.com']]);
  assert.ok(brevo.calls.every((c) => c.body.htmlContent.includes('&lt;b&gt;Ali') && c.body.htmlContent.includes('/quiz/q1/take')));
});
