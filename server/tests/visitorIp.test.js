const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { visitorIp } = require('../src/middleware/visitorIp');

const SECRET = 'a'.repeat(40);

/** What req.ip is for a request that arrives with these headers, behind Railway's two hops. */
async function seenIp(headers) {
  const app = express();
  app.set('trust proxy', 2);
  app.use(visitorIp);
  app.get('/', (req, res) => res.json({ ip: req.ip, leaked: req.headers['x-feham-proxy'] ?? null }));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    return await (await fetch(`http://127.0.0.1:${server.address().port}/`, { headers })).json();
  } finally { server.close(); }
}
const viaHost = { 'x-forwarded-for': '13.0.0.1, 79.0.0.1', 'x-vercel-forwarded-for': '203.0.113.7' };

test('visitor address: taken from the website host only with the right secret', async (t) => {
  const before = process.env.PROXY_SECRET;
  t.after(() => { if (before === undefined) delete process.env.PROXY_SECRET; else process.env.PROXY_SECRET = before; });

  process.env.PROXY_SECRET = SECRET;
  assert.deepEqual(await seenIp({ ...viaHost, 'x-feham-proxy': SECRET }), { ip: '203.0.113.7', leaked: null });
  assert.equal((await seenIp({ ...viaHost, 'x-feham-proxy': 'wrong' })).ip, '13.0.0.1');
  assert.equal((await seenIp(viaHost)).ip, '13.0.0.1'); // a direct caller writing the header is not believed
  assert.equal((await seenIp({ ...viaHost, 'x-vercel-forwarded-for': 'not-an-ip', 'x-feham-proxy': SECRET })).ip, '13.0.0.1');

  delete process.env.PROXY_SECRET;
  assert.equal((await seenIp({ ...viaHost, 'x-feham-proxy': '' })).ip, '13.0.0.1');
  assert.equal((await seenIp({ ...viaHost, 'x-feham-proxy': '$PROXY_SECRET' })).ip, '13.0.0.1');
});
