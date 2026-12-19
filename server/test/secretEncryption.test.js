const assert = require('node:assert/strict');
const test = require('node:test');
const { encryptSecret, decryptSecret } = require('../src/services/secretEncryption');

test('encrypts OpenRouter credentials and decrypts only with the configured key', () => {
  const previousKey = process.env.OPENROUTER_ENCRYPTION_KEY;
  process.env.OPENROUTER_ENCRYPTION_KEY = 'a'.repeat(64);
  try {
    const secret = 'sk-or-v1-test-key-never-store-plaintext';
    const encrypted = encryptSecret(secret);

    assert.notEqual(encrypted.ciphertext, secret);
    assert.equal(decryptSecret(encrypted), secret);
    assert.throws(() => decryptSecret({ ...encrypted, ciphertext: 'dGFtcGVyZWQ=' }));
  } finally {
    if (previousKey === undefined) delete process.env.OPENROUTER_ENCRYPTION_KEY;
    else process.env.OPENROUTER_ENCRYPTION_KEY = previousKey;
  }
});

test('refuses to store keys without a valid encryption key', () => {
  const previousKey = process.env.OPENROUTER_ENCRYPTION_KEY;
  delete process.env.OPENROUTER_ENCRYPTION_KEY;
  try {
    assert.throws(
      () => encryptSecret('sk-or-v1-test-key-never-store-plaintext'),
      { code: 'KEY_ENCRYPTION_NOT_CONFIGURED' },
    );
  } finally {
    if (previousKey !== undefined) process.env.OPENROUTER_ENCRYPTION_KEY = previousKey;
  }
});
