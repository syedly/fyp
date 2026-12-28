const test = require('node:test');
const assert = require('node:assert/strict');
const { contentMatchesExtension } = require('../src/services/fileSignatures');

const HTML = Buffer.from('<html><script>alert(1)</script></html>');
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

test('an HTML page renamed to another type is refused', () => {
  for (const ext of ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip', 'png', 'jpg', 'jpeg']) {
    assert.equal(contentMatchesExtension(HTML, ext), false, ext);
  }
});

test('real files are accepted, also the ones programs open under a related extension', () => {
  const ok = [
    [Buffer.from('%PDF-1.7\n'), 'pdf'], [Buffer.concat([Buffer.from('\r\n'), Buffer.from('%PDF-1.4')]), 'pdf'],
    [ZIP, 'docx'], [ZIP, 'pptx'], [ZIP, 'xlsx'], [ZIP, 'zip'], [OLE, 'doc'], [OLE, 'xls'], [OLE, 'ppt'],
    [OLE, 'docx'], [ZIP, 'doc'], [Buffer.from('{\\rtf1\\ansi'), 'doc'], [PNG, 'png'], [JPG, 'jpg'], [JPG, 'png'],
    [Buffer.from('plain'), 'txt'], [Buffer.from('a,b'), 'csv'],
  ];
  for (const [buffer, ext] of ok) assert.equal(contentMatchesExtension(buffer, ext), true, ext);
});
