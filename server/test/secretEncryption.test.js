const assert = require('node:assert/strict');
const test = require('node:test');
const { encryptSecret, decryptSecret } = require('../src/services/secretEncryption');

test('encrypts provider credentials and decrypts only with the configured key', () => {
  const previousProviderKey = process.env.AI_PROVIDER_ENCRYPTION_KEY;
  const previousKey = process.env.OPENROUTER_ENCRYPTION_KEY;
  process.env.AI_PROVIDER_ENCRYPTION_KEY = 'a'.repeat(64);
  delete process.env.OPENROUTER_ENCRYPTION_KEY;
  try {
    const secret = 'test-provider-key-never-store-plaintext';
    const encrypted = encryptSecret(secret);

    assert.notEqual(encrypted.ciphertext, secret);
    assert.equal(decryptSecret(encrypted), secret);
    assert.throws(() => decryptSecret({ ...encrypted, ciphertext: 'dGFtcGVyZWQ=' }));
  } finally {
    if (previousProviderKey === undefined) delete process.env.AI_PROVIDER_ENCRYPTION_KEY;
    else process.env.AI_PROVIDER_ENCRYPTION_KEY = previousProviderKey;
    if (previousKey === undefined) delete process.env.OPENROUTER_ENCRYPTION_KEY;
    else process.env.OPENROUTER_ENCRYPTION_KEY = previousKey;
  }
});

test('refuses to store keys without a valid encryption key', () => {
  const previousProviderKey = process.env.AI_PROVIDER_ENCRYPTION_KEY;
  const previousKey = process.env.OPENROUTER_ENCRYPTION_KEY;
  delete process.env.AI_PROVIDER_ENCRYPTION_KEY;
  delete process.env.OPENROUTER_ENCRYPTION_KEY;
  try {
    assert.throws(
      () => encryptSecret('test-provider-key-never-store-plaintext'),
      { code: 'KEY_ENCRYPTION_NOT_CONFIGURED' },
    );
  } finally {
    if (previousProviderKey !== undefined) process.env.AI_PROVIDER_ENCRYPTION_KEY = previousProviderKey;
    if (previousKey !== undefined) process.env.OPENROUTER_ENCRYPTION_KEY = previousKey;
  }
});

test('supports the legacy encryption variable during migration', () => {
  const previousProviderKey = process.env.AI_PROVIDER_ENCRYPTION_KEY;
  const previousKey = process.env.OPENROUTER_ENCRYPTION_KEY;
  delete process.env.AI_PROVIDER_ENCRYPTION_KEY;
  process.env.OPENROUTER_ENCRYPTION_KEY = 'b'.repeat(64);
  try {
    assert.equal(decryptSecret(encryptSecret('legacy-key')), 'legacy-key');
  } finally {
    if (previousProviderKey !== undefined) process.env.AI_PROVIDER_ENCRYPTION_KEY = previousProviderKey;
    if (previousKey === undefined) delete process.env.OPENROUTER_ENCRYPTION_KEY;
    else process.env.OPENROUTER_ENCRYPTION_KEY = previousKey;
  }
});
