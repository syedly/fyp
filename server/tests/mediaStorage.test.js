const fs = require('fs');
const os = require('os');
const path = require('path');
const { Writable } = require('stream');
const test = require('node:test');
const assert = require('node:assert/strict');

// Local files go to a temporary folder. Credentials are fake and Cloudinary's uploader is mocked:
// these tests never reach the network or read the real keys.
const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edupulse-media-'));
process.env.UPLOADS_DIR = uploadsDir;

const { v2: cloudinary } = require('cloudinary');
const media = require('../src/services/mediaStorage');

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
const UUID = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/;
const CLOUD_ENV = {
  CLOUDINARY_CLOUD_NAME: 'testcloud',
  CLOUDINARY_API_KEY: 'test-key-123',
  CLOUDINARY_API_SECRET: 'test-secret-456',
  CLOUDINARY_FOLDER: 'edupulse-test',
};

test.after(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

function useEnv(t, values) {
  const keys = [...Object.keys(CLOUD_ENV), 'MEDIA_STORAGE'];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, values);
  media.resetCloudinaryRefusals();
  t.after(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    media.resetCloudinaryRefusals();
  });
}

// Stands in for cloudinary.uploader.upload_stream: records each upload and answers like Cloudinary.
function fakeUploads(t, respond) {
  const uploads = [];
  t.mock.method(cloudinary.uploader, 'upload_stream', (options, callback) => {
    const chunks = [];
    return new Writable({
      write(chunk, _encoding, done) { chunks.push(chunk); done(); },
      final(done) {
        uploads.push({ options, bytes: Buffer.concat(chunks) });
        const { error, result } = respond(options);
        done();
        setImmediate(() => callback(error, result));
      },
    });
  });
  return uploads;
}

function cloudinaryResult(options) {
  const extension = options.resource_type === 'image' ? '.png' : '';
  return { result: {
    public_id: options.public_id,
    resource_type: options.resource_type,
    secure_url: `https://res.cloudinary.com/testcloud/${options.resource_type}/upload/v1700000000/${options.public_id}${extension}`,
  } };
}

test('without Cloudinary credentials, files are kept in the local uploads folder', async (t) => {
  useEnv(t, {});
  const stored = await media.storeFile('generated', PNG, { extension: 'png', mimeType: 'image/png' });

  assert.equal(stored.storageProvider, 'local');
  assert.equal(stored.resourceType, 'image');
  assert.match(stored.url, /^\/uploads\/generated\/[a-f0-9-]{36}\.png$/);
  assert.equal(stored.storageKey, path.basename(stored.url));
  const filePath = path.join(uploadsDir, 'generated', stored.storageKey);
  assert.deepEqual(fs.readFileSync(filePath), PNG);
  assert.equal(media.isGeneratedImageUrl(stored.url), true);
  assert.equal(media.isWorkspaceFileUrl(stored.url), false);

  assert.deepEqual(await media.removeFile({ ...stored, fileUrl: stored.url }), { removed: true });
  assert.equal(fs.existsSync(filePath), false);
});

test('with Cloudinary configured, images and raw files upload under predictable public IDs', async (t) => {
  useEnv(t, CLOUD_ENV);
  const uploads = fakeUploads(t, cloudinaryResult);

  const image = await media.storeFile('generated', PNG, { extension: 'png', mimeType: 'image/png' });
  const pdf = await media.storeFile('workspace', PDF, { extension: 'pdf', mimeType: 'application/pdf' });

  assert.equal(image.storageProvider, 'cloudinary');
  assert.equal(image.resourceType, 'image');
  assert.match(image.storageKey, new RegExp(`^edupulse-test/generated/${UUID.source}$`));
  assert.equal(image.url, `https://res.cloudinary.com/testcloud/image/upload/v1700000000/${image.storageKey}.png`);
  assert.equal(pdf.resourceType, 'raw');
  assert.match(pdf.storageKey, new RegExp(`^edupulse-test/workspace/${UUID.source}\\.pdf$`));
  assert.deepEqual(uploads.map(({ bytes }) => bytes), [PNG, PDF]);
  assert.deepEqual(
    { ...uploads[0].options, public_id: undefined },
    {
      resource_type: 'image',
      public_id: undefined,
      asset_folder: 'edupulse-test/generated',
      overwrite: false,
      unique_filename: false,
      cloud_name: 'testcloud',
      api_key: 'test-key-123',
      api_secret: 'test-secret-456',
      secure: true,
      timeout: 60000,
    },
  );
  assert.equal(fs.existsSync(path.join(uploadsDir, 'workspace')), false, 'nothing was written locally');

  assert.equal(media.isGeneratedImageUrl(image.url), true);
  assert.equal(media.isWorkspaceFileUrl(pdf.url), true);
  assert.equal(media.isStoredFileUrl(pdf.url), true);
  for (const lookalike of [
    image.url.replace('testcloud', 'othercloud'),
    image.url.replace('edupulse-test/', 'other-folder/'),
    image.url.replace('https://', 'http://'),
    image.url.replace('res.cloudinary.com', 'res.cloudinary.com.evil.example'),
    pdf.url,
  ]) {
    assert.equal(media.isGeneratedImageUrl(lookalike), false, lookalike);
  }
  assert.equal(media.isWorkspaceFileUrl(image.url), false, 'a chat image is not a Workspace upload');
});

test('a permission refusal falls back to local storage, pauses Cloudinary, and never logs the key or secret', async (t) => {
  useEnv(t, CLOUD_ENV);
  const uploads = fakeUploads(t, () => ({ error: {
    http_code: 403,
    message: 'Request forbidden due to missing permissions for test-key-123 / test-secret-456',
  } }));
  const warnings = [];
  t.mock.method(console, 'warn', (message) => warnings.push(String(message)));

  const first = await media.storeFile('workspace', PDF, { extension: 'pdf', mimeType: 'application/pdf' });
  const second = await media.storeFile('workspace', PDF, { extension: 'pdf', mimeType: 'application/pdf' });

  assert.equal(first.storageProvider, 'local');
  assert.match(first.url, /^\/uploads\/workspace\/[a-f0-9-]{36}\.pdf$/);
  assert.equal(second.storageProvider, 'local');
  assert.equal(uploads.length, 1, 'the second file skips Cloudinary during the cooldown');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /HTTP 403/);
  assert.match(warnings[0], /lacks upload \("create"\) permission/);
  assert.equal(warnings[0].includes('test-key-123'), false);
  assert.equal(warnings[0].includes('test-secret-456'), false);
});

test('other Cloudinary failures fall back for that file only', async (t) => {
  useEnv(t, CLOUD_ENV);
  let failures = 1;
  const uploads = fakeUploads(t, (options) => (
    failures-- > 0 ? { error: { http_code: 500, message: 'Internal error' } } : cloudinaryResult(options)
  ));
  t.mock.method(console, 'warn', () => {});

  const failed = await media.storeFile('generated', PNG, { extension: 'png', mimeType: 'image/png' });
  const next = await media.storeFile('generated', PNG, { extension: 'png', mimeType: 'image/png' });

  assert.equal(failed.storageProvider, 'local');
  assert.equal(next.storageProvider, 'cloudinary');
  assert.equal(uploads.length, 2);
});

test('MEDIA_STORAGE=local keeps new files local even with Cloudinary configured', async (t) => {
  useEnv(t, { ...CLOUD_ENV, MEDIA_STORAGE: 'local' });
  const uploads = fakeUploads(t, cloudinaryResult);

  const stored = await media.storeFile('generated', PNG, { extension: 'png', mimeType: 'image/png' });

  assert.equal(media.activeProvider(), 'local');
  assert.equal(stored.storageProvider, 'local');
  assert.equal(uploads.length, 0);
});

test('deleting a Cloudinary file removes it, or explains when the key may not delete', async (t) => {
  useEnv(t, CLOUD_ENV);
  const file = {
    storageProvider: 'cloudinary',
    storageKey: 'edupulse-test/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf',
    resourceType: 'raw',
    fileUrl: 'https://res.cloudinary.com/testcloud/raw/upload/v1/edupulse-test/workspace/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.pdf',
  };
  const calls = [];
  let refuse = false;
  t.mock.method(cloudinary.uploader, 'destroy', async (publicId, options) => {
    calls.push({ publicId, options });
    if (refuse) throw { http_code: 403, message: 'Request forbidden due to missing permissions (actions=["delete"])' };
    return { result: 'ok' };
  });
  t.mock.method(console, 'warn', () => {});

  assert.deepEqual(await media.removeFile(file), { removed: true });
  assert.equal(calls[0].publicId, file.storageKey);
  assert.equal(calls[0].options.resource_type, 'raw');
  assert.equal(calls[0].options.invalidate, true);

  refuse = true;
  const refused = await media.removeFile(file);
  assert.equal(refused.removed, false);
  assert.match(refused.warning, /lacks delete permission/);
});

test('a profile photo is stored under the person\'s id, replaces the old one and is cut to a square', async (t) => {
  useEnv(t, CLOUD_ENV);
  const id = '65a1b2c3d4e5f60718293a4b';
  const uploads = fakeUploads(t, (options) => ({ result: { secure_url: `https://res.cloudinary.com/testcloud/image/upload/v2/${options.public_id}.jpg`, public_id: options.public_id, resource_type: 'image' } }));

  const stored = await media.storePhoto('students', id, PNG, { extension: 'png' });

  assert.equal(stored.storageKey, `edupulse-test/profiles/students/${id}`);
  assert.equal(stored.storageProvider, 'cloudinary');
  assert.equal(uploads[0].options.overwrite, true);
  assert.equal(uploads[0].options.invalidate, true);
  assert.deepEqual(uploads[0].options.transformation, [{ width: 600, height: 600, crop: 'lfill', gravity: 'face' }]);
});

test('a profile photo that Cloudinary refuses is kept on this server and can be removed', async (t) => {
  useEnv(t, CLOUD_ENV);
  t.mock.method(console, 'warn', () => {});
  fakeUploads(t, () => ({ error: { http_code: 403, message: 'Request forbidden due to missing permissions (actions=["create"])' } }));

  const stored = await media.storePhoto('teachers', '65a1b2c3d4e5f60718293a4b', PNG, { extension: 'png' });

  assert.equal(stored.storageProvider, 'local');
  assert.match(stored.url, /^\/uploads\/profiles\/[a-f0-9-]{36}\.png$/);
  assert.deepEqual(await media.removeFile({ ...stored, fileUrl: stored.url }), { removed: true });
});
