const test = require('node:test');
const assert = require('node:assert/strict');
const { imageFormat } = require('../src/controllers/mediaController');

test('accepts only supported image signatures for generated media', () => {
  assert.deepEqual(
    imageFormat(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    { extension: 'png', mimeType: 'image/png' },
  );
  assert.deepEqual(
    imageFormat(Buffer.from([0xff, 0xd8, 0xff, 0x00])),
    { extension: 'jpg', mimeType: 'image/jpeg' },
  );
  assert.deepEqual(
    imageFormat(Buffer.from('RIFFxxxxWEBP')),
    { extension: 'webp', mimeType: 'image/webp' },
  );
  assert.equal(imageFormat(Buffer.from('<svg></svg>')), null);
});
